import type { Role } from '@prisma/client'
import { ForbiddenError } from '@/lib/api/response'

export type PermissionAction = 'read' | 'write' | 'export'

export type ErpResource =
    | 'exec_dashboard'
    | 'dept_dashboard'
    | 'production_plan'
    | 'purchase'
    | 'store'
    | 'production'
    | 'qa'
    | 'calibration'
    | 'traceability'
    | 'admin_users'
    | 'profile'
    | 'import_export'

export interface RbacSubject {
    role: Role
    mustChangePassword?: boolean
}

type RolePermissionMap = Record<ErpResource, ReadonlyArray<PermissionAction>>

/**
 * Exact 7-role RBAC permission matrix encoded from SPEC.md §2.2 & §5.
 * Kept free of DB, Prisma runtime, and bcrypt imports for Next.js Edge Middleware compatibility.
 */
const RBAC_MATRIX: Record<Role, RolePermissionMap> = {
    SUPER_ADMIN: {
        exec_dashboard: ['read', 'export'],
        dept_dashboard: ['read', 'export'],
        production_plan: ['read', 'write', 'export'],
        purchase: ['read', 'write', 'export'],
        store: ['read', 'write', 'export'],
        production: ['read', 'write', 'export'],
        qa: ['read', 'write', 'export'],
        calibration: ['read', 'write', 'export'],
        traceability: ['read', 'export'],
        admin_users: ['read', 'write'],
        profile: ['read', 'write'],
        import_export: ['read', 'write', 'export'],
    },
    EXECUTIVE: {
        exec_dashboard: ['read', 'export'],
        dept_dashboard: ['read', 'export'],
        production_plan: ['read', 'export'],
        purchase: ['read', 'export'],
        store: ['read', 'export'],
        production: ['read', 'export'],
        qa: ['read', 'export'],
        calibration: ['read', 'export'],
        traceability: ['read', 'export'],
        admin_users: [],
        profile: ['read', 'write'],
        import_export: ['read', 'export'],
    },
    PLANNER: {
        exec_dashboard: ['read'],
        dept_dashboard: ['read'],
        production_plan: ['read', 'write', 'export'],
        purchase: ['read'],
        store: ['read'],
        production: ['read'],
        qa: ['read'],
        calibration: ['read'],
        traceability: ['read', 'export'],
        admin_users: [],
        profile: ['read', 'write'],
        import_export: [],
    },
    PURCHASE: {
        exec_dashboard: [],
        dept_dashboard: ['read'],
        production_plan: ['read'],
        purchase: ['read', 'write', 'export'],
        store: ['read'],
        production: [],
        qa: [],
        calibration: ['read'],
        traceability: ['read'],
        admin_users: [],
        profile: ['read', 'write'],
        import_export: [],
    },
    STORE: {
        exec_dashboard: [],
        dept_dashboard: ['read'],
        production_plan: ['read'],
        purchase: ['read'],
        store: ['read', 'write', 'export'],
        production: ['read'],
        qa: ['read'],
        calibration: ['read'],
        traceability: ['read', 'export'],
        admin_users: [],
        profile: ['read', 'write'],
        import_export: [],
    },
    PRODUCTION: {
        exec_dashboard: [],
        dept_dashboard: ['read'],
        production_plan: ['read'],
        purchase: [],
        store: ['read'],
        production: ['read', 'write', 'export'],
        qa: ['read'],
        calibration: ['read', 'write', 'export'],
        traceability: ['read', 'export'],
        admin_users: [],
        profile: ['read', 'write'],
        import_export: [],
    },
    QA: {
        exec_dashboard: [],
        dept_dashboard: ['read'],
        production_plan: [],
        purchase: [],
        store: ['read'],
        production: ['read'],
        qa: ['read', 'write', 'export'],
        calibration: ['read', 'write', 'export'],
        traceability: ['read', 'export'],
        admin_users: [],
        profile: ['read', 'write'],
        import_export: [],
    },
}

const ROLE_DEFAULT_DEPT_SLUG: Record<Role, string> = {
    SUPER_ADMIN: 'executive',
    EXECUTIVE: 'executive',
    PLANNER: 'planning',
    PURCHASE: 'purchase',
    STORE: 'store',
    PRODUCTION: 'production',
    QA: 'qa',
}

const DEPT_ALIASES: Record<string, string> = {
    all: 'all',
    executive: 'executive',
    planning: 'planning',
    planner: 'planning',
    'production-plan': 'planning',
    production_plan: 'planning',
    purchase: 'purchase',
    store: 'store',
    production: 'production',
    qa: 'qa',
}

function normalizeDepartmentSlug(dept?: string | null): string | null {
    if (!dept) {
        return null
    }
    const key = dept.trim().toLowerCase()
    return DEPT_ALIASES[key] ?? key
}

/**
 * Checks whether a role grants the requested action on an ERP resource.
 */
export function hasPermission(
    role: Role,
    resource: ErpResource,
    action: PermissionAction,
): boolean {
    const allowed = RBAC_MATRIX[role]?.[resource]
    if (!allowed) {
        return false
    }
    return allowed.includes(action)
}

/**
 * Asserts permission for an active session; throws ForbiddenError (403) when denied
 * or when the user has not completed their mandatory password change (SPEC §2.1 R2/R3).
 */
