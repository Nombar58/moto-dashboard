'use client'

import { useEffect, useMemo, useState } from 'react'
import Select from '@/components/ui/Select'
import { FormalA4DocumentSheet } from '@/components/erp'
import { formatColdLocation } from '@/lib/domain/cold-zones'
import {
    formatDateIsoDisplay,
    formatDateSlashDisplay,
    formatKg,
    round3,
    type SelectOption,
} from './store-utils'

export interface PrintableRequisitionIssue {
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
    } | null
    cabinet?: {
        code: string
        name: string
        room: string
    } | null
}

export interface PrintableRequisitionReturn {
    id: number
    requisitionNo: string
    at: string
    lotNo: string
    cabinetCode: string
    zoneCode?: string | null
    kg: string | number
    cabinet?: {
        code: string
        name: string
        room: string
    } | null
}

export interface PrintableRequisitionRow {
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
    issues: PrintableRequisitionIssue[]
    returns: PrintableRequisitionReturn[]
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
    status?: 'FULFILLED' | 'CLOSED_PARTIAL' | 'PENDING'
    isFulfilled?: boolean
    isClosed?: boolean
    isClosedPartial?: boolean
    isProductionStarted?: boolean
}

export interface RequisitionSlipPrintModalProps {
    requisitions: PrintableRequisitionRow[]
    initialRequisitionNo?: string | null
    onClose: () => void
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

export function RequisitionSlipPrintModal({
    requisitions,
    initialRequisitionNo,
    onClose,
}: RequisitionSlipPrintModalProps) {
    const [selectedRqNo, setSelectedRqNo] = useState<string>(
        initialRequisitionNo || requisitions[0]?.requisitionNo || '',
    )

    useEffect(() => {
        if (initialRequisitionNo) {
            setSelectedRqNo(initialRequisitionNo)
        }
    }, [initialRequisitionNo])

    const rqOptions = useMemo<SelectOption[]>(
        () =>
            requisitions.map((rq) => ({
                value: rq.requisitionNo,
                label: `${rq.requisitionNo} · ${formatDateIsoDisplay(rq.requestedAt)} · ${rq.rawMaterialSku} (${formatKg(rq.netIssuedKg)} / ${formatKg(rq.requestedKg)} kg)`,
            })),
        [requisitions],
    )

    const selected = useMemo(
        () =>
            requisitions.find((rq) => rq.requisitionNo === selectedRqNo) ??
            requisitions[0] ??
            null,
        [requisitions, selectedRqNo],
    )

    const sortedIssues = useMemo(() => {
        if (!selected) return []
        return [...selected.issues].sort(
            (a, b) =>
                a.round - b.round ||
                new Date(a.issuedAt).getTime() - new Date(b.issuedAt).getTime(),
        )
    }, [selected])

    const sortedReturns = useMemo(() => {
        if (!selected) return []
        return [...selected.returns].sort(
            (a, b) =>
                new Date(a.at).getTime() - new Date(b.at).getTime() ||
                a.id - b.id,
        )
    }, [selected])

    if (!selected) {
        return null
    }

    const totalIssuedKg = round3(
        sortedIssues.reduce((sum, item) => sum + Number(item.kg ?? 0), 0),
    )
    const totalReturnedKg = round3(
        sortedReturns.reduce((sum, item) => sum + Number(item.kg ?? 0), 0),
    )
    const shortfallKg =
        selected.shortfallKg ??
        Math.max(0, round3(selected.requestedKg - selected.netIssuedKg))
    const statusLabel = selected.isClosedPartial
        ? `ปิดการเบิก (ขาด ${formatKg(shortfallKg)} kg)`
        : selected.pendingKg <= 0
          ? 'จ่ายครบตามแผน (Fulfilled)'
          : `รอจ่ายเพิ่ม (คงค้าง ${formatKg(selected.pendingKg)} kg)`
    const noteText = cleanDisplayNote(selected.note)

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Requisition Slip ${selected.requisitionNo}`}
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-3 sm:p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            <FormalA4DocumentSheet
                previewTitle={`Requisition Slip · ${selected.requisitionNo}`}
                toolbarStart={
                    <div className="flex flex-wrap items-center gap-2">
                        <label
                            htmlFor="rq-print-selector"
                            className="text-xs font-bold text-gray-700"
                        >
                            เลือกเลข RQ :
                        </label>
                        <div className="w-full min-w-0 flex-1 sm:min-w-[280px]">
                            <Select<SelectOption>
                                inputId="rq-print-selector"
                                size="sm"
                                options={rqOptions}
                                value={
                                    rqOptions.find(
                                        (o) =>
                                            o.value === selected.requisitionNo,
                                    ) ?? null
                                }
                                onChange={(opt) =>
                                    opt && setSelectedRqNo(opt.value)
                                }
                            />
                        </div>
                    </div>
                }
                docTitle="ใบเบิกวัตถุดิบ (RAW MATERIAL REQUISITION SLIP)"
                formDocNo="FM-PRO-001"
                docNo={selected.requisitionNo}
                onClose={onClose}
            >
                {/* Metadata Key-Value Block */}
                <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1 text-[16px] leading-relaxed sm:grid-cols-[245px_1fr] print:grid-cols-[245px_1fr]">
                    <dt className="text-gray-900">
                        วันที่ขอเบิก (Requested Date) :
                    </dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(selected.requestedAt)}
                    </dd>

                    <dt className="text-gray-900">
                        วันที่ต้องการใช้ (Needed Date) :
                    </dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(selected.neededAt)}
                    </dd>

                    <dt className="text-gray-900">วัตถุดิบ (Raw Material) :</dt>
                    <dd className="font-semibold text-black">
                        {selected.rawMaterialSku}
                        {selected.rawMaterial?.name
                            ? ` · ${selected.rawMaterial.name}`
                            : ''}
                    </dd>

                    <dt className="text-gray-900">Batch การผลิต :</dt>
                    <dd className="tabular-nums text-black">
                        {selected.batch?.batchNo ?? '—'}
                    </dd>

                    <dt className="text-gray-900">
                        จำนวนที่ขอเบิก (Requested Qty) :
                    </dt>
                    <dd className="tabular-nums text-black">
                        {formatKg(selected.requestedKg)} kg
                    </dd>

                    <dt className="text-gray-900">
                        จ่ายสุทธิ (Net Issued Qty) :
                    </dt>
                    <dd className="font-bold tabular-nums text-black">
                        {formatKg(selected.netIssuedKg)} kg
                        {selected.returnedKg > 0 && (
                            <span className="ml-2 font-normal text-gray-800">
                                (จ่าย {formatKg(selected.issuedKg)} − คืน{' '}
                                {formatKg(selected.returnedKg)} kg)
                            </span>
                        )}
                    </dd>

                    <dt className="text-gray-900">สถานะการเบิก (Status) :</dt>
                    <dd className="font-semibold text-black">{statusLabel}</dd>

                    {noteText && (
                        <>
                            <dt className="text-gray-900">หมายเหตุ (Note) :</dt>
                            <dd className="text-black">{noteText}</dd>
                        </>
                    )}
                </dl>

                {/* FIFO Issues Table */}
                <div className="mt-6">
                    <h4 className="mb-2 text-[16px] font-bold underline underline-offset-2">
                        รายการจ่ายวัตถุดิบตาม FIFO (RM Issues)
                    </h4>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[600px] border-collapse border border-black text-[16px] print:min-w-0">
                            <thead>
                                <tr>
                                    <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                        # (รอบ)
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        RM Lot No.
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        อ้างอิง RCV
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        ตู้ / Zone (ห้องเย็น)
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                        วันที่จ่าย
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-right font-normal">
                                        น้ำหนักจ่าย (kg)
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {sortedIssues.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan={6}
                                            className="border border-black px-2.5 py-4 text-center text-gray-700"
                                        >
                                            ยังไม่มีรายการจ่ายวัตถุดิบ
                                        </td>
                                    </tr>
                                ) : (
                                    sortedIssues.map((issue) => (
                                        <tr key={issue.id}>
                                            <td className="border border-black px-2.5 py-1.5 text-center tabular-nums">
                                                R{issue.round}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 font-semibold">
                                                {issue.lotNo}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 tabular-nums">
                                                {issue.receiving?.receivingNo ??
                                                    '—'}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5">
                                                {formatColdLocation(
                                                    issue.cabinetCode,
                                                    issue.zoneCode,
                                                )}
                                                {issue.cabinet?.name
                                                    ? ` · ${issue.cabinet.name}`
                                                    : ''}
                                                {issue.cabinet?.room
                                                    ? ` (${issue.cabinet.room})`
                                                    : ''}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-center tabular-nums">
                                                {formatDateSlashDisplay(
                                                    issue.issuedAt,
                                                )}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-right font-semibold tabular-nums">
                                                {formatKg(issue.kg)}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                            {sortedIssues.length > 0 && (
                                <tfoot>
                                    <tr className="font-bold">
                                        <td
                                            colSpan={5}
                                            className="border border-black px-2.5 py-1.5 text-right"
                                        >
                                            รวมจ่ายทั้งหมด (
                                            {sortedIssues.length} รายการ)
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                            {formatKg(totalIssuedKg)} kg
                                        </td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                </div>

                {/* Returns Detail Table */}
                {sortedReturns.length > 0 && (
                    <div className="mt-5">
                        <h4 className="mb-2 text-[16px] font-bold underline underline-offset-2">
                            รายการคืนวัตถุดิบ (RM Returns)
                        </h4>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[500px] border-collapse border border-black text-[16px] print:min-w-0">
                                <thead>
                                    <tr>
                                        <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                            #
                                        </th>
                                        <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                            RM Lot No.
                                        </th>
                                        <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                            ตู้ / Zone ที่คืนเข้า
                                        </th>
                                        <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                            วันที่คืน
                                        </th>
                                        <th className="border border-black px-2.5 py-1.5 text-right font-normal">
                                            น้ำหนักคืน (kg)
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sortedReturns.map((ret, idx) => (
                                        <tr key={ret.id}>
                                            <td className="border border-black px-2.5 py-1.5 text-center tabular-nums">
                                                {idx + 1}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 font-semibold">
                                                {ret.lotNo}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5">
                                                {formatColdLocation(
                                                    ret.cabinetCode,
                                                    ret.zoneCode,
                                                )}
                                                {ret.cabinet?.name
                                                    ? ` · ${ret.cabinet.name}`
                                                    : ''}
                                                {ret.cabinet?.room
                                                    ? ` (${ret.cabinet.room})`
                                                    : ''}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-center tabular-nums">
                                                {formatDateSlashDisplay(ret.at)}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-right font-semibold tabular-nums">
                                                {formatKg(ret.kg)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr className="font-bold">
                                        <td
                                            colSpan={4}
                                            className="border border-black px-2.5 py-1.5 text-right"
                                        >
                                            รวมคืนทั้งหมด ({sortedReturns.length}{' '}
                                            รายการ)
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                            {formatKg(totalReturnedKg)} kg
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>
                )}

                {/* Signature Block (No Footer) */}
                <div className="mt-10 grid grid-cols-1 gap-10 px-2 pt-12 text-center text-[16px] sm:grid-cols-2 sm:gap-16 sm:px-8 sm:pt-16 print:grid-cols-2 print:gap-16 print:px-8 print:pt-16">
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            ผู้เบิกวัตถุดิบ (Production Requester)
                        </div>
                    </div>
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            ผู้จ่ายวัตถุดิบ / หัวหน้าคลัง (Store Issuer)
                        </div>
                    </div>
                </div>
            </FormalA4DocumentSheet>
        </div>
    )
}

export default RequisitionSlipPrintModal
