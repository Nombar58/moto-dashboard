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
    formatSupplierRecord,
    normalizeSupplierAliases,
    SUPPLIER_INCLUDE,
} from '@/lib/domain/purchase'
import {
    AuditReasonBodySchema,
    UpdateSupplierSchema,
} from '@/lib/validators/purchase'

interface RouteContext {
    params: Promise<{ code: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'read')

        const { code } = await context.params
        const supplier = await prisma.supplier.findUnique({
            where: { code },
            include: SUPPLIER_INCLUDE,
        })

        if (!supplier) {
            throw new NotFoundError(`Supplier ${code} not found`)
        }

        return apiOk(formatSupplierRecord(supplier))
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
        const parsed = UpdateSupplierSchema.parse(raw)
        const ip = getClientIp(req)
        const normalizedAliases = normalizeSupplierAliases(parsed.aliases)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.supplier.findUnique({
                where: { code },
                include: SUPPLIER_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Supplier ${code} not found`)
            }

            const saved = await tx.supplier.update({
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
                    ...(parsed.province !== undefined
                        ? { province: parsed.province }
                        : {}),
                    ...(parsed.buyerName !== undefined
                        ? { buyerName: parsed.buyerName }
                        : {}),
                    ...(parsed.status !== undefined
                        ? { status: parsed.status }
                        : {}),
                    ...(normalizedAliases !== undefined
                        ? { aliases: normalizedAliases }
                        : {}),
                },
                include: SUPPLIER_INCLUDE,
            })

            const formatted = formatSupplierRecord(saved)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Supplier',
                entityId: code,
                before: existing,
                after: formatted,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return formatted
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
            const existing = await tx.supplier.findUnique({
                where: { code },
                include: SUPPLIER_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Supplier ${code} not found`)
            }

            const [receivingSuppliersCount, procurementCount] =
                await Promise.all([
                    tx.receivingSupplier.count({
                        where: { supplierCode: code },
                    }),
                    tx.rmProcurementPlan.count({
                        where: { supplierCode: code },
                    }),
                ])

            const dependencies: Record<string, number> = {}
            if (receivingSuppliersCount > 0) {
                dependencies.receivingSuppliers = receivingSuppliersCount
            }
            if (procurementCount > 0) {
                dependencies.rmProcurementPlans = procurementCount
            }

            if (Object.keys(dependencies).length > 0) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot delete Supplier ${code} because ReceivingSuppliers or RmProcurementPlans reference it`,
                    { entityType: 'SUPPLIER', id: code, dependencies },
                )
            }

            await tx.supplier.delete({ where: { code } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Supplier',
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
