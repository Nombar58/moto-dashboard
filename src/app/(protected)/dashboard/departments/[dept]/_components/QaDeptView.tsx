'use client'

import Link from 'next/link'
import {
    PiArrowSquareOutDuotone,
    PiCertificateDuotone,
    PiCheckCircleDuotone,
    PiClockDuotone,
    PiFlaskDuotone,
} from 'react-icons/pi'
import Table from '@/components/ui/Table'
import { KpiMetricCard, StatusPill } from '@/components/erp'
import { formatKg, formatPctValue } from '@/components/charts/format'
import type { QaDepartmentDashboardDto } from '@/lib/domain/dashboards'
import { formatBangkokDate, formatBangkokDateTime } from './dept-utils'

const { THead, TBody, Tr, Th, Td } = Table

export interface QaDeptViewProps {
    data: QaDepartmentDashboardDto
}

function isSpecCompliant(
    spec: QaDepartmentDashboardDto['metricsVsSpecs'][number],
): 'PASS' | 'FAIL' | 'PENDING' {
    if (spec.sampleCount === 0) return 'PENDING'
    if (
        spec.maxFfaPct !== null &&
        spec.avgFfaPct !== null &&
        spec.avgFfaPct > spec.maxFfaPct
    ) {
        return 'FAIL'
    }
    if (
        spec.maxMcPct !== null &&
        spec.avgMcPct !== null &&
        spec.avgMcPct > spec.maxMcPct
    ) {
        return 'FAIL'
    }
    if (
        spec.maxMoisturePct !== null &&
        spec.avgMoisturePct !== null &&
        spec.avgMoisturePct > spec.maxMoisturePct
    ) {
        return 'FAIL'
    }
    return 'PASS'
}

