'use client'

import { useMemo, useState } from 'react'
import { PiPrinterDuotone, PiXDuotone } from 'react-icons/pi'
import Input from '@/components/ui/Input'
import { IconActionButton } from '@/components/erp'
import {
    formatLastCalibratedDisplay,
    formatNextDueDisplay,
    type CalibrationInstrumentRow,
} from './calibration-utils'

export interface CalibrationPrintModalProps {
    instruments: CalibrationInstrumentRow[]
    onClose: () => void
}

export function CalibrationPrintModal({
    instruments,
    onClose,
}: CalibrationPrintModalProps) {
    const [revision, setRevision] = useState('01')
    const [effectiveDate, setEffectiveDate] = useState('22/12/2569')
    const [pageLabel, setPageLabel] = useState('1/1')
    const [includeInactive, setIncludeInactive] = useState(false)

    const rows = useMemo(() => {
        const filtered = includeInactive
            ? instruments
            : instruments.filter((item) => item.active)
        return [...filtered].sort(
            (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
        )
    }, [instruments, includeInactive])

    const handlePrint = () => {
        if (
            typeof document !== 'undefined' &&
            document.activeElement instanceof HTMLElement
        ) {
            document.activeElement.blur()
        }
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
            window.print()
        }
    }

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Print FM-MNT-004 Instrument Register & Calibration Record"
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-3 sm:p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            {/* Non-printable Toolbar */}
            <div className="no-print mx-auto mb-3 flex w-full max-w-[297mm] flex-wrap items-end justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
                <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-4 sm:items-end">
                    <div>
                        <label
                            htmlFor="fm-revision"
                            className="mb-1 block text-[11px] font-bold text-gray-600"
                        >
                            แก้ไขครั้งที่
                        </label>
                        <Input
                            id="fm-revision"
                            size="sm"
                            value={revision}
                            onChange={(e) => setRevision(e.target.value)}
                        />
                    </div>
                    <div>
                        <label
                            htmlFor="fm-effective-date"
                            className="mb-1 block text-[11px] font-bold text-gray-600"
                        >
                            วันที่บังคับใช้
                        </label>
                        <Input
                            id="fm-effective-date"
                            size="sm"
                            value={effectiveDate}
                            onChange={(e) => setEffectiveDate(e.target.value)}
                        />
                    </div>
                    <div>
                        <label
                            htmlFor="fm-page-label"
                            className="mb-1 block text-[11px] font-bold text-gray-600"
                        >
                            หน้าที่
                        </label>
                        <Input
                            id="fm-page-label"
                            size="sm"
                            value={pageLabel}
                            onChange={(e) => setPageLabel(e.target.value)}
                        />
                    </div>
                    <label className="flex h-9 cursor-pointer items-center gap-2 text-xs font-semibold text-gray-700">
                        <input
                            type="checkbox"
                            checked={includeInactive}
                            onChange={(e) =>
                                setIncludeInactive(e.target.checked)
                            }
                            className="h-4 w-4 rounded border-gray-300 accent-primary"
                        />
                        <span>รวมเครื่องที่ไม่ใช้งาน</span>
                    </label>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                    <IconActionButton
                        icon={<PiXDuotone />}
                        label="ปิดหน้าตัวอย่างพิมพ์"
                        tone="neutral"
                        onClick={onClose}
                    />
                    <IconActionButton
                        icon={<PiPrinterDuotone />}
                        label="Print A4 (FM-MNT-004)"
                        tone="primary"
                        onClick={handlePrint}
                    />
                </div>
            </div>

            {/* Printable Form Sheet (FM-MNT-004) */}
            <div className="print-a4-frame print-doc-font font-print mx-auto w-full max-w-[297mm] rounded-xl border border-gray-200 bg-white px-5 py-6 text-black sm:px-10 sm:py-8 print:max-w-none print:rounded-none print:border-0 print:px-6 print:py-4">
                {/* Boxed ISO/GMP Document Control Header */}
                <div className="overflow-x-auto print:overflow-visible">
                    <table className="w-full min-w-[680px] border-collapse border border-black text-black print:min-w-0">
                        <tbody>
                            <tr>
                                <td
                                    rowSpan={3}
                                    className="w-[16%] border border-black px-3 py-2 text-center align-middle"
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src="/img/logo/moto-logo.png"
                                        alt="MOTO"
                                        className="mx-auto h-16 w-16 bg-white object-contain"
                                    />
                                </td>
                                <td
                                    rowSpan={3}
                                    className="w-[56%] border border-black px-4 py-2 text-center align-middle leading-snug"
                                >
                                    <div className="text-[19px] font-bold tracking-wide">
                                        FM-MNT-004
                                    </div>
                                    <div className="text-[19px] font-bold">
                                        ทะเบียนและบันทึกการสอบเทียบเครื่องมือวัด
                                    </div>
                                    <div className="text-[18px] font-bold">
                                        (Instrument Register &amp; Calibration Record)
                                    </div>
                                </td>
                                <td className="w-[15%] border border-black px-3 py-1.5 text-[16px]">
                                    แก้ไขครั้งที่
                                </td>
                                <td className="w-[13%] border border-black px-3 py-1.5 text-[16px]">
                                    {revision || '01'}
                                </td>
                            </tr>
                            <tr>
                                <td className="border border-black px-3 py-1.5 text-[16px]">
                                    วันที่บังคับใช้
                                </td>
                                <td className="border border-black px-3 py-1.5 text-[16px]">
                                    {effectiveDate || '22/12/2569'}
                                </td>
                            </tr>
                            <tr>
                                <td className="border border-black px-3 py-1.5 text-[16px]">
                                    หน้าที่
                                </td>
                                <td className="border border-black px-3 py-1.5 text-[16px]">
                                    {pageLabel || '1/1'}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                {/* Table Title */}
                <h2 className="mt-5 mb-2 text-[18px] font-bold text-black">
                    ตารางทะเบียนและบันทึกการสอบเทียบเครื่องมือวัด
                </h2>

                {/* 7-Column Register Table */}
                <div className="overflow-x-auto print:overflow-visible">
                    <table className="w-full min-w-[740px] border-collapse border border-black text-[16px] leading-snug text-black print:min-w-0">
                        <thead>
                            <tr className="font-bold">
                                <th className="w-[7%] whitespace-nowrap border border-black px-2 py-2 text-center align-middle">
                                    ลำดับ
                                </th>
                                <th className="w-[18%] border border-black px-2.5 py-2 text-center align-middle">
                                    เครื่องมือวัด
                                </th>
                                <th className="w-[17%] border border-black px-2.5 py-2 text-center align-middle">
                                    ตำแหน่งใช้งาน
                                </th>
                                <th className="w-[20%] border border-black px-2.5 py-2 text-center align-middle">
                                    หมายเลขเครื่อง
                                    <br />
                                    (Serial No.)
                                </th>
                                <th className="w-[12%] border border-black px-2 py-2 text-center align-middle">
                                    ความถี่สอบเทียบ
                                </th>
                                <th className="w-[13%] border border-black px-2 py-2 text-center align-middle">
                                    วันที่สอบเทียบล่าสุด
                                </th>
                                <th className="w-[13%] border border-black px-2 py-2 text-center align-middle">
                                    วันที่ครบกำหนดครั้งถัดไป
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={7}
                                        className="border border-black px-3 py-6 text-center text-gray-700"
                                    >
                                        ไม่พบข้อมูลเครื่องมือวัดในทะเบียน
                                    </td>
                                </tr>
                            ) : (
                                rows.map((item, index) => (
                                    <tr key={item.id}>
                                        <td className="border border-black px-2 py-1.5 text-center align-top tabular-nums">
                                            {index + 1}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-left align-top">
                                            {item.instrumentName}
                                        </td>
                                        <td className="border border-black px-2.5 py-1.5 text-left align-top">
                                            {item.location}
                                        </td>
                                        <td className="break-words border border-black px-2.5 py-1.5 text-left align-top">
                                            {item.serialNo}
                                        </td>
                                        <td className="border border-black px-2 py-1.5 text-left align-top">
                                            {item.frequencyLabel}
                                        </td>
                                        <td className="border border-black px-2 py-1.5 text-left align-top">
                                            {formatLastCalibratedDisplay(item)}
                                        </td>
                                        <td className="border border-black px-2 py-1.5 text-left align-top">
                                            {formatNextDueDisplay(item)}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    )
}

export default CalibrationPrintModal
