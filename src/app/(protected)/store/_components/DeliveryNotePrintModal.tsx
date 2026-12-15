'use client'

import { PiXDuotone } from 'react-icons/pi'
import { IconActionButton, PrintA4Frame } from '@/components/erp'
import {
    formatDateIsoDisplay,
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

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Delivery Note ${delivery.deliveryNo}`}
            className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
        >
            <PrintA4Frame
                docTitle={`DELIVERY NOTE · ${delivery.deliveryNo}`}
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
                    <div className="grid grid-cols-1 gap-4 rounded-lg border border-gray-200 p-4 sm:grid-cols-2 print:grid-cols-2">
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                Deliver To (Customer)
                            </div>
                            <div className="mt-1 font-mono text-sm font-bold text-gray-900">
                                {delivery.customerCode}
                            </div>
                            <div className="font-semibold text-gray-900">
                                {delivery.customer?.name ?? '—'}
                            </div>
                            {delivery.customer?.taxId && (
                                <div className="font-mono text-[11px] tabular-nums text-gray-600">
                                    Tax ID: {delivery.customer.taxId}
                                </div>
                            )}
                            {delivery.customer?.address && (
                                <div className="mt-1 text-gray-600">
                                    {delivery.customer.address}
                                </div>
                            )}
                            {(delivery.customer?.contactName ||
                                delivery.customer?.phone) && (
                                <div className="mt-1 text-gray-600">
                                    {delivery.customer?.contactName ?? ''}{' '}
                                    {delivery.customer?.phone
                                        ? `· ${delivery.customer.phone}`
                                        : ''}
                                </div>
                            )}
                        </div>

                        <div className="space-y-1.5 text-right font-mono tabular-nums">
                            <div>
                                <span className="text-gray-500">
                                    DN Number:{' '}
                                </span>
                                <span className="font-bold text-gray-900">
                                    {delivery.deliveryNo}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Delivery Date:{' '}
                                </span>
                                <span>
                                    {formatDateIsoDisplay(delivery.deliveryDate)}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Dispatched At:{' '}
                                </span>
                                <span>
                                    {delivery.dispatchedAt
                                        ? formatDateTimeDisplay(
                                              delivery.dispatchedAt,
                                          )
                                        : '—'}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    SO Reference:{' '}
                                </span>
                                <span className="font-semibold">
                                    {delivery.soNumber ?? '—'}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Customer PO:{' '}
                                </span>
                                <span>
                                    {delivery.salesOrder?.customerPoRef ?? '—'}
                                </span>
                            </div>
                            <div>
                                <span className="text-gray-500">
                                    Vehicle No:{' '}
                                </span>
                                <span>{delivery.vehicleNo ?? '—'}</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-[11px] uppercase tracking-wide text-gray-600">
                        <span>
                            Cargo Type:{' '}
                            <strong className="text-gray-900">
                                {isPackagedOil
                                    ? 'PACKAGED TALLOW OIL'
                                    : 'RENDERED CRACKLING'}
                            </strong>
                        </span>
                        <span className="tabular-nums">
                            Line Items: <strong>{delivery.items.length}</strong>
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] border-collapse border border-gray-300 text-xs">
                        <thead>
                            <tr className="bg-gray-100 text-left">
                                <th className="border border-gray-300 px-3 py-2">
                                    #
                                </th>
                                <th className="border border-gray-300 px-3 py-2">
                                    {isPackagedOil
                                        ? 'Package No.'
                                        : 'Crackling Lot'}
                                </th>
                                <th className="border border-gray-300 px-3 py-2">
                                    {isPackagedOil
                                        ? 'Packaging / Container'
                                        : 'Product SKU'}
                                </th>
                                <th className="border border-gray-300 px-3 py-2">
                                    Lot Traceability
                                </th>
                                <th className="border border-gray-300 px-3 py-2 text-right">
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
                                        <td className="border border-gray-300 px-3 py-2 font-mono tabular-nums">
                                            {idx + 1}
                                        </td>
                                        <td className="border border-gray-300 px-3 py-2 font-mono font-semibold text-gray-900">
                                            {item.packageNo ?? item.ckLotNo}
                                        </td>
                                        <td className="border border-gray-300 px-3 py-2">
                                            {pkg ? (
                                                <span>
                                                    <span className="font-mono font-semibold">
                                                        {pkg.packagingTypeCode}
                                                    </span>
                                                    {pkg.containerNo
                                                        ? ` · ${pkg.containerNo}`
                                                        : ''}
                                                </span>
                                            ) : ck ? (
                                                <span>
                                                    <span className="font-mono font-semibold">
                                                        {ck.productSku}
                                                    </span>
                                                    {ck.product?.name
                                                        ? ` — ${ck.product.name}`
                                                        : ''}
                                                </span>
                                            ) : (
                                                '—'
                                            )}
                                        </td>
                                        <td className="border border-gray-300 px-3 py-2 font-mono text-[11px] tabular-nums text-gray-700">
                                            {pkg ? (
                                                <div>
                                                    <div>
                                                        CL: {pkg.clLotNo} ·{' '}
                                                        {pkg.tankCode}
                                                    </div>
                                                    <div className="text-gray-500">
                                                        Pkg:{' '}
                                                        {formatDateTimeDisplay(
                                                            pkg.packagedAt,
                                                        )}{' '}
                                                        (G{' '}
                                                        {formatKg(pkg.grossKg)}
                                                        / T{' '}
                                                        {formatKg(pkg.tareKg)})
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
                                        <td className="border border-gray-300 px-3 py-2 text-right font-mono font-semibold tabular-nums">
                                            {formatKg(item.kg)}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                        <tfoot>
                            <tr className="bg-gray-50 font-bold">
                                <td
                                    colSpan={4}
                                    className="border border-gray-300 px-3 py-2 text-right"
                                >
                                    Total Dispatched Weight
                                </td>
                                <td className="border border-gray-300 px-3 py-2 text-right font-mono tabular-nums">
                                    {formatKg(totalKg)} kg
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                    </div>

                    <div className="grid grid-cols-1 gap-10 px-2 pt-14 text-center sm:grid-cols-2 sm:gap-16 sm:px-8 sm:pt-24 print:grid-cols-2 print:gap-16 print:px-8 print:pt-24">
                        <div>
                            <div className="h-12" />
                            <div className="border-t border-gray-400 pt-2">
                                Prepared By (Store)
                            </div>
                        </div>
                        <div>
                            <div className="h-12" />
                            <div className="border-t border-gray-400 pt-2">
                                Customer Received By
                            </div>
                        </div>
                    </div>
                </div>
            </PrintA4Frame>
        </div>
    )
}
