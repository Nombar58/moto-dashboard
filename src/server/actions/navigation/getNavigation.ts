import type { Role } from '@prisma/client'
import navigationConfig from '@/configs/navigation.config'
import { NAV_ITEM_TYPE_COLLAPSE } from '@/constants/navigation.constant'
import { canAccessPath } from '@/lib/auth/rbac'
import type { NavigationTree } from '@/@types/navigation'

function filterNavigationItems(
    items: NavigationTree[],
    role: Role,
    department?: string,
): NavigationTree[] {
    const filtered: NavigationTree[] = []

    for (const item of items) {
        if (item.authority.length > 0 && !item.authority.includes(role)) {
            continue
        }

        if (item.type === NAV_ITEM_TYPE_COLLAPSE || item.subMenu.length > 0) {
            const visibleSubMenu = filterNavigationItems(
                item.subMenu,
                role,
                department,
            )
            if (visibleSubMenu.length === 0) {
                continue
            }
            filtered.push({
                ...item,
                subMenu: visibleSubMenu,
            })
            continue
        }

        if (canAccessPath(role, item.path, department)) {
            filtered.push(item)
        }
    }

    return filtered
}

/**
 * Filters navigationConfig items and collapsible sub-menus by RBAC permissions.
 */
export function getNavigationForRole(
    role?: Role | null,
    department?: string | null,
): NavigationTree[] {
    if (!role) {
        return []
    }

    return filterNavigationItems(
        navigationConfig,
        role,
        department ?? undefined,
    )
}

export async function getNavigation(
    session?: { role: Role; department?: string | null } | null,
): Promise<NavigationTree[]> {
    if (!session) {
        return []
    }
    return getNavigationForRole(session.role, session.department)
}
