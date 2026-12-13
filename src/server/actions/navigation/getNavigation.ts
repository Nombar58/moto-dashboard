import type { Role } from '@prisma/client'
import navigationConfig from '@/configs/navigation.config'
import { canAccessPath } from '@/lib/auth/rbac'
import type { NavigationTree } from '@/@types/navigation'

const DEPT_SLUG_MAP: Record<string, string> = {
    planning: 'planning',
    planner: 'planning',
    purchase: 'purchase',
    store: 'store',
    production: 'production',
    qa: 'qa',
}

const DEFAULT_DEPT_SLUG_BY_ROLE: Record<Role, string> = {
    SUPER_ADMIN: 'production',
    EXECUTIVE: 'production',
    PLANNER: 'planning',
    PURCHASE: 'purchase',
    STORE: 'store',
    PRODUCTION: 'production',
    QA: 'qa',
}

function resolveDeptDashboardSlug(
    role: Role,
    department?: string | null,
): string {
    const normalized = department?.trim().toLowerCase()
    if (normalized && DEPT_SLUG_MAP[normalized]) {
        return DEPT_SLUG_MAP[normalized]
    }
    return DEFAULT_DEPT_SLUG_BY_ROLE[role]
}

/**
 * Filters navigationConfig items by RBAC permissions and maps the department
 * dashboard link to `/dashboard/departments/${dept}`.
 */
export function getNavigationForRole(
    role?: Role | null,
    department?: string | null,
): NavigationTree[] {
    if (!role) {
        return []
    }

    const deptSlug = resolveDeptDashboardSlug(role, department)

    return navigationConfig
        .map((item) =>
            item.key === 'deptDashboard'
                ? { ...item, path: `/dashboard/departments/${deptSlug}` }
                : item,
        )
        .filter((item) => canAccessPath(role, item.path, department ?? undefined))
}

export async function getNavigation(
    session?: { role: Role; department?: string | null } | null,
): Promise<NavigationTree[]> {
    if (!session) {
        return []
    }
    return getNavigationForRole(session.role, session.department)
}
