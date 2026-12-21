'use client'

import { useCallback, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiArrowsClockwiseDuotone,
    PiCertificateDuotone,
    PiClockDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiPrinterDuotone,
    PiTrashDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import { Form, FormItem } from '@/components/ui/Form'
import {
    CrudSlideDrawer,
    ErpDataTable,
    IconActionButton,
    StatusPill,
    type StatusPillType,
} from '@/components/erp'
import {
    extractApiErrorMessage,
    formatDateTimeDisplay,
    formatPct,
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    type AuditDialogRequest,
    type CoaCertificateRow,
    type CoaFormOptions,
    type CoaStatusValue,
    type PendingCoaDeliveryItem,
    type SelectOption,
} from './qa-utils'

type CoaSourceMode = 'DELIVERY' | 'CONSOLIDATION' | 'PACKAGE' | 'CRACKLING'

export interface CoaTabProps {
    canWrite: boolean
    certificates: CoaCertificateRow[]
    pendingCoaDeliveries: PendingCoaDeliveryItem[]
    options: CoaFormOptions
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onPrintCoa: (coaNo: string) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

const SOURCE_MODE_OPTIONS: SelectOption[] = [
    { value: 'DELIVERY', label: 'Delivery Note (DN-*)' },
    { value: 'CONSOLIDATION', label: 'Consolidation Lot (CL-*)' },
    { value: 'PACKAGE', label: 'Package (PKG-*)' },
    { value: 'CRACKLING', label: 'Crackling Lot (CK-*)' },
]

const STATUS_OPTIONS: SelectOption[] = [
    { value: 'ISSUED', label: 'ISSUED' },
    { value: 'DRAFT', label: 'DRAFT' },
    { value: 'VOID', label: 'VOID' },
]

function mapCoaStatusToPill(status: string): StatusPillType {
    if (status === 'ISSUED') return 'PASS'
    if (status === 'VOID') return 'FAIL'
    return 'PENDING'
}

function extractCoaLots(row: CoaCertificateRow): {
    clLotNos: string[]
    ckLotNos: string[]
} {
    const items = row.delivery?.items ?? []
    const deliveryClLotNos = Array.from(
        new Set(
            items
                .map((it) => it.packaging?.clLotNo)
                .filter((cl): cl is string => Boolean(cl)),
        ),
    )
    const deliveryCkLotNos = Array.from(
        new Set(
            items
                .map((it) => it.ckLotNo)
                .filter((ck): ck is string => Boolean(ck)),
        ),
    )

    return {
        clLotNos:
            deliveryClLotNos.length > 0
                ? deliveryClLotNos
                : row.clLotNo
                  ? [row.clLotNo]
                  : [],
        ckLotNos:
            deliveryCkLotNos.length > 0
                ? deliveryCkLotNos
                : row.ckLotNo
                  ? [row.ckLotNo]
                  : [],
    }
}

export function CoaTab({
    canWrite,
    certificates,
    pendingCoaDeliveries,
    options,
    onDataChanged,
    onActionMessage,
    onPageError,
    onPrintCoa,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: CoaTabProps) {
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingCoa, setEditingCoa] = useState<CoaCertificateRow | null>(null)

    const [sourceMode, setSourceMode] = useState<CoaSourceMode>('DELIVERY')
    const [deliveryNoInput, setDeliveryNoInput] = useState('')
    const [clLotNoInput, setClLotNoInput] = useState('')
    const [packageNoInput, setPackageNoInput] = useState('')
    const [ckLotNoInput, setCkLotNoInput] = useState('')
    const [customerCodeInput, setCustomerCodeInput] = useState('')
    const [productSkuInput, setProductSkuInput] = useState('')
    const [issuedAtInput, setIssuedAtInput] = useState('')
    const [ffaPctInput, setFfaPctInput] = useState('')
    const [mcPctInput, setMcPctInput] = useState('')
    const [moisturePctInput, setMoisturePctInput] = useState('')
    const [statusInput, setStatusInput] = useState<CoaStatusValue>('ISSUED')
    const [reasonInput, setReasonInput] = useState('')
    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [syncingCoas, setSyncingCoas] = useState(false)

    const handleSyncAllCoas = useCallback(async () => {
        setSyncingCoas(true)
        try {
            const res = await fetch('/api/qa/coa/sync', { method: 'POST' })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                onPageError(
                    extractApiErrorMessage(
                        json,
                        'ไม่สามารถซิงค์ค่า COA จากผล QA ได้',
                    ),
                )
                return
            }
            const { updatedCount = 0, totalChecked = 0 } = json.data ?? {}
            onActionMessage(
                `ซิงค์ค่า COA จากผล QA ล่าสุดแล้ว (อัปเดต ${updatedCount} / ${totalChecked} ใบ)`,
            )
            onDataChanged()
        } catch {
            onPageError('Network error while syncing COAs')
        } finally {
            setSyncingCoas(false)
        }
    }, [onActionMessage, onDataChanged, onPageError])

    const deliveryOptions = useMemo<SelectOption[]>(
        () =>
            options.deliveries.map((d) => ({
                value: d.deliveryNo,
                label: `${d.deliveryNo} · ${d.customer?.name ?? d.customerCode}`,
            })),
        [options.deliveries],
    )

    const clOptions = useMemo<SelectOption[]>(
        () =>
            options.consolidations.map((c) => ({
                value: c.clLotNo,
                label: `${c.clLotNo} · ${c.destTankCode}`,
            })),
        [options.consolidations],
    )

    const pkgOptions = useMemo<SelectOption[]>(
        () =>
            options.packages.map((p) => ({
                value: p.packageNo,
                label: `${p.packageNo} · ${p.clLotNo} (${p.packagingTypeCode})`,
            })),
        [options.packages],
    )

    const ckOptions = useMemo<SelectOption[]>(
        () =>
            options.cracklingLots.map((ck) => ({
                value: ck.ckLotNo,
                label: `${ck.ckLotNo} · ${ck.product?.name ?? ck.productSku}`,
            })),
        [options.cracklingLots],
    )

    const customerOptions = useMemo<SelectOption[]>(
        () =>
            options.customers.map((c) => ({
                value: c.code,
                label: `${c.code} — ${c.name}`,
            })),
        [options.customers],
    )

    const productOptions = useMemo<SelectOption[]>(
        () =>
            options.products.map((p) => ({
                value: p.sku,
                label: `${p.sku} — ${p.name}`,
            })),
        [options.products],
    )

    const openCreateDrawer = useCallback(
        (prefillDeliveryNo?: string) => {
            setEditingCoa(null)
            setSourceMode('DELIVERY')
            setDeliveryNoInput(prefillDeliveryNo ?? '')
            setClLotNoInput('')
            setPackageNoInput('')
            setCkLotNoInput('')

            if (prefillDeliveryNo) {
                const matchDn =
                    options.deliveries.find(
                        (d) => d.deliveryNo === prefillDeliveryNo,
                    ) ??
                    pendingCoaDeliveries.find(
                        (d) => d.deliveryNo === prefillDeliveryNo,
                    )
                setCustomerCodeInput(matchDn?.customerCode ?? '')
                setProductSkuInput(
                    matchDn?.salesOrder?.lines?.[0]?.productSku ??
                        matchDn?.items?.find((i) => i.cracklingLot)
                            ?.cracklingLot?.productSku ??
                        '',
                )
            } else {
                setCustomerCodeInput('')
                setProductSkuInput('')
            }

            setIssuedAtInput(toDateTimeLocalValue())
            setFfaPctInput('')
            setMcPctInput('')
            setMoisturePctInput('')
            setStatusInput('ISSUED')
            setReasonInput('')
            setFormError(null)
            setDrawerOpen(true)
        },
        [options.deliveries, pendingCoaDeliveries],
    )

    const openEditDrawer = useCallback((row: CoaCertificateRow) => {
        setEditingCoa(row)
        setSourceMode(row.ckLotNo ? 'CRACKLING' : 'DELIVERY')
        setDeliveryNoInput(row.deliveryNo ?? '')
        setClLotNoInput(row.clLotNo ?? '')
        setPackageNoInput('')
        setCkLotNoInput(row.ckLotNo ?? '')
        setCustomerCodeInput(row.customerCode)
        setProductSkuInput(row.productSku)
        setIssuedAtInput(toDateTimeLocalValue(row.issuedAt))
        setFfaPctInput(row.ffaPct != null ? String(Number(row.ffaPct)) : '')
        setMcPctInput(row.mcPct != null ? String(Number(row.mcPct)) : '')
        setMoisturePctInput(
            row.moisturePct != null ? String(Number(row.moisturePct)) : '',
        )
        setStatusInput(
            (row.status as CoaStatusValue) || 'ISSUED',
        )
        setReasonInput('')
        setFormError(null)
        setDrawerOpen(true)
    }, [])

    const handleDeliverySelect = (dn: string) => {
        setDeliveryNoInput(dn)
        const found = options.deliveries.find((d) => d.deliveryNo === dn)
        if (found) {
            setCustomerCodeInput(found.customerCode)
            const sku =
                found.salesOrder?.lines?.[0]?.productSku ??
                found.items?.find((i) => i.cracklingLot)?.cracklingLot
                    ?.productSku ??
                ''
            if (sku) setProductSkuInput(sku)
        }
    }

    const handleSubmit = async () => {
        setFormError(null)

        if (!editingCoa) {
            const payload: Record<string, unknown> = {
                issuedAt: toIsoStringFromLocal(issuedAtInput),
                status: statusInput,
            }

            if (sourceMode === 'DELIVERY') {
                if (!deliveryNoInput.trim()) {
                    setFormError('Delivery Note is required')
                    return
                }
                payload.deliveryNo = deliveryNoInput.trim()
            } else if (sourceMode === 'CONSOLIDATION') {
                if (!clLotNoInput.trim()) {
                    setFormError('Consolidation Lot is required')
                    return
                }
                payload.clLotNo = clLotNoInput.trim()
            } else if (sourceMode === 'PACKAGE') {
                if (!packageNoInput.trim()) {
                    setFormError('Package No is required')
                    return
                }
                payload.packageNo = packageNoInput.trim()
            } else {
                if (!ckLotNoInput.trim()) {
                    setFormError('Crackling Lot is required')
                    return
                }
                payload.ckLotNo = ckLotNoInput.trim()
            }

            if (customerCodeInput.trim()) {
                payload.customerCode = customerCodeInput.trim()
            }
            if (productSkuInput.trim()) {
                payload.productSku = productSkuInput.trim()
            }
            if (ffaPctInput.trim() !== '') {
                payload.ffaPct = Number(ffaPctInput)
            }
            if (mcPctInput.trim() !== '') {
                payload.mcPct = Number(mcPctInput)
            }
            if (moisturePctInput.trim() !== '') {
                payload.moisturePct = Number(moisturePctInput)
            }
            if (reasonInput.trim()) {
                payload.reason = reasonInput.trim()
            }

            setSubmitting(true)
            try {
                const res = await fetch('/api/qa/coa', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(payload),
                })
                const json = await res.json()
                if (!res.ok || !json.ok) {
                    setFormError(
                        extractApiErrorMessage(json, 'Failed to issue COA'),
                    )
                    return
                }

                setDrawerOpen(false)
                onActionMessage(
                    `Issued ${json.data.coaNo} (${json.data.resolutionMethod ?? 'AUTO'})`,
                )
                onDataChanged()
            } catch {
                setFormError('Network error while issuing COA')
            } finally {
                setSubmitting(false)
            }
            return
        }

        const coaNo = editingCoa.coaNo
        onOpenAuditDialog({
            title: `Update COA ${coaNo}`,
            confirmLabel: 'Save COA',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const payload: Record<string, unknown> = {
                        customerCode: customerCodeInput.trim() || undefined,
                        productSku: productSkuInput.trim() || undefined,
                        status: statusInput,
                        reason,
                    }
                    if (editingCoa.ckLotNo) {
                        if (moisturePctInput.trim() !== '') {
                            payload.moisturePct = Number(moisturePctInput)
                        }
                    } else {
                        if (ffaPctInput.trim() !== '') {
                            payload.ffaPct = Number(ffaPctInput)
                        }
                        if (mcPctInput.trim() !== '') {
                            payload.mcPct = Number(mcPctInput)
                        }
                    }

                    const res = await fetch(`/api/qa/coa/${coaNo}`, {
                        method: 'PATCH',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify(payload),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setFormError(
                            extractApiErrorMessage(
                                json,
                                `Failed to update COA ${coaNo}`,
                            ),
                        )
                        onCloseAuditDialog()
                        return
                    }

                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(`Updated COA ${coaNo}`)
                    onDataChanged()
                } catch {
                    setFormError('Network error while updating COA')
                    onCloseAuditDialog()
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const handleDelete = useCallback(
        (row: CoaCertificateRow) => {
            onOpenAuditDialog({
                title: `Delete COA ${row.coaNo}`,
                confirmLabel: 'Delete COA',
                onConfirm: async (reason) => {
                    onSetAuditSubmitting(true)
                    try {
                        const res = await fetch(`/api/qa/coa/${row.coaNo}`, {
                            method: 'DELETE',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        })
                        const json = await res.json()
                        if (!res.ok || !json.ok) {
                            onPageError(
                                extractApiErrorMessage(
                                    json,
                                    `Failed to delete COA ${row.coaNo}`,
                                ),
                            )
                            onCloseAuditDialog()
                            return
                        }
                        onCloseAuditDialog()
                        onActionMessage(`Deleted COA ${row.coaNo}`)
                        onDataChanged()
                    } catch {
                        onPageError('Network error while deleting COA')
                        onCloseAuditDialog()
                    } finally {
                        onSetAuditSubmitting(false)
                    }
                },
            })
        },
        [
            onActionMessage,
            onCloseAuditDialog,
            onDataChanged,
            onOpenAuditDialog,
            onPageError,
            onSetAuditSubmitting,
        ],
    )

    const columns = useMemo<ColumnDef<CoaCertificateRow, unknown>[]>(
        () => [
            {
                id: 'coaNo',
                header: 'COA No.',
                accessorKey: 'coaNo',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                        {row.original.coaNo}
                    </span>
                ),
            },
            {
                id: 'issuedAt',
                header: 'Issued (BKK)',
                accessorFn: (r) => new Date(r.issuedAt).getTime(),
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-600 dark:text-gray-300">
                        {formatDateTimeDisplay(row.original.issuedAt)}
                    </span>
                ),
            },
            {
                id: 'customer',
                header: 'Customer',
                accessorFn: (r) =>
                    `${r.customerCode} ${r.customer?.name ?? ''}`,
                cell: ({ row }) => (
                    <div>
                        <div className="font-mono text-xs font-semibold">
                            {row.original.customerCode}
                        </div>
                        <div className="text-[11px] text-gray-500">
                            {row.original.customer?.name ?? '—'}
                        </div>
                    </div>
                ),
            },
            {
                id: 'product',
                header: 'Product',
                accessorFn: (r) => `${r.productSku} ${r.product?.name ?? ''}`,
                cell: ({ row }) => (
                    <span className="font-mono text-xs">
                        {row.original.productSku}
                    </span>
                ),
            },
            {
                id: 'reference',
                header: 'DN / Lot Ref',
                accessorFn: (r) => {
                    const { clLotNos, ckLotNos } = extractCoaLots(r)
                    return [r.deliveryNo, ...clLotNos, ...ckLotNos]
                        .filter(Boolean)
                        .join(' ')
                },
                cell: ({ row }) => {
                    const { clLotNos, ckLotNos } = extractCoaLots(row.original)
                    return (
                        <div className="font-mono text-[11px] text-gray-600 dark:text-gray-300">
                            {row.original.deliveryNo && (
                                <div>DN: {row.original.deliveryNo}</div>
                            )}
                            {clLotNos.length > 0 && (
                                <div>CL: {clLotNos.join(', ')}</div>
                            )}
                            {ckLotNos.length > 0 && (
                                <div>CK: {ckLotNos.join(', ')}</div>
                            )}
                        </div>
                    )
                },
            },
            {
                id: 'ffaPct',
                header: '%FFA',
                accessorFn: (r) =>
                    r.ffaPct != null ? Number(r.ffaPct) : -1,
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatPct(row.original.ffaPct)}
                    </span>
                ),
            },
            {
                id: 'mcPct',
                header: '%MC',
                accessorFn: (r) => (r.mcPct != null ? Number(r.mcPct) : -1),
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatPct(row.original.mcPct)}
                    </span>
                ),
            },
            {
                id: 'moisturePct',
                header: '%Moist',
                accessorFn: (r) =>
                    r.moisturePct != null ? Number(r.moisturePct) : -1,
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatPct(row.original.moisturePct)}
                    </span>
                ),
            },
            {
                id: 'status',
                header: 'Status',
                accessorKey: 'status',
                cell: ({ row }) => (
                    <StatusPill
                        status={mapCoaStatusToPill(row.original.status)}
                        code={row.original.status}
                    />
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="flex items-center gap-1.5">
                        <IconActionButton
                            icon={<PiPrinterDuotone />}
                            label={`Print A4 COA ${row.original.coaNo}`}
                            tone="primary"
                            onClick={() => onPrintCoa(row.original.coaNo)}
                        />
                        {canWrite && (
                            <>
                                <IconActionButton
                                    icon={<PiPencilSimpleDuotone />}
                                    label={`Edit COA ${row.original.coaNo}`}
                                    tone="primary"
                                    onClick={() => openEditDrawer(row.original)}
                                />
                                <IconActionButton
                                    icon={<PiTrashDuotone />}
                                    label={`Delete COA ${row.original.coaNo}`}
                                    tone="danger"
                                    onClick={() => handleDelete(row.original)}
                                />
                            </>
                        )}
                    </div>
                ),
            },
        ],
        [canWrite, handleDelete, onPrintCoa, openEditDrawer],
    )

    return (
        <div className="space-y-4">
            {/* Pending COA Deliveries */}
            <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-warning-subtle text-lg text-warning"
                        >
                            <PiClockDuotone />
                        </span>
                        <div>
                            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Deliveries Pending COA
                            </h2>
                            <p className="text-xs text-gray-500">
                                Dispatched deliveries without an issued Certificate of Analysis
                            </p>
                        </div>
                    </div>
                    <StatusPill
                        status={
                            pendingCoaDeliveries.length > 0 ? 'PENDING' : 'PASS'
                        }
                        code={`${pendingCoaDeliveries.length} pending`}
                    />
                </div>

                {pendingCoaDeliveries.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-gray-200 py-4 text-center text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
                        All recorded deliveries have an issued COA.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {pendingCoaDeliveries.map((dn) => (
                            <div
                                key={dn.deliveryNo}
                                className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40"
                            >
                                <div className="min-w-0">
                                    <div className="truncate font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                        {dn.deliveryNo}
                                    </div>
                                    <div className="truncate text-[11px] text-gray-500">
                                        {dn.customer?.name ?? dn.customerCode}
                                    </div>
                                </div>
                                {canWrite && (
                                    <Button
                                        size="xs"
                                        variant="solid"
                                        icon={
                                            <PiCertificateDuotone aria-hidden="true" />
                                        }
                                        onClick={() =>
                                            openCreateDrawer(dn.deliveryNo)
                                        }
                                    >
                                        Issue COA
                                    </Button>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Issued COAs Table */}
            <ErpDataTable
                data={certificates}
                columns={columns}
                searchPlaceholder="Search coaNo, customer, product, DN, CL, CK, status..."
                emptyLabel="No COA certificates issued"
                toolbarActions={
                    canWrite ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                size="sm"
                                variant="default"
                                loading={syncingCoas}
                                icon={
                                    <PiArrowsClockwiseDuotone aria-hidden="true" />
                                }
                                onClick={() => void handleSyncAllCoas()}
                            >
                                Sync QA
                            </Button>
                            <Button
                                size="sm"
                                variant="solid"
                                icon={<PiPlusCircleDuotone aria-hidden="true" />}
                                onClick={() => openCreateDrawer()}
                            >
                                + COA
                            </Button>
                        </div>
                    ) : undefined
                }
            />

            {/* Issue / Edit COA Drawer */}
            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingCoa
                        ? `Edit COA ${editingCoa.coaNo}`
                        : 'Issue Certificate of Analysis (COA)'
                }
                icon={<PiCertificateDuotone />}
                submitLabel={editingCoa ? 'Save COA' : 'Issue COA'}
                submitting={submitting}
                onClose={() => {
                    if (!submitting) setDrawerOpen(false)
                }}
                onSubmit={() => void handleSubmit()}
            >
                <Form className="space-y-4">
                    {formError && (
                        <Alert
                            showIcon
                            closable
                            type="danger"
                            onClose={() => setFormError(null)}
                        >
                            {formError}
                        </Alert>
                    )}

                    {!editingCoa && (
                        <>
                            <Alert showIcon type="info">
                                Leave %FFA / %M&amp;I / %Moisture blank to auto-fill from POST_CONSOLIDATION or kg-weighted batch average.
                            </Alert>

                            <FormItem label="Source Reference Type" asterisk>
                                <Select<SelectOption>
                                    options={SOURCE_MODE_OPTIONS}
                                    value={
                                        SOURCE_MODE_OPTIONS.find(
                                            (o) => o.value === sourceMode,
                                        ) ?? null
                                    }
                                    onChange={(opt) => {
                                        if (opt) {
                                            setSourceMode(
                                                opt.value as CoaSourceMode,
                                            )
                                        }
                                    }}
                                />
                            </FormItem>

                            {sourceMode === 'DELIVERY' && (
                                <FormItem label="Delivery Note (DN)" asterisk>
                                    {deliveryOptions.length > 0 ? (
                                        <Select<SelectOption>
                                            options={deliveryOptions}
                                            placeholder="Select delivery..."
                                            value={
                                                deliveryOptions.find(
                                                    (o) =>
                                                        o.value ===
                                                        deliveryNoInput,
                                                ) ?? null
                                            }
                                            onChange={(opt) =>
                                                handleDeliverySelect(
                                                    opt?.value ?? '',
                                                )
                                            }
                                        />
                                    ) : (
                                        <Input
                                            value={deliveryNoInput}
                                            placeholder="DN-261210-01"
                                            className="font-mono"
                                            onChange={(e) =>
                                                setDeliveryNoInput(
                                                    e.target.value,
                                                )
                                            }
                                        />
                                    )}
                                </FormItem>
                            )}

                            {sourceMode === 'CONSOLIDATION' && (
                                <FormItem
                                    label="Consolidation Lot (CL)"
                                    asterisk
                                >
                                    <Select<SelectOption>
                                        options={clOptions}
                                        placeholder="Select CL lot..."
                                        value={
                                            clOptions.find(
                                                (o) =>
                                                    o.value === clLotNoInput,
                                            ) ?? null
                                        }
                                        onChange={(opt) =>
                                            setClLotNoInput(opt?.value ?? '')
                                        }
                                    />
                                </FormItem>
                            )}

                            {sourceMode === 'PACKAGE' && (
                                <FormItem label="Package No." asterisk>
                                    <Select<SelectOption>
                                        options={pkgOptions}
                                        placeholder="Select package..."
                                        value={
                                            pkgOptions.find(
                                                (o) =>
                                                    o.value === packageNoInput,
                                            ) ?? null
                                        }
                                        onChange={(opt) =>
                                            setPackageNoInput(opt?.value ?? '')
                                        }
                                    />
                                </FormItem>
                            )}

                            {sourceMode === 'CRACKLING' && (
                                <FormItem label="Crackling Lot (CK)" asterisk>
                                    <Select<SelectOption>
                                        options={ckOptions}
                                        placeholder="Select crackling lot..."
                                        value={
                                            ckOptions.find(
                                                (o) =>
                                                    o.value === ckLotNoInput,
                                            ) ?? null
                                        }
                                        onChange={(opt) => {
                                            const val = opt?.value ?? ''
                                            setCkLotNoInput(val)
                                            const ck =
                                                options.cracklingLots.find(
                                                    (c) => c.ckLotNo === val,
                                                )
                                            if (ck?.productSku) {
                                                setProductSkuInput(
                                                    ck.productSku,
                                                )
                                            }
                                        }}
                                    />
                                </FormItem>
                            )}

                            <FormItem label="Issued At (Asia/Bangkok UTC+7)">
                                <Input
                                    type="datetime-local"
                                    value={issuedAtInput}
                                    className="font-mono tabular-nums"
                                    onChange={(e) =>
                                        setIssuedAtInput(e.target.value)
                                    }
                                />
                            </FormItem>
                        </>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Customer">
                            <Select<SelectOption>
                                options={customerOptions}
                                placeholder="Auto from DN or select..."
                                value={
                                    customerOptions.find(
                                        (o) => o.value === customerCodeInput,
                                    ) ?? null
                                }
                                onChange={(opt) =>
                                    setCustomerCodeInput(opt?.value ?? '')
                                }
                            />
                        </FormItem>

                        <FormItem label="Product">
                            <Select<SelectOption>
                                options={productOptions}
                                placeholder="Auto from SO/CK or select..."
                                value={
                                    productOptions.find(
                                        (o) => o.value === productSkuInput,
                                    ) ?? null
                                }
                                onChange={(opt) =>
                                    setProductSkuInput(opt?.value ?? '')
                                }
                            />
                        </FormItem>
                    </div>

                    {sourceMode === 'CRACKLING' || editingCoa?.ckLotNo ? (
                        <FormItem label="Moisture % (Optional Override)">
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                value={moisturePctInput}
                                placeholder="Auto-filled from CRACKLING QA"
                                className="font-mono tabular-nums"
                                onChange={(e) =>
                                    setMoisturePctInput(e.target.value)
                                }
                            />
                        </FormItem>
                    ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <FormItem label="%FFA (Optional Override)">
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={ffaPctInput}
                                    placeholder="Auto weighted avg"
                                    className="font-mono tabular-nums"
                                    onChange={(e) =>
                                        setFfaPctInput(e.target.value)
                                    }
                                />
                            </FormItem>
                            <FormItem label="%MC (Optional Override)">
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={mcPctInput}
                                    placeholder="Auto weighted avg"
                                    className="font-mono tabular-nums"
                                    onChange={(e) =>
                                        setMcPctInput(e.target.value)
                                    }
                                />
                            </FormItem>
                        </div>
                    )}

                    <FormItem label="Certificate Status">
                        <Select<SelectOption>
                            options={STATUS_OPTIONS}
                            value={
                                STATUS_OPTIONS.find(
                                    (o) => o.value === statusInput,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                if (opt) {
                                    setStatusInput(opt.value as CoaStatusValue)
                                }
                            }}
                        />
                    </FormItem>

                    {!editingCoa && (
                        <FormItem label="Override / Issuance Note (Optional)">
                            <Input
                                value={reasonInput}
                                placeholder="Optional note for audit trail"
                                onChange={(e) => setReasonInput(e.target.value)}
                            />
                        </FormItem>
                    )}
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
