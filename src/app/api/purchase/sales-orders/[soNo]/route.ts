import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parseOptionalJsonBody,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { DomainError } from '@/lib/domain/fifo'
import {
    assertSalesOrderRefsTx,
    enrichSalesOrder,
    SALES_ORDER_INCLUDE,
} from '@/lib/domain/purchase'
import {
    AuditReasonBodySchema,
    UpdateSalesOrderSchema,
} from '@/lib/validators/purchase'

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

        return apiOk(enrichSalesOrder(order))
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'write')

        const { soNo } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdateSalesOrderSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.salesOrder.findUnique({
                where: { soNumber: soNo },
                include: SALES_ORDER_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Sales Order ${soNo} not found`)
            }

            await assertSalesOrderRefsTx(tx, {
                customerCode: parsed.customerCode,
                productSkus: parsed.lines?.map((line) => line.productSku),
            })

            if (parsed.lines !== undefined) {
                await tx.salesOrderLine.deleteMany({
                    where: { soNumber: soNo },
                })
                await tx.salesOrderLine.createMany({
                    data: parsed.lines.map((line) => ({
                        soNumber: soNo,
                        productSku: line.productSku,
                        kg: line.kg,
                        unitPrice: line.unitPrice,
                    })),
                })
            }

            const saved = await tx.salesOrder.update({
                where: { soNumber: soNo },
                data: {
                    ...(parsed.customerCode !== undefined
                        ? { customerCode: parsed.customerCode }
                        : {}),
                    ...(parsed.orderDate !== undefined
                        ? { orderDate: parsed.orderDate }
                        : {}),
                    ...(parsed.targetDeliveryDate !== undefined
                        ? { targetDeliveryDate: parsed.targetDeliveryDate }
                        : {}),
                    ...(parsed.customerPoRef !== undefined
                        ? { customerPoRef: parsed.customerPoRef }
                        : {}),
                    ...(parsed.status !== undefined
                        ? { status: parsed.status }
                        : {}),
                },
                include: SALES_ORDER_INCLUDE,
            })

            const enriched = enrichSalesOrder(saved)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'SalesOrder',
                entityId: soNo,
                before: existing,
                after: enriched,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return enriched
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'write')

        const { soNo } = await context.params
        const raw = await parseOptionalJsonBody(req)
        const { reason } = AuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.salesOrder.findUnique({
                where: { soNumber: soNo },
                include: SALES_ORDER_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Sales Order ${soNo} not found`)
            }

            const [deliveriesCount, planItemsCount] = await Promise.all([
                tx.delivery.count({ where: { soNumber: soNo } }),
                tx.productionPlanItem.count({ where: { soNumber: soNo } }),
            ])

            const dependencies: Record<string, number> = {}
            if (deliveriesCount > 0) {
                dependencies.deliveries = deliveriesCount
            }
            if (planItemsCount > 0) {
                dependencies.productionPlanItems = planItemsCount
            }

            if (Object.keys(dependencies).length > 0) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot delete Sales Order ${soNo} because Deliveries or ProductionPlanItems reference it`,
                    { entityType: 'SALES_ORDER', id: soNo, dependencies },
                )
            }

            await tx.salesOrder.delete({ where: { soNumber: soNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'SalesOrder',
                entityId: soNo,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, soNumber: soNo })
    } catch (err) {
        return handleApiError(err)
    }
}
