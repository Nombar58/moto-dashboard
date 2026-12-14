import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import {
    computeSalesOrderFulfillment,
    SALES_ORDER_INCLUDE,
} from '@/lib/domain/purchase'

interface RouteContext {
    params: Promise<{ soNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'read')

        const { soNo } = await context.params
        const order = await prisma.salesOrder.findUnique({
            where: { soNumber: soNo },
            include: SALES_ORDER_INCLUDE,
        })

        if (!order) {
            throw new NotFoundError(`Sales Order ${soNo} not found`)
        }

        const metrics = computeSalesOrderFulfillment(order)

        return apiOk({
            soNumber: order.soNumber,
            customerCode: order.customerCode,
            customerName: order.customer?.name ?? order.customerCode,
            orderDate: order.orderDate,
            targetDeliveryDate: order.targetDeliveryDate,
            customerPoRef: order.customerPoRef,
            status: order.status,
            orderedKg: metrics.orderedKg,
            deliveredKg: metrics.deliveredKg,
            varianceKg: metrics.varianceKg,
            fulfillmentPct: metrics.fulfillmentPct,
            totalAmount: metrics.totalAmount,
            packagedOilKg: metrics.packagedOilKg,
            cracklingKg: metrics.cracklingKg,
            lines: order.lines.map((line) => ({
                id: line.id,
                productSku: line.productSku,
                productName: line.product?.name ?? line.productSku,
                kg: Number(line.kg),
                unitPrice: Number(line.unitPrice),
                lineAmount:
                    Math.round(Number(line.kg) * Number(line.unitPrice) * 100) /
                    100,
            })),
            deliveries: metrics.deliverySummaries,
        })
    } catch (err) {
        return handleApiError(err)
    }
}
