'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import type { ApexOptions } from 'apexcharts'
import { PiChartBarDuotone } from 'react-icons/pi'
import type { MonthlyFlowPoint } from '@/lib/domain/dashboards'
import { formatKg } from './format'
import useApexChartTheme from './useApexChartTheme'

const ReactApexChart = dynamic(() => import('react-apexcharts'), {
    ssr: false,
})

export interface MonthlyFlowChartProps {
    data: MonthlyFlowPoint[]
    className?: string
}

export function MonthlyFlowChart({ data, className }: MonthlyFlowChartProps) {
    const chartTheme = useApexChartTheme()
    const totals = useMemo(
        () =>
            data.reduce(
                (acc, row) => ({
                    rmReceivedKg: acc.rmReceivedKg + row.rmReceivedKg,
                    oilProducedKg: acc.oilProducedKg + row.oilProducedKg,
                    deliveredKg: acc.deliveredKg + row.deliveredKg,
                }),
                { rmReceivedKg: 0, oilProducedKg: 0, deliveredKg: 0 },
            ),
        [data],
    )

    const categories = useMemo(() => data.map((d) => d.month), [data])

    const series = useMemo(
        () => [
            {
                name: 'RM Received (kg)',
                data: data.map((d) => d.rmReceivedKg),
            },
            {
                name: 'Oil Produced (kg)',
                data: data.map((d) => d.oilProducedKg),
            },
            {
                name: 'Delivered (kg)',
                data: data.map((d) => d.deliveredKg),
            },
        ],
        [data],
    )

    const options = useMemo<ApexOptions>(
        () => ({
            chart: {
                type: 'bar',
                toolbar: { show: false },
                zoom: { enabled: false },
                foreColor: chartTheme.foreColor,
            },
            theme: { mode: chartTheme.mode },
            colors: [
                chartTheme.palette.primary,
                chartTheme.palette.secondary,
                chartTheme.palette.success,
            ],
            grid: { borderColor: chartTheme.gridColor },
            plotOptions: {
                bar: {
                    horizontal: false,
                    columnWidth: '58%',
                    borderRadius: 4,
                },
            },
            dataLabels: { enabled: false },
            stroke: { show: true, width: 2, colors: ['transparent'] },
            xaxis: { categories },
            yaxis: {
                min: 0,
                labels: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? formatKg(val) : '',
                },
            },
            tooltip: {
                theme: chartTheme.mode,
                y: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? `${formatKg(val)} kg` : '—',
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
            aria-label="Monthly Material Flow Chart"
            className={`rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 ${className ?? ''}`}
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                    >
                        <PiChartBarDuotone />
                    </span>
                    <div>
                        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Monthly Flow (RM vs Oil vs Delivered)
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            Monthly kg comparison
                        </p>
                    </div>
                </div>
                {data.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                        <span className="text-primary">
                            RM {formatKg(totals.rmReceivedKg)} kg
                        </span>
                        <span className="text-[#005B8D] dark:text-sky-400">
                            Oil {formatKg(totals.oilProducedKg)} kg
                        </span>
                        <span className="text-success">
                            Del {formatKg(totals.deliveredKg)} kg
                        </span>
                    </div>
                )}
            </div>

            {data.length === 0 ? (
                <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-700">
                    No monthly flow data in selected range
                </div>
            ) : (
                <ReactApexChart
                    type="bar"
                    height={240}
                    options={options}
                    series={series}
                />
            )}
        </section>
    )
}

export default MonthlyFlowChart
