import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { nextDocumentNo } from '@/lib/domain/sequence'
import {
    assertDeliveryHeaderRefsTx,
    DELIVERY_INCLUDE,
    PACKAGING_INCLUDE,
    validateAndAllocateDeliveryItemsTx,
} from '@/lib/domain/store-fg'
import {
    CreateDeliverySchema,
    ListDeliveriesQuerySchema,
} from '@/lib/validators/store'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const url = new URL(req.url)
        const includeLookups =
            url.searchParams.get('lookups') === '1' ||
            url.searchParams.get('lookups') === 'true'
        const query = ListDeliveriesQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            customerCode: url.searchParams.get('customerCode') || undefined,
            soNumber: url.searchParams.get('soNumber') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.DeliveryWhereInput = {}
        if (query.customerCode) {
            where.customerCode = query.customerCode
        }
        if (query.soNumber) {
            where.soNumber = query.soNumber
        }
        if (query.search) {
            where.OR = [
                { deliveryNo: { contains: query.search } },
                { soNumber: { contains: query.search } },
                { customerCode: { contains: query.search } },
                { vehicleNo: { contains: query.search } },
                { customer: { name: { contains: query.search } } },
                {
                    items: {
                        some: {
                            OR: [
                                { packageNo: { contains: query.search } },
                                { ckLotNo: { contains: query.search } },
                            ],
                        },
                    },
                },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [deliveries, total] = await Promise.all([
            prisma.delivery.findMany({
                where,
                include: DELIVERY_INCLUDE,
                orderBy: [{ deliveryDate: 'desc' }, { deliveryNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.delivery.count({ where }),
        ])

        if (!includeLookups) {
            return apiOk(deliveries, {
                page: query.page,
                pageSize: query.pageSize,
                total,
            })
        }

        const [customers, salesOrders, availablePackages, cracklingLots] =
            await Promise.all([
                prisma.customer.findMany({
                    where: { status: 'ACTIVE' },
                    orderBy: { code: 'asc' },
                }),
                prisma.salesOrder.findMany({
                    orderBy: [{ orderDate: 'desc' }, { soNumber: 'desc' }],
                    include: {
                        customer: { select: { code: true, name: true } },
                        lines: {
                            orderBy: { id: 'asc' },
                            include: {
                                product: { select: { sku: true, name: true } },
                            },
                        },
                    },
                }),
                prisma.packaging.findMany({
                    where: { deliveryItem: null },
                    include: PACKAGING_INCLUDE,
                    orderBy: [{ packagedAt: 'asc' }, { packageNo: 'asc' }],
                }),
                prisma.cracklingLot.findMany({
                    orderBy: [{ collectedAt: 'asc' }, { ckLotNo: 'asc' }],
                    include: {
                        product: { select: { sku: true, name: true } },
                    },
                }),
            ])

        return apiOk(
            {
                deliveries,
                customers,
                salesOrders,
                availablePackages,
                cracklingLots,
            },
            {
                page: query.page,
                pageSize: query.pageSize,
                total,
            },
        )
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateDeliverySchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            await assertDeliveryHeaderRefsTx(tx, {
                customerCode: parsed.customerCode,
                soNumber: parsed.soNumber ?? null,
            })

            const effectiveDispatchAt =
                parsed.dispatchedAt ?? parsed.deliveryDate

            const normalizedItems = await validateAndAllocateDeliveryItemsTx(
                tx,
                {
                    items: parsed.items,
                    effectiveDispatchAt,
                },
            )

            const deliveryNo = await nextDocumentNo(
                tx,
                'DN',
                parsed.deliveryDate,
                2,
            )

            const saved = await tx.delivery.create({
                data: {
                    deliveryNo,
                    soNumber: parsed.soNumber ?? null,
                    customerCode: parsed.customerCode,
                    deliveryDate: parsed.deliveryDate,
                    dispatchedAt: parsed.dispatchedAt ?? null,
                    vehicleNo: parsed.vehicleNo ?? null,
                    items: {
                        create: normalizedItems.map((item) => ({
                            packageNo: item.packageNo,
                            ckLotNo: item.ckLotNo,
                            kg: item.kg,
                        })),
                    },
                },
                include: DELIVERY_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Delivery',
                entityId: deliveryNo,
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
