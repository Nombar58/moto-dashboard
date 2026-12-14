import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { CUSTOMER_INCLUDE, nextCustomerCodeTx } from '@/lib/domain/purchase'
import {
    CreateCustomerSchema,
    ListCustomersQuerySchema,
} from '@/lib/validators/purchase'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'read')

        const url = new URL(req.url)
        const query = ListCustomersQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            status: url.searchParams.get('status') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.CustomerWhereInput = {}
        if (query.status) {
            where.status = query.status
        }
        if (query.search) {
            where.OR = [
                { code: { contains: query.search } },
                { name: { contains: query.search } },
                { taxId: { contains: query.search } },
                { contactName: { contains: query.search } },
                { phone: { contains: query.search } },
                { email: { contains: query.search } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [customers, total] = await Promise.all([
            prisma.customer.findMany({
                where,
                include: CUSTOMER_INCLUDE,
                orderBy: { code: 'asc' },
                skip,
                take: query.pageSize,
            }),
            prisma.customer.count({ where }),
        ])

        return apiOk(customers, {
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
        requirePermission(session, 'purchase', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateCustomerSchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            const code = parsed.code ?? (await nextCustomerCodeTx(tx))

            const saved = await tx.customer.create({
                data: {
                    code,
                    name: parsed.name,
                    taxId: parsed.taxId ?? null,
                    contactName: parsed.contactName ?? null,
                    phone: parsed.phone ?? null,
                    email: parsed.email ?? null,
                    address: parsed.address ?? null,
                    status: parsed.status,
                },
                include: CUSTOMER_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Customer',
                entityId: saved.code,
                after: saved,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
