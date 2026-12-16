'use client'

import { useContext, useMemo } from 'react'
import { usePathname } from 'next/navigation'
import { PiCaretRightBold } from 'react-icons/pi'
import NavigationContext from '@/components/template/Navigation/NavigationContext'

interface CrumbMatch {
    parentTitle?: string
    title: string
}

/**
 * Compact header breadcrumb resolved from the active route and navigation tree.
 */
const HeaderBreadcrumb = () => {
    const pathname = usePathname()
    const navContext = useContext(NavigationContext)
    const navigationTree = navContext?.navigationTree ?? []

    const crumb = useMemo<CrumbMatch | null>(() => {
        if (!pathname) {
            return null
        }
        for (const item of navigationTree) {
            if (item.path && pathname === item.path) {
                return { title: item.title }
            }
            if (item.subMenu?.length) {
                for (const sub of item.subMenu) {
                    if (
                        sub.path &&
                        (pathname === sub.path ||
                            pathname.startsWith(`${sub.path}/`))
                    ) {
                        return {
                            parentTitle: item.title,
                            title: sub.title,
                        }
                    }
                }
            }
            if (item.path && pathname.startsWith(`${item.path}/`)) {
                return { title: item.title }
            }
        }
        return null
    }, [navigationTree, pathname])

    if (!crumb) {
        return null
    }

    return (
        <nav
            aria-label="Breadcrumb"
            className="hidden items-center gap-1.5 pl-1 text-xs font-medium text-gray-500 dark:text-gray-400 md:flex"
        >
            <span className="h-4 w-px bg-gray-200 dark:bg-gray-700" />
            {crumb.parentTitle && (
                <>
                    <span className="truncate">{crumb.parentTitle}</span>
                    <PiCaretRightBold
                        aria-hidden="true"
                        className="shrink-0 text-[10px] text-gray-400 dark:text-gray-500"
                    />
                </>
            )}
            <span className="truncate font-semibold text-gray-900 dark:text-gray-100">
                {crumb.title}
            </span>
        </nav>
    )
}

export default HeaderBreadcrumb
