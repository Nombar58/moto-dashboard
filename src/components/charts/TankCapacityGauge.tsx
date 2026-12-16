'use client'

import dynamic from 'next/dynamic'
import type { ApexOptions } from 'apexcharts'
import classNames from 'classnames'
import { PiCylinderDuotone } from 'react-icons/pi'
import type { TankCapacitySnapshot } from '@/lib/domain/dashboards'
import { formatKg } from './format'
import useApexChartTheme, {
    type ApexChartThemeTokens,
} from './useApexChartTheme'

const ReactApexChart = dynamic(() => import('react-apexcharts'), {
    ssr: false,
})

export interface TankCapacityGaugeProps {
    tanks: TankCapacitySnapshot[]
    className?: string
}

type TankAlertLevel = 'critical' | 'warning' | 'normal'

function getTankLevel(
    utilizationPct: number,
    palette: ApexChartThemeTokens['palette'],
): {
    level: TankAlertLevel
    color: string
    badgeClass: string
    badgeLabel: string
} {
    if (utilizationPct >= 95) {
        return {
            level: 'critical',
            color: palette.danger,
            badgeClass: 'bg-error-subtle text-error border-error/20',
            badgeLabel: 'CRITICAL',
        }
    }
    if (utilizationPct >= 80) {
        return {
            level: 'warning',
            color: palette.warning,
            badgeClass: 'bg-warning-subtle text-warning border-warning/20',
            badgeLabel: 'HIGH',
        }
    }
    return {
        level: 'normal',
        color: palette.primary,
        badgeClass: 'bg-primary-subtle text-primary border-primary/20',
        badgeLabel: 'OK',
    }
}

function buildRadialOptions(
    color: string,
    label: string,
    pctDisplay: string,
    chartTheme: ApexChartThemeTokens,
): ApexOptions {
    return {
        chart: {
            type: 'radialBar',
            sparkline: { enabled: true },
            foreColor: chartTheme.foreColor,
        },
        theme: { mode: chartTheme.mode },
        colors: [color],
        plotOptions: {
            radialBar: {
                startAngle: -135,
                endAngle: 135,
                hollow: { size: '64%' },
                track: { background: chartTheme.trackColor },
                dataLabels: {
                    name: {
                        show: false,
                    },
                    value: {
                        show: true,
                        fontSize: '16px',
                        fontWeight: 700,
                        fontFamily: 'var(--font-mono, monospace)',
                        color: chartTheme.valueColor,
                        offsetY: 6,
                        formatter: () => pctDisplay,
                    },
                },
            },
        },
        labels: [label],
    }
}

export function TankCapacityGauge({
    tanks,
    className,
}: TankCapacityGaugeProps) {
    const chartTheme = useApexChartTheme()
    const totalCurrentKg = tanks.reduce((s, t) => s + t.currentKg, 0)
    const totalCapacityKg = tanks.reduce((s, t) => s + t.capacityKg, 0)

    return (
        <section
            aria-label="Live Tank Capacity Gauges"
            className={`rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 ${className ?? ''}`}
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                    >
                        <PiCylinderDuotone />
                    </span>
                    <div>
                        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Live Tank Capacity
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            TANK-01..04 oil balance
                        </p>
                    </div>
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums text-gray-600 dark:text-gray-300">
                    {formatKg(totalCurrentKg)} / {formatKg(totalCapacityKg)} kg
                </span>
            </div>

            {tanks.length === 0 ? (
                <div className="flex h-[200px] items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-700">
                    No tanks configured
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-3">
                    {tanks.map((tank) => {
                        const meta = getTankLevel(
                            tank.utilizationPct,
                            chartTheme.palette,
                        )
                        const pctValue = Math.min(
                            100,
                            Math.max(0, tank.utilizationPct),
                        )
                        const pctDisplay = Number.isFinite(tank.utilizationPct)
                            ? `${tank.utilizationPct.toFixed(1)}%`
                            : '—'

                        return (
                            <div
                                key={tank.code}
                                data-testid={`tank-status-${tank.code}`}
                                data-level={meta.level}
                                className="rounded-lg border border-gray-200 p-2.5 dark:border-gray-700"
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                        {tank.code}
                                    </span>
                                    <span
                                        className={classNames(
                                            'rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide',
                                            meta.badgeClass,
                                        )}
                                    >
                                        {meta.badgeLabel}
                                    </span>
                                </div>

                                <div className="my-1">
                                    <ReactApexChart
                                        type="radialBar"
                                        height={120}
                                        options={buildRadialOptions(
                                            meta.color,
                                            meta.badgeLabel,
                                            pctDisplay,
                                            chartTheme,
                                        )}
                                        series={[pctValue]}
                                    />
                                </div>

                                <div className="space-y-0.5 text-center font-mono text-[11px] tabular-nums">
                                    <div className="font-semibold text-gray-900 dark:text-gray-100">
                                        {formatKg(tank.currentKg)} /{' '}
                                        {formatKg(tank.capacityKg)} kg
                                    </div>
                                    <div className="text-gray-500 dark:text-gray-400">
                                        Avail {formatKg(tank.availableKg)} kg
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </section>
    )
}

export default TankCapacityGauge