export function requirePermission(
    session: RbacSubject,
    resource: ErpResource,
    action: PermissionAction,
): void {
    if (session.mustChangePassword === true) {
        throw new ForbiddenError(
            'Password change required before accessing ERP resources',
        )
    }

    if (!hasPermission(session.role, resource, action)) {
        throw new ForbiddenError(
            `Role ${session.role} does not have ${action} permission on ${resource}`,
        )
    }
}

/**
 * Resolves the landing route after login or password change per SPEC §2.2 & §2.3.
 */
export function getDefaultRouteForRole(role: Role, department: string): string {
    if (role === 'SUPER_ADMIN' || role === 'EXECUTIVE') {
        return '/dashboard/executive'
    }

    const normalized = normalizeDepartmentSlug(department)
    const deptSlug =
        normalized &&
        normalized !== 'all' &&
        normalized !== 'executive' &&
        ['planning', 'purchase', 'store', 'production', 'qa'].includes(normalized)
            ? normalized
            : ROLE_DEFAULT_DEPT_SLUG[role]

    return `/dashboard/departments/${deptSlug}`
}

/**
 * Checks whether a role can access a department-specific dashboard slug.
 * SUPER_ADMIN and EXECUTIVE can view all departments; other roles only their own.
 */
export function canAccessDepartment(
    role: Role,
    targetDept: string,
    userDepartment?: string,
): boolean {
    const targetSlug = normalizeDepartmentSlug(targetDept)
    if (!targetSlug) {
        return false
    }

    if (role === 'SUPER_ADMIN' || role === 'EXECUTIVE') {
        return ['planning', 'purchase', 'store', 'production', 'qa'].includes(
            targetSlug,
        )
    }

    const ownSlug =
        normalizeDepartmentSlug(userDepartment) ?? ROLE_DEFAULT_DEPT_SLUG[role]
    return targetSlug === ownSlug
}

function matchesPrefix(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/**
 * Route-level RBAC check for Next.js Edge Middleware and UI guards.
 */
export function canAccessPath(
    role: Role,
    pathname: string,
    userDepartment?: string,
): boolean {
    const path = pathname.split('?')[0] || '/'

    if (
        path === '/' ||
        matchesPrefix(path, '/login') ||
        matchesPrefix(path, '/change-password') ||
        matchesPrefix(path, '/api/auth')
    ) {
        return true
    }

    if (matchesPrefix(path, '/profile') || matchesPrefix(path, '/api/profile')) {
        return hasPermission(role, 'profile', 'read')
    }

    if (matchesPrefix(path, '/api/notifications')) {
        return hasPermission(role, 'profile', 'read')
    }

    if (
        matchesPrefix(path, '/admin/users') ||
        matchesPrefix(path, '/api/users')
    ) {
        return hasPermission(role, 'admin_users', 'read')
    }

    if (
        matchesPrefix(path, '/dashboard/executive') ||
        matchesPrefix(path, '/api/dashboards/executive')
    ) {
        return hasPermission(role, 'exec_dashboard', 'read')
    }

    if (matchesPrefix(path, '/dashboard/departments')) {
        if (!hasPermission(role, 'dept_dashboard', 'read')) {
            return false
        }
        const rest = path.slice('/dashboard/departments'.length)
        const deptSegment = rest.split('/').filter(Boolean)[0]
        return deptSegment
            ? canAccessDepartment(role, deptSegment, userDepartment)
            : true
    }

    if (matchesPrefix(path, '/api/dashboards/department')) {
        if (!hasPermission(role, 'dept_dashboard', 'read')) {
            return false
        }
        const rest = path.slice('/api/dashboards/department'.length)
        const deptSegment = rest.split('/').filter(Boolean)[0]
        return deptSegment
            ? canAccessDepartment(role, deptSegment, userDepartment)
            : true
    }

    if (
        matchesPrefix(path, '/production-plan') ||
        matchesPrefix(path, '/api/production-plan')
    ) {
        return hasPermission(role, 'production_plan', 'read')
    }

    if (
        matchesPrefix(path, '/purchase') ||
        matchesPrefix(path, '/api/purchase')
    ) {
        return hasPermission(role, 'purchase', 'read')
    }

    if (matchesPrefix(path, '/store') || matchesPrefix(path, '/api/store')) {
        return hasPermission(role, 'store', 'read')
    }

    if (
        matchesPrefix(path, '/production') ||
        matchesPrefix(path, '/api/production')
    ) {
        return hasPermission(role, 'production', 'read')
    }

    if (matchesPrefix(path, '/qa') || matchesPrefix(path, '/api/qa')) {
        return hasPermission(role, 'qa', 'read')
    }

    if (
        matchesPrefix(path, '/calibration') ||
        matchesPrefix(path, '/api/calibration')
    ) {
        return hasPermission(role, 'calibration', 'read')
    }

    if (
        matchesPrefix(path, '/traceability') ||
        matchesPrefix(path, '/api/traceability')
    ) {
        return hasPermission(role, 'traceability', 'read')
    }

    if (matchesPrefix(path, '/api/import-export/history-replay')) {
        return hasPermission(role, 'import_export', 'write')
    }

    if (matchesPrefix(path, '/api/import-export/audit-report')) {
        return (
            hasPermission(role, 'import_export', 'read') ||
            hasPermission(role, 'traceability', 'read')
        )
    }

    if (matchesPrefix(path, '/api/import-export')) {
        return hasPermission(role, 'import_export', 'read')
    }

    return false
}
