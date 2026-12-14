import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ForbiddenError,
    handleApiError,
} from '@/lib/api/response'
import { canAccessDepartment, requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import {
    DEPARTMENT_SLUGS,
    getDepartmentDashboardData,
    type DepartmentSlug,
} from '@/lib/domain/dashboards'

interface RouteContext {
    params: Promise<{ dept: string }>
}

function parseDepartmentSlug(raw: string): DepartmentSlug {
    const normalized = raw.trim().toLowerCase()
    if ((DEPARTMENT_SLUGS as ReadonlyArray<string>).includes(normalized)) {
        return normalized as DepartmentSlug
    }
    throw new BadRequestError(
        `Unknown department dashboard: ${raw}`,
        'INVALID_DEPARTMENT',
        { dept: raw, validDepartments: DEPARTMENT_SLUGS },
    )
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'dept_dashboard', 'read')

        const { dept } = await context.params
        const validDept = parseDepartmentSlug(dept)

        if (!canAccessDepartment(session.role, validDept, session.department)) {
            throw new ForbiddenError(
                `Role ${session.role} cannot access the ${validDept} department dashboard`,
            )
        }

        const data = await getDepartmentDashboardData(prisma, validDept)
        return apiOk(data)
    } catch (err) {
        return handleApiError(err)
    }
}
