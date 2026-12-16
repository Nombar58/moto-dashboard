'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import type { ApexOptions } from 'apexcharts'
import classNames from 'classnames'
import {
    PiArrowSquareOutDuotone,
    PiCalendarCheckDuotone,
    PiChartBarDuotone,
    PiShoppingCartSimpleDuotone,
    PiSnowflakeDuotone,
    PiTruckDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import Table from '@/components/ui/Table'
import { KpiMetricCard, StatusPill } from '@/components/erp'
import { formatKg, formatPctValue } from '@/components/charts/format'
import useApexChartTheme from '@/components/charts/useApexChartTheme'
import type { PlanningDepartmentDashboardDto } from '@/lib/domain/dashboards'

const ReactApexChart = dynamic(() => import('react-apexcharts'), {
    ssr: false,
})

const { THead, TBody, Tr, Th, Td } = Table

export interface PlanningDeptViewProps {
    data: PlanningDepartmentDashboardDto
}

export function PlanningDeptView({ data }: PlanningDeptViewProps) {
    const chartTheme = useApexChartTheme()
    const { kpis, planVsActualSeries, shortageHorizons, procurementAllocation } =
        data

    const categories = useMemo(
        () => planVsActualSeries.map((p) => p.period),
        [planVsActualSeries],
    )
    const chartSeries = useMemo(
        () => [
            {
                name: 'Planned Oil (kg)',
                data: planVsActualSeries.map((p) => p.plannedOilKg),
            },
            {
                name: 'Actual Oil (kg)',
                data: planVsActualSeries.map((p) => p.actualOilKg),
            },
            {
                name: 'Planned RM (kg)',
                data: planVsActualSeries.map((p) => p.plannedRmKg),
            },
            {
                name: 'Actual RM (kg)',
                data: planVsActualSeries.map((p) => p.actualRmKg),
            },
        ],
        [planVsActualSeries],
    )
    const chartOptions = useMemo<ApexOptions>(
        () => ({
            chart: {
                type: 'bar',
                toolbar: { show: false },
                foreColor: chartTheme.foreColor,
            },
            theme: { mode: chartTheme.mode },
            colors: [
                chartTheme.palette.primary,
                chartTheme.palette.success,
                chartTheme.palette.secondary,
                chartTheme.palette.warning,
            ],
            grid: { borderColor: chartTheme.gridColor },
            plotOptions: {
                bar: {
                    horizontal: false,
                    columnWidth: '60%',
                    borderRadius: 4,
                },
            },
            dataLabels: { enabled: false },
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

    const planVsActualValue =
        kpis.planVsActualPct !== null
            ? formatPctValue(kpis.planVsActualPct)
            : '—'
    const allocationPctValue =
        kpis.procurementAllocationPct !== null
            ? formatPctValue(kpis.procurementAllocationPct)
            : '—'

    return (
        <div className="w-full min-w-0 space-y-4">
            {/* KPI Row */}
            <section
                aria-label="Planning KPIs"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiCalendarCheckDuotone />}
                        label="Plan vs Actual"
                        value={planVsActualValue}
                        unit={kpis.planVsActualPct !== null ? '%' : undefined}
                        tone="primary"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Planned / Actual</span>
                        <span className="font-mono font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                            {formatKg(kpis.totalPlannedOilKg)} /{' '}
                            {formatKg(kpis.totalActualOilKg)} kg
                        </span>
                    </div>
                </div>

                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiShoppingCartSimpleDuotone />}
                        label="Open SO Oil"
                        value={formatKg(kpis.openSoOilKg)}
                        unit="kg"
                        tone="warning"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Ready Oil</span>
                        <span className="font-mono font-semibold tabular-nums text-success">
                            {formatKg(kpis.readyOilKg)} kg
                        </span>
                    </div>
                </div>

                <KpiMetricCard
                    icon={<PiSnowflakeDuotone />}
                    label="RM Cold Stock"
                    value={formatKg(kpis.currentRmStockKg)}
                    unit="kg"
                    tone="primary"
                />

                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiTruckDuotone />}
                        label="RM Allocated"
                        value={allocationPctValue}
                        unit={
                            kpis.procurementAllocationPct !== null
                                ? '%'
                                : undefined
                        }
                        tone="success"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Rcv / Plan</span>
                        <span className="font-mono font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                            {formatKg(kpis.procurementReceivedKg)} /{' '}
                            {formatKg(kpis.procurementPlannedKg)} kg
                        </span>
                    </div>
                </div>
            </section>

            {/* Plan vs Actual Chart */}
            <section
                aria-label="Plan vs Actual Oil and RM Chart"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiChartBarDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Plan vs Actual (Oil &amp; RM kg)
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Monthly production plan vs recorded output
                            </p>
                        </div>
                    </div>
                    <Link
                        href="/production-plan"
                        aria-label="Open MRP module"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-lg text-gray-600 transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary dark:border-gray-700 dark:text-gray-300"
                    >
                        <PiArrowSquareOutDuotone aria-hidden="true" />
                    </Link>
                </div>

                {planVsActualSeries.length === 0 ? (
                    <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-700">
                        No production plan periods recorded
                    </div>
                ) : (
                    <ReactApexChart
                        type="bar"
                        height={240}
                        options={chartOptions}
                        series={chartSeries}
                    />
                )}
            </section>

            {/* RM Shortage Gap 7 / 14 / 30 Days */}
            <section
                aria-label="RM Shortage Gap Horizons"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                    >
                        <PiWarningCircleDuotone />
                    </span>
                    <div>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            RM Shortage Gap (7 / 14 / 30 Days)
                        </h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            Backward MRP net RM shortfall vs cold storage stock
                        </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3 [&>*]:min-w-0">
                    {shortageHorizons.map((h) => {
                        const hasShortage = h.rmNetShortageKg > 0
                        return (
                            <div
                                key={h.horizonDays}
                                className="rounded-xl border border-gray-200 p-3.5 dark:border-gray-700"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-sm font-bold text-gray-900 dark:text-gray-100">
                                        {h.horizonDays} Days
                                    </span>
                                    <StatusPill
                                        status={hasShortage ? 'FAIL' : 'PASS'}
                                        code={
                                            hasShortage ? 'SHORTAGE' : 'COVERED'
                                        }
                                    />
                                </div>
                                <div className="mt-3 space-y-1.5 font-mono text-xs tabular-nums">
                                    <div className="flex justify-between">
                                        <span className="text-gray-500">
                                            Open SO Oil
                                        </span>
                                        <span className="font-semibold">
                                            {formatKg(h.openOilKg)} kg
                                        </span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-gray-500">
                                            Net Oil Needed
                                        </span>
                                        <span className="font-semibold">
                                            {formatKg(h.netOilToProduceKg)} kg
                                        </span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-gray-500">
                                            Required RM
                                        </span>
                                        <span className="font-semibold">
                                            {formatKg(h.requiredRmKg)} kg
                                        </span>
                                    </div>
                                    <div className="flex justify-between border-t border-gray-100 pt-1.5 dark:border-gray-700">
                                        <span className="text-gray-500">
                                            RM Net Shortage
                                        </span>
                                        <span
                                            className={classNames(
                                                'font-bold',
                                                hasShortage
                                                    ? 'text-error'
                                                    : 'text-success',
                                            )}
                                        >
                                            {formatKg(h.rmNetShortageKg)} kg
                                        </span>
                                    </div>
                                    <div className="flex justify-between text-[11px] text-gray-400">
                                        <span>Est. Batches</span>
                                        <span>{h.estimatedBatches} batches</span>
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            </section>

            {/* Procurement Allocation Ratio */}
            <section
                aria-label="RM Procurement Allocation"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-success-subtle text-xl text-success"
                        >
                            <PiTruckDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Procurement Allocation Ratio
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Planned vs received RM procurement by SKU
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {procurementAllocation.statusBreakdown.map((st) => (
                            <StatusPill
                                key={st.status}
                                status={
                                    st.status === 'RECEIVED'
                                        ? 'PASS'
                                        : 'PENDING'
                                }
                                code={`${st.status} (${st.count})`}
                            />
                        ))}
                    </div>
                </div>

                <Table compact hoverable>
                    <THead>
                        <Tr>
                            <Th>SKU</Th>
                            <Th>Raw Material</Th>
                            <Th className="text-right">Plans</Th>
                            <Th className="text-right">Planned (kg)</Th>
                            <Th className="text-right">Received (kg)</Th>
                            <Th className="text-right">Allocation %</Th>
                        </Tr>
                    </THead>
                    <TBody>
                        {procurementAllocation.byRawMaterial.length === 0 ? (
                            <Tr>
                                <Td
                                    colSpan={6}
                                    className="py-6 text-center text-xs text-gray-400"
                                >
                                    No RM procurement plans
                                </Td>
                            </Tr>
                        ) : (
                            procurementAllocation.byRawMaterial.map((row) => {
                                const pct =
                                    row.plannedKg > 0
                                        ? (row.receivedKg / row.plannedKg) * 100
                                        : null
                                return (
                                    <Tr key={row.rawMaterialSku}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {row.rawMaterialSku}
                                        </Td>
                                        <Td className="text-xs text-gray-800 dark:text-gray-200">
                                            {row.rawMaterialName}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {row.totalCount}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {formatKg(row.plannedKg)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums text-success">
                                            {formatKg(row.receivedKg)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {pct !== null
                                                ? `${formatPctValue(pct, 1)}%`
                                                : '—'}
                                        </Td>
                                    </Tr>
                                )
                            })
                        )}
                    </TBody>
                </Table>
            </section>
        </div>
    )
}
