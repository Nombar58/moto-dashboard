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
import { round2 } from '@/lib/domain/coa'
import { COA_INCLUDE } from '@/lib/domain/qa'
import { QaAuditReasonBodySchema, UpdateCoaSchema } from '@/lib/validators/qa'

interface RouteContext {
    params: Promise<{ coaNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'read')

        const { coaNo } = await context.params
        const coa = await prisma.coaCertificate.findUnique({
            where: { coaNo },
            include: COA_INCLUDE,
        })

        if (!coa) {
            throw new NotFoundError(`COA ${coaNo} not found`)
        }

        return apiOk(coa)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'write')

        const { coaNo } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdateCoaSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.coaCertificate.findUnique({
                where: { coaNo },
                include: COA_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`COA ${coaNo} not found`)
            }

            if (parsed.customerCode) {
                const customer = await tx.customer.findUnique({
                    where: { code: parsed.customerCode },
                })
                if (!customer) {
                    throw new NotFoundError(
                        `Customer ${parsed.customerCode} not found`,
                    )
                }
            }

            if (parsed.productSku) {
                const product = await tx.product.findUnique({
                    where: { sku: parsed.productSku },
                })
                if (!product) {
                    throw new NotFoundError(
                        `Product ${parsed.productSku} not found`,
                    )
                }
            }

            const saved = await tx.coaCertificate.update({
                where: { coaNo },
                data: {
                    ...(parsed.customerCode
                        ? { customerCode: parsed.customerCode }
                        : {}),
                    ...(parsed.productSku
                        ? { productSku: parsed.productSku }
                        : {}),
                    ...(parsed.ffaPct !== undefined
                        ? {
                              ffaPct:
                                  parsed.ffaPct !== null
                                      ? round2(parsed.ffaPct)
                                      : null,
                          }
                        : {}),
                    ...(parsed.mcPct !== undefined
                        ? {
                              mcPct:
                                  parsed.mcPct !== null
                                      ? round2(parsed.mcPct)
                                      : null,
                          }
                        : {}),
                    ...(parsed.moisturePct !== undefined
                        ? {
                              moisturePct:
                                  parsed.moisturePct !== null
                                      ? round2(parsed.moisturePct)
                                      : null,
                          }
                        : {}),
                    ...(parsed.status ? { status: parsed.status } : {}),
                },
                include: COA_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'CoaCertificate',
                entityId: coaNo,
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
        requirePermission(session, 'qa', 'write')

        const { coaNo } = await context.params
        const raw = await parseOptionalJsonBody(req)
        const { reason } = QaAuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.coaCertificate.findUnique({
                where: { coaNo },
                include: COA_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`COA ${coaNo} not found`)
            }

            await tx.coaCertificate.delete({ where: { coaNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'CoaCertificate',
                entityId: coaNo,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, coaNo })
    } catch (err) {
        return handleApiError(err)
    }
}
