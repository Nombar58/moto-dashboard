import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseOptionalJsonBody,
    parsePositiveIntParam,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { CalibrationAuditReasonSchema } from '@/lib/validators/calibration'

interface RouteContext {
    params: Promise<{ id: string; logId: string }>
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'write')

        const { id: rawId, logId: rawLogId } = await context.params
        const instrumentId = parsePositiveIntParam(rawId, 'instrument ID')
        const logId = parsePositiveIntParam(rawLogId, 'calibration log ID')

        const rawBody = await parseOptionalJsonBody(req)
        const body = CalibrationAuditReasonSchema.parse(rawBody ?? {})
        const ipAddress = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.calibrationLog.findFirst({
                where: { id: logId, instrumentId },
            })
            if (!existing) {
                throw new NotFoundError('Calibration log not found', {
                    instrumentId,
                    logId,
                })
            }

            await tx.calibrationLog.delete({ where: { id: logId } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'CalibrationLog',
                entityId: String(logId),
                before: {
                    id: existing.id,
                    instrumentId: existing.instrumentId,
                    calibratedAt: existing.calibratedAt,
                    nextDueAt: existing.nextDueAt,
                    result: existing.result,
                    certificateNo: existing.certificateNo,
                },
                reason: body.reason || undefined,
                ipAddress,
            })
        })

        return apiOk({ deletedLogId: logId, instrumentId })
    } catch (error) {
        return handleApiError(error)
    }
}
