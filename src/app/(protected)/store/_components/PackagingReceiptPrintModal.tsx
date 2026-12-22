'use client'

import { useEffect, useMemo, useState } from 'react'
import Select from '@/components/ui/Select'
import { FormalA4DocumentSheet } from '@/components/erp'
import {
    formatDateIsoDisplay,
    formatDateSlashDisplay,
    formatKg,
    round3,
    type PackagingRow,
    type SelectOption,
} from './store-utils'

export interface PackagingReceiptPrintModalProps {
    packages: PackagingRow[]
    initialPackageNo?: string | null
    onClose: () => void
}

export function PackagingReceiptPrintModal({
    packages,
    initialPackageNo,
    onClose,
}: PackagingReceiptPrintModalProps) {
    const [selectedPackageNo, setSelectedPackageNo] = useState<string>(
        initialPackageNo || packages[0]?.packageNo || '',
    )
    const [includeSameClLot, setIncludeSameClLot] = useState(false)

    useEffect(() => {
        if (initialPackageNo) {
            setSelectedPackageNo(initialPackageNo)
        }
    }, [initialPackageNo])

    const packageOptions = useMemo<SelectOption[]>(
        () =>
            packages.map((pkg) => ({
                value: pkg.packageNo,
                label: `${pkg.packageNo} · ${formatDateIsoDisplay(pkg.packagedAt)} · ${pkg.clLotNo} (${formatKg(pkg.netKg)} kg)`,
            })),
        [packages],
    )

    const selected = useMemo(
        () =>
            packages.find((p) => p.packageNo === selectedPackageNo) ??
            packages[0] ??
            null,
        [packages, selectedPackageNo],
    )

    const displayedPackages = useMemo(() => {
        if (!selected) return []
        if (!includeSameClLot) return [selected]
        return packages
            .filter((p) => p.clLotNo === selected.clLotNo)
            .sort(
                (a, b) =>
                    new Date(a.packagedAt).getTime() -
                        new Date(b.packagedAt).getTime() ||
                    a.packageNo.localeCompare(b.packageNo),
            )
    }, [packages, selected, includeSameClLot])

    if (!selected) {
        return null
    }

    const totalGrossKg = round3(
        displayedPackages.reduce((sum, p) => sum + Number(p.grossKg ?? 0), 0),
    )
    const totalTareKg = round3(
        displayedPackages.reduce((sum, p) => sum + Number(p.tareKg ?? 0), 0),
    )
    const totalNetKg = round3(
        displayedPackages.reduce((sum, p) => sum + Number(p.netKg ?? 0), 0),
    )

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Store Receiving Slip ${selected.packageNo}`}
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-3 sm:p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            <FormalA4DocumentSheet
                previewTitle={`Store Receipt · ${selected.packageNo}`}
                toolbarStart={
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <label
                                htmlFor="pkg-receipt-selector"
                                className="text-xs font-bold text-gray-700"
                            >
                                เลือกเลข Package :
                            </label>
                            <div className="w-full min-w-0 flex-1 sm:min-w-[280px]">
                                <Select<SelectOption>
                                    inputId="pkg-receipt-selector"
                                    size="sm"
                                    options={packageOptions}
                                    value={
                                        packageOptions.find(
                                            (o) =>
                                                o.value === selected.packageNo,
                                        ) ?? null
                                    }
                                    onChange={(opt) =>
                                        opt && setSelectedPackageNo(opt.value)
                                    }
                                />
                            </div>
                        </div>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-700">
                            <input
                                type="checkbox"
                                checked={includeSameClLot}
                                onChange={(e) =>
                                    setIncludeSameClLot(e.target.checked)
                                }
                                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                            />
                            <span>แสดงทุกรายการใน CL Lot เดียวกัน</span>
                        </label>
                    </div>
                }
                docTitle="ใบรับสินค้าเข้าคลัง (STORE RECEIVING SLIP)"
                formDocNo="FM-STO-005"
                docNo={includeSameClLot ? selected.clLotNo : selected.packageNo}
                onClose={onClose}
            >
                {/* Metadata Key-Value Block */}
                <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1 text-[16px] leading-relaxed sm:grid-cols-[245px_1fr] print:grid-cols-[245px_1fr]">
                    <dt className="text-gray-900">
                        วันที่บรรจุ (Packaged At) :
                    </dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(selected.packagedAt)}
                    </dd>

                    <dt className="text-gray-900">CL Lot :</dt>
                    <dd className="font-semibold text-black">
                        {selected.clLotNo}
                    </dd>

                    <dt className="text-gray-900">
                        ถังต้นทาง (Source Tank) :
                    </dt>
                    <dd className="text-black">
                        {selected.tankCode}
                        {selected.tank?.name ? ` · ${selected.tank.name}` : ''}
                    </dd>

                    <dt className="text-gray-900">
                        จำนวนรายการ (Total Packages) :
                    </dt>
                    <dd className="tabular-nums text-black">
                        {displayedPackages.length} รายการ
                    </dd>

                    <dt className="text-gray-900">
                        น้ำหนักสุทธิรวม (Total Net) :
                    </dt>
                    <dd className="font-bold tabular-nums text-black">
                        {formatKg(totalNetKg)} kg
                    </dd>
                </dl>

                {/* Packaged Goods Table */}
                <div className="mt-6">
                    <h4 className="mb-2 text-[16px] font-bold underline underline-offset-2">
                        รายการสินค้าที่รับเข้าคลัง (Packaged Goods)
                    </h4>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] border-collapse border border-black text-[16px] print:min-w-0">
                            <thead>
                                <tr>
                                    <th className="border border-black px-2 py-1.5 text-center font-normal">
                                        #
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        Package No
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                        Packaged At
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        CL Lot
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-center font-normal">
                                        Type
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-left font-normal">
                                        Container
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-right font-normal">
                                        Gross / Tare (kg)
                                    </th>
                                    <th className="border border-black px-2.5 py-1.5 text-right font-normal">
                                        Net (kg)
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {displayedPackages.map((pkg, idx) => (
                                    <tr key={pkg.packageNo}>
                                        <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                                            {idx + 1}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 font-semibold">
                                            {pkg.packageNo}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-center tabular-nums">
                                            {formatDateSlashDisplay(
                                                pkg.packagedAt,
                                            )}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 font-semibold">
                                            {pkg.clLotNo}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-center">
                                            {pkg.packagingTypeCode}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5">
                                            {pkg.containerNo || '—'}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                            {formatKg(pkg.grossKg)} /{' '}
                                            {formatKg(pkg.tareKg)}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-right font-semibold tabular-nums">
                                            {formatKg(pkg.netKg)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="font-bold">
                                    <td
                                        colSpan={6}
                                        className="border border-black px-2.5 py-1.5 text-right"
                                    >
                                        รวมทั้งหมด ({displayedPackages.length}{' '}
                                        รายการ)
                                    </td>
                                    <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                        {formatKg(totalGrossKg)} /{' '}
                                        {formatKg(totalTareKg)}
                                    </td>
                                    <td className="border border-black px-2.5 py-1.5 text-right tabular-nums">
                                        {formatKg(totalNetKg)} kg
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>

                {/* 2-Column Signature Block (No Footer) */}
                <div className="mt-10 grid grid-cols-1 gap-10 px-2 pt-12 text-center text-[16px] sm:grid-cols-2 sm:gap-16 sm:px-8 sm:pt-16 print:grid-cols-2 print:gap-16 print:px-8 print:pt-16">
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            ผู้ส่งมอบ / ฝ่ายผลิต (Production)
                        </div>
                    </div>
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            ผู้รับสินค้า / ฝ่ายคลังสินค้า (Store)
                        </div>
                    </div>
                </div>
            </FormalA4DocumentSheet>
        </div>
    )
}

export default PackagingReceiptPrintModal
