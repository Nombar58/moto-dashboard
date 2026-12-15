'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { PiListDuotone } from 'react-icons/pi'
import classNames from '@/utils/classNames'
import navigationIcon from '@/configs/navigation-icon.config'
import useNavigation from '@/utils/hooks/useNavigation'
import useCurrentSession from '@/utils/hooks/useCurrentSession'
import type { NavigationTree } from '@/@types/navigation'

interface QuickNavItem {
    key: string
    path: string
    title: string
    icon: string
}

const ROLE_PRIORITY: Record<string, string[]> = {
    SUPER_ADMIN: ['executiveDashboard', 'store', 'production', 'qa'],
    EXECUTIVE: ['executiveDashboard', 'productionPlan', 'store', 'qa'],
    PLANNER: ['executiveDashboard', 'productionPlan', 'purchase', 'production'],
    PURCHASE: ['deptPurchase', 'purchase', 'productionPlan', 'traceability'],
    STORE: ['deptStore', 'store', 'production', 'traceability'],
    PRODUCTION: ['deptProduction', 'production', 'store', 'qa'],
    QA: ['deptQa', 'qa', 'production', 'traceability'],
}

function isAllowed(item: NavigationTree, role?: string): boolean {
    if (!item.authority || item.authority.length === 0) {
        return true
    }
    if (!role) {
        return false
    }
    return item.authority.includes(role)
}

function getMobileLabel(item: NavigationTree): string {
    if (
        item.key === 'executiveDashboard' ||
        item.key.startsWith('dept')
    ) {
        return 'Dashboard'
    }
    return item.title
}

function collectCandidateItems(
    tree: NavigationTree[],
    role?: string,
): Map<string, QuickNavItem> {
    const map = new Map<string, QuickNavItem>()

    for (const node of tree) {
        if (!isAllowed(node, role)) {
            continue
        }
        if (node.path) {
            map.set(node.key, {
                key: node.key,
                path: node.path,
                title: getMobileLabel(node),
                icon: node.icon,
            })
        }
        if (Array.isArray(node.subMenu)) {
            for (const sub of node.subMenu) {
                if (isAllowed(sub, role) && sub.path) {
                    map.set(sub.key, {
                        key: sub.key,
                        path: sub.path,
                        title: getMobileLabel(sub),
                        icon: sub.icon,
                    })
                }
            }
        }
    }

    return map
}

export default function MobileBottomNav() {
    const pathname = usePathname()
    const { session } = useCurrentSession()
    const { navigationTree } = useNavigation()

    const candidates = collectCandidateItems(navigationTree, session?.role)
    const preferredOrder =
        (session?.role && ROLE_PRIORITY[session.role]) ?? [
            'executiveDashboard',
            'store',
            'production',
            'traceability',
        ]

    const quickItems: QuickNavItem[] = []
    for (const key of preferredOrder) {
        const found = candidates.get(key)
        if (found && !quickItems.some((item) => item.key === found.key)) {
            quickItems.push(found)
        }
        if (quickItems.length === 4) {
            break
        }
    }

    if (quickItems.length < 4) {
        for (const item of candidates.values()) {
            if (
                item.key !== 'profile' &&
                !quickItems.some((existing) => existing.key === item.key)
            ) {
                quickItems.push(item)
            }
            if (quickItems.length === 4) {
                break
            }
        }
    }

    const handleOpenMenu = () => {
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('mf:open-mobile-nav'))
        }
    }

    return (
        <nav
            aria-label="Mobile navigation"
            className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-gray-700 dark:bg-gray-900/95 lg:hidden print:hidden"
        >
            <div className="mx-auto flex items-stretch justify-around px-1">
                {quickItems.map((item) => {
                    const isActive =
                        pathname === item.path ||
                        pathname.startsWith(`${item.path}/`)
                    const iconEl = navigationIcon[item.icon] ?? null
                    return (
                        <Link
                            key={item.key}
                            href={item.path}
                            aria-current={isActive ? 'page' : undefined}
                            className={classNames(
                                'relative flex min-h-[54px] min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] font-semibold transition-colors',
                                isActive
                                    ? 'text-primary'
                                    : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100',
                            )}
                        >
                            {isActive && (
                                <span
                                    aria-hidden="true"
                                    className="absolute top-0 h-0.5 w-8 rounded-full bg-primary"
                                />
                            )}
                            <span
                                aria-hidden="true"
                                className="text-xl leading-none"
                            >
                                {iconEl}
                            </span>
                            <span className="max-w-full truncate">
                                {item.title}
                            </span>
                        </Link>
                    )
                })}

                <button
                    type="button"
                    aria-label="Open full navigation menu"
                    onClick={handleOpenMenu}
                    className="flex min-h-[54px] min-w-0 flex-1 cursor-pointer touch-manipulation flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] font-semibold text-gray-500 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                >
                    <span aria-hidden="true" className="text-xl leading-none">
                        <PiListDuotone />
                    </span>
                    <span className="max-w-full truncate">Menu</span>
                </button>
            </div>
        </nav>
    )
}