export function QaDeptView({ data }: QaDeptViewProps) {
    const { kpis, pendingQueue, metricsVsSpecs, pendingCoaDeliveries } = data

    const passRateValue =
        kpis.passRatePct !== null ? formatPctValue(kpis.passRatePct) : '—'
    const pendingTotal = kpis.pendingFgCount + kpis.pendingCkCount

    return (
        <div className="w-full min-w-0 space-y-4">
            {/* KPI Row */}
            <section
                aria-label="QA KPIs"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiFlaskDuotone />}
                        label="QA Pass Rate"
                        value={passRateValue}
                        unit={kpis.passRatePct !== null ? '%' : undefined}
                        tone={
                            kpis.passRatePct !== null && kpis.passRatePct < 90
                                ? 'warning'
                                : 'success'
                        }
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Pass / Fail</span>
                        <span className="font-mono font-semibold tabular-nums">
                            {kpis.passCount} / {kpis.failCount}
                        </span>
                    </div>
                </div>

                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiClockDuotone />}
                        label="Pending QA Queue"
                        value={pendingTotal}
                        unit="lots"
                        tone={pendingTotal > 0 ? 'warning' : 'success'}
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">FG / CK</span>
                        <span className="font-mono font-semibold tabular-nums">
                            {kpis.pendingFgCount} FG · {kpis.pendingCkCount} CK
                        </span>
                    </div>
                </div>

                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiCheckCircleDuotone />}
                        label="Avg %FFA"
                        value={formatPctValue(kpis.avgFfaPct)}
                        unit={kpis.avgFfaPct !== null ? '%' : undefined}
                        tone="primary"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">%M&amp;I / %Moist</span>
                        <span className="font-mono font-semibold tabular-nums">
                            {formatPctValue(kpis.avgMcPct)}% /{' '}
                            {formatPctValue(kpis.avgMoisturePct)}%
                        </span>
                    </div>
                </div>

                <KpiMetricCard
                    icon={<PiCertificateDuotone />}
                    label="Pending COA"
                    value={kpis.pendingCoaCount}
                    unit="DNs"
                    tone={kpis.pendingCoaCount > 0 ? 'warning' : 'success'}
                />
            </section>

            {/* Pending FG-BT-* & CK-* Queue */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <section
                    aria-label="Pending Finish Goods QA Queue"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <span
                                aria-hidden="true"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                            >
                                <PiClockDuotone />
                            </span>
                            <div>
                                <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                    Pending FG-BT-* Queue
                                </h2>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                    Post-production oil lots awaiting QA
                                </p>
                            </div>
                        </div>
                        <Link
                            href="/qa"
                            aria-label="Open QA module from pending FG queue"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-lg text-gray-600 transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary dark:border-gray-700 dark:text-gray-300"
                        >
                            <PiArrowSquareOutDuotone aria-hidden="true" />
                        </Link>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>FG Lot</Th>
                                <Th>Batch</Th>
                                <Th>Ended At</Th>
                                <Th className="text-right">Oil (kg)</Th>
                                <Th>Status</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {pendingQueue.finishGoods.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={5}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No pending FG lots
                                    </Td>
                                </Tr>
                            ) : (
                                pendingQueue.finishGoods.map((fg) => (
                                    <Tr key={fg.fgLotNo}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {fg.fgLotNo}
                                        </Td>
                                        <Td className="font-mono text-xs">
                                            {fg.batchNo}
                                        </Td>
                                        <Td className="font-mono text-xs tabular-nums">
                                            {formatBangkokDateTime(fg.endedAt)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {formatKg(fg.oilKg)}
                                        </Td>
                                        <Td>
                                            <StatusPill status="PENDING" />
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>

                <section
                    aria-label="Pending Crackling QA Queue"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                        >
                            <PiClockDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Pending CK-* Queue
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Crackling lots awaiting moisture QA
                            </p>
                        </div>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>CK Lot</Th>
                                <Th>Product</Th>
                                <Th>Collected</Th>
                                <Th className="text-right">Rem (kg)</Th>
                                <Th>Status</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {pendingQueue.cracklingLots.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={5}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No pending crackling lots
                                    </Td>
                                </Tr>
                            ) : (
                                pendingQueue.cracklingLots.map((ck) => (
                                    <Tr key={ck.ckLotNo}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {ck.ckLotNo}
                                        </Td>
                                        <Td className="text-xs text-gray-800 dark:text-gray-200">
                                            {ck.productName}
                                        </Td>
                                        <Td className="font-mono text-xs tabular-nums">
                                            {formatBangkokDateTime(
                                                ck.collectedAt,
                                            )}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {formatKg(ck.remainingKg)}
                                        </Td>
                                        <Td>
                                            <StatusPill status="PENDING" />
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>
            </div>

            {/* Avg %FFA / %MC / %Moisture vs Active QA Specs */}
            <section
                aria-label="QA Metrics vs Active Specs"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                    >
                        <PiFlaskDuotone />
                    </span>
                    <div>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Lab Averages vs Active QA Specs
                        </h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            %FFA, %MC, and %Moisture compared against active
                            spec thresholds
                        </p>
                    </div>
                </div>

                <Table compact hoverable>
                    <THead>
                        <Tr>
                            <Th>Spec</Th>
                            <Th>Stage</Th>
                            <Th className="text-right">Samples</Th>
                            <Th className="text-right">%FFA (Avg / Max)</Th>
                            <Th className="text-right">%MC (Avg / Max)</Th>
                            <Th className="text-right">%Moisture (Avg / Max)</Th>
                            <Th>Compliance</Th>
                        </Tr>
                    </THead>
                    <TBody>
                        {metricsVsSpecs.length === 0 ? (
                            <Tr>
                                <Td
                                    colSpan={7}
                                    className="py-6 text-center text-xs text-gray-400"
                                >
                                    No active QA specs
                                </Td>
                            </Tr>
                        ) : (
                            metricsVsSpecs.map((spec) => {
                                const compliance = isSpecCompliant(spec)
                                return (
                                    <Tr key={`${spec.specCode}-${spec.specVersion}`}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {spec.specCode}{' '}
                                            <span className="text-gray-400">
                                                v{spec.specVersion}
                                            </span>
                                        </Td>
                                        <Td className="font-mono text-xs">
                                            {spec.stage}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {spec.sampleCount}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {formatPctValue(spec.avgFfaPct)} /{' '}
                                            {formatPctValue(spec.maxFfaPct)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {formatPctValue(spec.avgMcPct)} /{' '}
                                            {formatPctValue(spec.maxMcPct)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {formatPctValue(spec.avgMoisturePct)}{' '}
                                            /{' '}
                                            {formatPctValue(spec.maxMoisturePct)}
                                        </Td>
                                        <Td>
                                            <StatusPill status={compliance} />
                                        </Td>
                                    </Tr>
                                )
                            })
                        )}
                    </TBody>
                </Table>
            </section>

            {/* Pending COA Deliveries */}
            <section
                aria-label="Pending COA Deliveries"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                    >
                        <PiCertificateDuotone />
                    </span>
                    <div>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Pending COA Deliveries
                        </h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            Delivery notes without an active COA certificate
                        </p>
                    </div>
                </div>

                <Table compact hoverable>
                    <THead>
                        <Tr>
                            <Th>DN #</Th>
                            <Th>Date</Th>
                            <Th>Customer</Th>
                            <Th>SO #</Th>
                            <Th>Type</Th>
                            <Th className="text-right">Total (kg)</Th>
                            <Th>Status</Th>
                        </Tr>
                    </THead>
                    <TBody>
                        {pendingCoaDeliveries.length === 0 ? (
                            <Tr>
                                <Td
                                    colSpan={7}
                                    className="py-6 text-center text-xs text-gray-400"
                                >
                                    All deliveries have issued COA certificates
                                </Td>
                            </Tr>
                        ) : (
                            pendingCoaDeliveries.map((del) => (
                                <Tr key={del.deliveryNo}>
                                    <Td className="font-mono text-xs font-bold text-primary">
                                        <Link
                                            href={`/traceability?q=${encodeURIComponent(del.deliveryNo)}`}
                                            className="hover:underline"
                                        >
                                            {del.deliveryNo}
                                        </Link>
                                    </Td>
                                    <Td className="font-mono text-xs tabular-nums">
                                        {formatBangkokDate(del.deliveryDate)}
                                    </Td>
                                    <Td>
                                        <span className="font-mono text-xs font-semibold text-gray-600 dark:text-gray-300">
                                            {del.customerCode}
                                        </span>{' '}
                                        <span className="text-xs text-gray-800 dark:text-gray-200">
                                            {del.customerName}
                                        </span>
                                    </Td>
                                    <Td className="font-mono text-xs">
                                        {del.soNumber ?? '—'}
                                    </Td>
                                    <Td className="font-mono text-xs">
                                        {del.itemType}
                                    </Td>
                                    <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                        {formatKg(del.totalKg)}
                                    </Td>
                                    <Td>
                                        <StatusPill
                                            status="PENDING"
                                            code="NO COA"
                                        />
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
