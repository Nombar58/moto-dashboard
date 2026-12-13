import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { getDefaultRouteForRole } from '@/lib/auth/rbac'
import { USER_SAFE_SELECT } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)

        const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: USER_SAFE_SELECT,
        })

        if (!user || user.status !== 'ACTIVE' || user.deletedAt !== null) {
            throw new NotFoundError('User not found')
        }

        const defaultRoute = user.mustChangePassword
            ? '/change-password'
            : getDefaultRouteForRole(user.role, user.department)

        return apiOk({ user, defaultRoute })
    } catch (err) {
        return handleApiError(err)
    }
}
