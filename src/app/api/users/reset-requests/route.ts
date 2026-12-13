import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'

const ResetRequestsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['PENDING', 'COMPLETED', 'REJECTED']).optional(),
})

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'admin_users', 'read')

        const url = new URL(req.url)
        const query = ResetRequestsQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            status: url.searchParams.get('status') || undefined,
        })

        const where: Prisma.PasswordResetRequestWhereInput = {}
        if (query.status) {
            where.status = query.status
        }

        const skip = (query.page - 1) * query.pageSize

        const [requests, total] = await Promise.all([
            prisma.passwordResetRequest.findMany({
                where,
                include: {
                    user: {
                        select: {
                            id: true,
                            email: true,
                            fullName: true,
                            role: true,
                            department: true,
                            status: true,
                        },
                    },
                    resolver: {
                        select: {
                            id: true,
                            email: true,
                            fullName: true,
                        },
                    },
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.passwordResetRequest.count({ where }),
        ])

        return apiOk(requests, {
            page: query.page,
            pageSize: query.pageSize,
            total,
        })
    } catch (err) {
        return handleApiError(err)
    }
}
