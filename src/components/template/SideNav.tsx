'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { PiCaretLeftBold, PiCaretRightBold } from 'react-icons/pi'
import classNames from '@/utils/classNames'
import ScrollBar from '@/components/ui/ScrollBar'
import Logo from '@/components/template/Logo'
import ZenithSidebarNav from '@/components/template/ZenithSidebarNav'
import ZenithSidebarFooter from '@/components/template/ZenithSidebarFooter'
import useTheme from '@/utils/hooks/useTheme'
import useCurrentSession from '@/utils/hooks/useCurrentSession'
import useNavigation from '@/utils/hooks/useNavigation'
import { getDefaultRouteForRole } from '@/lib/auth/rbac'
import appConfig from '@/configs/app.config'
import {
    SIDE_NAV_WIDTH,
    SIDE_NAV_COLLAPSED_WIDTH,
    HEADER_HEIGHT,
} from '@/constants/theme.constant'
import type { Mode } from '@/@types/theme'
import type { PendingWorkItem } from '@/app/api/notifications/pending/route'
import { PENDING_WORK_UPDATED_EVENT } from '@/utils/pendingWork'

type SideNavProps = {
    translationSetup?: boolean
    background?: boolean
    className?: string
    contentClass?: string
    currentRouteKey?: string
    mode?: Mode
}

const sideNavStyle = {
    width: SIDE_NAV_WIDTH,
    minWidth: SIDE_NAV_WIDTH,
}

const sideNavCollapseStyle = {
    width: SIDE_NAV_COLLAPSED_WIDTH,
    minWidth: SIDE_NAV_COLLAPSED_WIDTH,
}

function mapPendingItemsToNavBadges(
    items: PendingWorkItem[],
): Record<string, number> {
    const badges: Record<string, number> = {}
    for (const item of items) {
        if (
            item.id === 'pending-requisitions' ||
            item.id === 'unputaway-rm'
        ) {
            badges.store = (badges.store ?? 0) + item.count
        } else if (item.id === 'pending-qa' || item.id === 'pending-coa') {
            badges.qa = (badges.qa ?? 0) + item.count
        } else if (item.id === 'urgent-so') {
            badges.purchase = (badges.purchase ?? 0) + item.count
        } else if (item.id === 'password-resets') {
            badges.adminUsers = (badges.adminUsers ?? 0) + item.count
        }
    }
    return badges
}

const SideNav = ({ background = true, className, contentClass, mode }: SideNavProps) => {
    const pathname = usePathname() || ''
    const { navigationTree } = useNavigation()
    const { session } = useCurrentSession()

    const defaultMode = useTheme((state) => state.mode)
    const direction = useTheme((state) => state.direction)
    const sideNavCollapse = useTheme((state) => state.layout.sideNavCollapse)
    const setSideNavCollapse = useTheme((state) => state.setSideNavCollapse)

    const [badgeCounts, setBadgeCounts] = useState<Record<string, number>>({})

    const userAuthority = session?.role ? [session.role] : []
    const entryPath = session
        ? getDefaultRouteForRole(session.role, session.department)
        : appConfig.authenticatedEntryPath

    const fetchBadgeCounts = useCallback(async () => {
        if (!session) {
            setBadgeCounts({})
            return
        }
        try {
            const res = await fetch('/api/notifications/pending', {
                cache: 'no-store',
            })
            if (!res?.ok) {
                return
            }
            const json = (await res.json()) as {
                ok?: boolean
                data?: { items?: PendingWorkItem[] }
            }
            if (json?.ok && Array.isArray(json.data?.items)) {
                setBadgeCounts(mapPendingItemsToNavBadges(json.data.items))
            }
        } catch {
            // Ignore transient network errors for sidebar badges
        }
    }, [session])

    useEffect(() => {
        void fetchBadgeCounts()
    }, [fetchBadgeCounts, pathname])

    useEffect(() => {
        const onUpdated = () => {
            void fetchBadgeCounts()
        }
        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                void fetchBadgeCounts()
            }
        }
        window.addEventListener(PENDING_WORK_UPDATED_EVENT, onUpdated)
        window.addEventListener('mf:reset-requests-updated', onUpdated)
        window.addEventListener('focus', onUpdated)
        document.addEventListener('visibilitychange', onVisibilityChange)
        return () => {
            window.removeEventListener(PENDING_WORK_UPDATED_EVENT, onUpdated)
            window.removeEventListener('mf:reset-requests-updated', onUpdated)
            window.removeEventListener('focus', onUpdated)
            document.removeEventListener('visibilitychange', onVisibilityChange)
        }
    }, [fetchBadgeCounts])

    return (
        <aside
            style={sideNavCollapse ? sideNavCollapseStyle : sideNavStyle}
            className={classNames(
                'side-nav hidden lg:flex flex-col',
                background && 'side-nav-bg',
                !sideNavCollapse && 'side-nav-expand',
                className,
            )}
        >
            {/* Floating circular collapse handle straddling right edge */}
            <button
                type="button"
                aria-label={
                    sideNavCollapse ? 'Expand sidebar' : 'Collapse sidebar'
                }
                aria-pressed={sideNavCollapse}
                onClick={() => setSideNavCollapse(!sideNavCollapse)}
                className="absolute -right-3 top-[72px] z-30 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-xs transition-colors hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400 dark:hover:border-gray-600 dark:hover:text-gray-100"
            >
                {sideNavCollapse ? (
                    <PiCaretRightBold aria-hidden="true" className="text-xs" />
                ) : (
                    <PiCaretLeftBold aria-hidden="true" className="text-xs" />
                )}
            </button>

            <Link
                href={entryPath}
                className={classNames(
                    'side-nav-header flex shrink-0 items-center border-b border-gray-200/75 dark:border-gray-800/80',
                    sideNavCollapse ? 'justify-center px-2' : 'px-4',
                )}
                style={{ height: HEADER_HEIGHT }}
            >
                <Logo
                    imgClass="max-h-9"
                    mode={mode || defaultMode}
                    type={sideNavCollapse ? 'streamline' : 'full'}
                    logoWidth={34}
                    logoHeight={34}
                />
            </Link>

            <div className={classNames('side-nav-content px-3 py-3', contentClass)}>
                <ScrollBar style={{ height: '100%' }} direction={direction}>
                    <ZenithSidebarNav
                        collapsed={sideNavCollapse}
                        navigationTree={navigationTree}
                        currentPath={pathname}
                        userAuthority={userAuthority}
                        badgeCounts={badgeCounts}
                    />
                </ScrollBar>
            </div>

            <ZenithSidebarFooter collapsed={sideNavCollapse} />
        </aside>
    )
}

export default SideNav
