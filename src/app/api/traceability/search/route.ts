import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import { searchTraceability } from '@/lib/domain/traceability'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'traceability', 'read')

        const url = new URL(req.url)
        const q = url.searchParams.get('q') ?? ''
        const result = await searchTraceability(prisma, q, {
            role: session.role,
        })
        return apiOk(result)
    } catch (err) {
        return handleApiError(err)
    }
}
