'use client'

import { useMemo } from 'react'
import { PiClipboardTextDuotone } from 'react-icons/pi'
import Button from '@/components/ui/Button'
import Dialog from '@/components/ui/Dialog'
import Tag from '@/components/ui/Tag'
import { StatusPill } from '@/components/erp'
import { formatColdLocation } from '@/lib/domain/cold-zones'
import {
    formatDateIsoDisplay,
    formatKg,
    round3,
} from './store-utils'

export interface RequisitionSupplierRef {
    id: number
    supplierCode: string
    supplier?: {
        code: string
        name: string
    } | null
}

export interface RequisitionDetailIssue {
    id: number
    requisitionNo: string
    round: number
    issuedAt: string
    lotNo: string
    cabinetCode: string
    zoneCode?: string | null
    kg: string | number
    receiving?: {
        lotNo: string
        receivingNo: string
        receivedAt: string
        suppliers?: RequisitionSupplierRef[]
    } | null
    cabinet?: {
        code: string
        name: string
        room: string
    } | null
}

export interface RequisitionDetailReturn {
    id: number
    requisitionNo: string
    at: string
    lotNo: string
    cabinetCode: string
    zoneCode?: string | null
    kg: string | number
    receiving?: {
        lotNo: string
        receivingNo: string
        receivedAt: string
        suppliers?: RequisitionSupplierRef[]
    } | null
    cabinet?: {
        code: string
        name: string
        room: string
    } | null
}

export interface RequisitionDetailRow {
    requisitionNo: string
    requestedAt: string
    neededAt: string
    rawMaterialSku: string
    kg: string | number
    note: string | null
    rawMaterial?: {
        sku: string
        name: string
    } | null
    issues: RequisitionDetailIssue[]
    returns: RequisitionDetailReturn[]
    batch?: {
        batchNo: string
        startedAt: string | null
        endedAt?: string | null
    } | null
    requestedKg: number
    issuedKg: number
    returnedKg: number
    netIssuedKg: number
    shortfallKg?: number
    pendingKg: number
    isClosedPartial?: boolean
    isProductionStarted?: boolean
}

export interface RequisitionDetailModalProps {
    requisition: RequisitionDetailRow | null
    onClose: () => void
}

function collectUniqueSuppliers(
    suppliers: RequisitionSupplierRef[] | undefined,
): Array<[string, string]> {
    if (!suppliers || suppliers.length === 0) return []
    return Array.from(
        new Map(
            suppliers.map((s) => [
                s.supplierCode,
                s.supplier?.name ?? s.supplierCode,
            ]),
        ).entries(),
    )
}

