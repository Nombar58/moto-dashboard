import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'purchase', 'read')

        const products = await prisma.product.findMany({
            where: { status: 'ACTIVE' },
            select: { sku: true, name: true, description: true, status: true },
            orderBy: { sku: 'asc' },
        })

        return apiOk(products)
    } catch (err) {
        return handleApiError(err)
    }
}
