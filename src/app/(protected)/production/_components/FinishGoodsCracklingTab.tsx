'use client'

import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiCubeDuotone,
    PiPackageDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiTrashDuotone,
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
    formatDateTimeDisplay,
    formatKg,
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    type AuditDialogRequest,
    type BatchRow,
    type CracklingLotRow,
    type FinishGoodRow,
    type ProductOption,
    type SelectOption,
} from './production-utils'

export interface FinishGoodsCracklingTabProps {
    canWrite: boolean
    batches: BatchRow[]
    finishGoods: FinishGoodRow[]
    cracklingLots: CracklingLotRow[]
    products: ProductOption[]
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

interface DraftCracklingSource {
    batchNo: string
    kg: string
}

export function FinishGoodsCracklingTab({
    canWrite,
    batches,
    finishGoods,
    cracklingLots,
    products,
    onDataChanged,
    onActionMessage,
    onPageError,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: FinishGoodsCracklingTabProps) {
    // FinishGood Drawer state
    const [fgDrawerOpen, setFgDrawerOpen] = useState(false)
    const [editingFg, setEditingFg] = useState<FinishGoodRow | null>(null)
    const [fgBatchNo, setFgBatchNo] = useState('')
    const [fgStartedAt, setFgStartedAt] = useState('')
    const [fgEndedAt, setFgEndedAt] = useState('')
    const [fgOilKg, setFgOilKg] = useState('')
    const [fgCracklingKg, setFgCracklingKg] = useState('')
    const [fgError, setFgError] = useState<string | null>(null)
    const [fgSubmitting, setFgSubmitting] = useState(false)

    // CracklingLot Drawer state
    const [ckDrawerOpen, setCkDrawerOpen] = useState(false)
    const [editingCk, setEditingCk] = useState<CracklingLotRow | null>(null)
    const [ckCollectedAt, setCkCollectedAt] = useState('')
    const [ckProductSku, setCkProductSku] = useState('')
    const [ckSources, setCkSources] = useState<DraftCracklingSource[]>([
        { batchNo: '', kg: '' },
    ])
    const [ckError, setCkError] = useState<string | null>(null)
    const [ckSubmitting, setCkSubmitting] = useState(false)

    const unrecordedBatchOptions = useMemo<SelectOption[]>(
        () =>
            batches
                .filter((b) => !b.finishGood)
                .map((b) => ({
                    value: b.batchNo,
                    label: `${b.batchNo} (Net RM ${formatKg(b.netRmKg)} kg)`,
                })),
        [batches],
    )

    const finishedBatchOptions = useMemo<SelectOption[]>(
        () =>
            batches
                .filter((b) => Boolean(b.finishGood || b.endedAt))
                .map((b) => ({
                    value: b.batchNo,
                    label: `${b.batchNo} (Crackling ${formatKg(b.finishGood?.cracklingKg ?? 0)} kg)`,
                })),
        [batches],
    )

    const productOptions = useMemo<SelectOption[]>(
        () =>
            products.map((p) => ({
                value: p.sku,
                label: `${p.sku} — ${p.name}`,
            })),
        [products],
    )

    // FinishGood Handlers
    const openCreateFgDrawer = () => {
        setEditingFg(null)
        const first = unrecordedBatchOptions[0]?.value ?? ''
        const nowLocal = toDateTimeLocalValue()
        setFgBatchNo(first)
        setFgStartedAt(nowLocal)
        setFgEndedAt(nowLocal)
        setFgOilKg('')
        setFgCracklingKg('')
        setFgError(null)
        setFgDrawerOpen(true)
    }

    const openEditFgDrawer = (row: FinishGoodRow) => {
        setEditingFg(row)
        setFgBatchNo(row.batchNo)
        setFgStartedAt(toDateTimeLocalValue(row.startedAt))
        setFgEndedAt(toDateTimeLocalValue(row.endedAt))
        setFgOilKg(String(row.oilKg))
        setFgCracklingKg(String(row.cracklingKg))
        setFgError(null)
        setFgDrawerOpen(true)
    }

    const submitCreateFg = async () => {
        if (!fgBatchNo) {
            setFgError('Batch is required')
            return
        }
        setFgSubmitting(true)
        setFgError(null)
        try {
            const res = await fetch('/api/production/finish-goods', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    batchNo: fgBatchNo,
                    startedAt: toIsoStringFromLocal(fgStartedAt),
                    endedAt: toIsoStringFromLocal(fgEndedAt),
                    oilKg: Number(fgOilKg),
                    cracklingKg: Number(fgCracklingKg),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setFgError(
                    extractApiErrorMessage(json, 'Failed to create finish good'),
                )
                return
            }
            setFgDrawerOpen(false)
            onActionMessage(`Recorded finish good FG-${fgBatchNo}`)
            onDataChanged()
        } catch {
            setFgError('Network error while saving finish good')
        } finally {
            setFgSubmitting(false)
        }
    }

    const submitEditFg = () => {
        if (!editingFg) return
        const payload = {
            batchNo: editingFg.batchNo,
            startedAt: toIsoStringFromLocal(fgStartedAt),
            endedAt: toIsoStringFromLocal(fgEndedAt),
            oilKg: Number(fgOilKg),
            cracklingKg: Number(fgCracklingKg),
        }
        onOpenAuditDialog({
            title: `Update Finish Good FG-${editingFg.batchNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch('/api/production/finish-goods', {
                        method: 'PATCH',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({ ...payload, reason }),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        onCloseAuditDialog()
                        onPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update finish good',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    setFgDrawerOpen(false)
                    onActionMessage(`Updated finish good FG-${editingFg.batchNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    onPageError('Network error while updating finish good')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const handleDeleteFg = (row: FinishGoodRow) => {
        onOpenAuditDialog({
            title: `Delete Finish Good FG-${row.batchNo}`,
            confirmLabel: 'Delete',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/production/finish-goods?batchNo=${encodeURIComponent(row.batchNo)}`,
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
                                'Failed to delete finish good',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    onActionMessage(`Deleted finish good FG-${row.batchNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    onPageError('Network error while deleting finish good')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    // CracklingLot Handlers
    const openCreateCkDrawer = () => {
        setEditingCk(null)
        setCkCollectedAt(toDateTimeLocalValue())
        setCkProductSku(
            products.find((p) => p.sku === 'CRACKLING')?.sku ??
                products[0]?.sku ??
                'CRACKLING',
        )
        const firstBatch = finishedBatchOptions[0]?.value ?? ''
        const foundBatch = batches.find((b) => b.batchNo === firstBatch)
        setCkSources([
            {
                batchNo: firstBatch,
                kg: foundBatch?.finishGood
                    ? String(foundBatch.finishGood.cracklingKg)
                    : '',
            },
        ])
        setCkError(null)
        setCkDrawerOpen(true)
    }

    const openEditCkDrawer = (row: CracklingLotRow) => {
        setEditingCk(row)
        setCkCollectedAt(toDateTimeLocalValue(row.collectedAt))
        setCkProductSku(row.productSku)
        setCkSources(
            row.sources.length > 0
                ? row.sources.map((s) => ({
                      batchNo: s.batchNo,
                      kg: String(s.kg),
                  }))
                : [{ batchNo: '', kg: '' }],
        )
        setCkError(null)
        setCkDrawerOpen(true)
    }

    const parseCkSources = () =>
        ckSources
            .filter((s) => s.batchNo.trim() !== '')
            .map((s) => ({
                batchNo: s.batchNo.trim(),
                kg: Number(s.kg),
            }))

    const submitCreateCk = async () => {
        const sources = parseCkSources()
        if (sources.length === 0 || sources.some((s) => !(s.kg > 0))) {
            setCkError('Each source batch requires kg > 0')
            return
        }
        setCkSubmitting(true)
        setCkError(null)
        try {
            const res = await fetch('/api/production/crackling-lots', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    collectedAt: toIsoStringFromLocal(ckCollectedAt),
                    productSku: ckProductSku,
                    sources,
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setCkError(
                    extractApiErrorMessage(
                        json,
                        'Failed to create crackling lot',
                    ),
                )
                return
            }
            setCkDrawerOpen(false)
            onActionMessage(`Created crackling lot ${json.data.ckLotNo}`)
            onDataChanged()
        } catch {
            setCkError('Network error while creating crackling lot')
        } finally {
            setCkSubmitting(false)
        }
    }

    const submitEditCk = () => {
        if (!editingCk) return
        const sources = parseCkSources()
        if (sources.length === 0 || sources.some((s) => !(s.kg > 0))) {
            setCkError('Each source batch requires kg > 0')
            return
        }
        const payload = {
            ckLotNo: editingCk.ckLotNo,
            collectedAt: toIsoStringFromLocal(ckCollectedAt),
            productSku: ckProductSku,
            sources,
        }
        onOpenAuditDialog({
            title: `Update Crackling Lot ${editingCk.ckLotNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch('/api/production/crackling-lots', {
                        method: 'PATCH',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({ ...payload, reason }),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        onCloseAuditDialog()
                        onPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update crackling lot',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    setCkDrawerOpen(false)
                    onActionMessage(`Updated crackling lot ${editingCk.ckLotNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    onPageError('Network error while updating crackling lot')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const handleDeleteCk = (row: CracklingLotRow) => {
        onOpenAuditDialog({
            title: `Delete Crackling Lot ${row.ckLotNo}`,
            confirmLabel: 'Delete',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/production/crackling-lots?ckLotNo=${encodeURIComponent(row.ckLotNo)}`,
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
                                'Failed to delete crackling lot',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    onActionMessage(`Deleted crackling lot ${row.ckLotNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    onPageError('Network error while deleting crackling lot')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const fgColumns = useMemo<ColumnDef<FinishGoodRow>[]>(
        () => [
            {
                header: 'FG Lot / Batch',
                accessorFn: (row) => `${row.lotNo} ${row.batchNo}`,
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="font-mono font-semibold text-gray-900 tabular-nums dark:text-gray-100">
                            {row.original.lotNo}
                        </span>
                        <span className="font-mono text-xs text-gray-500 tabular-nums">
                            {row.original.batch?.requisitionNo ?? '—'}
                        </span>
                    </div>
                ),
            },
            {
                header: 'Ended At',
                accessorKey: 'endedAt',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateTimeDisplay(row.original.endedAt)}
                    </span>
                ),
            },
            {
                header: 'Oil (kg)',
                accessorFn: (row) => Number(row.oilKg ?? 0),
                cell: ({ row }) => (
                    <span className="font-mono font-semibold tabular-nums">
                        {formatKg(row.original.oilKg)}
                    </span>
                ),
            },
            {
                header: 'Crackling (kg)',
                accessorFn: (row) => Number(row.cracklingKg ?? 0),
                cell: ({ row }) => (
                    <span className="font-mono tabular-nums">
                        {formatKg(row.original.cracklingKg)}
                    </span>
                ),
            },
            {
                header: 'Yield %',
                accessorFn: (row) =>
                    row.yieldPct !== null ? Number(row.yieldPct) : -1,
                cell: ({ row }) =>
                    row.original.yieldPct !== null ? (
                        <StatusPill
                            status={
                                row.original.yieldWarning ? 'BACKDATED' : 'PASS'
                            }
                            code={`${row.original.yieldPct.toFixed(1)}%`}
                        />
                    ) : (
                        <span className="text-gray-400">—</span>
                    ),
            },
            ...(canWrite
                ? [
                      {
                          id: 'actions',
                          header: 'Actions',
                          enableSorting: false,
                          cell: ({
                              row,
                          }: {
                              row: { original: FinishGoodRow }
                          }) => (
                              <div className="flex items-center gap-1.5">
                                  <IconActionButton
                                      icon={<PiPencilSimpleDuotone />}
                                      label={`Edit ${row.original.lotNo}`}
                                      onClick={() =>
                                          openEditFgDrawer(row.original)
                                      }
                                  />
                                  <IconActionButton
                                      icon={<PiTrashDuotone />}
                                      label={`Delete ${row.original.lotNo}`}
                                      tone="danger"
                                      onClick={() =>
                                          handleDeleteFg(row.original)
                                      }
                                  />
                              </div>
                          ),
                      } satisfies ColumnDef<FinishGoodRow>,
                  ]
                : []),
        ],
        [canWrite],
    )

    const ckColumns = useMemo<ColumnDef<CracklingLotRow>[]>(
        () => [
            {
                header: 'CK Lot No.',
                accessorKey: 'ckLotNo',
                cell: ({ row }) => (
                    <span className="font-mono font-semibold text-gray-900 tabular-nums dark:text-gray-100">
                        {row.original.ckLotNo}
                    </span>
                ),
            },
            {
                header: 'Collected At',
                accessorKey: 'collectedAt',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateTimeDisplay(row.original.collectedAt)}
                    </span>
                ),
            },
            {
                header: 'Product SKU',
                accessorFn: (row) =>
                    `${row.productSku} ${row.product?.name ?? ''}`,
                cell: ({ row }) => (
                    <div className="flex items-center gap-1.5 text-xs">
                        <PiCubeDuotone
                            aria-hidden="true"
                            className="text-primary"
                        />
                        <span className="font-mono font-semibold">
                            {row.original.productSku}
                        </span>
                    </div>
                ),
            },
            {
                header: 'Source Batches',
                accessorFn: (row) =>
                    row.sources.map((s) => s.batchNo).join(' '),
                cell: ({ row }) => (
                    <div className="flex flex-wrap gap-1">
                        {row.original.sources.map((s) => (
                            <span
                                key={s.id}
                                className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums dark:bg-gray-700"
                            >
                                {s.batchNo}: {formatKg(s.kg)} kg
                            </span>
                        ))}
                    </div>
                ),
            },
            {
                header: 'Remaining (kg)',
                accessorFn: (row) => Number(row.remainingKg ?? 0),
                cell: ({ row }) => (
                    <span className="font-mono font-semibold tabular-nums">
                        {formatKg(row.original.remainingKg)}
                    </span>
                ),
            },
            ...(canWrite
                ? [
                      {
                          id: 'actions',
                          header: 'Actions',
                          enableSorting: false,
                          cell: ({
                              row,
                          }: {
                              row: { original: CracklingLotRow }
                          }) => (
                              <div className="flex items-center gap-1.5">
                                  <IconActionButton
                                      icon={<PiPencilSimpleDuotone />}
                                      label={`Edit ${row.original.ckLotNo}`}
                                      onClick={() =>
                                          openEditCkDrawer(row.original)
                                      }
                                  />
                                  <IconActionButton
                                      icon={<PiTrashDuotone />}
                                      label={`Delete ${row.original.ckLotNo}`}
                                      tone="danger"
                                      onClick={() =>
                                          handleDeleteCk(row.original)
                                      }
                                  />
                              </div>
                          ),
                      } satisfies ColumnDef<CracklingLotRow>,
                  ]
                : []),
        ],
        [canWrite],
    )

    return (
        <div className="space-y-6">
            <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-100">
                    <PiPackageDuotone
                        aria-hidden="true"
                        className="text-lg text-primary"
                    />
                    <span>Finish Goods (FG-BT-*)</span>
                </div>
                <ErpDataTable
                    data={finishGoods}
                    columns={fgColumns}
                    searchPlaceholder="Search FG lotNo, batchNo..."
                    emptyLabel="No finish goods recorded"
                    toolbarActions={
                        canWrite ? (
                            <Button
                                size="sm"
                                variant="solid"
                                icon={
                                    <PiPlusCircleDuotone aria-hidden="true" />
                                }
                                onClick={openCreateFgDrawer}
                            >
                                + Finish Good
                            </Button>
                        ) : null
                    }
                />
            </div>

            <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-100">
                    <PiCubeDuotone
                        aria-hidden="true"
                        className="text-lg text-primary"
                    />
                    <span>Crackling Lots (CK-YYMMDD-NN)</span>
                </div>
                <ErpDataTable
                    data={cracklingLots}
                    columns={ckColumns}
                    searchPlaceholder="Search ckLotNo, productSku, source batchNo..."
                    emptyLabel="No crackling lots found"
                    toolbarActions={
                        canWrite ? (
                            <Button
                                size="sm"
                                variant="solid"
                                icon={
                                    <PiPlusCircleDuotone aria-hidden="true" />
                                }
                                onClick={openCreateCkDrawer}
                            >
                                + Crackling Lot
                            </Button>
                        ) : null
                    }
                />
            </div>

            <CrudSlideDrawer
                open={fgDrawerOpen}
                title={
                    editingFg
                        ? `Edit Finish Good FG-${editingFg.batchNo}`
                        : 'Record Finish Good'
                }
                icon={<PiPackageDuotone />}
                submitLabel={editingFg ? 'Save Finish Good' : 'Create'}
                submitting={fgSubmitting}
                onClose={() => setFgDrawerOpen(false)}
                onSubmit={
                    editingFg ? submitEditFg : () => void submitCreateFg()
                }
            >
                <Form className="space-y-3">
                    {fgError && (
                        <Alert showIcon type="danger">
                            {fgError}
                        </Alert>
                    )}

                    {!editingFg && (
                        <FormItem label="Batch" asterisk>
                            <Select<SelectOption>
                                options={unrecordedBatchOptions}
                                value={unrecordedBatchOptions.find(
                                    (o) => o.value === fgBatchNo,
                                )}
                                onChange={(opt) =>
                                    setFgBatchNo(opt?.value ?? '')
                                }
                            />
                        </FormItem>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Started At" asterisk>
                            <Input
                                type="datetime-local"
                                value={fgStartedAt}
                                onChange={(e) => setFgStartedAt(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Ended At" asterisk>
                            <Input
                                type="datetime-local"
                                value={fgEndedAt}
                                onChange={(e) => setFgEndedAt(e.target.value)}
                            />
                        </FormItem>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Oil Output (kg)" asterisk>
                            <Input
                                type="number"
                                step="0.001"
                                min="0"
                                className="font-mono tabular-nums"
                                value={fgOilKg}
                                onChange={(e) => setFgOilKg(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Crackling Output (kg)" asterisk>
                            <Input
                                type="number"
                                step="0.001"
                                min="0"
                                className="font-mono tabular-nums"
                                value={fgCracklingKg}
                                onChange={(e) =>
                                    setFgCracklingKg(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>
                </Form>
            </CrudSlideDrawer>

            <CrudSlideDrawer
                open={ckDrawerOpen}
                title={
                    editingCk
                        ? `Edit Crackling Lot ${editingCk.ckLotNo}`
                        : 'New Crackling Lot (CK-YYMMDD-NN)'
                }
                icon={<PiCubeDuotone />}
                submitLabel={editingCk ? 'Save Crackling Lot' : 'Create CK Lot'}
                submitting={ckSubmitting}
                onClose={() => setCkDrawerOpen(false)}
                onSubmit={
                    editingCk ? submitEditCk : () => void submitCreateCk()
                }
            >
                <Form className="space-y-3">
                    {ckError && (
                        <Alert showIcon type="danger">
                            {ckError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Collected At" asterisk>
                            <Input
                                type="datetime-local"
                                value={ckCollectedAt}
                                onChange={(e) =>
                                    setCkCollectedAt(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Product SKU" asterisk>
                            <Select<SelectOption>
                                options={productOptions}
                                value={productOptions.find(
                                    (o) => o.value === ckProductSku,
                                )}
                                onChange={(opt) =>
                                    setCkProductSku(opt?.value ?? '')
                                }
                            />
                        </FormItem>
                    </div>

                    <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200">
                                Source Batches
                            </span>
                            <Button
                                type="button"
                                size="xs"
                                icon={<PiPlusCircleDuotone aria-hidden="true" />}
                                onClick={() =>
                                    setCkSources((prev) => [
                                        ...prev,
                                        { batchNo: '', kg: '' },
                                    ])
                                }
                            >
                                Add Source
                            </Button>
                        </div>

                        {ckSources.map((src, idx) => (
                            <div
                                key={idx}
                                className="flex items-center gap-2"
                            >
                                <div className="flex-1">
                                    <Select<SelectOption>
                                        options={finishedBatchOptions}
                                        value={finishedBatchOptions.find(
                                            (o) => o.value === src.batchNo,
                                        )}
                                        placeholder="Select batch..."
                                        onChange={(opt) => {
                                            const bNo = opt?.value ?? ''
                                            const b = batches.find(
                                                (x) => x.batchNo === bNo,
                                            )
                                            setCkSources((prev) =>
                                                prev.map((item, i) =>
                                                    i === idx
                                                        ? {
                                                              batchNo: bNo,
                                                              kg:
                                                                  item.kg ||
                                                                  (b?.finishGood
                                                                      ? String(
                                                                            b
                                                                                .finishGood
                                                                                .cracklingKg,
                                                                        )
                                                                      : ''),
                                                          }
                                                        : item,
                                                ),
                                            )
                                        }}
                                    />
                                </div>
                                <div className="w-28">
                                    <Input
                                        type="number"
                                        step="0.001"
                                        min="0.001"
                                        className="font-mono tabular-nums"
                                        placeholder="kg"
                                        value={src.kg}
                                        onChange={(e) =>
                                            setCkSources((prev) =>
                                                prev.map((item, i) =>
                                                    i === idx
                                                        ? {
                                                              ...item,
                                                              kg: e.target
                                                                  .value,
                                                          }
                                                        : item,
                                                ),
                                            )
                                        }
                                    />
                                </div>
                                {ckSources.length > 1 && (
                                    <IconActionButton
                                        icon={<PiXDuotone />}
                                        label="Remove source row"
                                        tone="danger"
                                        onClick={() =>
                                            setCkSources((prev) =>
                                                prev.filter(
                                                    (_, i) => i !== idx,
                                                ),
                                            )
                                        }
                                    />
                                )}
                            </div>
                        ))}
                    </div>
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
