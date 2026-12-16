'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import type { ApexOptions } from 'apexcharts'
import { PiSnowflakeDuotone } from 'react-icons/pi'
import type { ColdCabinetSnapshot } from '@/lib/domain/dashboards'
import { formatKg } from './format'
import useApexChartTheme from './useApexChartTheme'

const ReactApexChart = dynamic(() => import('react-apexcharts'), {
    ssr: false,
})

export interface ColdCabinetBarsProps {
    cabinets: ColdCabinetSnapshot[]
    className?: string
}

export function ColdCabinetBars({
    cabinets,
    className,
}: ColdCabinetBarsProps) {
    const chartTheme = useApexChartTheme()
    const totalColdKg = cabinets.reduce((s, c) => s + c.currentKg, 0)
    const totalLots = cabinets.reduce((s, c) => s + c.activeLotCount, 0)
    const maxScaleKg = Math.max(
        1,
        ...cabinets.map((c) => Math.max(c.currentKg, c.putAwayKg * 0.35)),
    )

    const categories = useMemo(() => cabinets.map((c) => c.code), [cabinets])

    const series = useMemo(
        () => [
            {
                name: 'Current Stock (kg)',
                data: cabinets.map((c) => c.currentKg),
            },
        ],
        [cabinets],
    )

    const options = useMemo<ApexOptions>(
        () => ({
            chart: {
                type: 'bar',
                toolbar: { show: false },
                foreColor: chartTheme.foreColor,
            },
            theme: { mode: chartTheme.mode },
            colors: [chartTheme.palette.secondary],
            grid: { borderColor: chartTheme.gridColor },
            plotOptions: {
                bar: {
                    horizontal: true,
                    barHeight: '55%',
                    borderRadius: 4,
                },
            },
            dataLabels: { enabled: false },
            xaxis: {
                categories,
                labels: {
                    formatter: (val: string) => {
                        const n = Number(val)
                        return Number.isFinite(n) ? formatKg(n) : val
                    },
                },
            },
            tooltip: {
                theme: chartTheme.mode,
                y: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? `${formatKg(val)} kg` : '—',
                },
            },
        }),
        [categories, chartTheme],
    )

    return (
        <section
            aria-label="Cold Cabinet Occupancy"
            className={`rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 ${className ?? ''}`}
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                    >
                        <PiSnowflakeDuotone />
                    </span>
                    <div>
                        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Cold Cabinet Occupancy
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            CS-001..003 active RM stock &amp; lots
                        </p>
                    </div>
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums text-gray-600 dark:text-gray-300">
                    {formatKg(totalColdKg)} kg · {totalLots}{' '}
                    {totalLots === 1 ? 'lot' : 'lots'}
                </span>
            </div>

            {cabinets.length === 0 ? (
                <div className="flex h-[200px] items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-700">
                    No cold cabinets configured
                </div>
            ) : (
                <div className="space-y-3">
                    <ReactApexChart
                        type="bar"
                        height={150}
                        options={options}
                        series={series}
                    />
                    <div className="space-y-2.5">
                        {cabinets.map((cab) => {
                            const barPct = Math.min(
                                100,
                                Math.round((cab.currentKg / maxScaleKg) * 100),
                            )
                            return (
                                <div
                                    key={cab.code}
                                    className="rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-700"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <PiSnowflakeDuotone
                                                aria-hidden="true"
                                                className="shrink-0 text-base text-[#005B8D] dark:text-sky-400"
                                            />
                                            <span className="font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                                {cab.code}
                                            </span>
                                            <span className="truncate text-xs text-gray-500 dark:text-gray-400">
                                                {cab.name}
                                            </span>
                                            <span className="hidden font-mono text-[11px] tabular-nums text-gray-400 sm:inline">
                                                {cab.minTempC}..{cab.maxTempC}°C
                                            </span>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums">
                                            <span className="font-bold text-gray-900 dark:text-gray-100">
                                                {formatKg(cab.currentKg)} kg
                                            </span>
                                            <span className="rounded-full bg-primary-subtle px-2 py-0.5 text-[11px] font-semibold text-primary">
                                                {cab.activeLotCount}{' '}
                                                {cab.activeLotCount === 1
                                                    ? 'lot'
                                                    : 'lots'}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                                        <div
                                            role="progressbar"
                                            aria-label={`${cab.code} stock level`}
                                            aria-valuenow={cab.currentKg}
                                            aria-valuemin={0}
                                            aria-valuemax={Math.round(maxScaleKg)}
                                            className="h-full rounded-full bg-[#005B8D] dark:bg-sky-400 transition-all duration-150"
                                            style={{ width: `${barPct}%` }}
                                        />
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </div>
            )}
        </section>
    )
}

export default ColdCabinetBars
