'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
    PiArrowRightDuotone,
    PiBellDuotone,
    PiCheckCircleDuotone,
} from 'react-icons/pi'
import Badge from '@/components/ui/Badge'
import Tooltip from '@/components/ui/Tooltip'
import useCurrentSession from '@/utils/hooks/useCurrentSession'
import withHeaderItem from '@/utils/hoc/withHeaderItem'
import { navigateWithTab } from '@/utils/hooks/useUrlTabState'
import { PENDING_WORK_UPDATED_EVENT } from '@/utils/pendingWork'
import type {
    PendingWorkItem,
    PendingWorkTone,
} from '@/app/api/notifications/pending/route'

const TONE_DOT_CLASSES: Record<PendingWorkTone, string> = {
    danger: 'bg-error',
    warning: 'bg-warning',
    primary: 'bg-primary',
}

const TONE_PILL_CLASSES: Record<PendingWorkTone, string> = {
    danger: 'bg-error-subtle text-error',
    warning: 'bg-warning-subtle text-warning',
    primary: 'bg-primary-subtle text-primary',
}

const _PendingWorkBell = () => {
    const router = useRouter()
    const pathname = usePathname()
    const { session } = useCurrentSession()

    const [open, setOpen] = useState(false)
    const [items, setItems] = useState<PendingWorkItem[]>([])
    const [totalCount, setTotalCount] = useState(0)
    const containerRef = useRef<HTMLDivElement>(null)

    const fetchPending = useCallback(async () => {
        if (!session) {
            setItems([])
            setTotalCount(0)
            return
        }
        try {
            const res = await fetch('/api/notifications/pending', {
                cache: 'no-store',
            })
            if (!res.ok) {
                return
            }
            const json = (await res.json()) as {
                ok?: boolean
                data?: {
                    totalCount?: number
                    items?: PendingWorkItem[]
                }
            }
            if (json?.ok && json.data) {
                setItems(Array.isArray(json.data.items) ? json.data.items : [])
                setTotalCount(
                    typeof json.data.totalCount === 'number'
                        ? json.data.totalCount
                        : 0,
                )
            }
        } catch {
            // Ignore transient network errors for header indicator
        }
    }, [session])

    useEffect(() => {
        void fetchPending()
    }, [fetchPending, pathname])

    useEffect(() => {
        const onUpdated = () => {
            void fetchPending()
        }
        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                void fetchPending()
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
    }, [fetchPending])

    useEffect(() => {
        if (!open) {
            return
        }
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setOpen(false)
            }
        }
        const onClickOutside = (e: MouseEvent) => {
            if (
                containerRef.current &&
                !containerRef.current.contains(e.target as Node)
            ) {
                setOpen(false)
            }
        }
        document.addEventListener('keydown', onKeyDown)
        document.addEventListener('mousedown', onClickOutside)
        return () => {
            document.removeEventListener('keydown', onKeyDown)
            document.removeEventListener('mousedown', onClickOutside)
        }
    }, [open])

    const handleSelectItem = (href: string) => {
        setOpen(false)
        navigateWithTab(router, href)
    }

    return (
        <div ref={containerRef} className="relative flex items-center">
            <Tooltip title="งานค้างตามสิทธิ์ (Pending Work)">
                <button
                    type="button"
                    aria-label="Pending work notifications"
                    aria-expanded={open}
                    aria-haspopup="dialog"
                    onClick={() => {
                        if (!open) {
                            void fetchPending()
                        }
                        setOpen((prev) => !prev)
                    }}
                    className="inline-flex h-11 w-11 sm:h-9 sm:w-9 cursor-pointer touch-manipulation items-center justify-center rounded-xl border border-gray-200/80 bg-gray-50/80 text-lg text-gray-600 transition-all duration-200 hover:border-primary/40 hover:bg-primary-subtle hover:text-primary dark:border-gray-700/80 dark:bg-gray-800/80 dark:text-gray-300 dark:hover:border-primary/40 dark:hover:bg-gray-700/80"
                >
                    {totalCount > 0 ? (
                        <Badge
                            data-testid="pending-work-badge"
                            content={totalCount}
                            badgeStyle={{ top: '-4px', right: '-6px' }}
                        >
                            <PiBellDuotone aria-hidden="true" />
                        </Badge>
                    ) : (
                        <PiBellDuotone aria-hidden="true" />
                    )}
                </button>
            </Tooltip>

            {open && (
                <div
                    role="dialog"
                    aria-label="Pending Work Queue"
                    className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-gray-200 bg-white p-3 shadow-xl dark:border-gray-700 dark:bg-gray-900"
                >
                    <div className="mb-2 flex items-center justify-between border-b border-gray-100 pb-2 dark:border-gray-800">
                        <span className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-gray-100">
                            Pending Work Queue
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-gray-500 dark:text-gray-400">
                            {totalCount} items
                        </span>
                    </div>

                    {items.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-1.5 py-6 text-center text-xs text-gray-500 dark:text-gray-400">
                            <PiCheckCircleDuotone
                                aria-hidden="true"
                                className="text-2xl text-success"
                            />
                            <span>ไม่มีงานค้างเร่งด่วน</span>
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            {items.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => handleSelectItem(item.href)}
                                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-transparent px-2.5 py-2 text-left text-xs transition-colors hover:border-gray-200 hover:bg-gray-50 dark:hover:border-gray-700 dark:hover:bg-gray-800/80"
                                >
                                    <span className="flex min-w-0 items-center gap-2">
                                        <span
                                            className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT_CLASSES[item.tone]}`}
                                        />
                                        <span className="truncate font-semibold text-gray-800 dark:text-gray-100">
                                            {item.label}
                                        </span>
                                    </span>
                                    <span className="flex shrink-0 items-center gap-1.5">
                                        <span
                                            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${TONE_PILL_CLASSES[item.tone]}`}
                                        >
                                            {item.count}
                                        </span>
                                        <PiArrowRightDuotone
                                            aria-hidden="true"
                                            className="text-gray-400"
                                        />
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}

const PendingWorkBell = withHeaderItem(_PendingWorkBell)

export default PendingWorkBell
