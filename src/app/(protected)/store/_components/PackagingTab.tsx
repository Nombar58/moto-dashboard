'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiCylinderDuotone,
    PiPackageDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiPrinterDuotone,
    PiQueueDuotone,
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
} from '@/components/erp'
import {
    extractApiErrorMessage,
    formatDateTimeDisplay,
    formatKg,
    round3,
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    type ConsolidationRow,
    type PackagingRow,
    type PackagingTypeOption,
    type SelectOption,
} from './store-utils'
import type { AuditDialogRequest } from './TankPutAwayTab'
import { PackagingReceiptPrintModal } from './PackagingReceiptPrintModal'
import {
    extractDrumIbcContainerCount,
    summarizeDrumIbcTare,
} from '@/lib/packaging-summary'

const DEFAULT_TARE_PER_UNIT_KG: Record<'DRUM' | 'IBC', number> = {
    DRUM: 15,
    IBC: 60,
}

function isContainerPackagingType(
    code: 'DRUM' | 'IBC' | 'TANK_CAR',
): code is 'DRUM' | 'IBC' {
    return code === 'DRUM' || code === 'IBC'
}

export interface PackagingTabProps {
    canWrite: boolean
    refreshVersion: number
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onPrintReceipt?: (packages: PackagingRow[], packageNo: string | null) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

export function PackagingTab({
    canWrite,
    refreshVersion,
    onDataChanged,
    onActionMessage,
    onPageError,
    onPrintReceipt,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: PackagingTabProps) {
    const [loading, setLoading] = useState(true)
    const [packaging, setPackaging] = useState<PackagingRow[]>([])
    const [consolidations, setConsolidations] = useState<ConsolidationRow[]>([])
    const [packagingTypes, setPackagingTypes] = useState<PackagingTypeOption[]>(
        [],
    )

    // Create / Edit Drawer state
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingRow, setEditingRow] = useState<PackagingRow | null>(null)
    const [clLotNoInput, setClLotNoInput] = useState('')
    const [packagingTypeInput, setPackagingTypeInput] = useState<
        'DRUM' | 'IBC' | 'TANK_CAR'
    >('DRUM')
    const [containerNoInput, setContainerNoInput] = useState('')
    const [packagedAtInput, setPackagedAtInput] = useState('')
    const [grossKgInput, setGrossKgInput] = useState('')
    const [tareKgInput, setTareKgInput] = useState('0')
    const [containerCountInput, setContainerCountInput] = useState('1')
    const [tarePerUnitInput, setTarePerUnitInput] = useState('15')
    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [printReceiptState, setPrintReceiptState] = useState<{
        open: boolean
        packageNo: string | null
    }>({ open: false, packageNo: null })

    const openPrintReceipt = useCallback(
        (packageNo: string | null) => {
            if (onPrintReceipt) {
                onPrintReceipt(packaging, packageNo)
                return
            }
            setPrintReceiptState({ open: true, packageNo })
        },
        [onPrintReceipt, packaging],
    )

    const loadData = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch('/api/store/packaging')
            const json = await res.json()
            if (!res.ok || !json.ok) {
                onPageError(
                    extractApiErrorMessage(json, 'Failed to load packaging data'),
                )
                return
            }
            setPackaging(
                Array.isArray(json.data?.packaging) ? json.data.packaging : [],
            )
            setConsolidations(
                Array.isArray(json.data?.consolidations)
                    ? json.data.consolidations
                    : [],
            )
            setPackagingTypes(
                Array.isArray(json.data?.packagingTypes)
                    ? json.data.packagingTypes
                    : [],
            )
        } catch {
            onPageError('Network error while loading packaging data')
        } finally {
            setLoading(false)
        }
    }, [onPageError])

    useEffect(() => {
        void loadData()
    }, [loadData, refreshVersion])

    const activeConsolidations = useMemo(
        () => consolidations.filter((c) => Number(c.remainingKg) > 0),
        [consolidations],
    )

    const clLotOptions = useMemo<SelectOption[]>(
        () => [
            { value: '', label: 'Auto-FIFO (Oldest Remaining CL Lot)' },
            ...activeConsolidations.map((c) => ({
                value: c.clLotNo,
                label: `${c.clLotNo} (${c.destTankCode} • ${formatKg(c.remainingKg)} kg${c.isHeadOfFifo ? ' • FIFO HEAD' : ''})`,
            })),
        ],
        [activeConsolidations],
    )

    const packagingTypeOptions = useMemo<SelectOption[]>(() => {
        const active = packagingTypes.filter((pt) => pt.active)
        if (active.length > 0) {
            return active.map((pt) => ({
                value: pt.code,
                label: `${pt.code} — ${pt.name}`,
            }))
        }
        return [
            { value: 'DRUM', label: 'DRUM — Steel Drum 200L' },
            { value: 'IBC', label: 'IBC — IBC Tank 1000L' },
            { value: 'TANK_CAR', label: 'TANK_CAR — Bulk Tanker' },
        ]
    }, [packagingTypes])

    const draftNetKg = useMemo(() => {
        const gross = Number(grossKgInput) || 0
        const tare = Number(tareKgInput) || 0
        return round3(gross - tare)
    }, [grossKgInput, tareKgInput])

    const syncTotalTareKg = (countStr: string, perUnitStr: string) => {
        const count = Number.parseInt(countStr, 10)
        const perUnit = Number(perUnitStr)
        if (
            Number.isInteger(count) &&
            count > 0 &&
            Number.isFinite(perUnit) &&
            perUnit >= 0
        ) {
            setTareKgInput(String(round3(count * perUnit)))
        }
    }

    const handlePackagingTypeChange = (
        nextType: 'DRUM' | 'IBC' | 'TANK_CAR',
    ) => {
        setPackagingTypeInput(nextType)
        if (isContainerPackagingType(nextType)) {
            const defaultPerUnit = String(DEFAULT_TARE_PER_UNIT_KG[nextType])
            const safeCount =
                Number.parseInt(containerCountInput, 10) > 0
                    ? containerCountInput
                    : '1'
            setContainerCountInput(safeCount)
            setTarePerUnitInput(defaultPerUnit)
            syncTotalTareKg(safeCount, defaultPerUnit)
        } else {
            setContainerCountInput('1')
            setTarePerUnitInput('0')
            setTareKgInput('0')
        }
    }

    const resolveContainerNo = (): string | null => {
        const trimmed = containerNoInput.trim()
        if (trimmed) {
            return trimmed
        }
        if (isContainerPackagingType(packagingTypeInput)) {
            const count = Number.parseInt(containerCountInput, 10)
            if (Number.isInteger(count) && count > 0) {
                return `${count} ${packagingTypeInput}`
            }
        }
        return null
    }

    const openCreateDrawer = () => {
        setEditingRow(null)
        setClLotNoInput('')
        setPackagingTypeInput('DRUM')
        setContainerNoInput('')
        setContainerCountInput('1')
        setTarePerUnitInput(String(DEFAULT_TARE_PER_UNIT_KG.DRUM))
        setPackagedAtInput(toDateTimeLocalValue())
        setGrossKgInput('200')
        setTareKgInput(String(DEFAULT_TARE_PER_UNIT_KG.DRUM))
        setFormError(null)
        setDrawerOpen(true)
    }

    const openEditDrawer = (row: PackagingRow) => {
        setEditingRow(row)
        setClLotNoInput(row.clLotNo)
        setPackagingTypeInput(row.packagingTypeCode)
        setContainerNoInput(row.containerNo ?? '')
        const parsedCount = isContainerPackagingType(row.packagingTypeCode)
            ? extractDrumIbcContainerCount(row.containerNo)
            : 1
        setContainerCountInput(String(parsedCount))
        setTarePerUnitInput(
            String(
                parsedCount > 0
                    ? round3(Number(row.tareKg) / parsedCount)
                    : Number(row.tareKg),
            ),
        )
        setPackagedAtInput(toDateTimeLocalValue(row.packagedAt))
        setGrossKgInput(String(row.grossKg))
        setTareKgInput(String(row.tareKg))
        setFormError(null)
        setDrawerOpen(true)
    }

    const submitCreate = async () => {
        setSubmitting(true)
        setFormError(null)
        try {
            const res = await fetch('/api/store/packaging', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    packagedAt: toIsoStringFromLocal(packagedAtInput),
                    ...(clLotNoInput ? { clLotNo: clLotNoInput } : {}),
                    packagingTypeCode: packagingTypeInput,
                    containerNo: resolveContainerNo(),
                    grossKg: Number(grossKgInput),
                    tareKg: Number(tareKgInput || 0),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setFormError(
                    extractApiErrorMessage(json, 'Failed to create package'),
                )
                return
            }
            setDrawerOpen(false)
            onActionMessage(
                `Packaged ${json.data.packageNo} (${formatKg(json.data.netKg)} kg from ${json.data.clLotNo})`,
            )
            onDataChanged()
        } catch {
            setFormError('Network error while creating package')
        } finally {
            setSubmitting(false)
        }
    }

    const handleDrawerSubmit = () => {
        if (draftNetKg <= 0) {
            setFormError('Net weight (grossKg - tareKg) must be greater than 0')
            return
        }

        if (!editingRow) {
            void submitCreate()
            return
        }

        onOpenAuditDialog({
            title: `Update ${editingRow.packageNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch('/api/store/packaging', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            packageNo: editingRow.packageNo,
                            packagedAt: toIsoStringFromLocal(packagedAtInput),
                            packagingTypeCode: packagingTypeInput,
                            containerNo: resolveContainerNo(),
                            grossKg: Number(grossKgInput),
                            tareKg: Number(tareKgInput || 0),
                            reason,
                        }),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update package',
                            ),
                        )
                        onCloseAuditDialog()
                        return
                    }
                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(`Updated ${editingRow.packageNo}`)
                    onDataChanged()
                } catch {
                    setFormError('Network error while updating package')
                    onCloseAuditDialog()
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const requestDelete = useCallback(
        (row: PackagingRow) => {
            onOpenAuditDialog({
                title: `Delete Package ${row.packageNo}`,
                confirmLabel: 'Delete Package',
                onConfirm: async (reason: string) => {
                    onSetAuditSubmitting(true)
                    try {
                        const res = await fetch(
                            `/api/store/packaging?packageNo=${encodeURIComponent(row.packageNo)}`,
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
                                    'Failed to delete package',
                                ),
                            )
                            onCloseAuditDialog()
                            return
                        }
                        onCloseAuditDialog()
                        onActionMessage(
                            `Deleted ${row.packageNo} and restored ${formatKg(json.data.restoredKg)} kg to ${json.data.restoredClLotNo}`,
                        )
                        onDataChanged()
                    } catch {
                        onPageError('Network error while deleting package')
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

    const columns = useMemo<ColumnDef<PackagingRow, unknown>[]>(
        () => [
            {
                id: 'packageNo',
                accessorKey: 'packageNo',
                header: 'Package No',
                cell: ({ row }) => (
                    <span className="font-mono font-bold text-primary">
                        {row.original.packageNo}
                    </span>
                ),
            },
            {
                id: 'packagedAt',
                accessorFn: (row) => formatDateTimeDisplay(row.packagedAt),
                header: 'Packaged At',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-600 dark:text-gray-300">
                        {formatDateTimeDisplay(row.original.packagedAt)}
                    </span>
                ),
            },
            {
                id: 'clLotNo',
                accessorKey: 'clLotNo',
                header: 'CL Lot',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold text-gray-800 dark:text-gray-200">
                        {row.original.clLotNo}
                    </span>
                ),
            },
            {
                id: 'tankCode',
                accessorKey: 'tankCode',
                header: 'Tank',
                cell: ({ row }) => (
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-gray-700 dark:text-gray-300">
                        <PiCylinderDuotone
                            aria-hidden="true"
                            className="text-primary"
                        />
                        {row.original.tankCode}
                    </span>
                ),
            },
            {
                id: 'packagingTypeCode',
                accessorKey: 'packagingTypeCode',
                header: 'Type',
                cell: ({ row }) => (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200">
                        <PiPackageDuotone
                            aria-hidden="true"
                            className="text-primary"
                        />
                        {row.original.packagingTypeCode}
                    </span>
                ),
            },
            {
                id: 'containerNo',
                accessorFn: (row) => row.containerNo ?? '',
                header: 'Container',
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-gray-600 dark:text-gray-300">
                        {row.original.containerNo || '—'}
                    </span>
                ),
            },
            {
                id: 'weights',
                accessorFn: (row) =>
                    `${row.netKg} ${row.grossKg} ${row.tareKg}`,
                header: 'Net / Gross / Tare',
                cell: ({ row }) => (
                    <div className="font-mono text-xs tabular-nums">
                        <div className="font-bold text-gray-900 dark:text-gray-100">
                            {formatKg(row.original.netKg)} kg
                        </div>
                        <div className="text-[11px] text-gray-500">
                            G {formatKg(row.original.grossKg)} · T{' '}
                            {formatKg(row.original.tareKg)}
                        </div>
                    </div>
                ),
            },
            {
                id: 'deliveryStatus',
                accessorFn: (row) =>
                    row.deliveryItem?.deliveryNo ?? 'IN_STOCK',
                header: 'Delivery',
                cell: ({ row }) =>
                    row.original.deliveryItem ? (
                        <StatusPill
                            status="PASS"
                            code={row.original.deliveryItem.deliveryNo}
                        />
                    ) : (
                        <StatusPill status="ACTIVE" code="IN STOCK" />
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
                            label={`Print Store Receipt ${row.original.packageNo}`}
                            tone="primary"
                            onClick={() =>
                                openPrintReceipt(row.original.packageNo)
                            }
                        />
                        {canWrite && (
                            <>
                                <IconActionButton
                                    icon={<PiPencilSimpleDuotone />}
                                    label={`Edit ${row.original.packageNo}`}
                                    onClick={() => openEditDrawer(row.original)}
                                />
                                <IconActionButton
                                    icon={<PiTrashDuotone />}
                                    label={`Delete ${row.original.packageNo}`}
                                    tone="danger"
                                    onClick={() => requestDelete(row.original)}
                                />
                            </>
                        )}
                    </div>
                ),
            },
        ],
        [canWrite, openPrintReceipt, requestDelete],
    )

    return (
        <>
        <div
            className={
                printReceiptState.open ? 'no-print space-y-5' : 'space-y-5'
            }
        >
            {/* Strict Oil FIFO Queue Strip */}
            <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <PiQueueDuotone
                            aria-hidden="true"
                            className="text-lg text-primary"
                        />
                        <h2 className="text-sm font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200">
                            Strict Oil FIFO Queue (Consolidations)
                        </h2>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-gray-500">
                        {activeConsolidations.length} active CL lot
                        {activeConsolidations.length === 1 ? '' : 's'}
                    </span>
                </div>

                {activeConsolidations.length === 0 ? (
                    <div className="text-xs text-gray-500">
                        No consolidated oil lots with remaining balance.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                        {activeConsolidations.slice(0, 6).map((cl) => {
                            const tareSummary = summarizeDrumIbcTare(
                                cl.packaging,
                            )
                            return (
                                <div
                                    key={cl.clLotNo}
                                    className={`rounded-lg border p-3 ${
                                        cl.isHeadOfFifo
                                            ? 'border-primary/40 bg-primary-subtle/40'
                                            : 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/60'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                            {cl.clLotNo}
                                        </span>
                                        {cl.isHeadOfFifo ? (
                                            <StatusPill
                                                status="FIFO"
                                                code="FIFO HEAD"
                                            />
                                        ) : (
                                            <StatusPill
                                                status="PENDING"
                                                code="QUEUED"
                                            />
                                        )}
                                    </div>
                                    <div className="mt-1.5 flex items-baseline justify-between font-mono text-xs tabular-nums">
                                        <span className="font-bold text-primary">
                                            {formatKg(cl.remainingKg)} kg
                                        </span>
                                        <span className="text-gray-500">
                                            / {formatKg(cl.outputKg)} kg ·{' '}
                                            {cl.destTankCode}
                                        </span>
                                    </div>
                                    <div className="mt-1 font-mono text-[11px] tabular-nums text-gray-500">
                                        Consolidated:{' '}
                                        {formatDateTimeDisplay(
                                            cl.consolidatedAt,
                                        )}
                                    </div>
                                    {tareSummary.packageCount > 0 && (
                                        <div className="mt-1 font-mono text-[11px] font-semibold tabular-nums text-gray-700 dark:text-gray-300">
                                            น้ำหนักถังรวม:{' '}
                                            {formatKg(tareSummary.totalTareKg)}{' '}
                                            kg ({tareSummary.totalContainers}{' '}
                                            ถัง)
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>

            <ErpDataTable
                data={packaging}
                columns={columns}
                searchPlaceholder="Search PK no, CL lot, tank, type, container..."
                emptyLabel={
                    loading ? 'Loading packages...' : 'No packages found'
                }
                toolbarActions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            variant="default"
                            icon={<PiPrinterDuotone aria-hidden="true" />}
                            disabled={packaging.length === 0}
                            onClick={() =>
                                openPrintReceipt(packaging[0]?.packageNo ?? null)
                            }
                        >
                            พิมพ์ใบรับเข้า Store
                        </Button>
                        {canWrite && (
                            <Button
                                size="sm"
                                variant="solid"
                                icon={
                                    <PiPlusCircleDuotone aria-hidden="true" />
                                }
                                onClick={openCreateDrawer}
                            >
                                + Package
                            </Button>
                        )}
                    </div>
                }
            />

            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingRow
                        ? `Edit ${editingRow.packageNo}`
                        : 'New Strict-FIFO Oil Package'
                }
                icon={<PiPackageDuotone />}
                onClose={() => setDrawerOpen(false)}
                onSubmit={handleDrawerSubmit}
                submitting={submitting}
                submitLabel={editingRow ? 'Update Package' : 'Create Package'}
            >
                <Form className="space-y-4">
                    {formError && (
                        <Alert showIcon type="danger">
                            {formError}
                        </Alert>
                    )}

                    {editingRow ? (
                        <FormItem label="Consolidation Lot (CL)">
                            <Input value={clLotNoInput} disabled />
                        </FormItem>
                    ) : (
                        <FormItem label="Consolidation Lot (Strict FIFO)">
                            <Select
                                options={clLotOptions}
                                value={
                                    clLotOptions.find(
                                        (o) => o.value === clLotNoInput,
                                    ) ?? clLotOptions[0]
                                }
                                onChange={(opt) =>
                                    setClLotNoInput(opt?.value ?? '')
                                }
                            />
                        </FormItem>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Packaging Type">
                            <Select
                                options={packagingTypeOptions}
                                value={
                                    packagingTypeOptions.find(
                                        (o) => o.value === packagingTypeInput,
                                    ) ?? null
                                }
                                onChange={(opt) =>
                                    handlePackagingTypeChange(
                                        (opt?.value as
                                            | 'DRUM'
                                            | 'IBC'
                                            | 'TANK_CAR') ?? 'DRUM',
                                    )
                                }
                            />
                        </FormItem>
                        <FormItem label="Container / Seal No">
                            <Input
                                value={containerNoInput}
                                placeholder="e.g. IBC-01 / Seal #44"
                                onChange={(e) =>
                                    setContainerNoInput(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>

                    {isContainerPackagingType(packagingTypeInput) && (
                        <div className="space-y-2 rounded-lg border border-primary/20 bg-primary-subtle/15 p-3">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <FormItem label="จำนวนถัง (Drum / IBC)">
                                    <Input
                                        type="number"
                                        min={1}
                                        step={1}
                                        value={containerCountInput}
                                        onChange={(e) => {
                                            const val = e.target.value
                                            setContainerCountInput(val)
                                            syncTotalTareKg(
                                                val,
                                                tarePerUnitInput,
                                            )
                                        }}
                                    />
                                </FormItem>
                                <FormItem label="น้ำหนักถังเปล่า/ใบ (kg)">
                                    <Input
                                        type="number"
                                        min={0}
                                        step="0.001"
                                        value={tarePerUnitInput}
                                        onChange={(e) => {
                                            const val = e.target.value
                                            setTarePerUnitInput(val)
                                            syncTotalTareKg(
                                                containerCountInput,
                                                val,
                                            )
                                        }}
                                    />
                                </FormItem>
                            </div>
                            <div className="flex items-center justify-between font-mono text-xs tabular-nums text-gray-700 dark:text-gray-300">
                                <span>น้ำหนักถังรวม ({packagingTypeInput})</span>
                                <span className="font-bold text-primary">
                                    {formatKg(tareKgInput)} kg
                                </span>
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormItem label="Packaged At">
                            <Input
                                type="datetime-local"
                                value={packagedAtInput}
                                onChange={(e) =>
                                    setPackagedAtInput(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Gross (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={grossKgInput}
                                onChange={(e) =>
                                    setGrossKgInput(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Tare (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={tareKgInput}
                                onChange={(e) => setTareKgInput(e.target.value)}
                            />
                        </FormItem>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-xs tabular-nums dark:border-gray-700 dark:bg-gray-800/50">
                        <span>
                            Calculated Net:{' '}
                            <strong>{formatKg(draftNetKg)} kg</strong>
                        </span>
                        <StatusPill
                            status={draftNetKg > 0 ? 'PASS' : 'FAIL'}
                            code={draftNetKg > 0 ? 'VALID NET' : 'INVALID NET'}
                        />
                    </div>
                </Form>
            </CrudSlideDrawer>
        </div>

        {!onPrintReceipt && printReceiptState.open && packaging.length > 0 && (
            <PackagingReceiptPrintModal
                packages={packaging}
                initialPackageNo={printReceiptState.packageNo}
                onClose={() =>
                    setPrintReceiptState({ open: false, packageNo: null })
                }
            />
        )}
        </>
    )
}
