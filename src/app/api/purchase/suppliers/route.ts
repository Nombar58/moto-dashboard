import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    formatSupplierRecord,
    normalizeSupplierAliases,
    SUPPLIER_INCLUDE,
} from '@/lib/domain/purchase'
import {
    CreateSupplierSchema,
    ListSuppliersQuerySchema,
} from '@/lib/validators/purchase'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'read')

        const url = new URL(req.url)
        const query = ListSuppliersQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            status: url.searchParams.get('status') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.SupplierWhereInput = {}
        if (query.status) {
            where.status = query.status
        }
        if (query.search) {
            where.OR = [
                { code: { contains: query.search } },
                { name: { contains: query.search } },
                { province: { contains: query.search } },
                { buyerName: { contains: query.search } },
                { aliases: { contains: query.search } },
                { contactName: { contains: query.search } },
                { phone: { contains: query.search } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [suppliers, total] = await Promise.all([
            prisma.supplier.findMany({
                where,
                include: SUPPLIER_INCLUDE,
                orderBy: { code: 'asc' },
                skip,
                take: query.pageSize,
            }),
            prisma.supplier.count({ where }),
        ])

        return apiOk(suppliers.map(formatSupplierRecord), {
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
        const parsed = CreateSupplierSchema.parse(raw)
        const ip = getClientIp(req)
        const normalizedAliases = normalizeSupplierAliases(parsed.aliases)

        const created = await prisma.$transaction(async (tx) => {
            const saved = await tx.supplier.create({
                data: {
                    code: parsed.code,
                    name: parsed.name,
                    taxId: parsed.taxId ?? null,
                    contactName: parsed.contactName ?? null,
                    phone: parsed.phone ?? null,
                    email: parsed.email ?? null,
                    address: parsed.address ?? null,
                    province: parsed.province ?? null,
                    buyerName: parsed.buyerName ?? null,
                    status: parsed.status,
                    aliases: normalizedAliases ?? null,
                },
                include: SUPPLIER_INCLUDE,
            })

            const formatted = formatSupplierRecord(saved)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Supplier',
                entityId: saved.code,
                after: formatted,
                ipAddress: ip,
            })

            return formatted
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
