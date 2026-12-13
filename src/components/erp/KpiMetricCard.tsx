'use client'

import type { ReactNode } from 'react'
import classNames from 'classnames'
import { PiTrendUpDuotone, PiTrendDownDuotone } from 'react-icons/pi'

export type KpiTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral'

export interface KpiMetricCardProps {
    icon: ReactNode
    label: string
    value: string | number
    unit?: string
    deltaPct?: number
    tone?: KpiTone
    className?: string
}

const TONE_BADGE_CLASSES: Record<KpiTone, string> = {
    primary: 'bg-primary-subtle text-primary',
    success: 'bg-success-subtle text-success',
    warning: 'bg-warning-subtle text-warning',
    danger: 'bg-error-subtle text-error',
    neutral: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-200',
}

/**
 * Compact icon-first KPI card with tabular-nums metric display.
 */
export function KpiMetricCard({
    icon,
    label,
    value,
    unit,
    deltaPct,
    tone = 'primary',
    className,
}: KpiMetricCardProps) {
    const isPositiveDelta = typeof deltaPct === 'number' && deltaPct >= 0

    return (
        <div
            className={classNames(
                'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800',
                className,
            )}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <div
                        aria-hidden="true"
                        className={classNames(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xl',
                            TONE_BADGE_CLASSES[tone],
                        )}
                    >
                        {icon}
                    </div>
                    <div className="min-w-0">
                        <div className="truncate text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            {label}
                        </div>
                        <div className="mt-1 flex items-baseline gap-1.5">
                            <span className="font-mono text-2xl font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                {value}
                            </span>
                            {unit && (
                                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                                    {unit}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
                {typeof deltaPct === 'number' && (
                    <span
                        className={classNames(
                            'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums',
                            isPositiveDelta
                                ? 'bg-success-subtle text-success'
                                : 'bg-error-subtle text-error',
                        )}
                    >
                        <span aria-hidden="true" className="text-sm">
                            {isPositiveDelta ? (
                                <PiTrendUpDuotone />
                            ) : (
                                <PiTrendDownDuotone />
                            )}
                        </span>
                        <span>
                            {isPositiveDelta ? `+${deltaPct}%` : `${deltaPct}%`}
                        </span>
                    </span>
                )}
            </div>
        </div>
    )
}

export default KpiMetricCard
