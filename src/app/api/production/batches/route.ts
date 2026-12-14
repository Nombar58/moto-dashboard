import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    ConflictError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { assertTimestampChain, round3 } from '@/lib/domain/fifo'
import {
    assertActiveTankTx,
    BATCH_INCLUDE,
    computeBatchYieldMetrics,
    getMaxIssuedAt,
} from '@/lib/domain/production'
import { nextDocumentNo } from '@/lib/domain/sequence'
import {
    CreateBatchSchema,
    ListBatchesQuerySchema,
} from '@/lib/validators/production'

function enrichBatchRow<
    T extends {
        finishGood?: { oilKg: unknown } | null
        requisition?: {
            issues: ReadonlyArray<{ kg: unknown }>
            returns: ReadonlyArray<{ kg: unknown }>
        } | null
    },
>(row: T) {
    const metrics = computeBatchYieldMetrics({
        issues: row.requisition?.issues ?? [],
        returns: row.requisition?.returns ?? [],
        oilKg: row.finishGood ? Number(row.finishGood.oilKg) : null,
    })
    return {
        ...row,
        ...metrics,
    }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'read')

        const url = new URL(req.url)
        const query = ListBatchesQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            batchType: url.searchParams.get('batchType') || undefined,
            isBackdated: url.searchParams.get('isBackdated') ?? undefined,
            search: url.searchParams.get('search') || undefined,
        })
        const includeOptions =
            url.searchParams.get('includeOptions') === '1' ||
            url.searchParams.get('includeOptions') === 'true'

        const where: Prisma.BatchWhereInput = {}
        if (query.batchType) {
            where.batchType = query.batchType
        }
        if (query.isBackdated !== undefined) {
            where.isBackdated = query.isBackdated
        }
        if (query.search) {
            where.OR = [
                { batchNo: { contains: query.search } },
                { requisitionNo: { contains: query.search } },
                { ref: { contains: query.search } },
                { tankCode: { contains: query.search } },
                { note: { contains: query.search } },
                {
                    requisition: {
                        rawMaterial: { name: { contains: query.search } },
                    },
                },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [rows, total] = await Promise.all([
            prisma.batch.findMany({
                where,
                include: BATCH_INCLUDE,
                orderBy: [{ batchDate: 'desc' }, { batchNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.batch.count({ where }),
        ])

        const enriched = rows.map(enrichBatchRow)
        const meta = {
            page: query.page,
            pageSize: query.pageSize,
            total,
        }

        if (!includeOptions) {
            return apiOk(enriched, meta)
        }

        const [rawMaterials, tanks, products, availableRequisitions, existingCkLots] =
            await Promise.all([
                prisma.rawMaterial.findMany({
                    where: { status: 'ACTIVE' },
                    select: { sku: true, name: true, category: true },
                    orderBy: { sku: 'asc' },
                }),
                prisma.tank.findMany({
                    orderBy: { code: 'asc' },
                }),
                prisma.product.findMany({
                    where: { status: 'ACTIVE' },
                    select: { sku: true, name: true },
                    orderBy: { sku: 'asc' },
                }),
                prisma.requisition.findMany({
                    where: { batch: null },
                    include: {
                        rawMaterial: { select: { sku: true, name: true } },
                    },
                    orderBy: [{ neededAt: 'desc' }, { requisitionNo: 'desc' }],
                }),
                prisma.cracklingLot.findMany({
                    orderBy: [{ collectedAt: 'desc' }, { ckLotNo: 'desc' }],
                    select: {
                        ckLotNo: true,
                        collectedAt: true,
                        productSku: true,
                        remainingKg: true,
                    },
                }),
            ])

        return apiOk(
            {
                batches: enriched,
                options: {
                    rawMaterials,
                    tanks,
                    products,
                    availableRequisitions,
                    cracklingLots: existingCkLots,
                },
            },
            meta,
        )
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateBatchSchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            if (parsed.tankCode) {
                await assertActiveTankTx(
                    tx,
                    parsed.tankCode,
                    'be assigned to a batch',
                )
            }

            if (parsed.startedAt && parsed.endedAt) {
                assertTimestampChain([
                    {
                        label: 'endedAt >= startedAt',
                        before: parsed.startedAt,
                        after: parsed.endedAt,
                    },
                ])
            }

            let requisitionNo: string

            if (parsed.autoRequisition) {
                const rm = await tx.rawMaterial.findUnique({
                    where: { sku: parsed.autoRequisition.rawMaterialSku },
                    select: { sku: true },
                })
                if (!rm) {
                    throw new NotFoundError(
                        `Raw material SKU ${parsed.autoRequisition.rawMaterialSku} not found`,
                        { rawMaterialSku: parsed.autoRequisition.rawMaterialSku },
                    )
                }

                requisitionNo = await nextDocumentNo(tx, 'RQ', parsed.batchDate)
                const reqCreated = await tx.requisition.create({
                    data: {
                        requisitionNo,
                        requestedAt:
                            parsed.autoRequisition.requestedAt ?? new Date(),
                        neededAt:
                            parsed.autoRequisition.neededAt ?? parsed.batchDate,
                        rawMaterialSku: parsed.autoRequisition.rawMaterialSku,
                        kg: round3(parsed.autoRequisition.kg),
                        note:
                            parsed.autoRequisition.note !== undefined
                                ? parsed.autoRequisition.note
                                : (parsed.note ?? null),
                        createdBy: session.userId,
                    },
                })

                await writeAuditLog(tx, {
                    userId: session.userId,
                    action: AuditAction.CREATE,
                    entityType: 'Requisition',
                    entityId: requisitionNo,
                    after: reqCreated,
                    ipAddress: ip,
                })
            } else {
                const existingReq = await tx.requisition.findUnique({
                    where: { requisitionNo: parsed.requisitionNo! },
                    include: {
                        batch: { select: { batchNo: true } },
                        issues: { select: { issuedAt: true } },
                    },
                })
                if (!existingReq) {
                    throw new NotFoundError(
                        `Requisition ${parsed.requisitionNo} not found`,
                        { requisitionNo: parsed.requisitionNo },
                    )
                }
                if (existingReq.batch) {
                    throw new ConflictError(
                        `Requisition ${parsed.requisitionNo} is already linked to batch ${existingReq.batch.batchNo}`,
                        'REQUISITION_ALREADY_LINKED',
                        {
                            requisitionNo: parsed.requisitionNo,
                            batchNo: existingReq.batch.batchNo,
                        },
                    )
                }

                const maxIssuedAt = getMaxIssuedAt(existingReq.issues)
                if (parsed.startedAt && maxIssuedAt) {
                    assertTimestampChain([
                        {
                            label: 'startedAt >= max(requisitionIssues.issuedAt)',
                            before: maxIssuedAt,
                            after: parsed.startedAt,
                        },
                    ])
                }

                requisitionNo = existingReq.requisitionNo
            }

            const batchNo = await nextDocumentNo(tx, 'BT', parsed.batchDate)
            const saved = await tx.batch.create({
                data: {
                    batchNo,
                    batchDate: parsed.batchDate,
                    batchType: parsed.batchType,
                    requisitionNo,
                    hotOilTempC: parsed.hotOilTempC ?? null,
                    renderingTempC: parsed.renderingTempC ?? null,
                    source: parsed.source,
                    ref: parsed.ref ?? null,
                    tankCode: parsed.tankCode ?? null,
                    initialOilKg: round3(parsed.initialOilKg ?? 0),
                    startedAt: parsed.startedAt ?? null,
                    endedAt: parsed.endedAt ?? null,
                    isBackdated: false,
                    recordedAt: new Date(),
                    note: parsed.note ?? null,
                    createdBy: session.userId,
                },
                include: BATCH_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Batch',
                entityId: batchNo,
                after: saved,
                ipAddress: ip,
            })

            return enrichBatchRow(saved)
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
