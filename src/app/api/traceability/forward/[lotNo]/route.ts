import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import { traceForward } from '@/lib/domain/traceability'

interface RouteContext {
    params: Promise<{ lotNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'traceability', 'read')

        const { lotNo } = await context.params
        const key = decodeURIComponent(lotNo)
        const graph = await traceForward(prisma, key, { role: session.role })
        return apiOk(graph)
    } catch (err) {
        return handleApiError(err)
    }
}
