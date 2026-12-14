'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiCylinderDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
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
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    type AvailableFinishGood,
    type SelectOption,
    type TankPutAwayRow,
    type TankSummary,
} from './store-utils'

export interface AuditDialogRequest {
    title: string
    confirmLabel: string
    onConfirm: (reason: string) => Promise<void>
}

export interface TankPutAwayTabProps {
    canWrite: boolean
    refreshVersion: number
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

export function TankPutAwayTab({
    canWrite,
    refreshVersion,
    onDataChanged,
    onActionMessage,
    onPageError,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: TankPutAwayTabProps) {
    const [loading, setLoading] = useState(true)
    const [tanks, setTanks] = useState<TankSummary[]>([])
    const [tankPutAways, setTankPutAways] = useState<TankPutAwayRow[]>([])
    const [availableFinishGoods, setAvailableFinishGoods] = useState<
        AvailableFinishGood[]
    >([])

    // Create / Edit Drawer state
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingRow, setEditingRow] = useState<TankPutAwayRow | null>(null)
    const [lotNoInput, setLotNoInput] = useState('')
    const [tankCodeInput, setTankCodeInput] = useState('TANK-01')
    const [atInput, setAtInput] = useState('')
    const [kgInput, setKgInput] = useState('')
    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const loadData = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch('/api/store/tank-put-aways')
            const json = await res.json()
            if (!res.ok || !json.ok) {
                onPageError(
                    extractApiErrorMessage(
                        json,
                        'Failed to load FG tank put-aways',
                    ),
                )
                return
            }
            setTanks(Array.isArray(json.data?.tanks) ? json.data.tanks : [])
            setTankPutAways(
                Array.isArray(json.data?.tankPutAways)
                    ? json.data.tankPutAways
                    : [],
            )
            setAvailableFinishGoods(
                Array.isArray(json.data?.availableFinishGoods)
                    ? json.data.availableFinishGoods
                    : [],
            )
        } catch {
            onPageError('Network error while loading FG tank put-aways')
        } finally {
            setLoading(false)
        }
    }, [onPageError])

    useEffect(() => {
        void loadData()
    }, [loadData, refreshVersion])

    const activeTankOptions = useMemo<SelectOption[]>(
        () =>
            tanks
                .filter((t) => t.active)
                .map((t) => ({
                    value: t.code,
                    label: `${t.code} — ${t.name} (${formatKg(t.availableKg)} / ${formatKg(t.capacityKg)} kg free)`,
                })),
        [tanks],
    )

    const fgLotOptions = useMemo<SelectOption[]>(
        () =>
            availableFinishGoods.map((fg) => ({
                value: fg.lotNo,
                label: `${fg.lotNo} (${formatKg(fg.oilKg)} kg • Ended ${formatDateTimeDisplay(fg.endedAt)})`,
            })),
        [availableFinishGoods],
    )

    const openCreateDrawer = () => {
        setEditingRow(null)
        const firstFg = availableFinishGoods[0]
        setLotNoInput(firstFg?.lotNo ?? '')
        setTankCodeInput(activeTankOptions[0]?.value ?? 'TANK-01')
        setAtInput(toDateTimeLocalValue())
        setKgInput(firstFg ? String(firstFg.oilKg) : '')
        setFormError(null)
        setDrawerOpen(true)
    }

    const openEditDrawer = (row: TankPutAwayRow) => {
        setEditingRow(row)
        setLotNoInput(row.lotNo)
        setTankCodeInput(row.tankCode)
        setAtInput(toDateTimeLocalValue(row.at))
        setKgInput(String(row.kg))
        setFormError(null)
        setDrawerOpen(true)
    }

    const submitCreate = async () => {
        setSubmitting(true)
        setFormError(null)
        try {
            const res = await fetch('/api/store/tank-put-aways', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    lotNo: lotNoInput.trim(),
                    tankCode: tankCodeInput,
                    at: toIsoStringFromLocal(atInput),
                    kg: Number(kgInput),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setFormError(
                    extractApiErrorMessage(
                        json,
                        'Failed to record FG tank put-away',
                    ),
                )
                return
            }
            setDrawerOpen(false)
            onActionMessage(
                `Stored ${formatKg(kgInput)} kg of ${lotNoInput.trim()} into ${tankCodeInput}`,
            )
            onDataChanged()
        } catch {
            setFormError('Network error while recording FG tank put-away')
        } finally {
            setSubmitting(false)
        }
    }

    const handleDrawerSubmit = () => {
        if (!lotNoInput.trim()) {
            setFormError('FG lot number (FG-<batchNo>) is required')
            return
        }
        if (!tankCodeInput) {
            setFormError('Destination tank is required')
            return
        }
        const kgVal = Number(kgInput)
        if (!Number.isFinite(kgVal) || kgVal <= 0) {
            setFormError('Put-away weight (kg) must be greater than 0')
            return
        }

        if (!editingRow) {
            void submitCreate()
            return
        }

        onOpenAuditDialog({
            title: `Update ${editingRow.lotNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch('/api/store/tank-put-aways', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            lotNo: editingRow.lotNo,
                            tankCode: tankCodeInput,
                            at: toIsoStringFromLocal(atInput),
                            kg: kgVal,
                            reason,
                        }),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update tank put-away',
                            ),
                        )
                        onCloseAuditDialog()
                        return
                    }
                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(`Updated ${editingRow.lotNo}`)
                    onDataChanged()
                } catch {
                    setFormError('Network error while updating tank put-away')
                    onCloseAuditDialog()
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const requestDelete = useCallback(
        (row: TankPutAwayRow) => {
            onOpenAuditDialog({
                title: `Delete FG Tank Put-Away ${row.lotNo}`,
                confirmLabel: 'Delete Put-Away',
                onConfirm: async (reason: string) => {
                    onSetAuditSubmitting(true)
                    try {
                        const res = await fetch(
                            `/api/store/tank-put-aways?lotNo=${encodeURIComponent(row.lotNo)}`,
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
                                    'Failed to delete tank put-away',
                                ),
                            )
                            onCloseAuditDialog()
                            return
                        }
                        onCloseAuditDialog()
                        onActionMessage(`Deleted ${row.lotNo}`)
                        onDataChanged()
                    } catch {
                        onPageError('Network error while deleting tank put-away')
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

    const columns = useMemo<ColumnDef<TankPutAwayRow, unknown>[]>(
        () => [
            {
                id: 'lotNo',
                accessorKey: 'lotNo',
                header: 'FG Lot',
                cell: ({ row }) => (
                    <span className="font-mono font-bold text-primary">
                        {row.original.lotNo}
                    </span>
                ),
            },
            {
                id: 'at',
                accessorFn: (row) => formatDateTimeDisplay(row.at),
                header: 'Put-Away Time',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-600 dark:text-gray-300">
                        {formatDateTimeDisplay(row.original.at)}
                    </span>
                ),
            },
            {
                id: 'tankCode',
                accessorKey: 'tankCode',
                header: 'Tank',
                cell: ({ row }) => (
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-gray-800 dark:text-gray-200">
                        <PiCylinderDuotone
                            aria-hidden="true"
                            className="text-primary"
                        />
                        {row.original.tankCode}
                    </span>
                ),
            },
            {
                id: 'kg',
                accessorFn: (row) => String(row.kg),
                header: 'Weight (kg)',
                cell: ({ row }) => (
                    <span className="font-mono font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                        {formatKg(row.original.kg)}
                    </span>
                ),
            },
            {
                id: 'clLotNo',
                accessorFn: (row) =>
                    row.consolidationSource?.clLotNo ?? 'UNCONSOLIDATED',
                header: 'Consolidation',
                cell: ({ row }) =>
                    row.original.consolidationSource ? (
                        <StatusPill
                            status="FIFO"
                            code={row.original.consolidationSource.clLotNo}
                        />
                    ) : (
                        <StatusPill status="PENDING" code="IN TANK" />
                    ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) =>
                    canWrite ? (
                        <div className="flex items-center gap-1.5">
                            <IconActionButton
                                icon={<PiPencilSimpleDuotone />}
                                label={`Edit ${row.original.lotNo}`}
                                onClick={() => openEditDrawer(row.original)}
                            />
                            <IconActionButton
                                icon={<PiTrashDuotone />}
                                label={`Delete ${row.original.lotNo}`}
                                tone="danger"
                                onClick={() => requestDelete(row.original)}
                            />
                        </div>
                    ) : (
                        <span className="text-xs text-gray-400">Read-only</span>
                    ),
            },
        ],
        [canWrite, requestDelete],
    )

    return (
        <div className="space-y-5">
            {/* Tank Capacity Monitor Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {tanks.map((tank) => {
                    const barColor =
                        tank.utilizationPct >= 95
                            ? 'bg-error'
                            : tank.utilizationPct >= 80
                              ? 'bg-warning'
                              : 'bg-primary'
                    return (
                        <div
                            key={tank.code}
                            className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                    <span
                                        aria-hidden="true"
                                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-lg text-primary"
                                    >
                                        <PiCylinderDuotone />
                                    </span>
                                    <div>
                                        <div className="font-mono text-sm font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                            {tank.code}
                                        </div>
                                        <div className="text-xs text-gray-500">
                                            {tank.name}
                                        </div>
                                    </div>
                                </div>
                                <StatusPill
                                    status={tank.active ? 'ACTIVE' : 'INACTIVE'}
                                    code={tank.active ? 'ACTIVE' : 'INACTIVE'}
                                />
                            </div>

                            <div className="mt-3 flex items-baseline justify-between font-mono text-xs tabular-nums">
                                <span className="text-base font-bold text-gray-900 dark:text-gray-100">
                                    {formatKg(tank.currentKg)}{' '}
                                    <span className="text-xs font-normal text-gray-500">
                                        / {formatKg(tank.capacityKg)} kg
                                    </span>
                                </span>
                                <span className="text-gray-500">
                                    {tank.utilizationPct}% • {tank.activeClCount}{' '}
                                    CL
                                </span>
                            </div>

                            <div
                                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700"
                                role="progressbar"
                                aria-label={`${tank.code} tank utilization`}
                                aria-valuenow={tank.utilizationPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                            >
                                <div
                                    className={`h-full rounded-full transition-all ${barColor}`}
                                    style={{ width: `${tank.utilizationPct}%` }}
                                />
                            </div>
                        </div>
                    )
                })}
            </div>

            <ErpDataTable
                data={tankPutAways}
                columns={columns}
                searchPlaceholder="Search FG lot, tank, CL lot..."
                emptyLabel={
                    loading
                        ? 'Loading FG tank put-aways...'
                        : 'No FG tank put-aways found'
                }
                toolbarActions={
                    canWrite ? (
                        <Button
                            size="sm"
                            variant="solid"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={openCreateDrawer}
                        >
                            + FG Put-Away
                        </Button>
                    ) : undefined
                }
            />

            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingRow
                        ? `Edit ${editingRow.lotNo}`
                        : 'New FG Tank Put-Away'
                }
                icon={<PiCylinderDuotone />}
                onClose={() => setDrawerOpen(false)}
                onSubmit={handleDrawerSubmit}
                submitting={submitting}
                submitLabel={editingRow ? 'Update Put-Away' : 'Store in Tank'}
            >
                <Form className="space-y-4">
                    {formError && (
                        <Alert showIcon type="danger">
                            {formError}
                        </Alert>
                    )}

                    {editingRow ? (
                        <FormItem label="FG Lot">
                            <Input value={lotNoInput} disabled />
                        </FormItem>
                    ) : (
                        <>
                            {fgLotOptions.length > 0 && (
                                <FormItem label="Available Finish Goods">
                                    <Select
                                        options={fgLotOptions}
                                        value={
                                            fgLotOptions.find(
                                                (o) => o.value === lotNoInput,
                                            ) ?? null
                                        }
                                        onChange={(opt) => {
                                            const next = opt?.value ?? ''
                                            setLotNoInput(next)
                                            const fg =
                                                availableFinishGoods.find(
                                                    (item) =>
                                                        item.lotNo === next,
                                                )
                                            if (fg) {
                                                setKgInput(String(fg.oilKg))
                                            }
                                        }}
                                    />
                                </FormItem>
                            )}
                            <FormItem label="FG Lot No (FG-BT-...)">
                                <Input
                                    value={lotNoInput}
                                    placeholder="e.g. FG-BT-260701-01"
                                    onChange={(e) =>
                                        setLotNoInput(e.target.value)
                                    }
                                />
                            </FormItem>
                        </>
                    )}

                    <FormItem label="Destination Tank (TANK-01..04)">
                        <Select
                            options={activeTankOptions}
                            value={
                                activeTankOptions.find(
                                    (o) => o.value === tankCodeInput,
                                ) ?? null
                            }
                            onChange={(opt) =>
                                setTankCodeInput(opt?.value ?? '')
                            }
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Put-Away Time">
                            <Input
                                type="datetime-local"
                                value={atInput}
                                onChange={(e) => setAtInput(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Weight (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={kgInput}
                                onChange={(e) => setKgInput(e.target.value)}
                            />
                        </FormItem>
                    </div>
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
