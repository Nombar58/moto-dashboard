'use client'

import { useEffect, useMemo, useState } from 'react'
import Select from '@/components/ui/Select'
import { FormalA4DocumentSheet } from '@/components/erp'
import { formatColdLocation } from '@/lib/domain/cold-zones'
import {
    formatDateIsoDisplay,
    formatDateSlashDisplay,
    formatKg,
    type RcvGroupRow,
    type SelectOption,
} from './store-utils'

export interface ReceivingSlipPrintModalProps {
    rcvGroups: RcvGroupRow[]
    initialReceivingNo?: string | null
    onClose: () => void
}

export function ReceivingSlipPrintModal({
    rcvGroups,
    initialReceivingNo,
    onClose,
}: ReceivingSlipPrintModalProps) {
    const [selectedRcvNo, setSelectedRcvNo] = useState<string>(
        initialReceivingNo || rcvGroups[0]?.receivingNo || '',
    )

    useEffect(() => {
        if (initialReceivingNo) {
            setSelectedRcvNo(initialReceivingNo)
        }
    }, [initialReceivingNo])

    const rcvOptions = useMemo<SelectOption[]>(
        () =>
            rcvGroups.map((rcv) => ({
                value: rcv.receivingNo,
                label: `${rcv.receivingNo} · ${formatDateIsoDisplay(rcv.receivedAt)} · ${rcv.lotCount} RM (${formatKg(rcv.totalNetKg)} kg)`,
            })),
        [rcvGroups],
    )

    const selected = useMemo(
        () =>
            rcvGroups.find((g) => g.receivingNo === selectedRcvNo) ??
            rcvGroups[0] ??
            null,
        [rcvGroups, selectedRcvNo],
    )

    const putAwayRows = useMemo(() => {
        if (!selected) return []
        return selected.lots.flatMap((lot) =>
            lot.coldPutAways.map((pa) => ({
                ...pa,
                lotNo: lot.lotNo,
            })),
        )
    }, [selected])

    if (!selected) {
        return null
    }

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Goods Receiving Slip ${selected.receivingNo}`}
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-3 sm:p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            <FormalA4DocumentSheet
                previewTitle={`Receiving Slip · ${selected.receivingNo}`}
                toolbarStart={
                    <div className="flex flex-wrap items-center gap-2">
                        <label
                            htmlFor="rcv-print-selector"
                            className="text-xs font-bold text-gray-700"
                        >
                            เลือกเลข RCV :
                        </label>
                        <div className="w-full min-w-0 flex-1 sm:min-w-[280px]">
                            <Select<SelectOption>
                                inputId="rcv-print-selector"
                                size="sm"
                                options={rcvOptions}
                                value={
                                    rcvOptions.find(
                                        (o) => o.value === selected.receivingNo,
                                    ) ?? null
                                }
                                onChange={(opt) =>
                                    opt && setSelectedRcvNo(opt.value)
                                }
                            />
                        </div>
                    </div>
                }
                docTitle="ใบรับวัตถุดิบ (RECEIVING SLIP)"
                docNo={selected.receivingNo}
                onClose={onClose}
            >
                {/* Metadata Key-Value Block */}
                <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1 text-[16px] leading-relaxed sm:grid-cols-[245px_1fr] print:grid-cols-[245px_1fr]">
                    <dt className="text-gray-900">
                        วันที่รับวัตถุดิบ (Received Date) :
                    </dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(selected.receivedAt)}
                    </dd>

                    <dt className="text-gray-900">ผู้ขาย (Suppliers) :</dt>
                    <dd className="text-black">
                        {selected.suppliersSummary.length === 0 ? (
                            '—'
                        ) : (
                            <div className="space-y-0.5">
                                {selected.suppliersSummary.map((sup) => (
                                    <div key={sup.supplierCode}>
                                        {sup.supplierCode} · {sup.supplierName}{' '}
                                        ({formatKg(sup.billedKg)} kg
                                        {sup.province
                                            ? ` · ${sup.province}`
                                            : ''}
                                        {sup.phone ? ` · ${sup.phone}` : ''})
                                    </div>
                                ))}
                            </div>
                        )}
                    </dd>

                    <dt className="text-gray-900">
                        ทะเบียนรถ (Vehicle No.) :
                    </dt>
                    <dd className="text-black">{selected.vehicleNo ?? '—'}</dd>

                    <dt className="text-gray-900">จำนวนล็อต RM :</dt>
                    <dd className="tabular-nums text-black">
                        {selected.lotCount} ล็อต
                    </dd>

                    <dt className="text-gray-900">
                        น้ำหนักสุทธิรวม (Total Net) :
                    </dt>
                    <dd className="font-bold tabular-nums text-black">
                        {formatKg(selected.totalNetKg)} kg
                    </dd>

                    {selected.notes.length > 0 && (
                        <>
                            <dt className="text-gray-900">หมายเหตุ (Note) :</dt>
                            <dd className="text-black">
                                {selected.notes.join(' | ')}
                            </dd>
                        </>
                    )}
                </dl>

                {/* RM Lots Table under this RCV (Strictly NO monetary totals) */}
                <div className="mt-6">
                    <h4 className="mb-2 text-[16px] font-bold underline underline-offset-2">
                        รายการวัตถุดิบ (RM Lots)
                    </h4>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[600px] border-collapse border border-black text-[16px] print:min-w-0">
                            <thead>
                                <tr>
                                    <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                        #
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        RM Lot No.
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        วัตถุดิบ (Raw Material)
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        ผู้ขาย (Supplier)
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-right font-normal">
                                        Gross / Tare (kg)
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-right font-normal">
                                        Net (kg)
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        ห้องเย็น
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {selected.lots.map((lot, idx) => {
                                    const cabinetsLabel =
                                        lot.coldPutAways.length > 0
                                            ? lot.coldPutAways
                                                  .map(
                                                      (pa) =>
                                                          `${formatColdLocation(pa.cabinetCode, pa.zoneCode)} (${formatKg(pa.kg)} kg)`,
                                                  )
                                                  .join(', ')
                                            : 'รอจัดเก็บ'

                                    return (
                                        <tr key={lot.lotNo}>
                                            <td className="border border-black px-2.5 py-1.5 text-center tabular-nums">
                                                {idx + 1}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 font-semibold">
                                                <div>{lot.lotNo}</div>
                                                {lot.note && (
                                                    <div className="text-[14px] font-normal text-gray-700">
                                                        {lot.note}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5">
                                                <div className="font-semibold">
                                                    {lot.rawMaterialSku}
                                                </div>
                                                <div className="text-[14px]">
                                                    {lot.rawMaterial?.name ?? ''}
                                                </div>
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-[14px] tabular-nums">
                                                {lot.suppliers.map((s) => (
                                                    <div key={s.id}>
                                                        {s.supplierCode}:{' '}
                                                        {formatKg(s.billedKg)} kg
                                                    </div>
                                                ))}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                                {formatKg(lot.grossKg)} /{' '}
                                                {formatKg(lot.tareKg)}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-right font-semibold tabular-nums">
                                                {formatKg(lot.netKg)}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-[14px] tabular-nums">
                                                {cabinetsLabel}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                            <tfoot>
                                <tr className="font-bold">
                                    <td
                                        colSpan={4}
                                        className="border border-black px-2.5 py-1.5 text-right"
                                    >
                                        รวมทั้งหมด ({selected.lotCount} ล็อต)
                                    </td>
                                    <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                        {formatKg(selected.totalGrossKg)} /{' '}
                                        {formatKg(selected.totalTareKg)}
                                    </td>
                                    <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                        {formatKg(selected.totalNetKg)} kg
                                    </td>
                                    <td className="border border-black px-2.5 py-1.5 text-right text-[14px] tabular-nums">
                                        คงเหลือ{' '}
                                        {formatKg(selected.totalRemainingKg)} kg
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>

                {/* Cold Storage Put-Away Detail */}
                {putAwayRows.length > 0 && (
                    <div className="mt-5">
                        <h4 className="mb-2 text-[16px] font-bold underline underline-offset-2">
                            รายการจัดเก็บเข้าห้องเย็น (Cold Put-Aways)
                        </h4>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[500px] border-collapse border border-black text-[16px] print:min-w-0">
                                <thead>
                                    <tr>
                                        <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                            RM Lot No.
                                        </th>
                                        <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                            ตู้ / ห้องเย็น
                                        </th>
                                        <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                            วันที่จัดเก็บ
                                        </th>
                                        <th className="border border-black px-2.5 py-1.5 text-right font-normal">
                                            น้ำหนักจัดเก็บ (kg)
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {putAwayRows.map((pa) => (
                                        <tr key={`${pa.lotNo}-${pa.id}`}>
                                            <td className="border border-black px-2.5 py-1.5 font-semibold">
                                                {pa.lotNo}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5">
                                                {formatColdLocation(
                                                    pa.cabinetCode,
                                                    pa.zoneCode,
                                                )}
                                                {pa.cabinet?.name
                                                    ? ` · ${pa.cabinet.name}`
                                                    : ''}
                                                {pa.cabinet?.room
                                                    ? ` (${pa.cabinet.room})`
                                                    : ''}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-center tabular-nums">
                                                {formatDateSlashDisplay(pa.at)}
                                            </td>
                                            <td className="border border-black px-2.5 py-1.5 text-right font-semibold tabular-nums">
                                                {formatKg(pa.kg)} kg
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Signature Block (No Driver / Sender, No Footer) */}
                <div className="mt-10 grid grid-cols-1 gap-10 px-2 pt-12 text-center text-[16px] sm:grid-cols-2 sm:gap-16 sm:px-8 sm:pt-16 print:grid-cols-2 print:gap-16 print:px-8 print:pt-16">
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            ผู้รับวัตถุดิบ (Store Receiver)
                        </div>
                    </div>
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            หัวหน้าคลัง / ผู้ตรวจสอบ
                        </div>
                    </div>
                </div>
            </FormalA4DocumentSheet>
        </div>
    )
}

export default ReceivingSlipPrintModal
