import { AuditAction, Prisma, QaStage } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    computeWeightedCoaMetrics,
    resolveCoaMetricsTx,
    round2,
} from '@/lib/domain/coa'
import { assertTimestampChain, DomainError } from '@/lib/domain/fifo'
import { COA_INCLUDE, resolveQaSpecTx } from '@/lib/domain/qa'
import { nextDocumentNo } from '@/lib/domain/sequence'
import { CreateCoaSchema, ListCoaQuerySchema } from '@/lib/validators/qa'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'read')

        const url = new URL(req.url)
        const query = ListCoaQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            status: url.searchParams.get('status') || undefined,
            search: url.searchParams.get('search') || undefined,
        })
        const includeOptions =
            url.searchParams.get('includeOptions') === '1' ||
            url.searchParams.get('includeOptions') === 'true'

        const where: Prisma.CoaCertificateWhereInput = {}
        if (query.status) {
            where.status = query.status
        }
        if (query.search) {
            where.OR = [
                { coaNo: { contains: query.search } },
                { deliveryNo: { contains: query.search } },
                { clLotNo: { contains: query.search } },
                { ckLotNo: { contains: query.search } },
                {
                    delivery: {
                        items: {
                            some: {
                                packaging: {
                                    clLotNo: { contains: query.search },
                                },
                            },
                        },
                    },
                },
                {
                    delivery: {
                        items: {
                            some: {
                                ckLotNo: { contains: query.search },
                            },
                        },
                    },
                },
                { customerCode: { contains: query.search } },
                { customer: { name: { contains: query.search } } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [certificates, total] = await Promise.all([
            prisma.coaCertificate.findMany({
                where,
                include: COA_INCLUDE,
                orderBy: [{ issuedAt: 'desc' }, { coaNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.coaCertificate.count({ where }),
        ])

        const meta = {
            page: query.page,
            pageSize: query.pageSize,
            total,
        }

        if (!includeOptions) {
            return apiOk(certificates, meta)
        }

        const [
            deliveries,
            consolidations,
            packages,
            cracklingLots,
            customers,
            products,
            specs,
        ] = await Promise.all([
            prisma.delivery.findMany({
                orderBy: [{ deliveryDate: 'desc' }, { deliveryNo: 'desc' }],
                take: 100,
                include: {
                    customer: { select: { code: true, name: true } },
                    salesOrder: {
                        select: {
                            soNumber: true,
                            customerPoRef: true,
                            lines: {
                                select: { productSku: true },
                            },
                        },
                    },
                    items: {
                        include: {
                            packaging: {
                                select: {
                                    packageNo: true,
                                    clLotNo: true,
                                    netKg: true,
                                },
                            },
                            cracklingLot: {
                                select: {
                                    ckLotNo: true,
                                    productSku: true,
                                },
                            },
                        },
                    },
                },
            }),
            prisma.consolidation.findMany({
                orderBy: [{ consolidatedAt: 'desc' }, { clLotNo: 'desc' }],
                take: 100,
            }),
            prisma.packaging.findMany({
                orderBy: [{ packagedAt: 'desc' }, { packageNo: 'desc' }],
                take: 100,
                include: {
                    deliveryItem: {
                        select: { deliveryNo: true },
                    },
                },
            }),
            prisma.cracklingLot.findMany({
                orderBy: [{ collectedAt: 'desc' }, { ckLotNo: 'desc' }],
                take: 100,
                include: {
                    product: { select: { sku: true, name: true } },
                },
            }),
            prisma.customer.findMany({
                where: { status: 'ACTIVE' },
                orderBy: { code: 'asc' },
            }),
            prisma.product.findMany({
                where: { status: 'ACTIVE' },
                orderBy: { sku: 'asc' },
            }),
            prisma.qaSpec.findMany({
                where: { active: true },
                orderBy: [{ specCode: 'asc' }, { specVersion: 'desc' }],
            }),
        ])

        return apiOk(
            {
                certificates,
                options: {
                    deliveries,
                    consolidations,
                    packages,
                    cracklingLots,
                    customers,
                    products,
                    specs,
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
        requirePermission(session, 'qa', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateCoaSchema.parse(raw)
        const ip = getClientIp(req)
        const now = new Date()
        const issuedAt = parsed.issuedAt ?? now

        assertTimestampChain([
            {
                label: 'issuedAt <= now',
                before: issuedAt,
                after: now,
            },
        ])

        const created = await prisma.$transaction(async (tx) => {
            let resolvedDeliveryNo = parsed.deliveryNo ?? null
            let resolvedClLotNo = parsed.clLotNo ?? null
            let resolvedCkLotNo = parsed.ckLotNo ?? null
            let resolvedCustomerCode = parsed.customerCode ?? null
            let resolvedProductSku = parsed.productSku ?? null
            const deliveryClWeights = new Map<string, number>()

            if (parsed.packageNo) {
                const pkg = await tx.packaging.findUnique({
                    where: { packageNo: parsed.packageNo },
                    include: {
                        deliveryItem: {
                            include: { delivery: true },
                        },
                    },
                })
                if (!pkg) {
                    throw new NotFoundError(
                        `Package ${parsed.packageNo} not found`,
                        { packageNo: parsed.packageNo },
                    )
                }
                if (resolvedClLotNo && resolvedClLotNo !== pkg.clLotNo) {
                    throw new BadRequestError(
                        `Package ${parsed.packageNo} belongs to ${pkg.clLotNo}, not ${resolvedClLotNo}`,
                        'INVALID_INPUT',
                    )
                }
                resolvedClLotNo = pkg.clLotNo
                if (!resolvedDeliveryNo && pkg.deliveryItem?.deliveryNo) {
                    resolvedDeliveryNo = pkg.deliveryItem.deliveryNo
                }
                if (
                    !resolvedCustomerCode &&
                    pkg.deliveryItem?.delivery?.customerCode
                ) {
                    resolvedCustomerCode =
                        pkg.deliveryItem.delivery.customerCode
                }
            }

            if (resolvedDeliveryNo) {
                const delivery = await tx.delivery.findUnique({
                    where: { deliveryNo: resolvedDeliveryNo },
                    include: {
                        customer: true,
                        salesOrder: {
                            include: {
                                lines: { orderBy: { id: 'asc' } },
                            },
                        },
                        items: {
                            orderBy: { id: 'asc' },
                            include: {
                                packaging: true,
                                cracklingLot: true,
                            },
                        },
                    },
                })
                if (!delivery) {
                    throw new NotFoundError(
                        `Delivery ${resolvedDeliveryNo} not found`,
                        { deliveryNo: resolvedDeliveryNo },
                    )
                }

                if (!resolvedCustomerCode) {
                    resolvedCustomerCode = delivery.customerCode
                }
                if (!resolvedProductSku) {
                    resolvedProductSku =
                        delivery.salesOrder?.lines?.[0]?.productSku ?? null
                }

                if (!resolvedClLotNo && !resolvedCkLotNo) {
                    for (const it of delivery.items) {
                        const itemCl = it.packaging?.clLotNo
                        if (itemCl) {
                            const prev = deliveryClWeights.get(itemCl) ?? 0
                            deliveryClWeights.set(
                                itemCl,
                                prev + Number(it.kg ?? 0),
                            )
                        }
                    }

                    const firstPkgItem = delivery.items.find(
                        (it) => it.packaging?.clLotNo,
                    )
                    const firstCkItem = delivery.items.find((it) => it.ckLotNo)
                    if (firstPkgItem?.packaging?.clLotNo) {
                        resolvedClLotNo = firstPkgItem.packaging.clLotNo
                    } else if (firstCkItem?.ckLotNo) {
                        resolvedCkLotNo = firstCkItem.ckLotNo
                        if (
                            !resolvedProductSku &&
                            firstCkItem.cracklingLot?.productSku
                        ) {
                            resolvedProductSku =
                                firstCkItem.cracklingLot.productSku
                        }
                    }
                }
            }

            if (resolvedClLotNo && resolvedCkLotNo) {
                throw new BadRequestError(
                    'Specify either clLotNo or ckLotNo, not both',
                    'INVALID_INPUT',
                )
            }
            if (!resolvedClLotNo && !resolvedCkLotNo) {
                throw new BadRequestError(
                    'Could not resolve a consolidation lot (clLotNo) or crackling lot (ckLotNo) for COA',
                    'INVALID_INPUT',
                )
            }

            if (resolvedCkLotNo && !resolvedProductSku) {
                const ck = await tx.cracklingLot.findUnique({
                    where: { ckLotNo: resolvedCkLotNo },
                })
                if (!ck) {
                    throw new NotFoundError(
                        `Crackling lot ${resolvedCkLotNo} not found`,
                        { ckLotNo: resolvedCkLotNo },
                    )
                }
                resolvedProductSku = ck.productSku
            }

            if (!resolvedCustomerCode) {
                throw new BadRequestError(
                    'customerCode is required when no delivery is linked',
                    'CUSTOMER_REQUIRED',
                )
            }

            const customer = await tx.customer.findUnique({
                where: { code: resolvedCustomerCode },
            })
            if (!customer) {
                throw new NotFoundError(
                    `Customer ${resolvedCustomerCode} not found`,
                    { customerCode: resolvedCustomerCode },
                )
            }

            if (!resolvedProductSku) {
                const defaultProduct = await tx.product.findFirst({
                    where: { status: 'ACTIVE' },
                    orderBy: { sku: 'asc' },
                })
                if (!defaultProduct) {
                    throw new BadRequestError(
                        'productSku is required',
                        'PRODUCT_REQUIRED',
                    )
                }
                resolvedProductSku = defaultProduct.sku
            } else {
                const product = await tx.product.findUnique({
                    where: { sku: resolvedProductSku },
                })
                if (!product) {
                    throw new NotFoundError(
                        `Product ${resolvedProductSku} not found`,
                        { productSku: resolvedProductSku },
                    )
                }
            }

            const hasManualOil =
                parsed.ffaPct != null && parsed.mcPct != null && !resolvedCkLotNo
            const hasManualCrackling =
                parsed.moisturePct != null && Boolean(resolvedCkLotNo)

            let resolvedMethod:
                | 'POST_CONSOLIDATION'
                | 'WEIGHTED_BATCH_AVG'
                | 'CRACKLING'
                | 'MANUAL_OVERRIDE'
            let autoMetrics: {
                ffaPct: number | null
                mcPct: number | null
                moisturePct: number | null
                specCode: string
                specVersion: number
            } | null = null

            try {
                if (
                    !parsed.clLotNo &&
                    !parsed.packageNo &&
                    deliveryClWeights.size > 1
                ) {
                    const clEntries = Array.from(deliveryClWeights.entries())
                    const perLotMetrics: Array<{
                        kg: number
                        metrics: Awaited<ReturnType<typeof resolveCoaMetricsTx>>
                    }> = []
                    for (const [clLotNo, kg] of clEntries) {
                        const metrics = await resolveCoaMetricsTx(tx, {
                            clLotNo,
                        })
                        perLotMetrics.push({ kg, metrics })
                    }
                    const weighted = computeWeightedCoaMetrics(
                        perLotMetrics.map(({ kg, metrics }) => ({
                            kg,
                            ffaPct: metrics.ffaPct,
                            mcPct: metrics.mcPct,
                        })),
                    )
                    const primarySpec = perLotMetrics[0].metrics
                    autoMetrics = {
                        ffaPct: weighted.ffaPct,
                        mcPct: weighted.mcPct,
                        moisturePct: null,
                        specCode: primarySpec.specCode,
                        specVersion: primarySpec.specVersion,
                    }
                    resolvedMethod = 'WEIGHTED_BATCH_AVG'
                } else {
                    const resolved = await resolveCoaMetricsTx(tx, {
                        clLotNo: resolvedClLotNo ?? undefined,
                        ckLotNo: resolvedCkLotNo ?? undefined,
                    })
                    autoMetrics = resolved
                    resolvedMethod = resolved.method
                }
            } catch (err) {
                if (
                    err instanceof DomainError &&
                    err.code === 'QA_INSPECTION_NOT_FOUND' &&
                    (hasManualOil || hasManualCrackling)
                ) {
                    const fallbackSpec = await resolveQaSpecTx(tx, {
                        stage: resolvedCkLotNo
                            ? QaStage.CRACKLING
                            : QaStage.POST_CONSOLIDATION,
                        specCode: parsed.specCode,
                        specVersion: parsed.specVersion,
                    })
                    autoMetrics = {
                        ffaPct: null,
                        mcPct: null,
                        moisturePct: null,
                        specCode: fallbackSpec.specCode,
                        specVersion: fallbackSpec.specVersion,
                    }
                    resolvedMethod = 'MANUAL_OVERRIDE'
                } else {
                    throw err
                }
            }

            const finalSpec =
                parsed.specCode || parsed.specVersion
                    ? await resolveQaSpecTx(tx, {
                          stage: resolvedCkLotNo
                              ? QaStage.CRACKLING
                              : QaStage.POST_CONSOLIDATION,
                          specCode: parsed.specCode ?? autoMetrics.specCode,
                          specVersion:
                              parsed.specVersion ?? autoMetrics.specVersion,
                      })
                    : {
                          specCode: autoMetrics.specCode,
                          specVersion: autoMetrics.specVersion,
                      }

            const finalFfaPct = resolvedCkLotNo
                ? null
                : parsed.ffaPct !== undefined
                  ? parsed.ffaPct !== null
                      ? round2(parsed.ffaPct)
                      : null
                  : autoMetrics.ffaPct
            const finalMcPct = resolvedCkLotNo
                ? null
                : parsed.mcPct !== undefined
                  ? parsed.mcPct !== null
                      ? round2(parsed.mcPct)
                      : null
                  : autoMetrics.mcPct
            const finalMoisturePct = resolvedCkLotNo
                ? parsed.moisturePct !== undefined
                    ? parsed.moisturePct !== null
                        ? round2(parsed.moisturePct)
                        : null
                    : autoMetrics.moisturePct
                : null

            const hasOverride =
                (parsed.ffaPct !== undefined &&
                    parsed.ffaPct !== autoMetrics.ffaPct) ||
                (parsed.mcPct !== undefined &&
                    parsed.mcPct !== autoMetrics.mcPct) ||
                (parsed.moisturePct !== undefined &&
                    parsed.moisturePct !== autoMetrics.moisturePct)

            const coaNo = await nextDocumentNo(tx, 'COA', issuedAt)

            const saved = await tx.coaCertificate.create({
                data: {
                    coaNo,
                    issuedAt,
                    deliveryNo: resolvedDeliveryNo,
                    clLotNo: resolvedClLotNo,
                    ckLotNo: resolvedCkLotNo,
                    customerCode: resolvedCustomerCode,
                    productSku: resolvedProductSku,
                    ffaPct: finalFfaPct,
                    mcPct: finalMcPct,
                    moisturePct: finalMoisturePct,
                    specCode: finalSpec.specCode,
                    specVersion: finalSpec.specVersion,
                    status: parsed.status,
                    issuedBy: session.userId,
                },
                include: COA_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'CoaCertificate',
                entityId: coaNo,
                before: hasOverride ? autoMetrics : undefined,
                after: {
                    ...saved,
                    resolutionMethod: hasOverride
                        ? 'MANUAL_OVERRIDE'
                        : resolvedMethod,
                },
                reason:
                    parsed.reason ??
                    (hasOverride
                        ? `Issue COA ${coaNo} with manual lab override`
                        : `Issue COA ${coaNo} (${resolvedMethod})`),
                ipAddress: ip,
            })

            return {
                ...saved,
                resolutionMethod: hasOverride
                    ? 'MANUAL_OVERRIDE'
                    : resolvedMethod,
            }
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
