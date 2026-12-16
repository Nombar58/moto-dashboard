'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { PiCheckCircleDuotone, PiXDuotone } from 'react-icons/pi'
import Button from '@/components/ui/Button'

export interface WorkflowBannerAction {
    label: string
    icon?: ReactNode
    href?: string
    onClick?: () => void
    tone?: 'primary' | 'neutral'
}

export interface WorkflowActionBannerProps {
    message: string
    actions?: WorkflowBannerAction[]
    onDismiss: () => void
}

/**
 * Guided post-save banner surfacing immediate cross-tab / cross-module next steps.
 */
export function WorkflowActionBanner({
    message,
    actions,
    onDismiss,
}: WorkflowActionBannerProps) {
    return (
        <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success-subtle px-4 py-2.5 text-sm text-success dark:border-success/25"
        >
            <div className="flex min-w-0 items-center gap-2.5">
                <PiCheckCircleDuotone
                    aria-hidden="true"
                    className="shrink-0 text-xl"
                />
                <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {message}
                </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                {actions?.map((action) =>
                    action.href ? (
                        <Link
                            key={action.label}
                            href={action.href}
                            className={
                                action.tone === 'primary'
                                    ? 'inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-neutral transition-colors hover:bg-primary-mild'
                                    : 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 transition-colors hover:border-primary hover:text-primary dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200'
                            }
                        >
                            {action.icon}
                            <span>{action.label}</span>
                        </Link>
                    ) : (
                        <Button
                            key={action.label}
                            size="xs"
                            variant={
                                action.tone === 'primary' ? 'solid' : 'default'
                            }
                            icon={action.icon}
                            onClick={action.onClick}
                        >
                            {action.label}
                        </Button>
                    ),
                )}
                <button
                    type="button"
                    aria-label="Dismiss message"
                    onClick={onDismiss}
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-black/5 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100"
                >
                    <PiXDuotone aria-hidden="true" className="text-base" />
                </button>
            </div>
        </div>
    )
}

export default WorkflowActionBanner
