import { AuditAction } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { signSessionJwt } from '@/lib/auth/jwt'
import { requirePermission } from '@/lib/auth/rbac'
import {
    attachSessionCookie,
    getClientIp,
    parseJsonBody,
    USER_SAFE_SELECT,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'

const ProfilePatchSchema = z
    .object({
        fullName: z.string().trim().min(1).max(191).optional(),
        phone: z.string().trim().max(64).nullable().optional(),
        avatarUrl: z.string().trim().max(500).nullable().optional(),
    })
    .strict()

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'profile', 'read')

        const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: USER_SAFE_SELECT,
        })

        if (!user || user.status !== 'ACTIVE' || user.deletedAt !== null) {
            throw new NotFoundError('User not found')
        }

        return apiOk(user)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'profile', 'write')

        const raw = await parseJsonBody(req)
        const parsed = ProfilePatchSchema.parse(raw)

        const updateData: {
            fullName?: string
            phone?: string | null
            avatarUrl?: string | null
        } = {}

        if (parsed.fullName !== undefined) {
            updateData.fullName = parsed.fullName
        }
        if (parsed.phone !== undefined) {
            updateData.phone = parsed.phone || null
        }
        if (parsed.avatarUrl !== undefined) {
            updateData.avatarUrl = parsed.avatarUrl || null
        }

        const ip = getClientIp(req)

        const updatedUser = await prisma.$transaction(async (tx) => {
            const before = await tx.user.findUnique({
                where: { id: session.userId },
                select: USER_SAFE_SELECT,
            })

            if (!before || before.status !== 'ACTIVE' || before.deletedAt !== null) {
                throw new NotFoundError('User not found')
            }

            const saved = await tx.user.update({
                where: { id: session.userId },
                data: updateData,
                select: USER_SAFE_SELECT,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'User',
                entityId: String(session.userId),
                before,
                after: saved,
                ipAddress: ip,
            })

            return saved
        })

        const res = apiOk(updatedUser)

        if (updatedUser.fullName !== session.fullName) {
            const refreshedToken = await signSessionJwt({
                userId: updatedUser.id,
                email: updatedUser.email,
                fullName: updatedUser.fullName,
                role: updatedUser.role,
                department: updatedUser.department,
                mustChangePassword: updatedUser.mustChangePassword,
                tokenVersion: updatedUser.tokenVersion,
            })
            attachSessionCookie(res, refreshedToken)
        }

        return res
    } catch (err) {
        return handleApiError(err)
    }
}
