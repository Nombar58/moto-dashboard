import { AuditAction } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import {
    apiOk,
    handleApiError,
    TooManyRequestsError,
    UnauthorizedError,
} from '@/lib/api/response'
import { signSessionJwt } from '@/lib/auth/jwt'
import { verifyPassword } from '@/lib/auth/password'
import {
    buildLoginRateLimitKey,
    checkRateLimit,
    clearRateLimit,
    recordLoginFailure,
} from '@/lib/auth/rate-limit'
import { getDefaultRouteForRole } from '@/lib/auth/rbac'
import {
    attachSessionCookie,
    getClientIp,
    parseJsonBody,
    USER_SAFE_SELECT,
} from '@/lib/auth/route-helpers'
import { writeAuditLog } from '@/lib/domain/audit'

const LoginSchema = z.object({
    email: z.string().trim().toLowerCase().email().max(191),
    password: z.string().min(1, 'Password is required'),
})

export async function POST(req: Request) {
    try {
        const raw = await parseJsonBody(req)
        const { email, password } = LoginSchema.parse(raw)

        const ip = getClientIp(req)
        const rateKey = buildLoginRateLimitKey(ip, email)
        const rate = checkRateLimit(rateKey)
        if (!rate.allowed) {
            throw new TooManyRequestsError(
                'Too many failed login attempts. Please try again later.',
                { retryAfterSec: rate.retryAfterSec },
            )
        }

        const user = await prisma.user.findUnique({
            where: { email },
        })

        if (!user || user.status !== 'ACTIVE' || user.deletedAt !== null) {
            recordLoginFailure(rateKey)
            throw new UnauthorizedError('Invalid email or password')
        }

        const validPassword = await verifyPassword(password, user.passwordHash)
        if (!validPassword) {
            recordLoginFailure(rateKey)
            throw new UnauthorizedError('Invalid email or password')
        }

        clearRateLimit(rateKey)

        const updatedUser = await prisma.$transaction(async (tx) => {
            const saved = await tx.user.update({
                where: { id: user.id },
                data: { lastLoginAt: new Date() },
                select: USER_SAFE_SELECT,
            })

            await writeAuditLog(tx, {
                userId: user.id,
                action: AuditAction.LOGIN,
                entityType: 'User',
                entityId: String(user.id),
                after: {
                    email: user.email,
                    role: user.role,
                    mustChangePassword: user.mustChangePassword,
                },
                ipAddress: ip,
            })

            return saved
        })

        const token = await signSessionJwt({
            userId: updatedUser.id,
            email: updatedUser.email,
            fullName: updatedUser.fullName,
            role: updatedUser.role,
            department: updatedUser.department,
            mustChangePassword: updatedUser.mustChangePassword,
            tokenVersion: updatedUser.tokenVersion,
        })

        const redirectTo = updatedUser.mustChangePassword
            ? '/change-password'
            : getDefaultRouteForRole(updatedUser.role, updatedUser.department)

        const res = apiOk({ user: updatedUser, redirectTo })
        attachSessionCookie(res, token)
        return res
    } catch (err) {
        return handleApiError(err)
    }
}
