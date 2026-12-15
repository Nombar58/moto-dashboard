'use client'

import Link from 'next/link'
import {
    PiArrowSquareOutDuotone,
    PiCylinderDuotone,
    PiPackageDuotone,
    PiQueueDuotone,
    PiSnowflakeDuotone,
} from 'react-icons/pi'
import Table from '@/components/ui/Table'
import { KpiMetricCard, StatusPill } from '@/components/erp'
import { ColdCabinetBars, TankCapacityGauge } from '@/components/charts'
import { formatKg } from '@/components/charts/format'
import type { StoreDepartmentDashboardDto } from '@/lib/domain/dashboards'
import { formatBangkokDate, formatBangkokDateTime } from './dept-utils'

const { THead, TBody, Tr, Th, Td } = Table

export interface StoreDeptViewProps {
    data: StoreDepartmentDashboardDto
}

export function StoreDeptView({ data }: StoreDeptViewProps) {
    const {
        kpis,
        coldCabinets,
        pendingRequisitions,
        headOfFifoQueue,
        tanks,
        unshippedPackages,
    } = data

    return (
        <div className="w-full min-w-0 space-y-4">
            {/* KPI Row */}
            <section
                aria-label="Store KPIs"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
                <KpiMetricCard
                    icon={<PiSnowflakeDuotone />}
                    label="Cold Stock"
                    value={formatKg(kpis.totalColdStockKg)}
                    unit="kg"
                    tone="primary"
                />
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiQueueDuotone />}
                        label="Pending RQ"
                        value={kpis.pendingRequisitionCount}
                        unit="reqs"
                        tone={
                            kpis.pendingRequisitionCount > 0
                                ? 'warning'
                                : 'success'
                        }
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Remaining</span>
                        <span className="font-mono font-semibold tabular-nums text-warning">
                            {formatKg(kpis.pendingRequisitionKg)} kg
                        </span>
                    </div>
                </div>
                <KpiMetricCard
                    icon={<PiCylinderDuotone />}
                    label="Tank Stock"
                    value={formatKg(kpis.totalTankStockKg)}
                    unit="kg"
                    tone="primary"
                />
                <div className="flex flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                    <KpiMetricCard
                        icon={<PiPackageDuotone />}
                        label="Ready Packages"
                        value={kpis.readyPackagingCount}
                        unit="pkgs"
                        tone="success"
                        className="border-0"
                    />
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 px-4 py-2 text-xs dark:border-gray-700">
                        <span className="text-gray-500">Net Weight</span>
                        <span className="font-mono font-semibold tabular-nums text-success">
                            {formatKg(kpis.readyPackagingKg)} kg
                        </span>
                    </div>
                </div>
            </section>

            {/* Cold Cabinets Bars + Tank Gauges */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <ColdCabinetBars cabinets={coldCabinets} />
                <TankCapacityGauge tanks={tanks} />
            </div>

            {/* Cold Cabinet In / Out / Balance Matrix */}
            <section
                aria-label="Cold Cabinet In Out Balance"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiSnowflakeDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Cold Cabinet In / Out / Balance (CS-001..003)
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Put-away, issued, returned, and active RM stock
                            </p>
                        </div>
                    </div>
                    <Link
                        href="/store"
                        aria-label="Open Store module from cold cabinet table"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-lg text-gray-600 transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary dark:border-gray-700 dark:text-gray-300"
                    >
                        <PiArrowSquareOutDuotone aria-hidden="true" />
                    </Link>
                </div>

                <Table compact hoverable>
                    <THead>
                        <Tr>
                            <Th>Cabinet</Th>
                            <Th>Room</Th>
                            <Th className="text-right">In (kg)</Th>
                            <Th className="text-right">Out (kg)</Th>
                            <Th className="text-right">Return (kg)</Th>
                            <Th className="text-right">Balance (kg)</Th>
                            <Th className="text-right">Active Lots</Th>
                            <Th>Status</Th>
                        </Tr>
                    </THead>
                    <TBody>
                        {coldCabinets.length === 0 ? (
                            <Tr>
                                <Td
                                    colSpan={8}
                                    className="py-6 text-center text-xs text-gray-400"
                                >
                                    No cold cabinets configured
                                </Td>
                            </Tr>
                        ) : (
                            coldCabinets.map((cab) => (
                                <Tr key={cab.code}>
                                    <Td className="font-mono text-xs font-bold text-primary">
                                        {cab.code}
                                    </Td>
                                    <Td className="text-xs text-gray-600 dark:text-gray-300">
                                        {cab.room}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {formatKg(cab.putAwayKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {formatKg(cab.issuedKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {formatKg(cab.returnedKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs font-bold tabular-nums">
                                        {formatKg(cab.currentKg)}
                                    </Td>
                                    <Td className="text-right font-mono text-xs tabular-nums">
                                        {cab.activeLotCount}
                                    </Td>
                                    <Td>
                                        <StatusPill
                                            status={
                                                cab.status === 'ACTIVE'
                                                    ? 'ACTIVE'
                                                    : 'INACTIVE'
                                            }
                                        />
                                    </Td>
                                </Tr>
                            ))
                        )}
                    </TBody>
                </Table>
            </section>

            {/* Pending RQ + Head-of-FIFO Queue */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <section
                    aria-label="Pending Production Requisitions"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                        >
                            <PiQueueDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Pending RQ from Production
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Open RM requisitions awaiting FIFO issue
                            </p>
                        </div>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>RQ #</Th>
                                <Th>Batch</Th>
                                <Th>Needed</Th>
                                <Th className="text-right">Req (kg)</Th>
                                <Th className="text-right">Rem (kg)</Th>
                                <Th>Status</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {pendingRequisitions.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={6}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No pending requisitions
                                    </Td>
                                </Tr>
                            ) : (
                                pendingRequisitions.map((rq) => (
                                    <Tr key={rq.requisitionNo}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {rq.requisitionNo}
                                        </Td>
                                        <Td className="font-mono text-xs text-gray-600 dark:text-gray-300">
                                            {rq.batchNo ?? '—'}
                                        </Td>
                                        <Td className="font-mono text-xs tabular-nums">
                                            {formatBangkokDateTime(rq.neededAt)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs tabular-nums">
                                            {formatKg(rq.requestedKg)}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-bold tabular-nums text-warning">
                                            {formatKg(rq.remainingToIssueKg)}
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
                    aria-label="Head-of-FIFO Queue"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiSnowflakeDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Head-of-FIFO Queue
                            </h2>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Next RM lots to issue strictly by receivedAt
                            </p>
                        </div>
                    </div>

                    <Table compact hoverable>
                        <THead>
                            <Tr>
                                <Th>RM Lot</Th>
                                <Th>SKU</Th>
                                <Th>Received</Th>
                                <Th>Cabinets</Th>
                                <Th className="text-right">Rem (kg)</Th>
                                <Th>Queue</Th>
                            </Tr>
                        </THead>
                        <TBody>
                            {headOfFifoQueue.length === 0 ? (
                                <Tr>
                                    <Td
                                        colSpan={6}
                                        className="py-6 text-center text-xs text-gray-400"
                                    >
                                        No active RM lots in cold storage
                                    </Td>
                                </Tr>
                            ) : (
                                headOfFifoQueue.map((lot) => (
                                    <Tr key={lot.lotNo}>
                                        <Td className="font-mono text-xs font-bold text-primary">
                                            {lot.lotNo}
                                        </Td>
                                        <Td className="font-mono text-xs">
                                            {lot.rawMaterialSku}
                                        </Td>
                                        <Td className="font-mono text-xs tabular-nums">
                                            {formatBangkokDate(lot.receivedAt)}
                                        </Td>
                                        <Td className="font-mono text-xs text-gray-600 dark:text-gray-300">
                                            {lot.cabinetCodes.join(', ') || '—'}
                                        </Td>
                                        <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {formatKg(lot.remainingKg)}
                                        </Td>
                                        <Td>
                                            {lot.isHeadOfFifo ? (
                                                <StatusPill status="FIFO" />
                                            ) : (
                                                <StatusPill
                                                    status="PENDING"
                                                    code="NEXT"
                                                />
                                            )}
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </TBody>
                    </Table>
                </section>
            </div>

            {/* Ready-to-Ship Packages */}
            <section
                aria-label="Ready-to-Ship Packages"
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
            >
                <div className="mb-3 flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-success-subtle text-xl text-success"
                    >
                        <PiPackageDuotone />
                    </span>
                    <div>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Ready-to-Ship Packages
                        </h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            Unshipped packaged oil awaiting Delivery Note
                        </p>
                    </div>
                </div>

                <Table compact hoverable>
                    <THead>
                        <Tr>
                            <Th>Package #</Th>
                            <Th>Packaged At</Th>
                            <Th>CL Lot</Th>
                            <Th>Tank</Th>
                            <Th>Container</Th>
                            <Th className="text-right">Net (kg)</Th>
                        </Tr>
                    </THead>
                    <TBody>
                        {unshippedPackages.length === 0 ? (
                            <Tr>
                                <Td
                                    colSpan={6}
                                    className="py-6 text-center text-xs text-gray-400"
                                >
                                    No unshipped packages in staging
                                </Td>
                            </Tr>
                        ) : (
                            unshippedPackages.map((pkg) => (
                                <Tr key={pkg.packageNo}>
                                    <Td className="font-mono text-xs font-bold text-primary">
                                        {pkg.packageNo}
                                    </Td>
                                    <Td className="font-mono text-xs tabular-nums">
                                        {formatBangkokDateTime(pkg.packagedAt)}
                                    </Td>
                                    <Td className="font-mono text-xs">
                                        <Link
                                            href={`/traceability?q=${encodeURIComponent(pkg.clLotNo)}`}
                                            className="text-primary hover:underline"
                                        >
                                            {pkg.clLotNo}
                                        </Link>
                                    </Td>
                                    <Td className="font-mono text-xs">
                                        {pkg.tankCode}
                                    </Td>
                                    <Td className="font-mono text-xs">
                                        {pkg.packagingTypeCode}
                                    </Td>
                                    <Td className="text-right font-mono text-xs font-semibold tabular-nums">
                                        {formatKg(pkg.netKg)}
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
