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
import { CUSTOMER_INCLUDE } from '@/lib/domain/purchase'
import {
    AuditReasonBodySchema,
    UpdateCustomerSchema,
} from '@/lib/validators/purchase'

interface RouteContext {
    params: Promise<{ code: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'read')

        const { code } = await context.params
        const customer = await prisma.customer.findUnique({
            where: { code },
            include: CUSTOMER_INCLUDE,
        })

        if (!customer) {
            throw new NotFoundError(`Customer ${code} not found`)
        }

        return apiOk(customer)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'write')

        const { code } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdateCustomerSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.customer.findUnique({
                where: { code },
                include: CUSTOMER_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Customer ${code} not found`)
            }

            const saved = await tx.customer.update({
                where: { code },
                data: {
                    ...(parsed.name !== undefined ? { name: parsed.name } : {}),
                    ...(parsed.taxId !== undefined
                        ? { taxId: parsed.taxId }
                        : {}),
                    ...(parsed.contactName !== undefined
                        ? { contactName: parsed.contactName }
                        : {}),
                    ...(parsed.phone !== undefined
                        ? { phone: parsed.phone }
                        : {}),
                    ...(parsed.email !== undefined
                        ? { email: parsed.email }
                        : {}),
                    ...(parsed.address !== undefined
                        ? { address: parsed.address }
                        : {}),
                    ...(parsed.status !== undefined
                        ? { status: parsed.status }
                        : {}),
                },
                include: CUSTOMER_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Customer',
                entityId: code,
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

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'write')

        const { code } = await context.params
        const raw = await parseOptionalJsonBody(req)
        const { reason } = AuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.customer.findUnique({
                where: { code },
                include: CUSTOMER_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Customer ${code} not found`)
            }

            const [salesOrdersCount, deliveriesCount, coaCertificatesCount] =
                await Promise.all([
                    tx.salesOrder.count({ where: { customerCode: code } }),
                    tx.delivery.count({ where: { customerCode: code } }),
                    tx.coaCertificate.count({ where: { customerCode: code } }),
                ])

            const dependencies: Record<string, number> = {}
            if (salesOrdersCount > 0) {
                dependencies.salesOrders = salesOrdersCount
            }
            if (deliveriesCount > 0) {
                dependencies.deliveries = deliveriesCount
            }
            if (coaCertificatesCount > 0) {
                dependencies.coaCertificates = coaCertificatesCount
            }

            if (Object.keys(dependencies).length > 0) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot delete Customer ${code} because SalesOrders, Deliveries, or COA Certificates reference it`,
                    { entityType: 'CUSTOMER', id: code, dependencies },
                )
            }

            await tx.customer.delete({ where: { code } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Customer',
                entityId: code,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, code })
    } catch (err) {
        return handleApiError(err)
    }
}
