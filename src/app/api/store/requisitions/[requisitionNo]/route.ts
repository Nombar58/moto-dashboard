import { AuditAction } from '@prisma/client'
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
import { DomainError } from '@/lib/domain/fifo'
import {
    CLOSED_PARTIAL_NOTE_TAG,
    computeRequisitionFulfillment,
    REQUISITION_INCLUDE,
} from '@/lib/domain/store-rm'
import {
    CloseRequisitionSchema,
    StoreAuditReasonBodySchema,
} from '@/lib/validators/store'

interface RouteContext {
    params: Promise<{ requisitionNo: string }>
}

export async function PATCH(req: Request, context: RouteContext) {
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

        const raw = await parseJsonBody(req)
        const parsed = CloseRequisitionSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.requisition.findUnique({
                where: { requisitionNo },
                include: REQUISITION_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(
                    `Requisition ${requisitionNo} not found`,
                )
            }

            const issuedKg = existing.issues.reduce(
                (sum, i) => sum + Number(i.kg),
                0,
            )
            const returnedKg = existing.returns.reduce(
                (sum, r) => sum + Number(r.kg),
                0,
            )
            const fulfillment = computeRequisitionFulfillment({
                requestedKg: Number(existing.kg),
                issuedKg,
                returnedKg,
                note: existing.note,
                batchStartedAt: existing.batch?.startedAt,
                batchEndedAt: existing.batch?.endedAt,
            })

            if (fulfillment.netIssuedKg <= 0) {
                throw new BadRequestError(
                    'Cannot close a requisition before issuing raw material (> 0 kg)',
                    'NO_ISSUES_RECORDED',
                    { requisitionNo },
                )
            }

            if (fulfillment.isClosed) {
                throw new DomainError(
                    409,
                    'REQUISITION_ALREADY_CLOSED',
                    `Requisition ${requisitionNo} is already fulfilled or closed`,
                    { requisitionNo },
                )
            }

            const existingNote = existing.note?.trim() ?? ''
            const nextNote = existingNote
                ? `${existingNote}\n${CLOSED_PARTIAL_NOTE_TAG} ${parsed.reason}`
                : `${CLOSED_PARTIAL_NOTE_TAG} ${parsed.reason}`

            const saved = await tx.requisition.update({
                where: { requisitionNo },
                data: { note: nextNote },
                include: REQUISITION_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Requisition',
                entityId: requisitionNo,
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            const nextFulfillment = computeRequisitionFulfillment({
                requestedKg: Number(saved.kg),
                issuedKg: saved.issues.reduce(
                    (sum, i) => sum + Number(i.kg),
                    0,
                ),
                returnedKg: saved.returns.reduce(
                    (sum, r) => sum + Number(r.kg),
                    0,
                ),
                note: saved.note,
                batchStartedAt: saved.batch?.startedAt,
                batchEndedAt: saved.batch?.endedAt,
            })

            return {
                ...saved,
                ...nextFulfillment,
            }
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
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
