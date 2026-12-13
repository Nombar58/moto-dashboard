import { AuditAction } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { signSessionJwt } from '@/lib/auth/jwt'
import {
    hashPassword,
    validateNewPassword,
    verifyPassword,
} from '@/lib/auth/password'
import { getDefaultRouteForRole } from '@/lib/auth/rbac'
import {
    attachSessionCookie,
    getClientIp,
    parseJsonBody,
    USER_SAFE_SELECT,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'

const ChangePasswordSchema = z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(1, 'New password is required'),
    confirmPassword: z.string().optional(),
})

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        const raw = await parseJsonBody(req)
        const { currentPassword, newPassword, confirmPassword } =
            ChangePasswordSchema.parse(raw)

        if (confirmPassword !== undefined && confirmPassword !== newPassword) {
            throw new BadRequestError(
                'New password and confirmation do not match',
                'PASSWORD_MISMATCH',
            )
        }

        const user = await prisma.user.findUnique({
            where: { id: session.userId },
        })

        if (!user || user.status !== 'ACTIVE' || user.deletedAt !== null) {
            throw new NotFoundError('User not found')
        }

        const currentValid = await verifyPassword(
            currentPassword,
            user.passwordHash,
        )
        if (!currentValid) {
            throw new BadRequestError(
                'Current password is incorrect',
                'INVALID_CURRENT_PASSWORD',
            )
        }

        const policy = validateNewPassword(newPassword, currentPassword)
        if (!policy.valid) {
            throw new BadRequestError(
                policy.reason ?? 'New password does not meet security requirements',
                'WEAK_PASSWORD',
            )
        }

        const newHash = await hashPassword(newPassword)
        const ip = getClientIp(req)

        const updatedUser = await prisma.$transaction(async (tx) => {
            const saved = await tx.user.update({
                where: { id: user.id },
                data: {
                    passwordHash: newHash,
                    mustChangePassword: false,
                    tokenVersion: { increment: 1 },
                },
                select: USER_SAFE_SELECT,
            })

            await writeAuditLog(tx, {
                userId: user.id,
                action: AuditAction.CHANGE_PASSWORD,
                entityType: 'User',
                entityId: String(user.id),
                before: {
                    mustChangePassword: user.mustChangePassword,
                    tokenVersion: user.tokenVersion,
                },
                after: {
                    mustChangePassword: saved.mustChangePassword,
                    tokenVersion: saved.tokenVersion,
                },
                ipAddress: ip,
            })

            return saved
        })

        const newToken = await signSessionJwt({
            userId: updatedUser.id,
            email: updatedUser.email,
            fullName: updatedUser.fullName,
            role: updatedUser.role,
            department: updatedUser.department,
            mustChangePassword: updatedUser.mustChangePassword,
            tokenVersion: updatedUser.tokenVersion,
        })

        const redirectTo = getDefaultRouteForRole(
            updatedUser.role,
            updatedUser.department,
        )
        const res = apiOk({ user: updatedUser, redirectTo })
        attachSessionCookie(res, newToken)
        return res
    } catch (err) {
        return handleApiError(err)
    }
}
