'use client'

import Link from 'next/link'
import {
    PiArrowSquareOutDuotone,
    PiChartBarDuotone,
    PiClockCounterClockwiseDuotone,
    PiCylinderDuotone,
    PiFactoryDuotone,
} from 'react-icons/pi'
import Table from '@/components/ui/Table'
import { KpiMetricCard, StatusPill } from '@/components/erp'
import { formatKg, formatPctValue } from '@/components/charts/format'
import type { ProductionDepartmentDashboardDto } from '@/lib/domain/dashboards'
import { formatBangkokDate, formatBangkokDateTime } from './dept-utils'

const { THead, TBody, Tr, Th, Td } = Table

export interface ProductionDeptViewProps {
    data: ProductionDepartmentDashboardDto
}

export function ProductionDeptView({ data }: ProductionDeptViewProps) {
    const {
        kpis,
        recentBackdatedEntries,
        batchYields,
        tanksWaitingConsolidation,
    } = data

    const avgYieldText =
        kpis.avgYieldPct !== null ? formatPctValue(kpis.avgYieldPct) : '—'

    return (
        <div className="w-full min-w-0 space-y-4">
            {/* KPI Row */}
            <section
                aria-label="Production KPIs"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiFactoryDuotone />}
                        label="Open / Recorded"
                        value={`${kpis.openBatchCount} / ${kpis.recordedBatchCount}`}
                        unit="batches"
                        tone="primary"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Total Batches</span>
                        <span className="font-mono font-bold tabular-nums">
                            {kpis.totalBatchCount}
                        </span>
                    </div>
                </div>

                <KpiMetricCard
                    icon={<PiChartBarDuotone />}
                    label="Avg Yield %"
                    value={avgYieldText}
                    unit={kpis.avgYieldPct !== null ? '%' : undefined}
                    tone="success"
                />

                <KpiMetricCard
                    icon={<PiClockCounterClockwiseDuotone />}
                    label="Backdated Entries"
                    value={kpis.backdatedBatchCount}
                    unit="batches"
                    tone={kpis.backdatedBatchCount > 0 ? 'warning' : 'neutral'}
                />

                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiCylinderDuotone />}
                        label="Ready Consolidation"
                        value={kpis.unconsolidatedFgCount}
                        unit="FG lots"
                        tone={
                            kpis.unconsolidatedFgCount > 0
                                ? 'primary'
                                : 'neutral'
                        }
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Unconsolidated</span>
                        <span className="font-mono font-semibold tabular-nums text-primary">
                            {formatKg(kpis.unconsolidatedFgKg)} kg
                        </span>
                    </div>
                </div>
            </section>

            {/* Recent Backdated Paper Entries + Tanks Waiting Consolidation */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <section
                    aria-label="Recent Backdated Paper Entries"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <span
                                aria-hidden="true"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                            >
                                <PiClockCounterClockwiseDuotone />
                            </span>
                            <div>
                                <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                    Recent Backdated Paper Entries
                                </h2>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                    Paper shift sheets recorded retroactively
                                </p>
                            </div>
                        </div>
                        <Link
                            href="/production"
                            aria-label="Open Production module from backdated list"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-lg text-gray-600 transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary dark:border-gray-700 dark:text-gray-300"
                        >
                            <PiArrowSquareOutDuotone aria-hidden="true" />
                        </Link>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>Batch #</Th>
                                <Th>Batch Date</Th>
                                <Th>Recorded At</Th>
                                <Th className="text-right">Oil (kg)</Th>
                                <Th className="text-right">Yield %</Th>
                                <Th>Entry</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {recentBackdatedEntries.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={6}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No backdated paper entries
                                    </Td>
                                </Tr>
                            ) : (
                                recentBackdatedEntries.map((entry) => (
                                    <Tr key={entry.batchNo}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {entry.batchNo}
                                        </Td>
                                        <Td className="font-mono text-xs tabular-nums">
                                            {formatBangkokDate(entry.batchDate)}
                                        </Td>
                                        <Td className="font-mono text-xs tabular-nums">
                                            {formatBangkokDateTime(
                                                entry.recordedAt,
                                            )}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {entry.oilKg !== null
                                                ? formatKg(entry.oilKg)
                                                : '—'}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {entry.yieldPct !== null
                                                ? `${formatPctValue(entry.yieldPct)}%`
                                                : '—'}
                                        </Td>
                                        <Td>
                                            <StatusPill status="BACKDATED" />
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>

                <section
                    aria-label="Tanks Waiting Consolidation"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <span
                                aria-hidden="true"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                            >
                                <PiCylinderDuotone />
                            </span>
                            <div>
                                <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                    Tanks Waiting Consolidation
                                </h2>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                    Unconsolidated FG-BT-* lots ready for CL
                                </p>
                            </div>
                        </div>
                    </div>

                    {tanksWaitingConsolidation.length === 0 ? (
                        <div className="flex h-[180px] items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-700">
                            No unconsolidated FG lots in tanks
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {tanksWaitingConsolidation.map((tank) => (
                                <div
                                    key={tank.tankCode}
                                    className="rounded-lg border border-gray-200 p-3 dark:border-gray-700"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono text-xs font-bold text-primary">
                                                {tank.tankCode}
                                            </span>
                                            <span className="text-xs text-gray-600 dark:text-gray-300">
                                                {tank.tankName}
                                            </span>
                                        </div>
                                        <span className="font-mono text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                                            {tank.waitingLotsCount} lots ·{' '}
                                            {formatKg(tank.waitingKg)} /{' '}
                                            {formatKg(tank.capacityKg)} kg
                                        </span>
                                    </div>
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                        {tank.lots.map((lot) => (
                                            <span
                                                key={lot.lotNo}
                                                className="inline-flex items-center gap-1 rounded-md bg-primary-subtle px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary"
                                            >
                                                <span>{lot.lotNo}</span>
                                                <span className="text-gray-500">
                                                    ({formatKg(lot.kg)} kg)
                                                </span>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>

            {/* Yield per Batch Table */}
            <section
                aria-label="Yield per Batch"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-success-subtle text-xl text-success"
                    >
                        <PiChartBarDuotone />
                    </span>
                    <div>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Yield per Batch
                        </h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            Net RM issued vs oil &amp; crackling output
                        </p>
                    </div>
                </div>

                <Table compact hoverable>
                    <THead>
                        <Tr>
                            <Th>Batch #</Th>
                            <Th>Date</Th>
                            <Th>Mode</Th>
                            <Th className="text-right">Net RM (kg)</Th>
                            <Th className="text-right">Oil (kg)</Th>
                            <Th className="text-right">Crackling (kg)</Th>
                            <Th className="text-right">Yield %</Th>
                            <Th>Status</Th>
                        </Tr>
                    </THead>
                    <TBody>
                        {batchYields.length === 0 ? (
                            <Tr>
                                <Td
                                    colSpan={8}
                                    className="py-6 text-center text-xs text-gray-400"
                                >
                                    No recorded production batches
                                </Td>
                            </Tr>
                        ) : (
                            batchYields.map((b) => (
                                <Tr key={b.batchNo}>
                                    <Td className="font-mono text-xs font-bold text-primary">
                                        {b.batchNo}
                                    </Td>
                                    <Td className="font-mono text-xs tabular-nums">
                                        {formatBangkokDate(b.batchDate)}
                                    </Td>
                                    <Td className="font-mono text-xs">
                                        {b.batchType}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {formatKg(b.netRmKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                        {b.oilKg !== null
                                            ? formatKg(b.oilKg)
                                            : '—'}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {b.cracklingKg !== null
                                            ? formatKg(b.cracklingKg)
                                            : '—'}
                                    </Td>
                                    <Td className="text-right font-mono text-xs font-bold tabular-nums">
                                        {b.yieldPct !== null
                                            ? `${formatPctValue(b.yieldPct)}%`
                                            : '—'}
                                    </Td>
                                    <Td>
                                        <div className="flex flex-wrap items-center gap-1">
                                            <StatusPill
                                                status={
                                                    b.yieldWarning
                                                        ? 'FAIL'
                                                        : 'PASS'
                                                }
                                                code={
                                                    b.yieldWarning
                                                        ? 'WARN'
                                                        : 'PASS'
                                                }
                                            />
                                            {b.isBackdated && (
                                                <StatusPill status="BACKDATED" />
                                            )}
                                        </div>
                                    </Td>
                                </Tr>
                            ))
                        )}
                    </TBody>
                </Table>
            </section>
        </div>
    )
}
