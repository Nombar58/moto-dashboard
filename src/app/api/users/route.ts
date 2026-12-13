import { AuditAction, Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ConflictError,
    handleApiError,
} from '@/lib/api/response'
import {
    generateTempPassword,
    hashPassword,
    validateNewPassword,
} from '@/lib/auth/password'
import { requirePermission } from '@/lib/auth/rbac'
import {
    DEFAULT_DEPARTMENT_BY_ROLE,
    getClientIp,
    parseJsonBody,
    RoleSchema,
    USER_SAFE_SELECT,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'

const ListUsersQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().optional(),
    role: RoleSchema.optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'DELETED']).optional(),
    includeDeleted: z.enum(['true', 'false']).optional(),
})

const CreateUserSchema = z
    .object({
        email: z.string().trim().toLowerCase().email().max(191),
        fullName: z.string().trim().min(1).max(191),
        phone: z.string().trim().max(64).nullable().optional(),
        avatarUrl: z.string().trim().max(500).nullable().optional(),
        role: RoleSchema,
        department: z.string().trim().min(1).max(50).optional(),
        password: z.string().optional(),
    })
    .strict()

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'admin_users', 'read')

        const url = new URL(req.url)
        const query = ListUsersQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            search: url.searchParams.get('search') || undefined,
            role: url.searchParams.get('role') || undefined,
            status: url.searchParams.get('status') || undefined,
            includeDeleted: url.searchParams.get('includeDeleted') || undefined,
        })

        const where: Prisma.UserWhereInput = {}
        if (query.status) {
            where.status = query.status
        } else if (query.includeDeleted !== 'true') {
            where.status = { not: 'DELETED' }
            where.deletedAt = null
        }

        if (query.role) {
            where.role = query.role
        }

        if (query.search) {
            where.OR = [
                { email: { contains: query.search } },
                { fullName: { contains: query.search } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize

        const [users, total] = await Promise.all([
            prisma.user.findMany({
                where,
                select: USER_SAFE_SELECT,
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.user.count({ where }),
        ])

        return apiOk(users, {
            page: query.page,
            pageSize: query.pageSize,
            total,
        })
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'admin_users', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateUserSchema.parse(raw)

        const existing = await prisma.user.findUnique({
            where: { email: parsed.email },
            select: { id: true },
        })
        if (existing) {
            throw new ConflictError(
                'A user with this email already exists',
                'EMAIL_EXISTS',
            )
        }

        let generatedTempPassword: string | undefined
        let rawPassword: string

        if (parsed.password !== undefined) {
            const policy = validateNewPassword(parsed.password)
            if (!policy.valid) {
                throw new BadRequestError(
                    policy.reason ?? 'Password does not meet security requirements',
                    'WEAK_PASSWORD',
                )
            }
            rawPassword = parsed.password
        } else {
            generatedTempPassword = generateTempPassword(12)
            rawPassword = generatedTempPassword
        }

        const passwordHash = await hashPassword(rawPassword)
        const department =
            parsed.department ?? DEFAULT_DEPARTMENT_BY_ROLE[parsed.role]
        const ip = getClientIp(req)

        const createdUser = await prisma.$transaction(async (tx) => {
            const created = await tx.user.create({
                data: {
                    email: parsed.email,
                    passwordHash,
                    fullName: parsed.fullName,
                    phone: parsed.phone || null,
                    avatarUrl: parsed.avatarUrl || null,
                    role: parsed.role,
                    department,
                    status: 'ACTIVE',
                    mustChangePassword: true,
                    tokenVersion: 1,
                    createdBy: session.userId,
                },
                select: USER_SAFE_SELECT,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'User',
                entityId: String(created.id),
                after: created,
                ipAddress: ip,
            })

            return created
        })

        return apiOk(
            {
                user: createdUser,
                ...(generatedTempPassword
                    ? { tempPassword: generatedTempPassword }
                    : {}),
            },
            undefined,
            201,
        )
    } catch (err) {
        return handleApiError(err)
    }
}
