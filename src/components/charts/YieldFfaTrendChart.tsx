'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import type { ApexOptions } from 'apexcharts'
import { PiTrendUpDuotone } from 'react-icons/pi'
import type { WeeklyYieldFfaPoint } from '@/lib/domain/dashboards'
import { formatPctValue } from './format'
import useApexChartTheme from './useApexChartTheme'

const ReactApexChart = dynamic(() => import('react-apexcharts'), {
    ssr: false,
})

export interface YieldFfaTrendChartProps {
    data: WeeklyYieldFfaPoint[]
    className?: string
}

export function YieldFfaTrendChart({
    data,
    className,
}: YieldFfaTrendChartProps) {
    const chartTheme = useApexChartTheme()
    const categories = useMemo(() => data.map((d) => d.week), [data])

    const latest = data.length > 0 ? data[data.length - 1] : null

    const series = useMemo(
        () => [
            {
                name: 'Yield %',
                data: data.map((d) => d.yieldPct),
            },
            {
                name: 'Avg %FFA',
                data: data.map((d) => d.avgFfaPct),
            },
        ],
        [data],
    )

    const options = useMemo<ApexOptions>(
        () => ({
            chart: {
                type: 'line',
                toolbar: { show: false },
                zoom: { enabled: false },
                foreColor: chartTheme.foreColor,
            },
            theme: { mode: chartTheme.mode },
            colors: [chartTheme.palette.primary, chartTheme.palette.warning],
            grid: { borderColor: chartTheme.gridColor },
            stroke: { width: [2.5, 2.5], curve: 'smooth' },
            markers: { size: 3 },
            dataLabels: { enabled: false },
            xaxis: { categories },
            yaxis: [
                {
                    seriesName: 'Yield %',
                    min: 0,
                    max: 100,
                    title: { text: 'Yield %' },
                    labels: {
                        formatter: (val: number) =>
                            Number.isFinite(val) ? `${val.toFixed(1)}%` : '',
                    },
                },
                {
                    seriesName: 'Avg %FFA',
                    opposite: true,
                    min: 0,
                    title: { text: 'Avg %FFA' },
                    labels: {
                        formatter: (val: number) =>
                            Number.isFinite(val) ? `${val.toFixed(2)}%` : '',
                    },
                },
            ],
            tooltip: {
                theme: chartTheme.mode,
                y: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? `${val.toFixed(2)}%` : '—',
                },
            },
            legend: {
                position: 'top',
                labels: { colors: chartTheme.foreColor },
            },
        }),
        [categories, chartTheme],
    )

    return (
        <section
            aria-label="Weekly Yield and FFA Trend Chart"
            className={`rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 ${className ?? ''}`}
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                    >
                        <PiTrendUpDuotone />
                    </span>
                    <div>
                        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Weekly Yield % &amp; Avg %FFA
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            Extraction yield &amp; acidity trend
                        </p>
                    </div>
                </div>
                {latest && (
                    <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                        <span className="text-primary">
                            Yield{' '}
                            {latest.yieldPct !== null
                                ? `${formatPctValue(latest.yieldPct)}%`
                                : '—'}
                        </span>
                        <span className="text-warning">
                            FFA{' '}
                            {latest.avgFfaPct !== null
                                ? `${formatPctValue(latest.avgFfaPct)}%`
                                : '—'}
                        </span>
                    </div>
                )}
            </div>

            {data.length === 0 ? (
                <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-700">
                    No weekly yield or %FFA data in selected range
                </div>
            ) : (
                <ReactApexChart
                    type="line"
                    height={240}
                    options={options}
                    series={series}
                />
            )}
        </section>
    )
}

export default YieldFfaTrendChart
