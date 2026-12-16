'use client'

import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiClockCounterClockwiseDuotone,
    PiCylinderDuotone,
    PiFactoryDuotone,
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
    type AuditDialogRequest,
    type AvailableRequisitionOption,
    type BatchOilSourceValue,
    type BatchRow,
    type BatchTypeValue,
    type RawMaterialOption,
    type SelectOption,
    type TankOption,
} from './production-utils'

export interface BatchesTabProps {
    canWrite: boolean
    batches: BatchRow[]
    rawMaterials: RawMaterialOption[]
    tanks: TankOption[]
    availableRequisitions: AvailableRequisitionOption[]
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onStartBackdatedForBatch: (batchNo: string) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

const BATCH_TYPE_OPTIONS: SelectOption[] = [
    { value: 'NORMAL', label: 'NORMAL' },
    { value: 'BOMB', label: 'BOMB' },
]

const SOURCE_OPTIONS: SelectOption[] = [
    { value: 'UNKNOWN', label: 'UNKNOWN' },
    { value: 'LOT', label: 'LOT' },
    { value: 'UNFILTERED_BATCH', label: 'UNFILTERED_BATCH' },
    { value: 'PURCHASED_OIL', label: 'PURCHASED_OIL' },
    { value: 'HISTORICAL', label: 'HISTORICAL' },
]

export function BatchesTab({
    canWrite,
    batches,
    rawMaterials,
    tanks,
    availableRequisitions,
    onDataChanged,
    onActionMessage,
    onPageError,
    onStartBackdatedForBatch,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: BatchesTabProps) {
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingRow, setEditingRow] = useState<BatchRow | null>(null)

    const [batchDateInput, setBatchDateInput] = useState('')
    const [batchTypeInput, setBatchTypeInput] =
        useState<BatchTypeValue>('NORMAL')
    const [sourceInput, setSourceInput] =
        useState<BatchOilSourceValue>('UNKNOWN')
    const [refInput, setRefInput] = useState('')
    const [tankCodeInput, setTankCodeInput] = useState('')
    const [initialOilKgInput, setInitialOilKgInput] = useState('0')
    const [hotOilTempInput, setHotOilTempInput] = useState('')
    const [renderingTempInput, setRenderingTempInput] = useState('')
    const [noteInput, setNoteInput] = useState('')

    const [reqMode, setReqMode] = useState<'auto' | 'existing'>('auto')
    const [existingReqNo, setExistingReqNo] = useState('')
    const [autoRmSku, setAutoRmSku] = useState('')
    const [autoReqKg, setAutoReqKg] = useState('1000')
    const [autoNeededAt, setAutoNeededAt] = useState('')

    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const rmOptions = useMemo<SelectOption[]>(
        () =>
            rawMaterials.map((rm) => ({
                value: rm.sku,
                label: `${rm.sku} — ${rm.name}`,
            })),
        [rawMaterials],
    )

    const tankOptions = useMemo<SelectOption[]>(
        () => [
            { value: '', label: 'None' },
            ...tanks
                .filter((t) => t.active)
                .map((t) => ({
                    value: t.code,
                    label: `${t.code} — ${t.name} (${formatKg(t.capacityKg)} kg)`,
                })),
        ],
        [tanks],
    )

    const reqOptions = useMemo<SelectOption[]>(
        () =>
            availableRequisitions.map((r) => ({
                value: r.requisitionNo,
                label: `${r.requisitionNo} — ${r.rawMaterialSku} (${formatKg(r.kg)} kg)`,
            })),
        [availableRequisitions],
    )

    const openCreateDrawer = () => {
        setEditingRow(null)
        const nowLocal = toDateTimeLocalValue()
        setBatchDateInput(nowLocal)
        setBatchTypeInput('NORMAL')
        setSourceInput('UNKNOWN')
        setRefInput('')
        setTankCodeInput('')
        setInitialOilKgInput('0')
        setHotOilTempInput('')
        setRenderingTempInput('')
        setNoteInput('')
        setReqMode('auto')
        setExistingReqNo(availableRequisitions[0]?.requisitionNo ?? '')
        setAutoRmSku(rawMaterials[0]?.sku ?? '')
        setAutoReqKg('1000')
        setAutoNeededAt(nowLocal)
        setFormError(null)
        setDrawerOpen(true)
    }

    const openEditDrawer = (row: BatchRow) => {
        setEditingRow(row)
        setBatchDateInput(toDateTimeLocalValue(row.batchDate))
        setBatchTypeInput(row.batchType)
        setSourceInput(row.source)
        setRefInput(row.ref ?? '')
        setTankCodeInput(row.tankCode ?? '')
        setInitialOilKgInput(String(row.initialOilKg ?? 0))
        setHotOilTempInput(
            row.hotOilTempC !== null && row.hotOilTempC !== undefined
                ? String(row.hotOilTempC)
                : '',
        )
        setRenderingTempInput(
            row.renderingTempC !== null && row.renderingTempC !== undefined
                ? String(row.renderingTempC)
                : '',
        )
        setNoteInput(row.note ?? '')
        setFormError(null)
        setDrawerOpen(true)
    }

    const handleCreateSubmit = async () => {
        if (!batchDateInput) {
            setFormError('Batch date is required')
            return
        }
        if (reqMode === 'auto') {
            if (!autoRmSku) {
                setFormError('Raw material SKU is required for Auto-RQ')
                return
            }
            if (!(Number(autoReqKg) > 0)) {
                setFormError('Requisition kg must be greater than 0')
                return
            }
        } else if (!existingReqNo) {
            setFormError('Please select an existing requisition')
            return
        }

        setSubmitting(true)
        setFormError(null)
        try {
            const payload: Record<string, unknown> = {
                batchDate: toIsoStringFromLocal(batchDateInput),
                batchType: batchTypeInput,
                source: sourceInput,
                ref: refInput.trim() || null,
                tankCode: tankCodeInput || null,
                initialOilKg: Number(initialOilKgInput || 0),
                hotOilTempC:
                    hotOilTempInput.trim() !== ''
                        ? Number(hotOilTempInput)
                        : null,
                renderingTempC:
                    renderingTempInput.trim() !== ''
                        ? Number(renderingTempInput)
                        : null,
                note: noteInput.trim() || null,
            }

            if (reqMode === 'auto') {
                payload.autoRequisition = {
                    rawMaterialSku: autoRmSku,
                    kg: Number(autoReqKg),
                    neededAt: autoNeededAt
                        ? toIsoStringFromLocal(autoNeededAt)
                        : toIsoStringFromLocal(batchDateInput),
                }
            } else {
                payload.requisitionNo = existingReqNo
            }

            const res = await fetch('/api/production/batches', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(payload),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setFormError(
                    extractApiErrorMessage(json, 'Failed to create batch'),
                )
                return
            }
            setDrawerOpen(false)
            onActionMessage(
                `Created batch ${json.data.batchNo} (RQ ${json.data.requisitionNo})`,
            )
            onDataChanged()
        } catch {
            setFormError('Network error while creating batch')
        } finally {
            setSubmitting(false)
        }
    }

    const handleEditSubmit = () => {
        if (!editingRow) return
        if (!batchDateInput) {
            setFormError('Batch date is required')
            return
        }
        const batchNo = editingRow.batchNo
        const payload = {
            batchDate: toIsoStringFromLocal(batchDateInput),
            batchType: batchTypeInput,
            source: sourceInput,
            ref: refInput.trim() || null,
            tankCode: tankCodeInput || null,
            initialOilKg: Number(initialOilKgInput || 0),
            hotOilTempC:
                hotOilTempInput.trim() !== '' ? Number(hotOilTempInput) : null,
            renderingTempC:
                renderingTempInput.trim() !== ''
                    ? Number(renderingTempInput)
                    : null,
            note: noteInput.trim() || null,
        }

        onOpenAuditDialog({
            title: `Update Batch ${batchNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/production/batches/${encodeURIComponent(batchNo)}`,
                        {
                            method: 'PATCH',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify({ ...payload, reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        onCloseAuditDialog()
                        setFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update batch',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(`Updated batch ${batchNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    setFormError('Network error while updating batch')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const handleDelete = (row: BatchRow) => {
        onOpenAuditDialog({
            title: `Delete Batch ${row.batchNo}`,
            confirmLabel: 'Delete Batch',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/production/batches/${encodeURIComponent(row.batchNo)}`,
                        {
                            method: 'DELETE',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        onCloseAuditDialog()
                        onPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to delete batch',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    onActionMessage(`Deleted batch ${row.batchNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    onPageError('Network error while deleting batch')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const columns = useMemo<ColumnDef<BatchRow>[]>(
        () => [
            {
                header: 'Batch No.',
                accessorKey: 'batchNo',
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="font-mono font-semibold text-gray-900 tabular-nums dark:text-gray-100">
                            {row.original.batchNo}
                        </span>
                        <span className="text-xs text-gray-500 tabular-nums">
                            {formatDateTimeDisplay(row.original.batchDate)}
                        </span>
                    </div>
                ),
            },
            {
                header: 'Type / Status',
                accessorFn: (row) =>
                    `${row.batchType} ${row.isBackdated ? 'BACKDATED' : ''} ${row.finishGood ? 'RECORDED' : 'OPEN'}`,
                cell: ({ row }) => (
                    <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill
                            status={
                                row.original.batchType === 'BOMB'
                                    ? 'PENDING'
                                    : 'ACTIVE'
                            }
                            code={row.original.batchType}
                        />
                        {row.original.isBackdated && (
                            <StatusPill status="BACKDATED" />
                        )}
                    </div>
                ),
            },
            {
                header: 'Requisition / RM',
                accessorFn: (row) =>
                    `${row.requisitionNo} ${row.requisition?.rawMaterialSku ?? ''} ${row.requisition?.rawMaterial?.name ?? ''}`,
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                            {row.original.requisitionNo}
                        </span>
                        <span className="text-xs text-gray-600 dark:text-gray-300">
                            {row.original.requisition?.rawMaterialSku ?? '—'}
                            {row.original.requisition?.rawMaterial?.name
                                ? ` · ${row.original.requisition.rawMaterial.name}`
                                : ''}
                        </span>
                    </div>
                ),
            },
            {
                header: 'Tank / Source',
                accessorFn: (row) =>
                    `${row.tankCode ?? ''} ${row.source} ${row.ref ?? ''}`,
                cell: ({ row }) => (
                    <div className="flex flex-col gap-0.5 text-xs">
                        {row.original.tankCode ? (
                            <span className="inline-flex items-center gap-1 font-mono font-medium text-gray-800 tabular-nums dark:text-gray-200">
                                <PiCylinderDuotone
                                    aria-hidden="true"
                                    className="text-primary"
                                />
                                {row.original.tankCode}
                            </span>
                        ) : (
                            <span className="text-gray-400">—</span>
                        )}
                        <span className="text-gray-500">
                            {row.original.source}
                            {row.original.ref ? ` · ${row.original.ref}` : ''}
                        </span>
                    </div>
                ),
            },
            {
                header: 'Net RM (kg)',
                accessorFn: (row) => Number(row.netRmKg ?? 0),
                cell: ({ row }) => (
                    <span className="font-mono font-medium tabular-nums">
                        {formatKg(row.original.netRmKg)}
                    </span>
                ),
            },
            {
                header: 'Output / Yield',
                accessorFn: (row) =>
                    row.yieldPct !== null ? Number(row.yieldPct) : -1,
                cell: ({ row }) => {
                    const fg = row.original.finishGood
                    if (!fg) {
                        return (
                            <StatusPill status="PENDING" code="UNRECORDED" />
                        )
                    }
                    const y = row.original.yieldPct
                    return (
                        <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold tabular-nums">
                                {formatKg(fg.oilKg)} kg
                            </span>
                            {y !== null && (
                                <StatusPill
                                    status={
                                        row.original.yieldWarning
                                            ? 'BACKDATED'
                                            : 'PASS'
                                    }
                                    code={`${y.toFixed(1)}%`}
                                />
                            )}
                        </div>
                    )
                },
            },
            ...(canWrite
                ? [
                      {
                          id: 'actions',
                          header: 'Actions',
                          enableSorting: false,
                          cell: ({ row }: { row: { original: BatchRow } }) => (
                              <div className="flex items-center gap-1.5">
                                  <IconActionButton
                                      icon={
                                          <PiClockCounterClockwiseDuotone />
                                      }
                                      label={`Backdated paper entry for ${row.original.batchNo}`}
                                      tone="primary"
                                      onClick={() =>
                                          onStartBackdatedForBatch(
                                              row.original.batchNo,
                                          )
                                      }
                                  />
                                  <IconActionButton
                                      icon={<PiPencilSimpleDuotone />}
                                      label={`Edit batch ${row.original.batchNo}`}
                                      onClick={() =>
                                          openEditDrawer(row.original)
                                      }
                                  />
                                  <IconActionButton
                                      icon={<PiTrashDuotone />}
                                      label={`Delete batch ${row.original.batchNo}`}
                                      tone="danger"
                                      onClick={() => handleDelete(row.original)}
                                  />
                              </div>
                          ),
                      } satisfies ColumnDef<BatchRow>,
                  ]
                : []),
        ],
        [canWrite, onStartBackdatedForBatch],
    )

    return (
        <div className="space-y-4">
            <ErpDataTable
                data={batches}
                columns={columns}
                quickFilters={[
                    {
                        id: 'pending-fg',
                        label: 'รอผลผลิต (No FG)',
                        predicate: (b) => !b.finishGood,
                    },
                    {
                        id: 'has-fg',
                        label: 'บันทึก FG แล้ว',
                        predicate: (b) => Boolean(b.finishGood),
                    },
                    {
                        id: 'bomb',
                        label: 'BOMB',
                        predicate: (b) => b.batchType === 'BOMB',
                    },
                ]}
                searchPlaceholder="Search batchNo, RQ, RM SKU, tank, ref..."
                emptyLabel="No production batches found"
                toolbarActions={
                    canWrite ? (
                        <Button
                            size="sm"
                            variant="solid"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={openCreateDrawer}
                        >
                            + Batch
                        </Button>
                    ) : null
                }
            />

            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingRow
                        ? `Edit Batch ${editingRow.batchNo}`
                        : 'New Production Batch & Auto-RQ'
                }
                icon={<PiFactoryDuotone />}
                submitLabel={editingRow ? 'Save Batch' : 'Create Batch'}
                submitting={submitting}
                onClose={() => setDrawerOpen(false)}
                onSubmit={
                    editingRow ? handleEditSubmit : () => void handleCreateSubmit()
                }
            >
                <Form className="space-y-3">
                    {formError && (
                        <Alert showIcon type="danger">
                            {formError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Batch Date & Time" asterisk>
                            <Input
                                type="datetime-local"
                                value={batchDateInput}
                                onChange={(e) =>
                                    setBatchDateInput(e.target.value)
                                }
                            />
                        </FormItem>

                        <FormItem label="Batch Type" asterisk>
                            <Select<SelectOption>
                                options={BATCH_TYPE_OPTIONS}
                                value={BATCH_TYPE_OPTIONS.find(
                                    (o) => o.value === batchTypeInput,
                                )}
                                onChange={(opt) =>
                                    setBatchTypeInput(
                                        (opt?.value as BatchTypeValue) ??
                                            'NORMAL',
                                    )
                                }
                            />
                        </FormItem>
                    </div>

                    {!editingRow && (
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-3 dark:border-gray-700 dark:bg-gray-900/40">
                            <div className="flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200">
                                    <PiFactoryDuotone
                                        aria-hidden="true"
                                        className="text-base text-primary"
                                    />
                                    Material Requisition (RQ)
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <Button
                                        type="button"
                                        size="xs"
                                        variant={
                                            reqMode === 'auto'
                                                ? 'solid'
                                                : 'default'
                                        }
                                        onClick={() => setReqMode('auto')}
                                    >
                                        Auto-Create RQ
                                    </Button>
                                    <Button
                                        type="button"
                                        size="xs"
                                        variant={
                                            reqMode === 'existing'
                                                ? 'solid'
                                                : 'default'
                                        }
                                        onClick={() => setReqMode('existing')}
                                    >
                                        Link Existing
                                    </Button>
                                </div>
                            </div>

                            {reqMode === 'auto' ? (
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <FormItem label="Raw Material SKU" asterisk>
                                        <Select<SelectOption>
                                            options={rmOptions}
                                            value={rmOptions.find(
                                                (o) => o.value === autoRmSku,
                                            )}
                                            onChange={(opt) =>
                                                setAutoRmSku(opt?.value ?? '')
                                            }
                                        />
                                    </FormItem>
                                    <FormItem label="Planned RM (kg)" asterisk>
                                        <Input
                                            type="number"
                                            step="0.001"
                                            min="0.001"
                                            className="font-mono tabular-nums"
                                            value={autoReqKg}
                                            onChange={(e) =>
                                                setAutoReqKg(e.target.value)
                                            }
                                        />
                                    </FormItem>
                                    <FormItem
                                        label="Needed At"
                                        className="sm:col-span-2"
                                    >
                                        <Input
                                            type="datetime-local"
                                            value={autoNeededAt}
                                            onChange={(e) =>
                                                setAutoNeededAt(e.target.value)
                                            }
                                        />
                                    </FormItem>
                                </div>
                            ) : (
                                <FormItem label="Unused Requisition" asterisk>
                                    <Select<SelectOption>
                                        options={reqOptions}
                                        value={reqOptions.find(
                                            (o) => o.value === existingReqNo,
                                        )}
                                        placeholder="Select unlinked RQ..."
                                        onChange={(opt) =>
                                            setExistingReqNo(opt?.value ?? '')
                                        }
                                    />
                                </FormItem>
                            )}
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Initial Oil Source">
                            <Select<SelectOption>
                                options={SOURCE_OPTIONS}
                                value={SOURCE_OPTIONS.find(
                                    (o) => o.value === sourceInput,
                                )}
                                onChange={(opt) =>
                                    setSourceInput(
                                        (opt?.value as BatchOilSourceValue) ??
                                            'UNKNOWN',
                                    )
                                }
                            />
                        </FormItem>
                        <FormItem label="Source Tank">
                            <Select<SelectOption>
                                options={tankOptions}
                                value={tankOptions.find(
                                    (o) => o.value === tankCodeInput,
                                )}
                                onChange={(opt) =>
                                    setTankCodeInput(opt?.value ?? '')
                                }
                            />
                        </FormItem>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormItem label="Initial Oil (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                min="0"
                                className="font-mono tabular-nums"
                                value={initialOilKgInput}
                                onChange={(e) =>
                                    setInitialOilKgInput(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Hot Oil (°C)">
                            <Input
                                type="number"
                                step="0.1"
                                min="0"
                                className="font-mono tabular-nums"
                                value={hotOilTempInput}
                                onChange={(e) =>
                                    setHotOilTempInput(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Rendering (°C)">
                            <Input
                                type="number"
                                step="0.1"
                                min="0"
                                className="font-mono tabular-nums"
                                value={renderingTempInput}
                                onChange={(e) =>
                                    setRenderingTempInput(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Reference">
                        <Input
                            value={refInput}
                            placeholder="Optional reference..."
                            onChange={(e) => setRefInput(e.target.value)}
                        />
                    </FormItem>

                    <FormItem label="Note">
                        <Input
                            textArea
                            rows={2}
                            value={noteInput}
                            placeholder="Optional production note..."
                            onChange={(e) => setNoteInput(e.target.value)}
                        />
                    </FormItem>
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
