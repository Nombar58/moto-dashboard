'use client'

import { PiPrinterDuotone, PiXDuotone } from 'react-icons/pi'
import { IconActionButton } from '@/components/erp'
import {
    formatDateSlashDisplay,
    formatKg,
    type PrintableCoaData,
} from './qa-utils'

export interface CoaPrintModalProps {
    coa: PrintableCoaData
    onClose: () => void
}

export function CoaPrintModal({ coa, onClose }: CoaPrintModalProps) {
    const handlePrint = () => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
            window.print()
        }
    }

    const mfgDate = coa.references.mfgDate ?? coa.issuedAt
    const testDate = coa.references.testDate ?? coa.issuedAt
    const lotNo = coa.references.clLotNo ?? coa.references.ckLotNo ?? '—'
    const quantityShipped =
        coa.references.totalNetKg !== null
            ? `${formatKg(coa.references.totalNetKg)} kg.`
            : '—'
    const companyEmail = coa.company.email ?? 'admin@moto-food.com'
    const conclusionText =
        coa.overallResult === 'PASS'
            ? 'The above product complies with the customer specification.'
            : 'The above product does not comply with the customer specification.'

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Certificate of Analysis ${coa.coaNo}`}
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-3 sm:p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            {/* Non-printable Screen Action Bar */}
            <div className="no-print mx-auto mb-3 flex w-full max-w-[210mm] items-center justify-between rounded-xl border border-gray-200 bg-white px-4 py-2.5 shadow-sm">
                <span className="font-mono text-xs font-semibold text-gray-700">
                    COA Print Preview · {coa.coaNo}
                </span>
                <div className="flex items-center gap-2">
                    <IconActionButton
                        icon={<PiXDuotone />}
                        label="Close COA Print Preview"
                        tone="neutral"
                        onClick={onClose}
                    />
                    <IconActionButton
                        icon={<PiPrinterDuotone />}
                        label="Print A4"
                        tone="primary"
                        onClick={handlePrint}
                    />
                </div>
            </div>

            {/* A4 Sheet matching COA_TRF271169.docx */}
            <div className="print-a4-frame mx-auto w-full max-w-[210mm] rounded-xl border border-gray-200 bg-white px-5 py-6 font-serif text-black sm:px-14 sm:py-10 print:rounded-none print:border-0 print:px-10 print:py-4">
                {/* Document Header: Logo left, MOTO FOODS CO.,LTD. details right */}
                <header className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6 print:flex-row print:items-center print:gap-6">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src="/img/logo/moto-logo.png"
                        alt={coa.company.name}
                        className="h-20 w-20 shrink-0 bg-white object-contain"
                    />
                    <div className="text-[13px] leading-snug text-black">
                        <div className="text-sm font-bold tracking-wide">
                            {coa.company.name}
                        </div>
                        <div className="mt-0.5">{coa.company.address}</div>
                        <div className="mt-0.5">
                            E-Mail : {companyEmail}
                        </div>
                    </div>
                </header>

                {/* Document Title & No. */}
                <div className="mt-6 text-center text-[15px] font-bold tracking-wide">
                    CERTIFICATE OF ANALYSIS (COA)
                </div>
                <div className="mt-2 text-right text-[13px] font-bold">
                    No. {coa.coaNo}
                </div>

                {/* Metadata Key-Value Section */}
                <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] leading-relaxed sm:grid-cols-[215px_1fr] print:grid-cols-[215px_1fr]">
                    <dt className="text-gray-900">Customer name :</dt>
                    <dd className="font-normal text-black">
                        {coa.customer.name}
                    </dd>

                    <dt className="text-gray-900">Product Name :</dt>
                    <dd className="text-black">{coa.product.name}</dd>

                    <dt className="text-gray-900">Lot No. :</dt>
                    <dd className="text-black">{lotNo}</dd>

                    <dt className="text-gray-900">
                        Manufacturing Date (MFG) :
                    </dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(mfgDate)}
                    </dd>

                    <dt className="text-gray-900">Best Before (BBF) :</dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(coa.references.bbfDate)}
                    </dd>

                    <dt className="text-gray-900">Quantity shipped :</dt>
                    <dd className="tabular-nums text-black">
                        {quantityShipped}
                    </dd>

                    <dt className="text-gray-900">Delivery date :</dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(coa.references.deliveryDate)}
                    </dd>

                    <dt className="text-gray-900">Test date :</dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(testDate)}
                    </dd>
                </dl>

                {/* Analytical Results Table */}
                <div className="mt-6">
                    <h4 className="mb-2 text-[13px] font-bold underline underline-offset-2">
                        Analytical results
                    </h4>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[460px] border-collapse border border-black text-[13px] print:min-w-0">
                            <thead>
                                <tr>
                                    <th className="border border-black px-3 py-1.5 text-center font-normal">
                                        Parameter
                                    </th>
                                    <th className="border border-black px-3 py-1.5 text-center font-normal">
                                        Specification
                                    </th>
                                    <th className="border border-black px-3 py-1.5 text-center font-normal">
                                        Result
                                    </th>
                                    <th className="border border-black px-3 py-1.5 text-center font-normal">
                                        Unit
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {coa.testRows.map((row) => (
                                    <tr key={row.parameter}>
                                        <td className="border border-black px-3 py-1.5 text-left">
                                            {row.parameter}
                                        </td>
                                        <td className="border border-black px-3 py-1.5 text-center">
                                            {row.specLimit}
                                        </td>
                                        <td className="border border-black px-3 py-1.5 text-center tabular-nums">
                                            {row.result}
                                        </td>
                                        <td className="border border-black px-3 py-1.5 text-center">
                                            {row.unit}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Conclusion & Standards Note */}
                <div className="mt-4 space-y-1 text-[13px] leading-relaxed">
                    <p>
                        <strong className="font-bold">Conclusion :</strong>{' '}
                        {conclusionText}
                    </p>
                    <p>Test methods based on AOAC, ISO and AOCS standards.</p>
                </div>

                {/* Approved By Signature Block (Bottom Right) */}
                <div className="mt-10 flex justify-end">
                    <div className="w-60 text-center text-[13px] leading-snug">
                        <div className="font-bold">Approved By</div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={
                                coa.signOff.signatureUrl ??
                                '/img/coa/signature-qa-manager.png'
                            }
                            alt="QA/QC Manager signature"
                            className="mx-auto my-2 h-14 w-auto object-contain"
                        />
                        <div>
                            {coa.signOff.approvedByName ??
                                '(Miss Phornthip Saetan)'}
                        </div>
                        <div>
                            {coa.signOff.qaManagerTitle || 'QA/QC Manager'}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default CoaPrintModal