function cleanDisplayNote(note: string | null | undefined): string {
    if (!note) return ''
    return note
        .replaceAll('[CLOSED_PARTIAL]', '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join(' | ')
}

function renderSupplierTags(suppliers: Array<[string, string]>) {
    if (suppliers.length === 0) {
        return <span className="text-xs text-gray-400">—</span>
    }
    return (
        <div className="flex flex-wrap gap-1">
            {suppliers.map(([code, name]) => (
                <span key={code} title={name}>
                    <Tag className="font-mono text-xs font-semibold">
                        {code}
                    </Tag>
                </span>
            ))}
        </div>
    )
}

export function RequisitionDetailModal({
    requisition,
    onClose,
}: RequisitionDetailModalProps) {
    const sortedIssues = useMemo(() => {
        if (!requisition) return []
        return [...requisition.issues].sort(
            (a, b) =>
                a.round - b.round ||
                new Date(a.issuedAt).getTime() - new Date(b.issuedAt).getTime() ||
                a.id - b.id,
        )
    }, [requisition])

    const sortedReturns = useMemo(() => {
        if (!requisition) return []
        return [...requisition.returns].sort(
            (a, b) =>
                new Date(a.at).getTime() - new Date(b.at).getTime() ||
                a.id - b.id,
        )
    }, [requisition])

    const allIssuedSuppliers = useMemo(() => {
        const map = new Map<string, string>()
        for (const issue of sortedIssues) {
            for (const s of issue.receiving?.suppliers ?? []) {
                if (!map.has(s.supplierCode)) {
                    map.set(s.supplierCode, s.supplier?.name ?? s.supplierCode)
                }
            }
        }
        return Array.from(map.entries())
    }, [sortedIssues])

    if (!requisition) {
        return null
    }

    const shortfallKg =
        requisition.shortfallKg ??
        Math.max(0, round3(requisition.requestedKg - requisition.netIssuedKg))
    const noteText = cleanDisplayNote(requisition.note)

    return (
        <Dialog
            isOpen={Boolean(requisition)}
            width={780}
            onClose={onClose}
            onRequestClose={onClose}
        >
            <div className="space-y-4">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-3 dark:border-gray-700">
                    <div className="flex min-w-0 items-center gap-3">
                        <span
                            aria-hidden="true"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                        >
                            <PiClipboardTextDuotone />
                        </span>
                        <div className="min-w-0">
                            <h5 className="font-mono text-base font-bold text-gray-900 dark:text-gray-100">
                                {requisition.requisitionNo}
                            </h5>
                            <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                                {requisition.rawMaterialSku}
                                {requisition.rawMaterial?.name
                                    ? ` · ${requisition.rawMaterial.name}`
                                    : ''}
                                {requisition.batch?.batchNo
                                    ? ` • ${requisition.batch.batchNo}`
                                    : ''}
                            </p>
                        </div>
                    </div>

                    {requisition.isClosedPartial ? (
                        <StatusPill
                            status="PASS"
                            code={
                                requisition.isProductionStarted
                                    ? 'CLOSED · PROD'
                                    : 'CLOSED'
                            }
                        />
                    ) : requisition.pendingKg <= 0 ? (
                        <StatusPill status="PASS" code="FULFILLED" />
                    ) : (
                        <StatusPill status="PENDING" code="PENDING" />
                    )}
                </div>

                {/* 4 Summary Metric Tiles */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-700 dark:bg-gray-800/60">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Requested
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-gray-900 dark:text-gray-100">
                            {formatKg(requisition.requestedKg)} kg
                        </div>
                    </div>
                    <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-700 dark:bg-gray-800/60">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Issued
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-primary">
                            {formatKg(requisition.issuedKg)} kg
                        </div>
                    </div>
                    <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-700 dark:bg-gray-800/60">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Returned
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-gray-700 dark:text-gray-300">
                            {formatKg(requisition.returnedKg)} kg
                        </div>
                    </div>
                    <div className="rounded-xl border border-primary/25 bg-primary-subtle/25 p-3 dark:border-primary/40 dark:bg-primary/10">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-primary">
                            Net Issued
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-gray-900 dark:text-gray-100">
                            {formatKg(requisition.netIssuedKg)} kg
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-gray-600 dark:text-gray-400">
                            {requisition.isClosedPartial
                                ? `ขาด ${formatKg(shortfallKg)} kg`
                                : `Pending: ${formatKg(requisition.pendingKg)} kg`}
                        </div>
                    </div>
                </div>

                {/* Info Strip */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-gray-200/80 bg-white px-3.5 py-2.5 text-xs dark:border-gray-700 dark:bg-gray-800/50">
                    <div>
                        <span className="text-gray-500 dark:text-gray-400">
                            Requested:{' '}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                            {formatDateIsoDisplay(requisition.requestedAt)}
                        </span>
                    </div>
                    <div>
                        <span className="text-gray-500 dark:text-gray-400">
                            Needed:{' '}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                            {formatDateIsoDisplay(requisition.neededAt)}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-gray-500 dark:text-gray-400">
                            Sup Code:
                        </span>
                        {renderSupplierTags(allIssuedSuppliers)}
                    </div>
                    {noteText && (
                        <div className="w-full text-gray-600 dark:text-gray-300">
                            <span className="text-gray-500 dark:text-gray-400">
                                Note:{' '}
                            </span>
                            {noteText}
                        </div>
                    )}
                </div>

                {/* Issued RM Lots Table */}
                <div className="space-y-2">
                    <h6 className="text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
                        รายการเบิกวัตถุดิบ (FIFO Issues · {sortedIssues.length})
                    </h6>
                    <div className="max-h-60 overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
                        <table className="w-full min-w-[600px] border-collapse text-xs">
                            <thead className="sticky top-0 bg-gray-50 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                                <tr>
                                    <th className="px-3 py-2">Round</th>
                                    <th className="px-3 py-2">RM Lot / RCV</th>
                                    <th className="px-3 py-2">Sup Code</th>
                                    <th className="px-3 py-2">Cabinet / Zone</th>
                                    <th className="px-3 py-2">Issued At</th>
                                    <th className="px-3 py-2 text-right">
                                        Qty (kg)
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/70">
                                {sortedIssues.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan={6}
                                            className="px-3 py-6 text-center text-gray-500 dark:text-gray-400"
                                        >
                                            ยังไม่มีรายการเบิกวัตถุดิบ
                                        </td>
                                    </tr>
                                ) : (
                                    sortedIssues.map((issue) => (
                                        <tr
                                            key={issue.id}
                                            className="bg-white dark:bg-gray-900/40"
                                        >
                                            <td className="px-3 py-2 font-mono font-semibold text-gray-600 dark:text-gray-400">
                                                R{issue.round}
                                            </td>
                                            <td className="px-3 py-2">
                                                <div className="font-mono font-semibold text-gray-900 dark:text-gray-100">
                                                    {issue.lotNo}
                                                </div>
                                                {issue.receiving?.receivingNo && (
                                                    <div className="font-mono text-[11px] text-gray-500 dark:text-gray-400">
                                                        {
                                                            issue.receiving
                                                                .receivingNo
                                                        }
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-2">
                                                {renderSupplierTags(
                                                    collectUniqueSuppliers(
                                                        issue.receiving
                                                            ?.suppliers,
                                                    ),
                                                )}
                                            </td>
                                            <td className="px-3 py-2 font-mono text-gray-700 dark:text-gray-300">
                                                {formatColdLocation(
                                                    issue.cabinetCode,
                                                    issue.zoneCode,
                                                )}
                                            </td>
                                            <td className="px-3 py-2 font-mono tabular-nums text-gray-600 dark:text-gray-400">
                                                {formatDateIsoDisplay(
                                                    issue.issuedAt,
                                                )}
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                                {formatKg(issue.kg)}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Returned RM Lots Table */}
                {sortedReturns.length > 0 && (
                    <div className="space-y-2">
                        <h6 className="text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
                            รายการคืนวัตถุดิบ (RM Returns ·{' '}
                            {sortedReturns.length})
                        </h6>
                        <div className="max-h-48 overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
                            <table className="w-full min-w-[540px] border-collapse text-xs">
                                <thead className="sticky top-0 bg-gray-50 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                                    <tr>
                                        <th className="px-3 py-2">RM Lot</th>
                                        <th className="px-3 py-2">Sup Code</th>
                                        <th className="px-3 py-2">
                                            Cabinet / Zone
                                        </th>
                                        <th className="px-3 py-2">
                                            Returned At
                                        </th>
                                        <th className="px-3 py-2 text-right">
                                            Qty (kg)
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 dark:divide-gray-700/70">
                                    {sortedReturns.map((ret) => (
                                        <tr
                                            key={ret.id}
                                            className="bg-white dark:bg-gray-900/40"
                                        >
                                            <td className="px-3 py-2 font-mono font-semibold text-gray-900 dark:text-gray-100">
                                                {ret.lotNo}
                                            </td>
                                            <td className="px-3 py-2">
                                                {renderSupplierTags(
                                                    collectUniqueSuppliers(
                                                        ret.receiving
                                                            ?.suppliers,
                                                    ),
                                                )}
                                            </td>
                                            <td className="px-3 py-2 font-mono text-gray-700 dark:text-gray-300">
                                                {formatColdLocation(
                                                    ret.cabinetCode,
                                                    ret.zoneCode,
                                                )}
                                            </td>
                                            <td className="px-3 py-2 font-mono tabular-nums text-gray-600 dark:text-gray-400">
                                                {formatDateIsoDisplay(ret.at)}
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                                {formatKg(ret.kg)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Footer */}
                <div className="flex justify-end border-t border-gray-200 pt-3 dark:border-gray-700">
                    <Button
                        type="button"
                        size="sm"
                        variant="default"
                        onClick={onClose}
                    >
                        ปิด
                    </Button>
                </div>
            </div>
        </Dialog>
    )
}

export default RequisitionDetailModal
