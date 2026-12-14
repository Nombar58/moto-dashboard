import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import { buildCoaPrintPayload, COA_INCLUDE } from '@/lib/domain/qa'

interface RouteContext {
    params: Promise<{ coaNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'read')

        const { coaNo } = await context.params
        const coa = await prisma.coaCertificate.findUnique({
            where: { coaNo },
            include: COA_INCLUDE,
        })

        if (!coa) {
            throw new NotFoundError(`COA ${coaNo} not found`)
        }

        return apiOk(buildCoaPrintPayload(coa))
    } catch (err) {
        return handleApiError(err)
    }
}
