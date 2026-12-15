'use client'

import { useEffect, useState, useCallback, type ReactNode } from 'react'
import Link from 'next/link'
import { PiKeyDuotone } from 'react-icons/pi'
import classNames from '@/utils/classNames'
import { HEADER_HEIGHT } from '@/constants/theme.constant'
import GlobalTraceSearch from '@/components/erp/GlobalTraceSearch'
import Badge from '@/components/ui/Badge'
import Tooltip from '@/components/ui/Tooltip'
import useCurrentSession from '@/utils/hooks/useCurrentSession'
import type { CommonProps } from '@/@types/common'

interface HeaderProps extends CommonProps {
    headerStart?: ReactNode
    headerEnd?: ReactNode
    headerMiddle?: ReactNode
    container?: boolean
    wrapperClass?: string
    showTraceSearch?: boolean
}

const Header = (props: HeaderProps) => {
    const {
        headerStart,
        headerEnd,
        headerMiddle,
        className,
        container,
        wrapperClass,
        showTraceSearch = true,
    } = props

    const { session } = useCurrentSession()
    const isSuperAdmin = session?.role === 'SUPER_ADMIN'
    const [pendingResetCount, setPendingResetCount] = useState(0)

    const fetchPendingResetCount = useCallback(async () => {
        if (!isSuperAdmin) {
            setPendingResetCount(0)
            return
        }
        try {
            const res = await fetch(
                '/api/users/reset-requests?status=PENDING&pageSize=1',
                { cache: 'no-store' },
            )
            if (!res.ok) {
                return
            }
            const json = (await res.json()) as {
                ok?: boolean
                meta?: { total?: number }
                data?: unknown[]
            }
            const total =
                typeof json?.meta?.total === 'number'
                    ? json.meta.total
                    : Array.isArray(json?.data)
                      ? json.data.length
                      : 0
            setPendingResetCount(total)
        } catch {
            // Ignore transient network errors for header indicator
        }
    }, [isSuperAdmin])

    useEffect(() => {
        if (!isSuperAdmin) {
            setPendingResetCount(0)
            return
        }
        void fetchPendingResetCount()

        const onUpdated = () => {
            void fetchPendingResetCount()
        }
        window.addEventListener('mf:reset-requests-updated', onUpdated)
        return () => {
            window.removeEventListener('mf:reset-requests-updated', onUpdated)
        }
    }, [isSuperAdmin, fetchPendingResetCount])

    return (
        <header className={classNames('header', className)}>
            <div
                className={classNames(
                    'header-wrapper',
                    container && 'container mx-auto',
                    wrapperClass,
                )}
                style={{ height: HEADER_HEIGHT }}
            >
                <div className="header-action header-action-start flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                    {headerStart}
                    {showTraceSearch && <GlobalTraceSearch />}
                </div>
                {headerMiddle && (
                    <div className="header-action header-action-middle flex items-center gap-3">
                        {headerMiddle}
                    </div>
                )}
                <div className="header-action header-action-end flex shrink-0 items-center gap-2">
                    {isSuperAdmin && (
                        <Tooltip title="Pending password resets">
                            <Link
                                href="/admin/users"
                                aria-label="Pending password reset requests"
                                className="inline-flex h-11 w-11 sm:h-9 sm:w-9 cursor-pointer touch-manipulation items-center justify-center rounded-lg border border-gray-200 bg-white text-lg text-gray-600 transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                            >
                                {pendingResetCount > 0 ? (
                                    <Badge
                                        data-testid="header-reset-badge"
                                        content={pendingResetCount}
                                        badgeStyle={{ top: '-4px', right: '-6px' }}
                                    >
                                        <PiKeyDuotone aria-hidden="true" />
                                    </Badge>
                                ) : (
                                    <PiKeyDuotone aria-hidden="true" />
                                )}
                            </Link>
                        </Tooltip>
                    )}
                    {headerEnd}
                </div>
            </div>
        </header>
    )
}

export default Header
