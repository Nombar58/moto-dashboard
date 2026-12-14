import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    assertSalesOrderRefsTx,
    enrichSalesOrder,
    SALES_ORDER_INCLUDE,
} from '@/lib/domain/purchase'
import { nextDocumentNo } from '@/lib/domain/sequence'
import {
    CreateSalesOrderSchema,
    ListSalesOrdersQuerySchema,
} from '@/lib/validators/purchase'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'read')

        const url = new URL(req.url)
        const query = ListSalesOrdersQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            status: url.searchParams.get('status') || undefined,
            customerCode: url.searchParams.get('customerCode') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.SalesOrderWhereInput = {}
        if (query.status) {
            where.status = query.status
        }
        if (query.customerCode) {
            where.customerCode = query.customerCode
        }
        if (query.search) {
            where.OR = [
                { soNumber: { contains: query.search } },
                { customerPoRef: { contains: query.search } },
                { customerCode: { contains: query.search } },
                { customer: { name: { contains: query.search } } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [orders, total] = await Promise.all([
            prisma.salesOrder.findMany({
                where,
                include: SALES_ORDER_INCLUDE,
                orderBy: [{ orderDate: 'desc' }, { soNumber: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.salesOrder.count({ where }),
        ])

        return apiOk(orders.map(enrichSalesOrder), {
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
        requirePermission(session, 'purchase', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateSalesOrderSchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            await assertSalesOrderRefsTx(tx, {
                customerCode: parsed.customerCode,
                productSkus: parsed.lines.map((line) => line.productSku),
            })

            const soNumber = await nextDocumentNo(tx, 'SO', parsed.orderDate)

            const saved = await tx.salesOrder.create({
                data: {
                    soNumber,
                    customerCode: parsed.customerCode,
                    orderDate: parsed.orderDate,
                    targetDeliveryDate: parsed.targetDeliveryDate ?? null,
                    customerPoRef: parsed.customerPoRef ?? null,
                    status: parsed.status,
                    lines: {
                        create: parsed.lines.map((line) => ({
                            productSku: line.productSku,
                            kg: line.kg,
                            unitPrice: line.unitPrice,
                        })),
                    },
                },
                include: SALES_ORDER_INCLUDE,
            })

            const enriched = enrichSalesOrder(saved)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'SalesOrder',
                entityId: soNumber,
                after: enriched,
                ipAddress: ip,
            })

            return enriched
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
