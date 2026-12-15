'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiPackageDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiPrinterDuotone,
    PiScalesDuotone,
    PiTrashDuotone,
    PiTruckDuotone,
    PiXDuotone,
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
} from '@/components/erp'
import {
    extractApiErrorMessage,
    formatDateIsoDisplay,
    formatDateTimeDisplay,
    formatKg,
    round3,
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    type CracklingLotOption,
    type CustomerOption,
    type DeliveryRow,
    type PackagingRow,
    type SalesOrderOption,
    type SelectOption,
} from './store-utils'
import type { AuditDialogRequest } from './TankPutAwayTab'

type DeliveryItemMode = 'PACKAGED_OIL' | 'CRACKLING'

interface DraftPackageLine {
    packageNo: string
}

interface DraftCracklingLine {
    ckLotNo: string
    kg: string
}

export interface DeliveriesTabProps {
    canWrite: boolean
    refreshVersion: number
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onPrintDelivery: (delivery: DeliveryRow) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

export function DeliveriesTab({
    canWrite,
    refreshVersion,
    onDataChanged,
    onActionMessage,
    onPageError,
    onPrintDelivery,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: DeliveriesTabProps) {
    const [loading, setLoading] = useState(true)
    const [deliveries, setDeliveries] = useState<DeliveryRow[]>([])
    const [customers, setCustomers] = useState<CustomerOption[]>([])
    const [salesOrders, setSalesOrders] = useState<SalesOrderOption[]>([])
    const [availablePackages, setAvailablePackages] = useState<PackagingRow[]>(
        [],
    )
    const [cracklingLots, setCracklingLots] = useState<CracklingLotOption[]>(
        [],
    )

    // Create / Edit Drawer state
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingRow, setEditingRow] = useState<DeliveryRow | null>(null)
    const [soNumberInput, setSoNumberInput] = useState('')
    const [customerCodeInput, setCustomerCodeInput] = useState('')
    const [deliveryDateInput, setDeliveryDateInput] = useState('')
    const [dispatchedAtInput, setDispatchedAtInput] = useState('')
    const [vehicleNoInput, setVehicleNoInput] = useState('')
    const [itemMode, setItemMode] = useState<DeliveryItemMode>('PACKAGED_OIL')
    const [packageLines, setPackageLines] = useState<DraftPackageLine[]>([
        { packageNo: '' },
    ])
    const [cracklingLines, setCracklingLines] = useState<DraftCracklingLine[]>([
        { ckLotNo: '', kg: '' },
    ])
    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const loadData = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch(
                '/api/store/deliveries?lookups=1&pageSize=200',
            )
            const json = await res.json()
            if (!res.ok || !json.ok) {
                onPageError(
                    extractApiErrorMessage(json, 'Failed to load deliveries'),
                )
                return
            }
            setDeliveries(
                Array.isArray(json.data?.deliveries)
                    ? json.data.deliveries
                    : [],
            )
            setCustomers(
                Array.isArray(json.data?.customers)
                    ? json.data.customers
                    : [],
            )
            setSalesOrders(
                Array.isArray(json.data?.salesOrders)
                    ? json.data.salesOrders
                    : [],
            )
            setAvailablePackages(
                Array.isArray(json.data?.availablePackages)
                    ? json.data.availablePackages
                    : [],
            )
            setCracklingLots(
                Array.isArray(json.data?.cracklingLots)
                    ? json.data.cracklingLots
                    : [],
            )
        } catch {
            onPageError('Network error while loading deliveries')
        } finally {
            setLoading(false)
        }
    }, [onPageError])

    useEffect(() => {
        void loadData()
    }, [loadData, refreshVersion])

    const customerOptions = useMemo<SelectOption[]>(
        () =>
            customers.map((c) => ({
                value: c.code,
                label: `${c.code} — ${c.name}`,
            })),
        [customers],
    )

    const salesOrderOptions = useMemo<SelectOption[]>(
        () => [
            { value: '', label: 'No Linked Sales Order' },
            ...salesOrders.map((so) => ({
                value: so.soNumber,
                label: `${so.soNumber} (${so.customerCode}${so.customer?.name ? ` • ${so.customer.name}` : ''})`,
            })),
        ],
        [salesOrders],
    )

    const selectablePackages = useMemo(() => {
        const map = new Map<string, PackagingRow>()
        for (const pkg of availablePackages) {
            map.set(pkg.packageNo, pkg)
        }
        if (editingRow) {
            for (const item of editingRow.items) {
                if (item.packageNo && item.packaging) {
                    map.set(item.packageNo, {
                        packageNo: item.packaging.packageNo,
                        packagedAt: item.packaging.packagedAt,
                        clLotNo: item.packaging.clLotNo,
                        tankCode: item.packaging.tankCode,
                        packagingTypeCode: item.packaging.packagingTypeCode,
                        containerNo: item.packaging.containerNo,
                        grossKg: item.packaging.grossKg,
                        tareKg: item.packaging.tareKg,
                        netKg: item.packaging.netKg,
                    })
                }
            }
        }
        return Array.from(map.values())
    }, [availablePackages, editingRow])

    const packageOptions = useMemo<SelectOption[]>(
        () =>
            selectablePackages.map((pkg) => ({
                value: pkg.packageNo,
                label: `${pkg.packageNo} (${pkg.packagingTypeCode} • ${formatKg(pkg.netKg)} kg • ${pkg.clLotNo})`,
            })),
        [selectablePackages],
    )

    const cracklingOptions = useMemo<SelectOption[]>(
        () =>
            cracklingLots.map((ck) => ({
                value: ck.ckLotNo,
                label: `${ck.ckLotNo} (${ck.productSku} • ${formatKg(ck.remainingKg)} kg avail)`,
            })),
        [cracklingLots],
    )

    const draftTotalKg = useMemo(() => {
        if (itemMode === 'PACKAGED_OIL') {
            return round3(
                packageLines.reduce((sum, line) => {
                    const pkg = selectablePackages.find(
                        (p) => p.packageNo === line.packageNo,
                    )
                    return sum + (pkg ? Number(pkg.netKg) : 0)
                }, 0),
            )
        }
        return round3(
            cracklingLines.reduce(
                (sum, line) => sum + (Number(line.kg) || 0),
                0,
            ),
        )
    }, [itemMode, packageLines, cracklingLines, selectablePackages])

    const openCreateDrawer = () => {
        setEditingRow(null)
        setSoNumberInput('')
        setCustomerCodeInput(customers[0]?.code ?? '')
        const nowVal = toDateTimeLocalValue()
        setDeliveryDateInput(nowVal)
        setDispatchedAtInput(nowVal)
        setVehicleNoInput('')
        setItemMode('PACKAGED_OIL')
        setPackageLines([
            { packageNo: availablePackages[0]?.packageNo ?? '' },
        ])
        setCracklingLines([
            {
                ckLotNo:
                    cracklingLots.find((c) => Number(c.remainingKg) > 0)
                        ?.ckLotNo ?? '',
                kg: '',
            },
        ])
        setFormError(null)
        setDrawerOpen(true)
    }

    const openEditDrawer = (row: DeliveryRow) => {
        setEditingRow(row)
        setSoNumberInput(row.soNumber ?? '')
        setCustomerCodeInput(row.customerCode)
        setDeliveryDateInput(toDateTimeLocalValue(row.deliveryDate))
        setDispatchedAtInput(
            row.dispatchedAt ? toDateTimeLocalValue(row.dispatchedAt) : '',
        )
        setVehicleNoInput(row.vehicleNo ?? '')
        const isOil = row.items.some((i) => Boolean(i.packageNo))
        if (isOil) {
            setItemMode('PACKAGED_OIL')
            setPackageLines(
                row.items.map((i) => ({ packageNo: i.packageNo ?? '' })),
            )
            setCracklingLines([{ ckLotNo: '', kg: '' }])
        } else {
            setItemMode('CRACKLING')
            setCracklingLines(
                row.items.map((i) => ({
                    ckLotNo: i.ckLotNo ?? '',
                    kg: String(i.kg),
                })),
            )
            setPackageLines([{ packageNo: '' }])
        }
        setFormError(null)
        setDrawerOpen(true)
    }

    const buildNormalizedItemsPayload = () => {
        if (itemMode === 'PACKAGED_OIL') {
            return packageLines.map((line) => ({
                packageNo: line.packageNo.trim(),
            }))
        }
        return cracklingLines.map((line) => ({
            ckLotNo: line.ckLotNo.trim(),
            kg: Number(line.kg),
        }))
    }

    const validateForm = (): string | null => {
        if (!customerCodeInput) {
            return 'Customer is required'
        }
        if (soNumberInput) {
            const linkedSo = salesOrders.find(
                (so) => so.soNumber === soNumberInput,
            )
            if (linkedSo && linkedSo.customerCode !== customerCodeInput) {
                return `Customer (${customerCodeInput}) must match linked SO (${linkedSo.customerCode})`
            }
        }
        if (itemMode === 'PACKAGED_OIL') {
            if (
                packageLines.length === 0 ||
                packageLines.some((l) => !l.packageNo.trim())
            ) {
                return 'Select a package for every packaged oil line'
            }
        } else {
            if (
                cracklingLines.length === 0 ||
                cracklingLines.some(
                    (l) =>
                        !l.ckLotNo.trim() ||
                        !Number.isFinite(Number(l.kg)) ||
                        Number(l.kg) <= 0,
                )
            ) {
                return 'Each crackling line requires a CK lot and kg > 0'
            }
        }
        return null
    }

    const submitCreate = async () => {
        setSubmitting(true)
        setFormError(null)
        try {
            const res = await fetch('/api/store/deliveries', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    soNumber: soNumberInput || null,
                    customerCode: customerCodeInput,
                    deliveryDate: toIsoStringFromLocal(deliveryDateInput),
                    dispatchedAt: dispatchedAtInput
                        ? toIsoStringFromLocal(dispatchedAtInput)
                        : null,
                    vehicleNo: vehicleNoInput.trim() || null,
                    items: buildNormalizedItemsPayload(),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setFormError(
                    extractApiErrorMessage(json, 'Failed to create delivery'),
                )
                return
            }
            setDrawerOpen(false)
            onActionMessage(`Created Delivery Note ${json.data.deliveryNo}`)
            onDataChanged()
        } catch {
            setFormError('Network error while creating delivery')
        } finally {
            setSubmitting(false)
        }
    }

    const handleDrawerSubmit = () => {
        const validationMsg = validateForm()
        if (validationMsg) {
            setFormError(validationMsg)
            return
        }

        if (!editingRow) {
            void submitCreate()
            return
        }

        onOpenAuditDialog({
            title: `Update Delivery ${editingRow.deliveryNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/store/deliveries/${encodeURIComponent(editingRow.deliveryNo)}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                soNumber: soNumberInput || null,
                                customerCode: customerCodeInput,
                                deliveryDate:
                                    toIsoStringFromLocal(deliveryDateInput),
                                dispatchedAt: dispatchedAtInput
                                    ? toIsoStringFromLocal(dispatchedAtInput)
                                    : null,
                                vehicleNo: vehicleNoInput.trim() || null,
                                items: buildNormalizedItemsPayload(),
                                reason,
                            }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update delivery',
                            ),
                        )
                        onCloseAuditDialog()
                        return
                    }
                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(`Updated ${editingRow.deliveryNo}`)
                    onDataChanged()
                } catch {
                    setFormError('Network error while updating delivery')
                    onCloseAuditDialog()
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const requestDelete = useCallback(
        (row: DeliveryRow) => {
            onOpenAuditDialog({
                title: `Delete Delivery Note ${row.deliveryNo}`,
                confirmLabel: 'Delete Delivery',
                onConfirm: async (reason: string) => {
                    onSetAuditSubmitting(true)
                    try {
                        const res = await fetch(
                            `/api/store/deliveries/${encodeURIComponent(row.deliveryNo)}`,
                            {
                                method: 'DELETE',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ reason }),
                            },
                        )
                        const json = await res.json()
                        if (!res.ok || !json.ok) {
                            onPageError(
                                extractApiErrorMessage(
                                    json,
                                    'Failed to delete delivery',
                                ),
                            )
                            onCloseAuditDialog()
                            return
                        }
                        onCloseAuditDialog()
                        onActionMessage(`Deleted ${row.deliveryNo}`)
                        onDataChanged()
                    } catch {
                        onPageError('Network error while deleting delivery')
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

    const columns = useMemo<ColumnDef<DeliveryRow, unknown>[]>(
        () => [
            {
                id: 'deliveryNo',
                accessorKey: 'deliveryNo',
                header: 'DN No',
                cell: ({ row }) => (
                    <span className="font-mono font-bold text-primary">
                        {row.original.deliveryNo}
                    </span>
                ),
            },
            {
                id: 'soNumber',
                accessorFn: (row) => row.soNumber ?? '',
                header: 'SO Ref',
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-gray-700 dark:text-gray-300">
                        {row.original.soNumber || '—'}
                    </span>
                ),
            },
            {
                id: 'customer',
                accessorFn: (row) =>
                    `${row.customerCode} ${row.customer?.name ?? ''}`,
                header: 'Customer',
                cell: ({ row }) => (
                    <div>
                        <div className="font-mono text-xs font-semibold text-gray-900 dark:text-gray-100">
                            {row.original.customerCode}
                        </div>
                        <div className="text-[11px] text-gray-500">
                            {row.original.customer?.name ?? ''}
                        </div>
                    </div>
                ),
            },
            {
                id: 'dates',
                accessorFn: (row) =>
                    `${formatDateIsoDisplay(row.deliveryDate)} ${formatDateTimeDisplay(row.dispatchedAt)}`,
                header: 'Delivery / Dispatch',
                cell: ({ row }) => (
                    <div className="font-mono text-xs tabular-nums">
                        <div className="text-gray-800 dark:text-gray-200">
                            {formatDateIsoDisplay(row.original.deliveryDate)}
                        </div>
                        <div className="text-[11px] text-gray-500">
                            {row.original.dispatchedAt
                                ? formatDateTimeDisplay(
                                      row.original.dispatchedAt,
                                  )
                                : 'Pending dispatch'}
                        </div>
                    </div>
                ),
            },
            {
                id: 'vehicleNo',
                accessorFn: (row) => row.vehicleNo ?? '',
                header: 'Vehicle',
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-gray-600 dark:text-gray-300">
                        {row.original.vehicleNo || '—'}
                    </span>
                ),
            },
            {
                id: 'itemsSummary',
                accessorFn: (row) =>
                    row.items
                        .map((i) => i.packageNo ?? i.ckLotNo ?? '')
                        .join(' '),
                header: 'Cargo & Lots',
                cell: ({ row }) => {
                    const isOil = row.original.items.some((i) =>
                        Boolean(i.packageNo),
                    )
                    return (
                        <div className="space-y-1">
                            <StatusPill
                                status={isOil ? 'FIFO' : 'ACTIVE'}
                                code={isOil ? 'OIL PKG' : 'CRACKLING'}
                            />
                            <div className="font-mono text-[11px] text-gray-500">
                                {row.original.items.length} item
                                {row.original.items.length === 1 ? '' : 's'} ·{' '}
                                {row.original.items
                                    .slice(0, 2)
                                    .map((i) => i.packageNo ?? i.ckLotNo)
                                    .join(', ')}
                                {row.original.items.length > 2 ? '…' : ''}
                            </div>
                        </div>
                    )
                },
            },
            {
                id: 'totalKg',
                accessorFn: (row) =>
                    String(
                        round3(
                            row.items.reduce(
                                (sum, item) => sum + Number(item.kg ?? 0),
                                0,
                            ),
                        ),
                    ),
                header: 'Total (kg)',
                cell: ({ row }) => {
                    const total = round3(
                        row.original.items.reduce(
                            (sum, item) => sum + Number(item.kg ?? 0),
                            0,
                        ),
                    )
                    return (
                        <span className="font-mono font-bold tabular-nums text-gray-900 dark:text-gray-100">
                            {formatKg(total)}
                        </span>
                    )
                },
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="flex items-center gap-1.5">
                        <IconActionButton
                            icon={<PiPrinterDuotone />}
                            label={`Print Delivery Note ${row.original.deliveryNo}`}
                            tone="primary"
                            onClick={() => onPrintDelivery(row.original)}
                        />
                        {canWrite && (
                            <>
                                <IconActionButton
                                    icon={<PiPencilSimpleDuotone />}
                                    label={`Edit ${row.original.deliveryNo}`}
                                    onClick={() => openEditDrawer(row.original)}
                                />
                                <IconActionButton
                                    icon={<PiTrashDuotone />}
                                    label={`Delete ${row.original.deliveryNo}`}
                                    tone="danger"
                                    onClick={() => requestDelete(row.original)}
                                />
                            </>
                        )}
                    </div>
                ),
            },
        ],
        [canWrite, onPrintDelivery, requestDelete],
    )

    return (
        <div className="space-y-4">
            <ErpDataTable
                data={deliveries}
                columns={columns}
                searchPlaceholder="Search DN no, SO no, customer, vehicle, lot..."
                emptyLabel={
                    loading ? 'Loading deliveries...' : 'No deliveries found'
                }
                toolbarActions={
                    canWrite ? (
                        <Button
                            size="sm"
                            variant="solid"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={openCreateDrawer}
                        >
                            + DN
                        </Button>
                    ) : undefined
                }
            />

            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingRow
                        ? `Edit ${editingRow.deliveryNo}`
                        : 'New Delivery Note (DN)'
                }
                icon={<PiTruckDuotone />}
                width={640}
                onClose={() => setDrawerOpen(false)}
                onSubmit={handleDrawerSubmit}
                submitting={submitting}
                submitLabel={editingRow ? 'Update DN' : 'Create DN'}
            >
                <Form className="space-y-4">
                    {formError && (
                        <Alert showIcon type="danger">
                            {formError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Sales Order (Optional)">
                            <Select
                                options={salesOrderOptions}
                                value={
                                    salesOrderOptions.find(
                                        (o) => o.value === soNumberInput,
                                    ) ?? salesOrderOptions[0]
                                }
                                onChange={(opt) => {
                                    const nextSo = opt?.value ?? ''
                                    setSoNumberInput(nextSo)
                                    const foundSo = salesOrders.find(
                                        (s) => s.soNumber === nextSo,
                                    )
                                    if (foundSo) {
                                        setCustomerCodeInput(
                                            foundSo.customerCode,
                                        )
                                    }
                                }}
                            />
                        </FormItem>
                        <FormItem label="Customer">
                            <Select
                                options={customerOptions}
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
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormItem label="Delivery Date">
                            <Input
                                type="datetime-local"
                                value={deliveryDateInput}
                                onChange={(e) =>
                                    setDeliveryDateInput(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Dispatched At">
                            <Input
                                type="datetime-local"
                                value={dispatchedAtInput}
                                onChange={(e) =>
                                    setDispatchedAtInput(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Vehicle No">
                            <Input
                                value={vehicleNoInput}
                                placeholder="e.g. 70-1234"
                                onChange={(e) =>
                                    setVehicleNoInput(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>

                    {/* Single-Type Item Rule Mode Selector */}
                    <div className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold uppercase tracking-wide text-gray-600">
                                Single-Type Cargo Items
                            </span>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    type="button"
                                    size="xs"
                                    variant={
                                        itemMode === 'PACKAGED_OIL'
                                            ? 'solid'
                                            : 'default'
                                    }
                                    icon={
                                        <PiPackageDuotone aria-hidden="true" />
                                    }
                                    onClick={() => setItemMode('PACKAGED_OIL')}
                                >
                                    Packaged Oil (PK)
                                </Button>
                                <Button
                                    type="button"
                                    size="xs"
                                    variant={
                                        itemMode === 'CRACKLING'
                                            ? 'solid'
                                            : 'default'
                                    }
                                    icon={
                                        <PiScalesDuotone aria-hidden="true" />
                                    }
                                    onClick={() => setItemMode('CRACKLING')}
                                >
                                    Crackling (CK)
                                </Button>
                            </div>
                        </div>

                        {itemMode === 'PACKAGED_OIL' ? (
                            <div className="space-y-2">
                                <div className="flex justify-end">
                                    <Button
                                        type="button"
                                        size="xs"
                                        variant="default"
                                        icon={
                                            <PiPlusCircleDuotone aria-hidden="true" />
                                        }
                                        onClick={() =>
                                            setPackageLines((prev) => [
                                                ...prev,
                                                { packageNo: '' },
                                            ])
                                        }
                                    >
                                        Add Package
                                    </Button>
                                </div>
                                {packageLines.map((line, idx) => (
                                    <div
                                        key={idx}
                                        className="flex items-center gap-2"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <Select
                                                size="sm"
                                                options={packageOptions}
                                                value={
                                                    packageOptions.find(
                                                        (o) =>
                                                            o.value ===
                                                            line.packageNo,
                                                    ) ?? null
                                                }
                                                onChange={(opt) =>
                                                    setPackageLines((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      packageNo:
                                                                          opt?.value ??
                                                                          '',
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                            />
                                        </div>
                                        <div className="shrink-0 flex justify-end">
                                            {packageLines.length > 1 && (
                                                <IconActionButton
                                                    icon={<PiXDuotone />}
                                                    label={`Remove package line ${idx + 1}`}
                                                    tone="danger"
                                                    onClick={() =>
                                                        setPackageLines(
                                                            (prev) =>
                                                                prev.filter(
                                                                    (_, i) =>
                                                                        i !==
                                                                        idx,
                                                                ),
                                                        )
                                                    }
                                                />
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="space-y-2">
                                <div className="flex justify-end">
                                    <Button
                                        type="button"
                                        size="xs"
                                        variant="default"
                                        icon={
                                            <PiPlusCircleDuotone aria-hidden="true" />
                                        }
                                        onClick={() =>
                                            setCracklingLines((prev) => [
                                                ...prev,
                                                { ckLotNo: '', kg: '' },
                                            ])
                                        }
                                    >
                                        Add CK Lot
                                    </Button>
                                </div>
                                {cracklingLines.map((line, idx) => (
                                    <div
                                        key={idx}
                                        className="grid grid-cols-1 items-center gap-2 rounded-lg border border-gray-100 p-2 dark:border-gray-800 sm:grid-cols-12 sm:border-0 sm:p-0"
                                    >
                                        <div className="sm:col-span-8">
                                            <Select
                                                size="sm"
                                                options={cracklingOptions}
                                                value={
                                                    cracklingOptions.find(
                                                        (o) =>
                                                            o.value ===
                                                            line.ckLotNo,
                                                    ) ?? null
                                                }
                                                onChange={(opt) =>
                                                    setCracklingLines((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      ckLotNo:
                                                                          opt?.value ??
                                                                          '',
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                            />
                                        </div>
                                        <div className="sm:col-span-3">
                                            <Input
                                                size="sm"
                                                type="number"
                                                step="0.001"
                                                placeholder="kg"
                                                value={line.kg}
                                                onChange={(e) =>
                                                    setCracklingLines((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      kg: e
                                                                          .target
                                                                          .value,
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                            />
                                        </div>
                                        <div className="flex justify-end sm:col-span-1">
                                            {cracklingLines.length > 1 && (
                                                <IconActionButton
                                                    icon={<PiXDuotone />}
                                                    label={`Remove crackling line ${idx + 1}`}
                                                    tone="danger"
                                                    onClick={() =>
                                                        setCracklingLines(
                                                            (prev) =>
                                                                prev.filter(
                                                                    (_, i) =>
                                                                        i !==
                                                                        idx,
                                                                ),
                                                        )
                                                    }
                                                />
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="flex items-center justify-between rounded bg-gray-50 px-3 py-1.5 font-mono text-xs tabular-nums dark:bg-gray-800/60">
                            <span className="text-gray-500">
                                Total Delivery Weight
                            </span>
                            <strong className="text-gray-900 dark:text-gray-100">
                                {formatKg(draftTotalKg)} kg
                            </strong>
                        </div>
                    </div>
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
