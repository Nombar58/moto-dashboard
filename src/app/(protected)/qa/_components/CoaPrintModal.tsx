'use client'

import { PiXDuotone } from 'react-icons/pi'
import { IconActionButton, PrintA4Frame, StatusPill } from '@/components/erp'
import {
    formatDateIsoDisplay,
    formatDateTimeDisplay,
    formatKg,
    type PrintableCoaData,
} from './qa-utils'

export interface CoaPrintModalProps {
    coa: PrintableCoaData
    onClose: () => void
}

export function CoaPrintModal({ coa, onClose }: CoaPrintModalProps) {
    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Certificate of Analysis ${coa.coaNo}`}
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            <PrintA4Frame
                docTitle={`CERTIFICATE OF ANALYSIS · ${coa.coaNo}`}
                subtitle={`${coa.company.name} · ${coa.company.subtitle}`}
                actions={
                    <IconActionButton
                        icon={<PiXDuotone />}
                        label="Close COA Print Preview"
                        tone="neutral"
                        onClick={onClose}
                    />
                }
            >
                <div className="space-y-5 text-xs text-gray-800">
                    {/* Customer & Document Reference Block */}
                    <div className="grid grid-cols-1 gap-4 rounded-lg border border-gray-200 p-4 sm:grid-cols-2 print:grid-cols-2">
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                Customer / Buyer
                            </div>
                            <div className="mt-1 font-mono text-sm font-bold text-gray-900">
                                {coa.customer.code}
                            </div>
                            <div className="font-semibold text-gray-900">
                                {coa.customer.name}
                            </div>
                            {coa.customer.taxId && (
                                <div className="font-mono text-[11px] tabular-nums text-gray-600">
                                    Tax ID: {coa.customer.taxId}
                                </div>
                            )}
                            {coa.customer.address && (
                                <div className="mt-1 text-gray-600">
                                    {coa.customer.address}
                                </div>
                            )}
                            {(coa.customer.contactName ||
                                coa.customer.phone) && (
                                <div className="mt-1 text-gray-600">
                                    {coa.customer.contactName ?? ''}{' '}
                                    {coa.customer.phone
                                        ? `· ${coa.customer.phone}`
                                        : ''}
                                </div>
                            )}
                        </div>

                        <div className="space-y-1 text-right font-mono tabular-nums">
                            <div>
                                <span className="text-gray-500">COA No.: </span>
                                <span className="font-bold text-gray-900">
                                    {coa.coaNo}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Issue Date:{' '}
                                </span>
                                <span>
                                    {formatDateTimeDisplay(coa.issuedAt)}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Customer PO:{' '}
                                </span>
                                <span>
                                    {coa.references.customerPoRef ?? '—'}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    SO Number:{' '}
                                </span>
                                <span>{coa.references.soNumber ?? '—'}</span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Delivery Note:{' '}
                                </span>
                                <span className="font-semibold">
                                    {coa.references.deliveryNo ?? '—'}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Delivery Date:{' '}
                                </span>
                                <span>
                                    {coa.references.deliveryDate
                                        ? formatDateIsoDisplay(
                                              coa.references.deliveryDate,
                                          )
                                        : '—'}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Product & Lot Summary */}
                    <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs sm:grid-cols-3 print:grid-cols-3">
                        <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                                Product
                            </div>
                            <div className="font-mono font-bold text-gray-900">
                                {coa.product.sku}
                            </div>
                            <div className="text-gray-700">
                                {coa.product.name}
                            </div>
                        </div>
                        <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                                Lot / Package No.
                            </div>
                            <div className="font-mono font-semibold text-gray-900">
                                {coa.references.clLotNo ??
                                    coa.references.ckLotNo ??
                                    '—'}
                            </div>
                            {coa.references.packageNos.length > 0 && (
                                <div className="font-mono text-[11px] text-gray-600">
                                    Pkg: {coa.references.packageNos.join(', ')}
                                </div>
                            )}
                        </div>
                        <div className="text-right">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                                Quantity &amp; Spec
                            </div>
                            <div className="font-mono font-bold tabular-nums text-gray-900">
                                {coa.references.totalNetKg != null
                                    ? `${formatKg(coa.references.totalNetKg)} kg`
                                    : '—'}
                            </div>
                            <div className="font-mono text-[11px] text-gray-600">
                                {coa.spec.specCode} v{coa.spec.specVersion}
                            </div>
                        </div>
                    </div>

                    {/* Analytical Test Results Table */}
                    <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] border-collapse border border-gray-300 text-xs">
                        <thead>
                            <tr className="bg-gray-100 text-left">
                                <th className="border border-gray-300 px-3 py-2">
                                    Parameter
                                </th>
                                <th className="border border-gray-300 px-3 py-2">
                                    Test Method
                                </th>
                                <th className="border border-gray-300 px-3 py-2 text-right">
                                    Spec Limit
                                </th>
                                <th className="border border-gray-300 px-3 py-2 text-right">
                                    Test Result
                                </th>
                                <th className="border border-gray-300 px-3 py-2 text-center">
                                    Status
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {coa.testRows.map((row) => (
                                <tr key={row.parameter}>
                                    <td className="border border-gray-300 px-3 py-2 font-semibold text-gray-900">
                                        {row.parameter}
                                    </td>
                                    <td className="border border-gray-300 px-3 py-2 font-mono text-[11px] text-gray-600">
                                        {row.method}
                                    </td>
                                    <td className="border border-gray-300 px-3 py-2 text-right font-mono tabular-nums">
                                        {row.specLimit}
                                    </td>
                                    <td className="border border-gray-300 px-3 py-2 text-right font-mono font-bold tabular-nums text-gray-900">
                                        {row.result}
                                    </td>
                                    <td className="border border-gray-300 px-3 py-2 text-center">
                                        <StatusPill status={row.status} />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr className="bg-gray-50 font-bold">
                                <td
                                    colSpan={4}
                                    className="border border-gray-300 px-3 py-2 text-right"
                                >
                                    Overall Quality Disposition
                                </td>
                                <td className="border border-gray-300 px-3 py-2 text-center">
                                    <StatusPill status={coa.overallResult} />
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                    </div>

                    {/* Sign-off Block */}
                    <div className="grid grid-cols-1 gap-8 pt-10 text-center sm:grid-cols-2 print:grid-cols-2">
                        <div>
                            <div className="mb-8 font-mono text-[11px] text-gray-700">
                                {coa.signOff.issuedByName}
                            </div>
                            <div className="border-t border-gray-400 pt-2 font-semibold">
                                {coa.signOff.inspectorTitle}
                            </div>
                        </div>
                        <div>
                            <div className="mb-8 text-[11px] text-gray-400">
                                ____________________________
                            </div>
                            <div className="border-t border-gray-400 pt-2 font-semibold">
                                {coa.signOff.qaManagerTitle}
                            </div>
                        </div>
                    </div>
                </div>
            </PrintA4Frame>
        </div>
    )
}
