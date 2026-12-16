'use client'

import { useCallback, useEffect, useState } from 'react'

export const URL_TAB_CHANGE_EVENT = 'mf:url-tab-change'

/**
 * Syncs a module's active tab with the `?tab=` URL query parameter without triggering
 * Next.js static prerender Suspense requirements.
 */
export function useUrlTabState<T extends string>(
    validTabs: readonly T[],
    defaultTab: T,
): [T, (next: T) => void] {
    const [activeTab, setActiveTabState] = useState<T>(defaultTab)

    const syncFromLocation = useCallback(() => {
        if (typeof window === 'undefined') {
            return
        }
        const raw = new URLSearchParams(window.location.search).get('tab')
        if (raw && validTabs.includes(raw as T)) {
            setActiveTabState(raw as T)
        }
    }, [validTabs])

    useEffect(() => {
        syncFromLocation()

        const onPopState = () => {
            syncFromLocation()
        }
        const onTabEvent = (e: Event) => {
            const detail = (e as CustomEvent<{ href?: string }>).detail
            if (detail?.href && typeof window !== 'undefined') {
                const targetUrl = new URL(detail.href, window.location.origin)
                if (targetUrl.pathname === window.location.pathname) {
                    const nextTab = targetUrl.searchParams.get('tab')
                    if (nextTab && validTabs.includes(nextTab as T)) {
                        setActiveTabState(nextTab as T)
                    }
                    return
                }
            }
            syncFromLocation()
        }

        window.addEventListener('popstate', onPopState)
        window.addEventListener(URL_TAB_CHANGE_EVENT, onTabEvent)
        return () => {
            window.removeEventListener('popstate', onPopState)
            window.removeEventListener(URL_TAB_CHANGE_EVENT, onTabEvent)
        }
    }, [syncFromLocation, validTabs])

    const setTab = useCallback((next: T) => {
        setActiveTabState(next)
        if (typeof window === 'undefined') {
            return
        }
        const url = new URL(window.location.href)
        url.searchParams.set('tab', next)
        window.history.replaceState(
            window.history.state,
            '',
            `${url.pathname}${url.search}${url.hash}`,
        )
    }, [])

    return [activeTab, setTab]
}

/**
 * Navigates to a route/tab and notifies already-mounted modules if the pathname matches.
 */
export function navigateWithTab(
    router: { push: (href: string) => void },
    href: string,
): void {
    if (typeof window !== 'undefined') {
        const target = new URL(href, window.location.origin)
        if (target.pathname === window.location.pathname) {
            window.history.replaceState(
                window.history.state,
                '',
                `${target.pathname}${target.search}${target.hash}`,
            )
            window.dispatchEvent(
                new CustomEvent(URL_TAB_CHANGE_EVENT, { detail: { href } }),
            )
            return
        }
    }
    router.push(href)
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent(URL_TAB_CHANGE_EVENT, { detail: { href } }),
        )
    }
}
