import { AuditAction } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { generateTempPassword, hashPassword } from '@/lib/auth/password'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseOptionalJsonBody,
    parsePositiveIntParam,
    USER_SAFE_SELECT,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'

const ResetPasswordBodySchema = z
    .object({
        reason: z.string().trim().max(500).optional(),
    })
    .strict()

interface RouteContext {
    params: Promise<{ id: string }>
}

export async function POST(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'admin_users', 'write')

        const { id: rawId } = await context.params
        const targetId = parsePositiveIntParam(rawId, 'user ID')

        const optionalRaw = await parseOptionalJsonBody(req)
        const { reason } = ResetPasswordBodySchema.parse(optionalRaw)

        const target = await prisma.user.findUnique({
            where: { id: targetId },
            select: USER_SAFE_SELECT,
        })

        if (!target || target.status === 'DELETED' || target.deletedAt !== null) {
            throw new NotFoundError('User not found')
        }

        const tempPassword = generateTempPassword(12)
        const passwordHash = await hashPassword(tempPassword)
        const ip = getClientIp(req)
        const now = new Date()

        const updatedUser = await prisma.$transaction(async (tx) => {
            const saved = await tx.user.update({
                where: { id: target.id },
                data: {
                    passwordHash,
                    mustChangePassword: true,
                    tokenVersion: { increment: 1 },
                },
                select: USER_SAFE_SELECT,
            })

            await tx.passwordResetRequest.updateMany({
                where: {
                    userId: target.id,
                    status: 'PENDING',
                },
                data: {
                    status: 'COMPLETED',
                    resolvedBy: session.userId,
                    resolvedAt: now,
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.RESET_PASSWORD,
                entityType: 'User',
                entityId: String(target.id),
                before: {
                    mustChangePassword: target.mustChangePassword,
                    tokenVersion: target.tokenVersion,
                },
                after: {
                    mustChangePassword: saved.mustChangePassword,
                    tokenVersion: saved.tokenVersion,
                },
                reason,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk({
            user: updatedUser,
            tempPassword,
        })
    } catch (err) {
        return handleApiError(err)
    }
}
