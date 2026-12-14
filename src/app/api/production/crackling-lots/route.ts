import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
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
import { assertTimestampChain, DomainError, round3 } from '@/lib/domain/fifo'
import {
    assertCracklingLotDeletableTx,
    CRACKLING_LOT_INCLUDE,
    validateCracklingSourcesTx,
} from '@/lib/domain/production'
import { nextDocumentNo } from '@/lib/domain/sequence'
import {
    CreateCracklingLotSchema,
    DeleteCracklingLotSchema,
    ListCracklingLotsQuerySchema,
    UpdateCracklingLotSchema,
} from '@/lib/validators/production'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'read')

        const url = new URL(req.url)
        const query = ListCracklingLotsQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            productSku: url.searchParams.get('productSku') || undefined,
            onlyRemaining: url.searchParams.get('onlyRemaining') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.CracklingLotWhereInput = {}
        if (query.productSku) {
            where.productSku = query.productSku
        }
        if (query.onlyRemaining) {
            where.remainingKg = { gt: 0 }
        }
        if (query.search) {
            where.OR = [
                { ckLotNo: { contains: query.search } },
                { productSku: { contains: query.search } },
                { product: { name: { contains: query.search } } },
                {
                    sources: {
                        some: { batchNo: { contains: query.search } },
                    },
                },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [rows, total] = await Promise.all([
            prisma.cracklingLot.findMany({
                where,
                include: CRACKLING_LOT_INCLUDE,
                orderBy: [{ collectedAt: 'desc' }, { ckLotNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.cracklingLot.count({ where }),
        ])

        return apiOk(rows, {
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
        const parsed = CreateCracklingLotSchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            const product = await tx.product.findUnique({
                where: { sku: parsed.productSku },
                select: { sku: true },
            })
            if (!product) {
                throw new NotFoundError(
                    `Product SKU ${parsed.productSku} not found`,
                    { productSku: parsed.productSku },
                )
            }

            const totalKg = await validateCracklingSourcesTx(tx, {
                collectedAt: parsed.collectedAt,
                sources: parsed.sources,
            })

            const ckLotNo = await nextDocumentNo(tx, 'CK', parsed.collectedAt)

            await tx.cracklingLot.create({
                data: {
                    ckLotNo,
                    collectedAt: parsed.collectedAt,
                    productSku: parsed.productSku,
                    remainingKg: totalKg,
                },
            })

            await tx.cracklingSource.createMany({
                data: parsed.sources.map((src) => ({
                    ckLotNo,
                    batchNo: src.batchNo,
                    kg: round3(src.kg),
                })),
            })

            const saved = await tx.cracklingLot.findUnique({
                where: { ckLotNo },
                include: CRACKLING_LOT_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'CracklingLot',
                entityId: ckLotNo,
                after: saved,
                ipAddress: ip,
            })

            return saved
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
        const parsed = UpdateCracklingLotSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.cracklingLot.findUnique({
                where: { ckLotNo: parsed.ckLotNo },
                include: CRACKLING_LOT_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(
                    `Crackling lot ${parsed.ckLotNo} not found`,
                )
            }

            const nextCollectedAt = parsed.collectedAt ?? existing.collectedAt
            const nextProductSku = parsed.productSku ?? existing.productSku

            if (nextProductSku !== existing.productSku) {
                const product = await tx.product.findUnique({
                    where: { sku: nextProductSku },
                    select: { sku: true },
                })
                if (!product) {
                    throw new NotFoundError(
                        `Product SKU ${nextProductSku} not found`,
                    )
                }
            }

            const sourcesToValidate = parsed.sources
                ? parsed.sources
                : existing.sources.map((s) => ({
                      batchNo: s.batchNo,
                      kg: Number(s.kg),
                  }))

            const newTotalKg = await validateCracklingSourcesTx(tx, {
                collectedAt: nextCollectedAt,
                sources: sourcesToValidate,
                excludeCkLotNo: parsed.ckLotNo,
            })

            const oldTotalKg = round3(
                existing.sources.reduce((sum, s) => sum + Number(s.kg), 0),
            )
            const deliveredKg = round3(
                Math.max(0, oldTotalKg - Number(existing.remainingKg)),
            )

            if (newTotalKg < deliveredKg - 0.001) {
                throw new DomainError(
                    409,
                    'INSUFFICIENT_STOCK',
                    `Cannot reduce crackling lot total (${newTotalKg} kg) below already delivered weight (${deliveredKg} kg)`,
                    { newTotalKg, deliveredKg },
                )
            }

            const [deliveryItems, qaInspections] = await Promise.all([
                tx.deliveryItem.findMany({
                    where: { ckLotNo: parsed.ckLotNo },
                    include: {
                        delivery: {
                            select: { deliveryDate: true, dispatchedAt: true },
                        },
                    },
                }),
                tx.qaInspection.findMany({
                    where: { lotNo: parsed.ckLotNo },
                    select: { inspectedAt: true },
                }),
            ])

            const downstreamChecks = []
            for (const di of deliveryItems) {
                const delObj = (
                    di as {
                        delivery?: {
                            dispatchedAt?: Date | null
                            deliveryDate?: Date
                        } | null
                    }
                ).delivery
                const effDate = delObj?.dispatchedAt ?? delObj?.deliveryDate
                if (effDate) {
                    downstreamChecks.push({
                        label: `delivery.dispatchedAt >= collectedAt (${parsed.ckLotNo})`,
                        before: nextCollectedAt,
                        after: effDate,
                    })
                }
            }
            for (const qa of qaInspections) {
                downstreamChecks.push({
                    label: `qaInspection.inspectedAt >= collectedAt (${parsed.ckLotNo})`,
                    before: nextCollectedAt,
                    after: qa.inspectedAt,
                })
            }
            if (downstreamChecks.length > 0) {
                assertTimestampChain(downstreamChecks)
            }

            if (parsed.sources) {
                await tx.cracklingSource.deleteMany({
                    where: { ckLotNo: parsed.ckLotNo },
                })
                await tx.cracklingSource.createMany({
                    data: parsed.sources.map((src) => ({
                        ckLotNo: parsed.ckLotNo,
                        batchNo: src.batchNo,
                        kg: round3(src.kg),
                    })),
                })
            }

            const nextRemainingKg = parsed.sources
                ? round3(newTotalKg - deliveredKg)
                : round3(Number(existing.remainingKg))

            await tx.cracklingLot.update({
                where: { ckLotNo: parsed.ckLotNo },
                data: {
                    collectedAt: nextCollectedAt,
                    productSku: nextProductSku,
                    remainingKg: nextRemainingKg,
                },
            })

            const saved = await tx.cracklingLot.findUnique({
                where: { ckLotNo: parsed.ckLotNo },
                include: CRACKLING_LOT_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'CracklingLot',
                entityId: parsed.ckLotNo,
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return saved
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
        const queryCkLotNo = url.searchParams.get('ckLotNo')?.trim()
        const raw = await parseOptionalJsonBody(req)
        const parsed = DeleteCracklingLotSchema.parse(raw)
        const ckLotNo = queryCkLotNo || parsed.ckLotNo

        if (!ckLotNo) {
            throw new BadRequestError('ckLotNo is required', 'INVALID_ID')
        }

        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.cracklingLot.findUnique({
                where: { ckLotNo },
                include: CRACKLING_LOT_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Crackling lot ${ckLotNo} not found`)
            }

            await assertCracklingLotDeletableTx(tx, ckLotNo)

            await tx.cracklingLot.delete({ where: { ckLotNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'CracklingLot',
                entityId: ckLotNo,
                before: existing,
                reason: parsed.reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, ckLotNo })
    } catch (err) {
        return handleApiError(err)
    }
}
