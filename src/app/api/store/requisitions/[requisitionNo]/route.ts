import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseOptionalJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { DomainError } from '@/lib/domain/fifo'
import { REQUISITION_INCLUDE } from '@/lib/domain/store-rm'
import { StoreAuditReasonBodySchema } from '@/lib/validators/store'

interface RouteContext {
    params: Promise<{ requisitionNo: string }>
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const { requisitionNo } = await context.params
        if (!requisitionNo || !requisitionNo.trim()) {
            throw new BadRequestError(
                'Requisition number is required',
                'INVALID_ID',
            )
        }

        const raw = await parseOptionalJsonBody(req)
        const { reason } = StoreAuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.requisition.findUnique({
                where: { requisitionNo },
                include: REQUISITION_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Requisition ${requisitionNo} not found`)
            }

            const dependencies: Record<string, number> = {}
            if (existing.batch) {
                dependencies.batch = 1
            }
            if (existing.issues.length > 0) {
                dependencies.requisitionIssues = existing.issues.length
            }
            if (existing.returns.length > 0) {
                dependencies.requisitionReturns = existing.returns.length
            }

            if (Object.keys(dependencies).length > 0) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot delete requisition ${requisitionNo} because linked records exist (${Object.keys(dependencies).join(', ')})`,
                    { requisitionNo, dependencies },
                )
            }

            await tx.requisition.delete({ where: { requisitionNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Requisition',
                entityId: requisitionNo,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, requisitionNo })
    } catch (err) {
        return handleApiError(err)
    }
}
