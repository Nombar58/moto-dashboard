'use client'

import { useEffect, useState } from 'react'

const MOBILE_MEDIA_QUERY = '(max-width: 767px)'

/**
 * Tracks mobile viewport (< 768px) via matchMedia.
 * Defaults to false during SSR and in environments without matchMedia (e.g. default jsdom)
 * so desktop table assertions in unit tests stay deterministic.
 */
export function useIsMobileViewport(): boolean {
    const [isMobile, setIsMobile] = useState(false)

    useEffect(() => {
        if (
            typeof window === 'undefined' ||
            typeof window.matchMedia !== 'function'
        ) {
            return
        }

        const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY)
        const sync = () => {
            setIsMobile(mediaQuery.matches)
        }
        sync()

        if (typeof mediaQuery.addEventListener === 'function') {
            mediaQuery.addEventListener('change', sync)
            return () => mediaQuery.removeEventListener('change', sync)
        }

        mediaQuery.addListener(sync)
        return () => mediaQuery.removeListener(sync)
    }, [])

    return isMobile
}

export default useIsMobileViewport
