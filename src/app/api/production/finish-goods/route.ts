import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ConflictError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parseOptionalJsonBody,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { assertTimestampChain, round3 } from '@/lib/domain/fifo'
import {
    assertFinishGoodDeletableTx,
    assertFinishGoodDownstreamConsistencyTx,
    computeBatchYieldMetrics,
    FINISH_GOOD_INCLUDE,
    getMaxIssuedAt,
} from '@/lib/domain/production'
import {
    CreateFinishGoodSchema,
    DeleteFinishGoodSchema,
    ListFinishGoodsQuerySchema,
    UpdateFinishGoodSchema,
} from '@/lib/validators/production'

function enrichFinishGoodRow<
    T extends {
        batchNo: string
        oilKg: unknown
        batch?: {
            requisition?: {
                issues: ReadonlyArray<{ kg: unknown }>
                returns: ReadonlyArray<{ kg: unknown }>
            } | null
        } | null
    },
>(row: T) {
    const metrics = computeBatchYieldMetrics({
        issues: row.batch?.requisition?.issues ?? [],
        returns: row.batch?.requisition?.returns ?? [],
        oilKg: Number(row.oilKg),
    })
    return {
        ...row,
        lotNo: `FG-${row.batchNo}`,
        ...metrics,
    }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'read')

        const url = new URL(req.url)
        const query = ListFinishGoodsQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            batchNo: url.searchParams.get('batchNo') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.FinishGoodWhereInput = {}
        if (query.batchNo) {
            where.batchNo = query.batchNo
        }
        if (query.search) {
            where.OR = [
                { batchNo: { contains: query.search } },
                { batch: { requisitionNo: { contains: query.search } } },
                { batch: { ref: { contains: query.search } } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [rows, total] = await Promise.all([
            prisma.finishGood.findMany({
                where,
                include: FINISH_GOOD_INCLUDE,
                orderBy: [{ endedAt: 'desc' }, { batchNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.finishGood.count({ where }),
        ])

        return apiOk(rows.map(enrichFinishGoodRow), {
            page: query.page,
            pageSize: query.pageSize,
            total,
        })
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateFinishGoodSchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            const batch = await tx.batch.findUnique({
                where: { batchNo: parsed.batchNo },
                include: {
                    finishGood: true,
                    requisition: {
                        include: {
                            issues: { select: { issuedAt: true, kg: true } },
                            returns: { select: { kg: true } },
                        },
                    },
                },
            })
            if (!batch) {
                throw new NotFoundError(`Batch ${parsed.batchNo} not found`)
            }
            if (batch.finishGood) {
                throw new ConflictError(
                    `FinishGood for batch ${parsed.batchNo} already exists`,
                    'CONFLICT',
                    { batchNo: parsed.batchNo },
                )
            }

            const checks = [
                {
                    label: 'endedAt >= startedAt',
                    before: parsed.startedAt,
                    after: parsed.endedAt,
                },
            ]
            const maxIssuedAt = getMaxIssuedAt(batch.requisition?.issues ?? [])
            if (maxIssuedAt) {
                checks.push({
                    label: 'startedAt >= max(requisitionIssues.issuedAt)',
                    before: maxIssuedAt,
                    after: parsed.startedAt,
                })
            }
            assertTimestampChain(checks)

            const saved = await tx.finishGood.create({
                data: {
                    batchNo: parsed.batchNo,
                    startedAt: parsed.startedAt,
                    endedAt: parsed.endedAt,
                    oilKg: round3(parsed.oilKg),
                    cracklingKg: round3(parsed.cracklingKg),
                },
                include: FINISH_GOOD_INCLUDE,
            })

            await tx.batch.update({
                where: { batchNo: parsed.batchNo },
                data: {
                    startedAt: parsed.startedAt,
                    endedAt: parsed.endedAt,
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'FinishGood',
                entityId: parsed.batchNo,
                after: saved,
                ipAddress: ip,
            })

            return enrichFinishGoodRow(saved)
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const raw = await parseJsonBody(req)
        const parsed = UpdateFinishGoodSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.finishGood.findUnique({
                where: { batchNo: parsed.batchNo },
                include: FINISH_GOOD_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(
                    `FinishGood for batch ${parsed.batchNo} not found`,
                )
            }

            const nextStartedAt = parsed.startedAt ?? existing.startedAt
            const nextEndedAt = parsed.endedAt ?? existing.endedAt
            const nextOilKg =
                parsed.oilKg !== undefined
                    ? round3(parsed.oilKg)
                    : round3(Number(existing.oilKg))
            const nextCracklingKg =
                parsed.cracklingKg !== undefined
                    ? round3(parsed.cracklingKg)
                    : round3(Number(existing.cracklingKg))

            const maxIssuedAt = getMaxIssuedAt(
                existing.batch?.requisition?.issues ?? [],
            )
            if (maxIssuedAt) {
                assertTimestampChain([
                    {
                        label: 'startedAt >= max(requisitionIssues.issuedAt)',
                        before: maxIssuedAt,
                        after: nextStartedAt,
                    },
                ])
            }

            await assertFinishGoodDownstreamConsistencyTx(tx, {
                batchNo: parsed.batchNo,
                startedAt: nextStartedAt,
                endedAt: nextEndedAt,
                oilKg: nextOilKg,
                cracklingKg: nextCracklingKg,
            })

            const saved = await tx.finishGood.update({
                where: { batchNo: parsed.batchNo },
                data: {
                    startedAt: nextStartedAt,
                    endedAt: nextEndedAt,
                    oilKg: nextOilKg,
                    cracklingKg: nextCracklingKg,
                },
                include: FINISH_GOOD_INCLUDE,
            })

            await tx.batch.update({
                where: { batchNo: parsed.batchNo },
                data: {
                    startedAt: nextStartedAt,
                    endedAt: nextEndedAt,
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'FinishGood',
                entityId: parsed.batchNo,
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return enrichFinishGoodRow(saved)
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const url = new URL(req.url)
        const queryBatchNo = url.searchParams.get('batchNo')?.trim()
        const raw = await parseOptionalJsonBody(req)
        const parsed = DeleteFinishGoodSchema.parse(raw)
        const batchNo = queryBatchNo || parsed.batchNo

        if (!batchNo) {
            throw new BadRequestError('batchNo is required', 'INVALID_ID')
        }

        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.finishGood.findUnique({
                where: { batchNo },
                include: FINISH_GOOD_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(
                    `FinishGood for batch ${batchNo} not found`,
                )
            }

            await assertFinishGoodDeletableTx(tx, batchNo)

            await tx.finishGood.delete({ where: { batchNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'FinishGood',
                entityId: batchNo,
                before: existing,
                reason: parsed.reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, batchNo })
    } catch (err) {
        return handleApiError(err)
    }
}
