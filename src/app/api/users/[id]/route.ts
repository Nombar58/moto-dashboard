import { AuditAction } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ConflictError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parseOptionalJsonBody,
    parsePositiveIntParam,
    RoleSchema,
    USER_SAFE_SELECT,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'

const PatchUserSchema = z
    .object({
        fullName: z.string().trim().min(1).max(191).optional(),
        phone: z.string().trim().max(64).nullable().optional(),
        avatarUrl: z.string().trim().max(500).nullable().optional(),
        role: RoleSchema.optional(),
        department: z.string().trim().min(1).max(50).optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
        reason: z.string().trim().max(500).optional(),
    })
    .strict()

const DeleteUserBodySchema = z
    .object({
        reason: z.string().trim().max(500).optional(),
    })
    .strict()

interface RouteContext {
    params: Promise<{ id: string }>
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'admin_users', 'write')

        const { id: rawId } = await context.params
        const targetId = parsePositiveIntParam(rawId, 'user ID')

        const raw = await parseJsonBody(req)
        const parsed = PatchUserSchema.parse(raw)

        if (targetId === session.userId && parsed.status === 'INACTIVE') {
            throw new BadRequestError(
                'Cannot deactivate your own account',
                'SELF_DEACTIVATE_FORBIDDEN',
            )
        }

        const ip = getClientIp(req)

        const updatedUser = await prisma.$transaction(async (tx) => {
            const target = await tx.user.findUnique({
                where: { id: targetId },
                select: USER_SAFE_SELECT,
            })

            if (!target || target.status === 'DELETED' || target.deletedAt !== null) {
                throw new NotFoundError('User not found')
            }

            const demotingAdmin =
                target.role === 'SUPER_ADMIN' &&
                parsed.role !== undefined &&
                parsed.role !== 'SUPER_ADMIN'
            const deactivatingAdmin =
                target.role === 'SUPER_ADMIN' && parsed.status === 'INACTIVE'

            if (demotingAdmin || deactivatingAdmin) {
                const otherActiveAdmins = await tx.user.count({
                    where: {
                        role: 'SUPER_ADMIN',
                        status: 'ACTIVE',
                        deletedAt: null,
                        id: { not: target.id },
                    },
                })
                if (otherActiveAdmins === 0) {
                    throw new ConflictError(
                        'Cannot demote or deactivate the last active SUPER_ADMIN',
                        'LAST_SUPER_ADMIN',
                    )
                }
            }

            const roleChanged =
                parsed.role !== undefined && parsed.role !== target.role
            const statusChanged =
                parsed.status !== undefined && parsed.status !== target.status

            const saved = await tx.user.update({
                where: { id: target.id },
                data: {
                    ...(parsed.fullName !== undefined
                        ? { fullName: parsed.fullName }
                        : {}),
                    ...(parsed.phone !== undefined
                        ? { phone: parsed.phone || null }
                        : {}),
                    ...(parsed.avatarUrl !== undefined
                        ? { avatarUrl: parsed.avatarUrl || null }
                        : {}),
                    ...(parsed.role !== undefined ? { role: parsed.role } : {}),
                    ...(parsed.department !== undefined
                        ? { department: parsed.department }
                        : {}),
                    ...(parsed.status !== undefined
                        ? { status: parsed.status }
                        : {}),
                    ...(roleChanged || statusChanged
                        ? { tokenVersion: { increment: 1 } }
                        : {}),
                },
                select: USER_SAFE_SELECT,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'User',
                entityId: String(target.id),
                before: target,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(updatedUser)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'admin_users', 'write')

        const { id: rawId } = await context.params
        const targetId = parsePositiveIntParam(rawId, 'user ID')

        if (targetId === session.userId) {
            throw new BadRequestError(
                'Cannot delete your own account',
                'SELF_DELETE_FORBIDDEN',
            )
        }

        const optionalRaw = await parseOptionalJsonBody(req)
        const { reason } = DeleteUserBodySchema.parse(optionalRaw)
        const ip = getClientIp(req)

        const deletedUser = await prisma.$transaction(async (tx) => {
            const target = await tx.user.findUnique({
                where: { id: targetId },
                select: USER_SAFE_SELECT,
            })

            if (!target || target.status === 'DELETED' || target.deletedAt !== null) {
                throw new NotFoundError('User not found')
            }

            if (target.role === 'SUPER_ADMIN') {
                const otherActiveAdmins = await tx.user.count({
                    where: {
                        role: 'SUPER_ADMIN',
                        status: 'ACTIVE',
                        deletedAt: null,
                        id: { not: target.id },
                    },
                })
                if (otherActiveAdmins === 0) {
                    throw new ConflictError(
                        'Cannot delete the last active SUPER_ADMIN',
                        'LAST_SUPER_ADMIN',
                    )
                }
            }

            const deleted = await tx.user.update({
                where: { id: target.id },
                data: {
                    status: 'DELETED',
                    deletedAt: new Date(),
                    tokenVersion: { increment: 1 },
                },
                select: USER_SAFE_SELECT,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'User',
                entityId: String(target.id),
                before: target,
                after: deleted,
                reason,
                ipAddress: ip,
            })

            return deleted
        })

        return apiOk(deletedUser)
    } catch (err) {
        return handleApiError(err)
    }
}
