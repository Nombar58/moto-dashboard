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
    primary: 'bg-primary-subtle text-primary ring-1 ring-inset ring-primary/15',
    success: 'bg-success-subtle text-success ring-1 ring-inset ring-success/20',
    warning: 'bg-warning-subtle text-warning ring-1 ring-inset ring-warning/20',
    danger: 'bg-error-subtle text-error ring-1 ring-inset ring-error/20',
    neutral:
        'bg-gray-100 text-gray-600 ring-1 ring-inset ring-gray-200/80 dark:bg-gray-700 dark:text-gray-200 dark:ring-gray-600/60',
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
    const valueStr = String(value)
    const isLongValue = valueStr.length >= 10
    const isMediumValue = !isLongValue && valueStr.length >= 7
    const valueSizeClass = isLongValue
        ? 'text-[clamp(0.95rem,1.25vw,1.25rem)] leading-tight'
        : isMediumValue
          ? 'text-[clamp(1.1rem,1.5vw,1.4rem)] leading-tight'
          : 'text-[clamp(1.25rem,1.75vw,1.5rem)] leading-tight'
    const stackUnit = Boolean(unit && (isLongValue || unit.length > 10))

    return (
        <div
            className={classNames(
                'rounded-xl border border-gray-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:border-gray-300 hover:shadow-sm dark:border-gray-700/80 dark:bg-gray-800/90 dark:hover:border-gray-600',
                className,
            )}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                        aria-hidden="true"
                        className={classNames(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg sm:h-10 sm:w-10 sm:text-xl',
                            TONE_BADGE_CLASSES[tone],
                        )}
                    >
                        {icon}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-semibold uppercase tracking-wide text-gray-500 sm:text-xs dark:text-gray-400">
                            {label}
                        </div>
                        {stackUnit ? (
                            <div className="mt-1 min-w-0">
                                <div
                                    title={valueStr}
                                    className={classNames(
                                        'truncate whitespace-nowrap font-mono font-bold tabular-nums text-gray-900 dark:text-gray-100',
                                        valueSizeClass,
                                    )}
                                >
                                    {value}
                                </div>
                                <div
                                    title={unit}
                                    className="mt-0.5 truncate whitespace-nowrap text-[11px] font-semibold leading-snug text-gray-500 sm:text-xs dark:text-gray-400"
                                >
                                    {unit}
                                </div>
                            </div>
                        ) : (
                            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                <span
                                    title={valueStr}
                                    className={classNames(
                                        'whitespace-nowrap font-mono font-bold tabular-nums text-gray-900 dark:text-gray-100',
                                        valueSizeClass,
                                    )}
                                >
                                    {value}
                                </span>
                                {unit && (
                                    <span className="whitespace-nowrap text-[11px] font-semibold text-gray-500 sm:text-xs dark:text-gray-400">
                                        {unit}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                </div>
                {typeof deltaPct === 'number' && (
                    <span
                        className={classNames(
                            'inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums',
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
