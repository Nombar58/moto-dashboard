'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import type { ApexOptions } from 'apexcharts'
import classNames from 'classnames'
import {
    PiArrowSquareOutDuotone,
    PiBuildingsDuotone,
    PiChartBarDuotone,
    PiMapPinDuotone,
    PiPackageDuotone,
    PiShoppingCartSimpleDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import Table from '@/components/ui/Table'
import { KpiMetricCard, StatusPill } from '@/components/erp'
import { formatKg, formatPctValue, formatThb } from '@/components/charts/format'
import useApexChartTheme from '@/components/charts/useApexChartTheme'
import type { PurchaseDepartmentDashboardDto } from '@/lib/domain/dashboards'
import { formatBangkokDate } from './dept-utils'

const ReactApexChart = dynamic(() => import('react-apexcharts'), {
    ssr: false,
})

const { THead, TBody, Tr, Th, Td } = Table

export interface PurchaseDeptViewProps {
    data: PurchaseDepartmentDashboardDto
}

export function PurchaseDeptView({ data }: PurchaseDeptViewProps) {
    const chartTheme = useApexChartTheme()
    const { kpis, openSalesOrders, soAlerts, rmPriceBySupplier, rmPriceByProvince } =
        data

    const provinceChartCategories = useMemo(
        () => rmPriceByProvince.map((p) => p.province),
        [rmPriceByProvince],
    )
    const provinceChartSeries = useMemo(
        () => [
            {
                name: 'Avg RM Price (THB/kg)',
                data: rmPriceByProvince.map((p) => p.avgUnitPriceThb),
            },
        ],
        [rmPriceByProvince],
    )
    const provinceChartOptions = useMemo<ApexOptions>(
        () => ({
            chart: {
                type: 'bar',
                toolbar: { show: false },
                foreColor: chartTheme.foreColor,
            },
            theme: { mode: chartTheme.mode },
            colors: [chartTheme.palette.primary],
            grid: { borderColor: chartTheme.gridColor },
            plotOptions: {
                bar: {
                    horizontal: false,
                    columnWidth: '52%',
                    borderRadius: 4,
                },
            },
            dataLabels: { enabled: false },
            xaxis: { categories: provinceChartCategories },
            yaxis: {
                min: 0,
                labels: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? `฿${formatThb(val)}` : '',
                },
            },
            tooltip: {
                theme: chartTheme.mode,
                y: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? `฿${formatThb(val)}/kg` : '—',
                },
            },
        }),
        [provinceChartCategories, chartTheme],
    )

    const avgPriceText =
        kpis.avgRmUnitPriceThb !== null ? formatThb(kpis.avgRmUnitPriceThb) : '—'

    return (
        <div className="w-full min-w-0 space-y-4">
            {/* KPI Row */}
            <section
                aria-label="Purchase KPIs"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
                <KpiMetricCard
                    icon={<PiShoppingCartSimpleDuotone />}
                    label="Open SO"
                    value={kpis.openSoCount}
                    unit="orders"
                    tone="primary"
                />
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiPackageDuotone />}
                        label="Open Backlog"
                        value={formatKg(kpis.openBacklogKg)}
                        unit="kg"
                        tone="warning"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Est. Value</span>
                        <span className="font-mono font-bold tabular-nums text-gray-800 dark:text-gray-200">
                            ฿{formatThb(kpis.openBacklogValueThb)}
                        </span>
                    </div>
                </div>
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiWarningCircleDuotone />}
                        label="Overdue SO"
                        value={kpis.overdueSoCount}
                        unit="orders"
                        tone={kpis.overdueSoCount > 0 ? 'danger' : 'success'}
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Due Soon</span>
                        <span className="font-mono font-bold tabular-nums text-warning">
                            {kpis.dueSoonSoCount}
                        </span>
                    </div>
                </div>
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiBuildingsDuotone />}
                        label="RM Purchased"
                        value={formatKg(kpis.totalRmPurchasedKg)}
                        unit="kg"
                        tone="neutral"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Avg Price</span>
                        <span className="font-mono font-bold tabular-nums text-primary">
                            {kpis.avgRmUnitPriceThb !== null
                                ? `฿${avgPriceText}/kg`
                                : '—'}
                        </span>
                    </div>
                </div>
            </section>

            {/* SO Alerts + Avg RM Price Chart */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <section
                    aria-label="SO Delivery Alerts"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <span
                                aria-hidden="true"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-error-subtle text-xl text-error"
                            >
                                <PiWarningCircleDuotone />
                            </span>
                            <div>
                                <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                    Upcoming &amp; Overdue SO Alerts
                                </h2>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                    Orders past target or due soon
                                </p>
                            </div>
                        </div>
                        <Link
                            href="/purchase"
                            aria-label="Open Purchase module from alerts"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-lg text-gray-600 transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary dark:border-gray-700 dark:text-gray-300"
                        >
                            <PiArrowSquareOutDuotone aria-hidden="true" />
                        </Link>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>SO #</Th>
                                <Th>Customer</Th>
                                <Th>Due</Th>
                                <Th className="text-right">Backlog (kg)</Th>
                                <Th>Alert</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {soAlerts.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={5}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No overdue or due-soon sales orders
                                    </Td>
                                </Tr>
                            ) : (
                                soAlerts.map((so) => (
                                    <Tr key={so.soNumber}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {so.soNumber}
                                        </Td>
                                        <Td className="max-w-[160px] truncate text-xs text-gray-800 dark:text-gray-200">
                                            {so.customerName}
                                        </Td>
                                        <Td className="font-mono text-xs tabular-nums">
                                            {formatBangkokDate(so.targetDeliveryDate)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {formatKg(so.backlogKg)}
                                        </Td>
                                        <Td>
                                            <StatusPill
                                                status={
                                                    so.urgency === 'OVERDUE'
                                                        ? 'OVERDUE'
                                                        : 'PENDING'
                                                }
                                                code={
                                                    so.urgency === 'OVERDUE'
                                                        ? 'OVERDUE'
                                                        : 'DUE SOON'
                                                }
                                            />
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>

                <section
                    aria-label="Average RM Price by Province"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiChartBarDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Avg RM Price by Province
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Weighted THB/kg across RM receipts
                            </p>
                        </div>
                    </div>

                    {rmPriceByProvince.length === 0 ? (
                        <div className="flex h-[220px] items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-700">
                            No RM purchase receipts recorded
                        </div>
                    ) : (
                        <ReactApexChart
                            type="bar"
                            height={220}
                            options={provinceChartOptions}
                            series={provinceChartSeries}
                        />
                    )}
                </section>
            </div>

            {/* Open PO/SO Backlog Table */}
            <section
                aria-label="Open Sales Order Backlog"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiShoppingCartSimpleDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Open PO / SO Backlog
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                orderedKg - deliveredKg fulfillment status
                            </p>
                        </div>
                    </div>
                </div>

                <Table compact hoverable>
                    <THead>
                        <Tr>
                            <Th>SO #</Th>
                            <Th>PO Ref</Th>
                            <Th>Customer</Th>
                            <Th>Target Date</Th>
                            <Th className="text-right">Ordered (kg)</Th>
                            <Th className="text-right">Delivered (kg)</Th>
                            <Th className="text-right">Backlog (kg)</Th>
                            <Th className="text-right">Fulfillment</Th>
                            <Th>Status</Th>
                        </Tr>
                    </THead>
                    <TBody>
                        {openSalesOrders.length === 0 ? (
                            <Tr>
                                <Td
                                    colSpan={9}
                                    className="py-6 text-center text-xs text-gray-400"
                                >
                                    All sales orders fulfilled
                                </Td>
                            </Tr>
                        ) : (
                            openSalesOrders.map((so) => (
                                <Tr key={so.soNumber}>
                                    <Td className="font-mono text-xs font-bold text-primary">
                                        {so.soNumber}
                                    </Td>
                                    <Td className="font-mono text-xs text-gray-500">
                                        {so.customerPoRef ?? '—'}
                                    </Td>
                                    <Td>
                                        <span className="font-mono text-xs font-semibold text-gray-600 dark:text-gray-300">
                                            {so.customerCode}
                                        </span>{' '}
                                        <span className="text-xs text-gray-800 dark:text-gray-200">
                                            {so.customerName}
                                        </span>
                                    </Td>
                                    <Td className="font-mono text-xs tabular-nums">
                                        {formatBangkokDate(so.targetDeliveryDate)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {formatKg(so.orderedKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {formatKg(so.deliveredKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs font-bold tabular-nums text-warning">
                                        {formatKg(so.backlogKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {formatPctValue(so.fulfillmentPct, 1)}%
                                    </Td>
                                    <Td>
                                        <StatusPill
                                            status={
                                                so.urgency === 'OVERDUE'
                                                    ? 'OVERDUE'
                                                    : so.urgency === 'DUE_SOON'
                                                      ? 'PENDING'
                                                      : 'ACTIVE'
                                            }
                                            code={
                                                so.urgency === 'ON_TRACK'
                                                    ? so.status
                                                    : so.urgency === 'DUE_SOON'
                                                      ? 'DUE SOON'
                                                      : 'OVERDUE'
                                            }
                                        />
                                    </Td>
                                </Tr>
                            ))
                        )}
                    </TBody>
                </Table>
            </section>

            {/* Avg RM Price by Supplier & Province Tables */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <section
                    aria-label="RM Price by Supplier"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiBuildingsDuotone />
                        </span>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Avg RM Price by Supplier
                        </h2>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>Supplier</Th>
                                <Th>Province</Th>
                                <Th className="text-right">Lots</Th>
                                <Th className="text-right">Billed (kg)</Th>
                                <Th className="text-right">Avg (THB/kg)</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {rmPriceBySupplier.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={5}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No supplier pricing records
                                    </Td>
                                </Tr>
                            ) : (
                                rmPriceBySupplier.map((s) => (
                                    <Tr key={s.supplierCode}>
                                        <Td>
                                            <span className="font-mono text-xs font-bold text-primary">
                                                {s.supplierCode}
                                            </span>{' '}
                                            <span className="text-xs text-gray-800 dark:text-gray-200">
                                                {s.supplierName}
                                            </span>
                                        </Td>
                                        <Td className="text-xs text-gray-500">
                                            {s.province ?? '—'}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {s.lotCount}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {formatKg(s.billedKg)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            ฿{formatThb(s.avgUnitPriceThb)}
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>

                <section
                    aria-label="RM Price by Province Summary"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiMapPinDuotone />
                        </span>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Province Procurement Breakdown
                        </h2>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>Province</Th>
                                <Th className="text-right">Suppliers</Th>
                                <Th className="text-right">Billed (kg)</Th>
                                <Th className="text-right">Avg (THB/kg)</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {rmPriceByProvince.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={4}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No province records
                                    </Td>
                                </Tr>
                            ) : (
                                rmPriceByProvince.map((p) => (
                                    <Tr key={p.province}>
                                        <Td className="text-xs font-semibold text-gray-800 dark:text-gray-200">
                                            {p.province}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {p.supplierCount}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {formatKg(p.billedKg)}
                                        </Td>
                                        <Td
                                            className={classNames(
                                                'text-right font-mono text-xs font-semibold tabular-nums text-primary',
                                            )}
                                        >
                                            ฿{formatThb(p.avgUnitPriceThb)}
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>
            </div>
        </div>
    )
}
