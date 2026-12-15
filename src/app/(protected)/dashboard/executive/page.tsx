'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import classNames from 'classnames'
import {
    PiArrowsClockwiseDuotone,
    PiBuildingsDuotone,
    PiCalendarDuotone,
    PiFactoryDuotone,
    PiFileXlsDuotone,
    PiFlaskDuotone,
    PiGaugeDuotone,
    PiPrinterDuotone,
    PiShoppingCartSimpleDuotone,
    PiTruckDuotone,
    PiUsersThreeDuotone,
    PiWarehouseDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Table from '@/components/ui/Table'
import {
    GlobalTraceSearch,
    IconActionButton,
    KpiMetricCard,
} from '@/components/erp'
import {
    ColdCabinetBars,
    MonthlyFlowChart,
    TankCapacityGauge,
    YieldFfaTrendChart,
} from '@/components/charts'
import {
    formatKg,
    formatPctValue,
    formatThb,
} from '@/components/charts/format'
import type {
    DashboardRangePreset,
    ExecutiveDashboardDto,
} from '@/lib/domain/dashboards'

const { THead, TBody, Tr, Th, Td } = Table

const PRESET_OPTIONS: ReadonlyArray<{
    key: DashboardRangePreset
    label: string
}> = [
    { key: 'today', label: 'Today' },
    { key: 'week', label: '7D' },
    { key: 'month', label: 'Month' },
    { key: 'quarter', label: 'Quarter' },
    { key: 'custom', label: 'Custom' },
]

function formatBangkokDateBadge(iso: string): string {
    const parsed = new Date(iso)
    if (Number.isNaN(parsed.getTime())) return '—'
    // Shift UTC+7 for display consistency with Asia/Bangkok range boundaries
    const shifted = new Date(parsed.getTime() + 7 * 60 * 60 * 1000)
    return shifted.toISOString().slice(0, 10)
}

function formatSignedThb(value: number): string {
    if (!Number.isFinite(value)) return '—'
    const prefix = value < 0 ? '-฿' : '฿'
    return `${prefix}${formatThb(Math.abs(value))}`
}

function extractErrorMessage(
    payload: unknown,
    fallback: string,
): string {
    if (
        payload &&
        typeof payload === 'object' &&
        'error' in payload &&
        payload.error &&
        typeof payload.error === 'object' &&
        'message' in payload.error &&
        typeof payload.error.message === 'string'
    ) {
        return payload.error.message
    }
    return fallback
}

export default function ExecutiveDashboardPage() {
    const [preset, setPreset] = useState<DashboardRangePreset>('month')
    const [customFrom, setCustomFrom] = useState('')
    const [customTo, setCustomTo] = useState('')
    const [appliedCustom, setAppliedCustom] = useState<{
        from: string
        to: string
    } | null>(null)

    const [data, setData] = useState<ExecutiveDashboardDto | null>(null)
    const [loading, setLoading] = useState(true)
    const [exporting, setExporting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const abortControllerRef = useRef<AbortController | null>(null)
    const requestIdRef = useRef(0)

    useEffect(() => {
        return () => {
            requestIdRef.current += 1
            abortControllerRef.current?.abort()
        }
    }, [])

    const fetchDashboard = useCallback(
        async (
            targetPreset: DashboardRangePreset,
            customRange?: { from: string; to: string } | null,
        ) => {
            const requestId = ++requestIdRef.current
            abortControllerRef.current?.abort()
            const controller = new AbortController()
            abortControllerRef.current = controller

            setLoading(true)
            setError(null)
            try {
                const params = new URLSearchParams({ preset: targetPreset })
                if (targetPreset === 'custom' && customRange) {
                    if (customRange.from) params.set('from', customRange.from)
                    if (customRange.to) params.set('to', customRange.to)
                }
                const res = await fetch(
                    `/api/dashboards/executive?${params.toString()}`,
                    { signal: controller.signal },
                )
                const json = await res.json()
                if (requestId !== requestIdRef.current) return
                if (!res.ok || !json?.ok) {
                    setError(
                        extractErrorMessage(
                            json,
                            'Failed to load executive dashboard',
                        ),
                    )
                    return
                }
                setData(json.data as ExecutiveDashboardDto)
            } catch (err) {
                if (
                    requestId !== requestIdRef.current ||
                    (err instanceof DOMException && err.name === 'AbortError')
                ) {
                    return
                }
                setError('Network error while loading executive dashboard')
            } finally {
                if (requestId === requestIdRef.current) {
                    setLoading(false)
                }
            }
        },
        [],
    )

    useEffect(() => {
        if (preset !== 'custom') {
            void fetchDashboard(preset)
        }
    }, [preset, fetchDashboard])

    const handleSelectPreset = (next: DashboardRangePreset) => {
        setError(null)
        setPreset(next)
        if (next === 'custom') {
            if (appliedCustom) {
                void fetchDashboard('custom', appliedCustom)
            } else {
                requestIdRef.current += 1
                abortControllerRef.current?.abort()
                setLoading(false)
            }
        }
    }

    const handleApplyCustomRange = () => {
        if (!customFrom && !customTo) {
            setError('Select at least a From or To date for custom range')
            return
        }
        if (customFrom && customTo && customFrom > customTo) {
            setError('From date must be on or before To date')
            return
        }
        const nextRange = { from: customFrom, to: customTo }
        setAppliedCustom(nextRange)
        void fetchDashboard('custom', nextRange)
    }

    const handleRefresh = () => {
        if (preset === 'custom') {
            if (appliedCustom) {
                void fetchDashboard('custom', appliedCustom)
            }
            return
        }
        void fetchDashboard(preset)
    }

    const handleExportExcel = async () => {
        setExporting(true)
        setError(null)
        try {
            const res = await fetch('/api/import-export/audit-report')
            if (!res.ok) {
                setError('Unable to export Excel audit report')
                return
            }
            const blob = await res.blob()
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = 'MotoFood_Traceability_Audit_Report.xlsx'
            document.body.appendChild(link)
            link.click()
            link.remove()
            URL.revokeObjectURL(url)
        } catch {
            setError('Unable to export Excel audit report')
        } finally {
            setExporting(false)
        }
    }

    const handlePrint = () => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
            window.print()
        }
    }

    const kpis = data?.kpis
    const totalStockKg = kpis
        ? kpis.rmColdStockKg +
          kpis.oilTankStockKg +
          kpis.readyPackagingKg +
          kpis.cracklingStockKg
        : 0

    const yieldText =
        kpis && kpis.yieldPct !== null
            ? `${formatPctValue(kpis.yieldPct)}%`
            : '—'
    const qaRateValue =
        kpis && kpis.qaPassRatePct !== null
            ? formatPctValue(kpis.qaPassRatePct)
            : '—'

    return (
        <div className="print-a4-frame mx-auto w-full min-w-0 max-w-[1440px] space-y-4">
            {/* Header & Quick Actions */}
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                    >
                        <PiGaugeDuotone />
                    </span>
                    <div>
                        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                            Executive Cockpit
                        </h1>
                        <p className="flex items-center gap-1.5 font-mono text-xs tabular-nums text-gray-500 dark:text-gray-400">
                            <PiCalendarDuotone
                                aria-hidden="true"
                                className="text-sm text-primary"
                            />
                            <span>
                                {data
                                    ? `${formatBangkokDateBadge(data.range.from)} .. ${formatBangkokDateBadge(data.range.to)}`
                                    : loading
                                      ? 'Loading...'
                                      : '—'}
                            </span>
                        </p>
                    </div>
                </div>

                <div className="no-print flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <GlobalTraceSearch className="w-full min-w-0 flex-1 sm:w-72 sm:flex-none" />
                    <IconActionButton
                        icon={<PiArrowsClockwiseDuotone />}
                        label="Refresh executive dashboard"
                        disabled={loading}
                        onClick={handleRefresh}
                    />
                    <IconActionButton
                        icon={<PiFileXlsDuotone />}
                        label="Export Excel audit report"
                        tone="success"
                        disabled={exporting}
                        onClick={() => void handleExportExcel()}
                    />
                    <IconActionButton
                        icon={<PiPrinterDuotone />}
                        label="Print executive summary"
                        tone="primary"
                        onClick={handlePrint}
                    />
                </div>
            </header>

            {/* Date Range Presets */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 dark:border-gray-700 dark:bg-gray-800 sm:px-4">
                <div
                    role="group"
                    aria-label="Date range presets"
                    className="flex flex-wrap items-center gap-1.5"
                >
                    {PRESET_OPTIONS.map((opt) => {
                        const active = preset === opt.key
                        return (
                            <Button
                                key={opt.key}
                                type="button"
                                size="xs"
                                variant={active ? 'solid' : 'default'}
                                aria-pressed={active}
                                onClick={() => handleSelectPreset(opt.key)}
                            >
                                {opt.label}
                            </Button>
                        )
                    })}
                </div>

                {preset === 'custom' && (
                    <div className="flex flex-wrap items-center gap-2">
                        <Input
                            type="date"
                            size="sm"
                            aria-label="From date"
                            value={customFrom}
                            className="w-36 font-mono text-xs tabular-nums"
                            onChange={(e) => setCustomFrom(e.target.value)}
                        />
                        <span className="text-xs text-gray-400">..</span>
                        <Input
                            type="date"
                            size="sm"
                            aria-label="To date"
                            value={customTo}
                            className="w-36 font-mono text-xs tabular-nums"
                            onChange={(e) => setCustomTo(e.target.value)}
                        />
                        <Button
                            type="button"
                            size="sm"
                            variant="solid"
                            disabled={loading}
                            onClick={handleApplyCustomRange}
                        >
                            Apply
                        </Button>
                    </div>
                )}
            </div>

            {error && (
                <Alert
                    showIcon
                    closable
                    type="danger"
                    onClose={() => setError(null)}
                >
                    {error}
                </Alert>
            )}

            {/* 5 Icon-First KPI Groups */}
            <section
                aria-label="Executive KPIs"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
            >
                {/* Group 1: Oil Produced & Yield % */}
                <div
                    data-testid="kpi-group-production"
                    className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                    <KpiMetricCard
                        icon={<PiFactoryDuotone />}
                        label="Oil Produced"
                        value={kpis ? formatKg(kpis.oilProducedKg) : '—'}
                        unit={kpis ? 'kg' : undefined}
                        tone="primary"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500 dark:text-gray-400">
                            Yield %
                        </span>
                        <span className="font-mono font-bold tabular-nums text-primary">
                            {yieldText}
                        </span>
                    </div>
                    <div className="flex items-center justify-between px-4 pb-2.5 text-[11px] text-gray-500 dark:text-gray-400">
                        <span>RM Issued</span>
                        <span className="font-mono font-semibold tabular-nums">
                            {kpis ? `${formatKg(kpis.rmIssuedKg)} kg` : '—'}
                        </span>
                    </div>
                </div>

                {/* Group 2: Delivered & Est. Revenue */}
                <div
                    data-testid="kpi-group-delivery"
                    className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                    <KpiMetricCard
                        icon={<PiTruckDuotone />}
                        label="Delivered"
                        value={kpis ? formatKg(kpis.deliveredKg) : '—'}
                        unit={kpis ? 'kg' : undefined}
                        tone="success"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2.5 text-xs dark:border-gray-700">
                        <span className="text-gray-500 dark:text-gray-400">
                            Est. Revenue
                        </span>
                        <span className="font-mono font-bold tabular-nums text-success">
                            {kpis
                                ? `฿${formatThb(kpis.estimatedRevenueThb)}`
                                : '—'}
                        </span>
                    </div>
                </div>

                {/* Group 3: RM Purchased & Gross Spread */}
                <div
                    data-testid="kpi-group-purchase"
                    className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                    <KpiMetricCard
                        icon={<PiShoppingCartSimpleDuotone />}
                        label="RM Purchased"
                        value={
                            kpis ? formatThb(kpis.rmPurchasedValueThb) : '—'
                        }
                        unit={kpis ? 'THB' : undefined}
                        tone="neutral"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2.5 text-xs dark:border-gray-700">
                        <span className="text-gray-500 dark:text-gray-400">
                            Gross Spread
                        </span>
                        <span
                            className={classNames(
                                'font-mono font-bold tabular-nums',
                                kpis && kpis.grossSpreadThb < 0
                                    ? 'text-error'
                                    : 'text-success',
                            )}
                        >
                            {kpis ? formatSignedThb(kpis.grossSpreadThb) : '—'}
                        </span>
                    </div>
                </div>

                {/* Group 4: Stocks (RM / Tank / Pkg / CK) */}
                <div
                    data-testid="kpi-group-stocks"
                    className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                    <KpiMetricCard
                        icon={<PiWarehouseDuotone />}
                        label="Stocks"
                        value={kpis ? formatKg(totalStockKg) : '—'}
                        unit={kpis ? 'kg' : undefined}
                        tone="primary"
                        className="border-0"
                    />
                    <div className="mt-auto grid grid-cols-2 gap-x-3 gap-y-1 border-t border-gray-100 px-4 py-2 text-[11px] dark:border-gray-700">
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-gray-500">RM</span>
                            <span className="font-mono font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                                {kpis ? formatKg(kpis.rmColdStockKg) : '—'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-gray-500">Tank</span>
                            <span className="font-mono font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                                {kpis ? formatKg(kpis.oilTankStockKg) : '—'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-gray-500">Pkg</span>
                            <span className="font-mono font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                                {kpis ? formatKg(kpis.readyPackagingKg) : '—'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-gray-500">CK</span>
                            <span className="font-mono font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                                {kpis ? formatKg(kpis.cracklingStockKg) : '—'}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Group 5: QA Pass Rate & Pending COA / Overdue SO */}
                <div
                    data-testid="kpi-group-qa"
                    className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
                >
                    <KpiMetricCard
                        icon={<PiFlaskDuotone />}
                        label="QA Pass Rate"
                        value={qaRateValue}
                        unit={
                            kpis && kpis.qaPassRatePct !== null
                                ? '%'
                                : undefined
                        }
                        tone={
                            kpis &&
                            kpis.qaPassRatePct !== null &&
                            kpis.qaPassRatePct < 90
                                ? 'warning'
                                : 'success'
                        }
                        className="border-0"
                    />
                    <div className="mt-auto grid grid-cols-2 gap-2 border-t border-gray-100 px-4 py-2 text-[11px] dark:border-gray-700">
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-gray-500">Pending COA</span>
                            <span
                                className={classNames(
                                    'font-mono font-bold tabular-nums',
                                    kpis && kpis.pendingCoaCount > 0
                                        ? 'text-warning'
                                        : 'text-gray-700 dark:text-gray-200',
                                )}
                            >
                                {kpis ? kpis.pendingCoaCount : '—'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-gray-500">Overdue SO</span>
                            <span
                                className={classNames(
                                    'font-mono font-bold tabular-nums',
                                    kpis && kpis.overdueSoCount > 0
                                        ? 'text-error'
                                        : 'text-gray-700 dark:text-gray-200',
                                )}
                            >
                                {kpis ? kpis.overdueSoCount : '—'}
                            </span>
                        </div>
                    </div>
                </div>
            </section>

            {/* Charts Row 1: Monthly Flow + Weekly Yield & %FFA */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <MonthlyFlowChart data={data?.monthlyFlow ?? []} />
                <YieldFfaTrendChart data={data?.weeklyYieldAndFfa ?? []} />
            </div>

            {/* Charts Row 2: Live Tank Capacity + Cold Cabinet Occupancy */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <TankCapacityGauge tanks={data?.tankCapacities ?? []} />
                <ColdCabinetBars cabinets={data?.coldCabinets ?? []} />
            </div>

            {/* Top 5 Customers & Top 5 Suppliers */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <section
                    aria-label="Top 5 Customers"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-success-subtle text-xl text-success"
                        >
                            <PiUsersThreeDuotone />
                        </span>
                        <div>
                            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Top 5 Customers
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Delivered kg &amp; estimated revenue
                            </p>
                        </div>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>Customer</Th>
                                <Th className="text-right">DN</Th>
                                <Th className="text-right">Delivered (kg)</Th>
                                <Th className="text-right">Revenue (THB)</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {!data || data.topCustomers.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={4}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No deliveries in selected range
                                    </Td>
                                </Tr>
                            ) : (
                                data.topCustomers.map((c) => (
                                    <Tr key={c.customerCode}>
                                        <Td>
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-xs font-bold text-primary">
                                                    {c.customerCode}
                                                </span>
                                                <span className="truncate text-xs text-gray-800 dark:text-gray-200">
                                                    {c.customerName}
                                                </span>
                                            </div>
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {c.deliveryCount}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {formatKg(c.deliveredKg)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums text-success">
                                            ฿{formatThb(c.revenueThb)}
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>

                <section
                    aria-label="Top 5 Suppliers"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiBuildingsDuotone />
                        </span>
                        <div>
                            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Top 5 Suppliers
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Billed RM kg &amp; weighted avg price
                            </p>
                        </div>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>Supplier</Th>
                                <Th className="text-right">Lots</Th>
                                <Th className="text-right">Billed (kg)</Th>
                                <Th className="text-right">Avg (THB/kg)</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {!data || data.topSuppliers.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={4}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No RM receipts in selected range
                                    </Td>
                                </Tr>
                            ) : (
                                data.topSuppliers.map((s) => (
                                    <Tr key={s.supplierCode}>
                                        <Td>
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-xs font-bold text-primary">
                                                    {s.supplierCode}
                                                </span>
                                                <div className="min-w-0">
                                                    <div className="truncate text-xs text-gray-800 dark:text-gray-200">
                                                        {s.supplierName}
                                                    </div>
                                                    {s.province && (
                                                        <div className="truncate text-[10px] text-gray-400">
                                                            {s.province}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {s.lotCount}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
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
            </div>
        </div>
    )
}
