import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { syncAllCoasFromQaTx } from '@/lib/domain/coa'

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'write')

        const ip = getClientIp(req)
        const result = await prisma.$transaction((tx) =>
            syncAllCoasFromQaTx(tx, {
                userId: session.userId,
                ipAddress: ip,
                reason: 'Manual sync all COAs from latest QA results',
            }),
        )

        return apiOk(result)
    } catch (err) {
        return handleApiError(err)
    }
}
