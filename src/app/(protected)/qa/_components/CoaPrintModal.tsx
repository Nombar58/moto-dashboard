'use client'

import { FormalA4DocumentSheet } from '@/components/erp'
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
    const mfgDate = coa.references.mfgDate ?? coa.issuedAt
    const testDate = coa.references.testDate ?? coa.issuedAt
    const clLotList =
        coa.references.clLotNos && coa.references.clLotNos.length > 0
            ? coa.references.clLotNos
            : coa.references.clLotNo
              ? [coa.references.clLotNo]
              : []
    const ckLotList =
        coa.references.ckLotNos && coa.references.ckLotNos.length > 0
            ? coa.references.ckLotNos
            : coa.references.ckLotNo
              ? [coa.references.ckLotNo]
              : []
    const batchList =
        coa.references.batchNos && coa.references.batchNos.length > 0
            ? coa.references.batchNos
            : []
    const lotNo =
        batchList.length > 0
            ? batchList.join(', ')
            : clLotList.length > 0
              ? clLotList.join(', ')
              : ckLotList.length > 0
                ? ckLotList.join(', ')
                : '—'
    const quantityShipped =
        coa.references.totalNetKg !== null
            ? `${formatKg(coa.references.totalNetKg)} kg.`
            : '—'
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
            <FormalA4DocumentSheet
                previewTitle={`COA Print Preview · ${coa.coaNo}`}
                docTitle="CERTIFICATE OF ANALYSIS (COA)"
                docNo={coa.coaNo}
                company={{
                    name: coa.company.name,
                    address: coa.company.address,
                    email: coa.company.email ?? 'admin@moto-food.com',
                }}
                closeLabel="Close COA Print Preview"
                onClose={onClose}
            >
                {/* Metadata Key-Value Section */}
                <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1 text-[16px] leading-relaxed sm:grid-cols-[235px_1fr] print:grid-cols-[235px_1fr]">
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
                    <h4 className="mb-2 text-[16px] font-bold underline underline-offset-2">
                        Analytical results
                    </h4>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[460px] border-collapse border border-black text-[16px] print:min-w-0">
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
                <div className="mt-4 space-y-1 text-[16px] leading-relaxed">
                    <p>
                        <strong className="font-bold">Conclusion :</strong>{' '}
                        {conclusionText}
                    </p>
                    <p>Test methods based on AOAC, ISO and AOCS standards.</p>
                </div>

                {/* Approved By Signature Block (Bottom Right) */}
                <div className="mt-10 flex justify-end">
                    <div className="w-60 text-center text-[16px] leading-snug">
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
            </FormalA4DocumentSheet>
        </div>
    )
}

export default CoaPrintModal
