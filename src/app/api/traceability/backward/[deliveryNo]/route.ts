import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import { traceBackward } from '@/lib/domain/traceability'

interface RouteContext {
    params: Promise<{ deliveryNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'traceability', 'read')

        const { deliveryNo } = await context.params
        const key = decodeURIComponent(deliveryNo)
        const graph = await traceBackward(prisma, key, { role: session.role })
        return apiOk(graph)
    } catch (err) {
        return handleApiError(err)
    }
}
