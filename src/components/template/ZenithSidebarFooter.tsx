'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PiSignOutDuotone } from 'react-icons/pi'
import Tooltip from '@/components/ui/Tooltip'
import useCurrentSession from '@/utils/hooks/useCurrentSession'

export interface ZenithSidebarFooterProps {
    collapsed?: boolean
    onNavigate?: () => void
}

const ROLE_LABELS: Record<string, string> = {
    SUPER_ADMIN: 'Super Admin',
    EXECUTIVE: 'Executive',
    PLANNER: 'Planner',
    PURCHASE: 'Purchase',
    STORE: 'Store',
    PRODUCTION: 'Production',
    QA: 'QA',
}

function getInitials(name?: string | null): string {
    const trimmed = (name ?? '').trim()
    if (!trimmed) {
        return 'MF'
    }
    const parts = trimmed.split(/\s+/).filter(Boolean)
    if (parts.length === 1) {
        return parts[0].slice(0, 2).toUpperCase()
    }
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
}

const ZenithSidebarFooter = ({
    collapsed = false,
    onNavigate,
}: ZenithSidebarFooterProps) => {
    const router = useRouter()
    const { session, setSession } = useCurrentSession()

    const handleSignOut = async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' })
        } finally {
            setSession(null)
            router.replace('/login')
            router.refresh()
        }
    }

    const displayName = session?.fullName || session?.email || 'User'
    const roleLabel =
        (session?.role ? ROLE_LABELS[session.role] : undefined) ||
        session?.role ||
        'Operator'
    const initials = getInitials(displayName)

    if (collapsed) {
        return (
            <div className="mt-auto flex shrink-0 flex-col items-center gap-2 border-t border-gray-200/80 px-2 py-3 dark:border-gray-800/90">
                <Tooltip title={`${displayName} (${roleLabel})`} placement="right">
                    <Link
                        href="/profile"
                        onClick={onNavigate}
                        aria-label="Open profile"
                        className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-gray-900 text-xs font-bold text-white transition-opacity hover:opacity-90 dark:bg-gray-100 dark:text-gray-900"
                    >
                        {session?.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={session.avatarUrl}
                                alt={displayName}
                                className="h-full w-full object-cover"
                            />
                        ) : (
                            initials
                        )}
                    </Link>
                </Tooltip>
                <Tooltip title="Sign Out" placement="right">
                    <button
                        type="button"
                        aria-label="Sidebar sign out"
                        onClick={() => void handleSignOut()}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-200/60 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
                    >
                        <PiSignOutDuotone
                            aria-hidden="true"
                            className="text-lg"
                        />
                    </button>
                </Tooltip>
            </div>
        )
    }

    return (
        <div className="mt-auto flex shrink-0 items-center justify-between gap-2 border-t border-gray-200/80 px-3 py-3 dark:border-gray-800/90">
            <Link
                href="/profile"
                onClick={onNavigate}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 transition-colors hover:bg-gray-200/50 dark:hover:bg-gray-800/60"
            >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-900 text-xs font-bold text-white dark:bg-gray-100 dark:text-gray-900">
                    {session?.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={session.avatarUrl}
                            alt={displayName}
                            className="h-full w-full object-cover"
                        />
                    ) : (
                        initials
                    )}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-gray-900 dark:text-gray-100">
                        {displayName}
                    </span>
                    <span className="block truncate text-[11px] font-medium text-gray-500 dark:text-gray-400">
                        {roleLabel}
                    </span>
                </span>
            </Link>
            <Tooltip title="Sign Out" placement="top">
                <button
                    type="button"
                    aria-label="Sidebar sign out"
                    onClick={() => void handleSignOut()}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-200/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
                >
                    <PiSignOutDuotone aria-hidden="true" className="text-lg" />
                </button>
            </Tooltip>
        </div>
    )
}

export default ZenithSidebarFooter
