'use client'

import { FormalA4DocumentSheet } from '@/components/erp'
import {
    formatDateSlashDisplay,
    formatDateTimeDisplay,
    formatKg,
    round3,
    type DeliveryRow,
} from './store-utils'

export interface DeliveryNotePrintModalProps {
    delivery: DeliveryRow
    onClose: () => void
}

export function DeliveryNotePrintModal({
    delivery,
    onClose,
}: DeliveryNotePrintModalProps) {
    const totalKg = round3(
        delivery.items.reduce((sum, item) => sum + Number(item.kg ?? 0), 0),
    )
    const isPackagedOil = delivery.items.some((item) => Boolean(item.packageNo))

    const customerContact = [
        delivery.customer?.contactName,
        delivery.customer?.phone,
    ]
        .filter(Boolean)
        .join(' · ')

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Delivery Note ${delivery.deliveryNo}`}
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-3 sm:p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            <FormalA4DocumentSheet
                previewTitle={`Delivery Note · ${delivery.deliveryNo}`}
                docTitle="DELIVERY NOTE (DN)"
                docNo={delivery.deliveryNo}
                onClose={onClose}
            >
                {/* Metadata Key-Value Section */}
                <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1 text-[16px] leading-relaxed sm:grid-cols-[235px_1fr] print:grid-cols-[235px_1fr]">
                    <dt className="text-gray-900">Customer name :</dt>
                    <dd className="text-black">
                        {delivery.customer?.name ?? delivery.customerCode}
                        {delivery.customer?.taxId
                            ? ` (Tax ID: ${delivery.customer.taxId})`
                            : ''}
                    </dd>

                    <dt className="text-gray-900">Customer code :</dt>
                    <dd className="text-black">{delivery.customerCode}</dd>

                    {delivery.customer?.address && (
                        <>
                            <dt className="text-gray-900">Address :</dt>
                            <dd className="text-black">
                                {delivery.customer.address}
                            </dd>
                        </>
                    )}

                    {customerContact && (
                        <>
                            <dt className="text-gray-900">Contact :</dt>
                            <dd className="text-black">{customerContact}</dd>
                        </>
                    )}

                    <dt className="text-gray-900">Delivery date :</dt>
                    <dd className="tabular-nums text-black">
                        {formatDateSlashDisplay(delivery.deliveryDate)}
                    </dd>

                    <dt className="text-gray-900">Dispatched at :</dt>
                    <dd className="tabular-nums text-black">
                        {delivery.dispatchedAt
                            ? formatDateTimeDisplay(delivery.dispatchedAt)
                            : '—'}
                    </dd>

                    <dt className="text-gray-900">SO Reference :</dt>
                    <dd className="text-black">{delivery.soNumber ?? '—'}</dd>

                    <dt className="text-gray-900">Customer PO :</dt>
                    <dd className="text-black">
                        {delivery.salesOrder?.customerPoRef ?? '—'}
                    </dd>

                    <dt className="text-gray-900">Vehicle No. :</dt>
                    <dd className="text-black">{delivery.vehicleNo ?? '—'}</dd>

                    <dt className="text-gray-900">Cargo Type :</dt>
                    <dd className="text-black">
                        {isPackagedOil
                            ? 'PACKAGED TALLOW OIL'
                            : 'RENDERED CRACKLING'}{' '}
                        ({delivery.items.length} items)
                    </dd>
                </dl>

                {/* Delivery Items Table */}
                <div className="mt-6">
                    <h4 className="mb-2 text-[16px] font-bold underline underline-offset-2">
                        Delivery items
                    </h4>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[540px] border-collapse border border-black text-[16px] print:min-w-0">
                            <thead>
                                <tr>
                                    <th className="border border-black px-3 py-1.5 text-center font-normal">
                                        #
                                    </th>
                                    <th className="border border-black px-3 py-1.5 text-left font-normal">
                                        {isPackagedOil
                                            ? 'Package No.'
                                            : 'Crackling Lot'}
                                    </th>
                                    <th className="border border-black px-3 py-1.5 text-left font-normal">
                                        {isPackagedOil
                                            ? 'Packaging / Container'
                                            : 'Product SKU'}
                                    </th>
                                    <th className="border border-black px-3 py-1.5 text-left font-normal">
                                        Lot Traceability
                                    </th>
                                    <th className="border border-black px-3 py-1.5 text-right font-normal">
                                        Net Qty (kg)
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {delivery.items.map((item, idx) => {
                                    const pkg = item.packaging
                                    const ck = item.cracklingLot
                                    return (
                                        <tr key={item.id ?? idx}>
                                            <td className="border border-black px-3 py-1.5 text-center tabular-nums">
                                                {idx + 1}
                                            </td>
                                            <td className="border border-black px-3 py-1.5 font-semibold">
                                                {item.packageNo ?? item.ckLotNo}
                                            </td>
                                            <td className="border border-black px-3 py-1.5">
                                                {pkg ? (
                                                    <span>
                                                        {pkg.packagingTypeCode}
                                                        {pkg.containerNo
                                                            ? ` · ${pkg.containerNo}`
                                                            : ''}
                                                    </span>
                                                ) : ck ? (
                                                    <span>
                                                        {ck.productSku}
                                                        {ck.product?.name
                                                            ? ` — ${ck.product.name}`
                                                            : ''}
                                                    </span>
                                                ) : (
                                                    '—'
                                                )}
                                            </td>
                                            <td className="border border-black px-3 py-1.5 text-[14px] tabular-nums">
                                                {pkg ? (
                                                    <div>
                                                        <div>
                                                            CL: {pkg.clLotNo} ·{' '}
                                                            {pkg.tankCode}
                                                        </div>
                                                        <div>
                                                            Pkg:{' '}
                                                            {formatDateTimeDisplay(
                                                                pkg.packagedAt,
                                                            )}{' '}
                                                            (G{' '}
                                                            {formatKg(
                                                                pkg.grossKg,
                                                            )}
                                                            / T{' '}
                                                            {formatKg(
                                                                pkg.tareKg,
                                                            )}
                                                            )
                                                        </div>
                                                    </div>
                                                ) : ck ? (
                                                    <div>
                                                        Collected:{' '}
                                                        {formatDateTimeDisplay(
                                                            ck.collectedAt,
                                                        )}
                                                    </div>
                                                ) : (
                                                    '—'
                                                )}
                                            </td>
                                            <td className="border border-black px-3 py-1.5 text-right font-semibold tabular-nums">
                                                {formatKg(item.kg)}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                            <tfoot>
                                <tr className="font-bold">
                                    <td
                                        colSpan={4}
                                        className="border border-black px-3 py-1.5 text-right"
                                    >
                                        Total Dispatched Weight
                                    </td>
                                    <td className="border border-black px-3 py-1.5 text-right tabular-nums">
                                        {formatKg(totalKg)} kg
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>

                {/* 2-Column Signature Block (No Driver / Carrier) */}
                <div className="mt-10 grid grid-cols-1 gap-10 px-2 pt-12 text-center text-[16px] sm:grid-cols-2 sm:gap-16 sm:px-8 sm:pt-16 print:grid-cols-2 print:gap-16 print:px-8 print:pt-16">
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            Prepared By (Store)
                        </div>
                    </div>
                    <div>
                        <div className="h-12" />
                        <div className="border-t border-black pt-2">
                            Customer Received By
                        </div>
                    </div>
                </div>
            </FormalA4DocumentSheet>
        </div>
    )
}

export default DeliveryNotePrintModal
