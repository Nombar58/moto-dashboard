'use client'

import { useEffect, useMemo, useState } from 'react'
import { PiXDuotone } from 'react-icons/pi'
import Select from '@/components/ui/Select'
import { IconActionButton, PrintA4Frame } from '@/components/erp'
import {
    formatDateIsoDisplay,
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
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            {/* Interactive RCV Selector Bar (Hidden on Print) */}
            <div className="no-print mx-auto mb-3 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
                <div className="flex flex-1 flex-wrap items-center gap-2">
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
            </div>

            <PrintA4Frame
                docTitle={`ใบรับวัตถุดิบ (RECEIVING SLIP) · ${selected.receivingNo}`}
                subtitle="MOTO-FOOD CO., LTD. · Tallow & Crackling ERP"
                actions={
                    <IconActionButton
                        icon={<PiXDuotone />}
                        label="Close Print Preview"
                        tone="neutral"
                        onClick={onClose}
                    />
                }
            >
                <div className="space-y-5 text-xs text-gray-800">
                    {/* RCV Header & Suppliers Card */}
                    <div className="grid grid-cols-1 gap-4 rounded-lg border border-gray-200 p-4 sm:grid-cols-2 print:grid-cols-2">
                        <div className="space-y-1.5">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                ข้อมูลผู้ขาย (Suppliers)
                            </div>
                            {selected.suppliersSummary.length === 0 ? (
                                <div className="text-gray-500">—</div>
                            ) : (
                                <div className="space-y-1.5">
                                    {selected.suppliersSummary.map((sup) => (
                                        <div key={sup.supplierCode}>
                                            <div className="font-mono font-bold text-gray-900">
                                                {sup.supplierCode} ·{' '}
                                                {sup.supplierName}
                                            </div>
                                            <div className="font-mono text-[11px] tabular-nums text-gray-600">
                                                {formatKg(sup.billedKg)} kg
                                                {sup.province
                                                    ? ` · ${sup.province}`
                                                    : ''}
                                                {sup.phone
                                                    ? ` · ${sup.phone}`
                                                    : ''}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {selected.notes.length > 0 && (
                                <div className="pt-1 text-[11px] text-gray-600">
                                    หมายเหตุ: {selected.notes.join(' | ')}
                                </div>
                            )}
                        </div>

                        <div className="space-y-1.5 text-right font-mono tabular-nums">
                            <div>
                                <span className="text-gray-500">
                                    เลขที่ใบรับ (RCV):{' '}
                                </span>
                                <span className="font-bold text-gray-900">
                                    {selected.receivingNo}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    วันที่รับวัตถุดิบ:{' '}
                                </span>
                                <span className="font-semibold">
                                    {formatDateIsoDisplay(selected.receivedAt)}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    ทะเบียนรถ:{' '}
                                </span>
                                <span>{selected.vehicleNo ?? '—'}</span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    จำนวนล็อต RM:{' '}
                                </span>
                                <span>{selected.lotCount} ล็อต</span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    น้ำหนักสุทธิรวม:{' '}
                                </span>
                                <span className="font-bold text-gray-900">
                                    {formatKg(selected.totalNetKg)} kg
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* RM Lots Table under this RCV */}
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[620px] border-collapse border border-gray-300 text-xs">
                        <thead>
                            <tr className="bg-gray-100 text-left">
                                <th className="border border-gray-300 px-2.5 py-2">
                                    #
                                </th>
                                <th className="border border-gray-300 px-2.5 py-2">
                                    RM Lot No.
                                </th>
                                <th className="border border-gray-300 px-2.5 py-2">
                                    วัตถุดิบ (Raw Material)
                                </th>
                                <th className="border border-gray-300 px-2.5 py-2">
                                    ผู้ขาย (Supplier)
                                </th>
                                <th className="border border-gray-300 px-2.5 py-2 text-right">
                                    Gross / Tare (kg)
                                </th>
                                <th className="border border-gray-300 px-2.5 py-2 text-right">
                                    Net (kg)
                                </th>
                                <th className="border border-gray-300 px-2.5 py-2">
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
                                                      `${pa.cabinetCode} (${formatKg(pa.kg)} kg)`,
                                              )
                                              .join(', ')
                                        : 'รอจัดเก็บ'

                                return (
                                    <tr key={lot.lotNo}>
                                        <td className="border border-gray-300 px-2.5 py-2 font-mono tabular-nums">
                                            {idx + 1}
                                        </td>
                                        <td className="border border-gray-300 px-2.5 py-2 font-mono font-semibold text-gray-900">
                                            <div>{lot.lotNo}</div>
                                            {lot.note && (
                                                <div className="font-sans text-[10px] font-normal text-gray-500">
                                                    {lot.note}
                                                </div>
                                            )}
                                        </td>
                                        <td className="border border-gray-300 px-2.5 py-2">
                                            <div className="font-mono font-semibold">
                                                {lot.rawMaterialSku}
                                            </div>
                                            <div className="text-[11px] text-gray-600">
                                                {lot.rawMaterial?.name ?? '—'}
                                            </div>
                                        </td>
                                        <td className="border border-gray-300 px-2.5 py-2 font-mono text-[11px] tabular-nums">
                                            {lot.suppliers.map((s) => (
                                                <div key={s.id}>
                                                    {s.supplierCode}:{' '}
                                                    {formatKg(s.billedKg)} kg
                                                </div>
                                            ))}
                                        </td>
                                        <td className="border border-gray-300 px-2.5 py-2 text-right font-mono tabular-nums text-gray-700">
                                            {formatKg(lot.grossKg)} /{' '}
                                            {formatKg(lot.tareKg)}
                                        </td>
                                        <td className="border border-gray-300 px-2.5 py-2 text-right font-mono font-semibold tabular-nums text-gray-900">
                                            {formatKg(lot.netKg)}
                                        </td>
                                        <td className="border border-gray-300 px-2.5 py-2 font-mono text-[11px] tabular-nums text-gray-700">
                                            {cabinetsLabel}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                        <tfoot>
                            <tr className="bg-gray-50 font-bold">
                                <td
                                    colSpan={4}
                                    className="border border-gray-300 px-2.5 py-2 text-right"
                                >
                                    รวมทั้งหมด ({selected.lotCount} ล็อต)
                                </td>
                                <td className="border border-gray-300 px-2.5 py-2 text-right font-mono tabular-nums">
                                    {formatKg(selected.totalGrossKg)} /{' '}
                                    {formatKg(selected.totalTareKg)}
                                </td>
                                <td className="border border-gray-300 px-2.5 py-2 text-right font-mono tabular-nums">
                                    {formatKg(selected.totalNetKg)} kg
                                </td>
                                <td className="border border-gray-300 px-2.5 py-2 text-right font-mono text-[11px] tabular-nums">
                                    คงเหลือ{' '}
                                    {formatKg(selected.totalRemainingKg)} kg
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                    </div>

                    {/* Cold Storage Put-Away Detail */}
                    {putAwayRows.length > 0 && (
                        <div className="space-y-1.5">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                รายการจัดเก็บเข้าห้องเย็น (Cold Put-Aways)
                            </div>
                            <div className="overflow-x-auto">
                            <table className="w-full min-w-[520px] border-collapse border border-gray-300 text-xs">
                                <thead>
                                    <tr className="bg-gray-50 text-left">
                                        <th className="border border-gray-300 px-2.5 py-1.5">
                                            RM Lot No.
                                        </th>
                                        <th className="border border-gray-300 px-2.5 py-1.5">
                                            ตู้ / ห้องเย็น
                                        </th>
                                        <th className="border border-gray-300 px-2.5 py-1.5">
                                            วันที่จัดเก็บ
                                        </th>
                                        <th className="border border-gray-300 px-2.5 py-1.5 text-right">
                                            น้ำหนักจัดเก็บ (kg)
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {putAwayRows.map((pa) => (
                                        <tr key={`${pa.lotNo}-${pa.id}`}>
                                            <td className="border border-gray-300 px-2.5 py-1.5 font-mono font-semibold">
                                                {pa.lotNo}
                                            </td>
                                            <td className="border border-gray-300 px-2.5 py-1.5 font-mono">
                                                {pa.cabinetCode}
                                                {pa.cabinet?.name
                                                    ? ` · ${pa.cabinet.name}`
                                                    : ''}
                                                {pa.cabinet?.room
                                                    ? ` (${pa.cabinet.room})`
                                                    : ''}
                                            </td>
                                            <td className="border border-gray-300 px-2.5 py-1.5 font-mono tabular-nums">
                                                {formatDateIsoDisplay(pa.at)}
                                            </td>
                                            <td className="border border-gray-300 px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums">
                                                {formatKg(pa.kg)} kg
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            </div>
                        </div>
                    )}

                    {/* Signature Block */}
                    <div className="grid grid-cols-1 gap-10 px-2 pt-14 text-center sm:grid-cols-2 sm:gap-16 sm:px-8 sm:pt-24 print:grid-cols-2 print:gap-16 print:px-8 print:pt-24">
                        <div>
                            <div className="h-12" />
                            <div className="border-t border-gray-400 pt-2">
                                ผู้รับวัตถุดิบ (Store Receiver)
                            </div>
                        </div>
                        <div>
                            <div className="h-12" />
                            <div className="border-t border-gray-400 pt-2">
                                หัวหน้าคลัง / ผู้ตรวจสอบ
                            </div>
                        </div>
                    </div>
                </div>
            </PrintA4Frame>
        </div>
    )
}
