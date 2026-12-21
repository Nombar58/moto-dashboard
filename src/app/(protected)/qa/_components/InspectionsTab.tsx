'use client'

import { useCallback, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiArrowsClockwiseDuotone,
    PiClockDuotone,
    PiFlaskDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiTrashDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import Tag from '@/components/ui/Tag'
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
    formatPct,
    stageLabel,
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    type AuditDialogRequest,
    type ConsolidationAverageItem,
    type PendingConsolidationItem,
    type PendingCracklingItem,
    type PendingFinishGoodItem,
    type QaInspectionOptions,
    type QaInspectionRow,
    type QaStageValue,
    type SelectOption,
} from './qa-utils'

export interface InspectionsTabProps {
    canWrite: boolean
    inspections: QaInspectionRow[]
    options: QaInspectionOptions
    pendingFinishGoods: PendingFinishGoodItem[]
    pendingConsolidations: PendingConsolidationItem[]
    consolidationAverages?: ConsolidationAverageItem[]
    pendingCracklingLots: PendingCracklingItem[]
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

const STAGE_OPTIONS: SelectOption[] = [
    { value: 'POST_PRODUCTION', label: 'POST_PRODUCTION (FG-BT-*)' },
    { value: 'POST_CONSOLIDATION', label: 'POST_CONSOLIDATION (CL-*)' },
    { value: 'CRACKLING', label: 'CRACKLING (CK-*)' },
]

export function InspectionsTab({
    canWrite,
    inspections,
    options,
    pendingFinishGoods,
    pendingConsolidations,
    consolidationAverages = [],
    pendingCracklingLots,
    onDataChanged,
    onActionMessage,
    onPageError,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: InspectionsTabProps) {
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingRow, setEditingRow] = useState<QaInspectionRow | null>(null)
    const [retestTarget, setRetestTarget] = useState<QaInspectionRow | null>(
        null,
    )

    const [stageInput, setStageInput] =
        useState<QaStageValue>('POST_PRODUCTION')
    const [lotNoInput, setLotNoInput] = useState('')
    const [inspectedAtInput, setInspectedAtInput] = useState('')
    const [ffaPctInput, setFfaPctInput] = useState('')
    const [mcPctInput, setMcPctInput] = useState('')
    const [moisturePctInput, setMoisturePctInput] = useState('')
    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const activeOilSpec = useMemo(
        () =>
            options.specs.find(
                (s) => s.specCode === 'FG-OIL' && s.active,
            ) ?? null,
        [options.specs],
    )
    const activeCkSpec = useMemo(
        () =>
            options.specs.find(
                (s) => s.specCode === 'CK-MOIST' && s.active,
            ) ?? null,
        [options.specs],
    )

    const specPreview = useMemo(() => {
        if (stageInput === 'CRACKLING') {
            const maxMoist =
                activeCkSpec?.maxMoisturePct != null
                    ? Number(activeCkSpec.maxMoisturePct)
                    : 10
            const moist = Number(moisturePctInput)
            const hasMoist =
                moisturePctInput.trim() !== '' && Number.isFinite(moist)
            if (!hasMoist) {
                return {
                    status: 'WAITING' as const,
                    details: [`Spec Moisture <= ${maxMoist.toFixed(2)}%`],
                }
            }
            const pass = moist <= maxMoist
            return {
                status: pass ? ('PASS' as const) : ('FAIL' as const),
                details: [
                    `Moisture ${moist.toFixed(2)}% ${pass ? '<=' : '>'} ${maxMoist.toFixed(2)}%`,
                ],
            }
        }

        const maxFfa =
            activeOilSpec?.maxFfaPct != null
                ? Number(activeOilSpec.maxFfaPct)
                : 5
        const maxMc =
            activeOilSpec?.maxMcPct != null
                ? Number(activeOilSpec.maxMcPct)
                : 2
        const ffa = Number(ffaPctInput)
        const mc = Number(mcPctInput)
        const hasFfa = ffaPctInput.trim() !== '' && Number.isFinite(ffa)
        const hasMc = mcPctInput.trim() !== '' && Number.isFinite(mc)

        if (!hasFfa && !hasMc) {
            return {
                status: 'WAITING' as const,
                details: [
                    `Spec %FFA <= ${maxFfa.toFixed(2)}%`,
                    `Spec %MC <= ${maxMc.toFixed(2)}%`,
                ],
            }
        }

        const ffaOk = !hasFfa || ffa <= maxFfa
        const mcOk = !hasMc || mc <= maxMc
        const allPresent = hasFfa && hasMc
        const pass = ffaOk && mcOk

        return {
            status: !pass
                ? ('FAIL' as const)
                : allPresent
                  ? ('PASS' as const)
                  : ('WAITING' as const),
            details: [
                hasFfa
                    ? `%FFA ${ffa.toFixed(2)}% ${ffaOk ? '<=' : '>'} ${maxFfa.toFixed(2)}%`
                    : `%FFA <= ${maxFfa.toFixed(2)}%`,
                hasMc
                    ? `%MC ${mc.toFixed(2)}% ${mcOk ? '<=' : '>'} ${maxMc.toFixed(2)}%`
                    : `%MC <= ${maxMc.toFixed(2)}%`,
            ],
        }
    }, [
        activeCkSpec,
        activeOilSpec,
        ffaPctInput,
        mcPctInput,
        moisturePctInput,
        stageInput,
    ])

    const isDrawerDirty = useMemo(() => {
        if (!drawerOpen) {
            return false
        }
        if (editingRow) {
            const initFfa =
                editingRow.ffaPct != null
                    ? String(Number(editingRow.ffaPct))
                    : ''
            const initMc =
                editingRow.mcPct != null ? String(Number(editingRow.mcPct)) : ''
            const initMoist =
                editingRow.moisturePct != null
                    ? String(Number(editingRow.moisturePct))
                    : ''
            return (
                ffaPctInput !== initFfa ||
                mcPctInput !== initMc ||
                moisturePctInput !== initMoist
            )
        }
        return Boolean(
            ffaPctInput.trim() || mcPctInput.trim() || moisturePctInput.trim(),
        )
    }, [drawerOpen, editingRow, ffaPctInput, mcPctInput, moisturePctInput])

    const lotOptions = useMemo<SelectOption[]>(() => {
        if (stageInput === 'POST_PRODUCTION') {
            return options.finishGoods.map((fg) => ({
                value: fg.fgLotNo,
                label: `${fg.fgLotNo} · ${formatKg(fg.oilKg)} kg (${formatDateTimeDisplay(fg.endedAt)})`,
            }))
        }
        if (stageInput === 'POST_CONSOLIDATION') {
            return options.consolidations.map((cl) => ({
                value: cl.clLotNo,
                label: `${cl.clLotNo} · ${cl.destTankCode} · ${formatKg(cl.outputKg)} kg`,
            }))
        }
        return options.cracklingLots.map((ck) => ({
            value: ck.ckLotNo,
            label: `${ck.ckLotNo} · ${ck.productSku} · ${formatKg(ck.remainingKg)} kg`,
        }))
    }, [options, stageInput])

    const openCreateDrawer = useCallback(
        (prefill?: { stage: QaStageValue; lotNo: string }) => {
            setEditingRow(null)
            setRetestTarget(null)
            setStageInput(prefill?.stage ?? 'POST_PRODUCTION')
            setLotNoInput(prefill?.lotNo ?? '')
            setInspectedAtInput(toDateTimeLocalValue())
            setFfaPctInput('')
            setMcPctInput('')
            setMoisturePctInput('')
            setFormError(null)
            setDrawerOpen(true)
        },
        [],
    )

    const openRetestDrawer = useCallback((original: QaInspectionRow) => {
        setEditingRow(null)
        setRetestTarget(original)
        setStageInput(original.stage)
        setLotNoInput(original.lotNo)
        setInspectedAtInput(toDateTimeLocalValue())
        setFfaPctInput(
            original.ffaPct != null ? String(Number(original.ffaPct)) : '',
        )
        setMcPctInput(
            original.mcPct != null ? String(Number(original.mcPct)) : '',
        )
        setMoisturePctInput(
            original.moisturePct != null
                ? String(Number(original.moisturePct))
                : '',
        )
        setFormError(null)
        setDrawerOpen(true)
    }, [])

    const openEditDrawer = useCallback((row: QaInspectionRow) => {
        setEditingRow(row)
        setRetestTarget(null)
        setStageInput(row.stage)
        setLotNoInput(row.lotNo)
        setInspectedAtInput(toDateTimeLocalValue(row.inspectedAt))
        setFfaPctInput(row.ffaPct != null ? String(Number(row.ffaPct)) : '')
        setMcPctInput(row.mcPct != null ? String(Number(row.mcPct)) : '')
        setMoisturePctInput(
            row.moisturePct != null ? String(Number(row.moisturePct)) : '',
        )
        setFormError(null)
        setDrawerOpen(true)
    }, [])

    const handleSubmit = async () => {
        setFormError(null)
        if (!lotNoInput.trim()) {
            setFormError('Lot number is required')
            return
        }
        if (stageInput === 'CRACKLING') {
            const moist = Number(moisturePctInput)
            if (moisturePctInput.trim() === '' || !Number.isFinite(moist)) {
                setFormError('Moisture % is required for CRACKLING inspection')
                return
            }
        } else {
            const ffa = Number(ffaPctInput)
            const mc = Number(mcPctInput)
            if (ffaPctInput.trim() === '' || !Number.isFinite(ffa)) {
                setFormError('%FFA is required for oil inspection')
                return
            }
            if (mcPctInput.trim() === '' || !Number.isFinite(mc)) {
                setFormError('%MC is required for oil inspection')
                return
            }
        }

        const inspectedAtIso = toIsoStringFromLocal(inspectedAtInput)

        if (!editingRow) {
            setSubmitting(true)
            try {
                const payload =
                    stageInput === 'CRACKLING'
                        ? {
                              lotNo: lotNoInput.trim(),
                              stage: stageInput,
                              inspectedAt: inspectedAtIso,
                              moisturePct: Number(moisturePctInput),
                              ...(retestTarget
                                  ? { retestOfId: retestTarget.id }
                                  : {}),
                          }
                        : {
                              lotNo: lotNoInput.trim(),
                              stage: stageInput,
                              inspectedAt: inspectedAtIso,
                              ffaPct: Number(ffaPctInput),
                              mcPct: Number(mcPctInput),
                              ...(retestTarget
                                  ? { retestOfId: retestTarget.id }
                                  : {}),
                          }

                const res = await fetch('/api/qa/inspections', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(payload),
                })
                const json = await res.json()
                if (!res.ok || !json.ok) {
                    setFormError(
                        extractApiErrorMessage(
                            json,
                            'Failed to save QA inspection',
                        ),
                    )
                    return
                }

                setDrawerOpen(false)
                onActionMessage(
                    retestTarget
                        ? `Retest recorded for ${json.data.lotNo} (${json.data.result})`
                        : `Inspection recorded for ${json.data.lotNo} (${json.data.result})`,
                )
                onDataChanged()
            } catch {
                setFormError('Network error while saving QA inspection')
            } finally {
                setSubmitting(false)
            }
            return
        }

        const rowId = editingRow.id
        onOpenAuditDialog({
            title: `Update Inspection #${rowId}`,
            confirmLabel: 'Save Inspection',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const payload =
                        stageInput === 'CRACKLING'
                            ? {
                                  inspectedAt: inspectedAtIso,
                                  moisturePct: Number(moisturePctInput),
                                  reason,
                              }
                            : {
                                  inspectedAt: inspectedAtIso,
                                  ffaPct: Number(ffaPctInput),
                                  mcPct: Number(mcPctInput),
                                  reason,
                              }

                    const res = await fetch(`/api/qa/inspections/${rowId}`, {
                        method: 'PATCH',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify(payload),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setFormError(
                            extractApiErrorMessage(
                                json,
                                `Failed to update inspection #${rowId}`,
                            ),
                        )
                        onCloseAuditDialog()
                        return
                    }

                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(
                        `Updated inspection #${rowId} (${json.data.result})`,
                    )
                    onDataChanged()
                } catch {
                    setFormError('Network error while updating QA inspection')
                    onCloseAuditDialog()
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const handleDelete = useCallback(
        (row: QaInspectionRow) => {
            onOpenAuditDialog({
                title: `Delete Inspection #${row.id} (${row.lotNo})`,
                confirmLabel: 'Delete Inspection',
                onConfirm: async (reason) => {
                    onSetAuditSubmitting(true)
                    try {
                        const res = await fetch(
                            `/api/qa/inspections/${row.id}`,
                            {
                                method: 'DELETE',
                                headers: { 'content-type': 'application/json' },
                                body: JSON.stringify({ reason }),
                            },
                        )
                        const json = await res.json()
                        if (!res.ok || !json.ok) {
                            onPageError(
                                extractApiErrorMessage(
                                    json,
                                    `Failed to delete inspection #${row.id}`,
                                ),
                            )
                            onCloseAuditDialog()
                            return
                        }

                        onCloseAuditDialog()
                        onActionMessage(`Deleted inspection #${row.id}`)
                        onDataChanged()
                    } catch {
                        onPageError('Network error while deleting inspection')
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

    const columns = useMemo<ColumnDef<QaInspectionRow, unknown>[]>(
        () => [
            {
                id: 'id',
                header: 'ID',
                accessorKey: 'id',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-500">
                        #{row.original.id}
                    </span>
                ),
            },
            {
                id: 'lotNo',
                header: 'Lot No.',
                accessorKey: 'lotNo',
                cell: ({ row }) => (
                    <div className="space-y-0.5">
                        <span className="font-mono text-xs font-semibold text-gray-900 dark:text-gray-100">
                            {row.original.lotNo}
                        </span>
                        {row.original.retestOfId !== null && (
                            <div>
                                <Tag className="border-warning/30 bg-warning-subtle font-mono text-[10px] text-warning">
                                    Retest #{row.original.retestOfId}
                                </Tag>
                            </div>
                        )}
                    </div>
                ),
            },
            {
                id: 'stage',
                header: 'Stage',
                accessorKey: 'stage',
                cell: ({ row }) => (
                    <span className="text-xs font-medium text-gray-700 dark:text-gray-200">
                        {stageLabel(row.original.stage)}
                    </span>
                ),
            },
            {
                id: 'inspectedAt',
                header: 'Inspected (BKK)',
                accessorFn: (r) => new Date(r.inspectedAt).getTime(),
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-600 dark:text-gray-300">
                        {formatDateTimeDisplay(row.original.inspectedAt)}
                    </span>
                ),
            },
            {
                id: 'spec',
                header: 'Spec',
                accessorFn: (r) => `${r.specCode} v${r.specVersion}`,
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-gray-600 dark:text-gray-300">
                        {row.original.specCode} v{row.original.specVersion}
                    </span>
                ),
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
                id: 'result',
                header: 'Result',
                accessorKey: 'result',
                cell: ({ row }) => <StatusPill status={row.original.result} />,
            },
            {
                id: 'inspector',
                header: 'Inspector',
                accessorFn: (r) => r.inspector?.fullName ?? '',
                cell: ({ row }) => (
                    <span className="text-xs text-gray-600 dark:text-gray-300">
                        {row.original.inspector?.fullName ?? '—'}
                    </span>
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
                                icon={<PiArrowsClockwiseDuotone />}
                                label={`Retest ${row.original.lotNo} (#${row.original.id})`}
                                tone="warning"
                                onClick={() => openRetestDrawer(row.original)}
                            />
                            <IconActionButton
                                icon={<PiPencilSimpleDuotone />}
                                label={`Edit inspection #${row.original.id}`}
                                tone="primary"
                                onClick={() => openEditDrawer(row.original)}
                            />
                            <IconActionButton
                                icon={<PiTrashDuotone />}
                                label={`Delete inspection #${row.original.id}`}
                                tone="danger"
                                onClick={() => handleDelete(row.original)}
                            />
                        </div>
                    ) : (
                        <span className="text-xs text-gray-400">Read-only</span>
                    ),
            },
        ],
        [canWrite, handleDelete, openEditDrawer, openRetestDrawer],
    )

    const totalPending =
        pendingFinishGoods.length +
        pendingConsolidations.length +
        pendingCracklingLots.length

    return (
        <div className="space-y-4">
            {/* Pending QA Queue */}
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
                                Pending QA Queue
                            </h2>
                            <p className="text-xs text-gray-500">
                                Production &amp; crackling lots awaiting lab inspection (CL-* uses weighted average)
                            </p>
                        </div>
                    </div>
                    <StatusPill
                        status={totalPending > 0 ? 'PENDING' : 'PASS'}
                        code={`${totalPending} pending`}
                    />
                </div>

                {totalPending === 0 ? (
                    <div className="rounded-lg border border-dashed border-gray-200 py-4 text-center text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
                        All finished goods, consolidations, and crackling lots have QA inspections.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {pendingFinishGoods.map((fg) => (
                            <div
                                key={fg.fgLotNo}
                                className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40"
                            >
                                <div className="min-w-0">
                                    <div className="truncate font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                        {fg.fgLotNo}
                                    </div>
                                    <div className="font-mono text-[11px] tabular-nums text-gray-500">
                                        {formatKg(fg.oilKg)} kg ·{' '}
                                        {formatDateTimeDisplay(fg.endedAt)}
                                    </div>
                                </div>
                                {canWrite && (
                                    <Button
                                        size="xs"
                                        variant="solid"
                                        icon={
                                            <PiFlaskDuotone aria-hidden="true" />
                                        }
                                        onClick={() =>
                                            openCreateDrawer({
                                                stage: 'POST_PRODUCTION',
                                                lotNo: fg.fgLotNo,
                                            })
                                        }
                                    >
                                        Inspect
                                    </Button>
                                )}
                            </div>
                        ))}

                        {pendingCracklingLots.map((ck) => (
                            <div
                                key={ck.ckLotNo}
                                className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40"
                            >
                                <div className="min-w-0">
                                    <div className="truncate font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                        {ck.ckLotNo}
                                    </div>
                                    <div className="font-mono text-[11px] tabular-nums text-gray-500">
                                        {formatKg(ck.remainingKg)} kg ·{' '}
                                        {formatDateTimeDisplay(ck.collectedAt)}
                                    </div>
                                </div>
                                {canWrite && (
                                    <Button
                                        size="xs"
                                        variant="solid"
                                        icon={
                                            <PiFlaskDuotone aria-hidden="true" />
                                        }
                                        onClick={() =>
                                            openCreateDrawer({
                                                stage: 'CRACKLING',
                                                lotNo: ck.ckLotNo,
                                            })
                                        }
                                    >
                                        Inspect
                                    </Button>
                                )}
                            </div>
                        ))}

                        {pendingConsolidations.map((cl) => (
                            <div
                                key={cl.clLotNo}
                                className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40"
                            >
                                <div className="min-w-0">
                                    <div className="truncate font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                        {cl.clLotNo}
                                    </div>
                                    <div className="font-mono text-[11px] tabular-nums text-gray-500">
                                        {cl.destTankCode} ·{' '}
                                        {formatKg(cl.outputKg)} kg
                                    </div>
                                </div>
                                {canWrite && (
                                    <Button
                                        size="xs"
                                        variant="default"
                                        icon={
                                            <PiFlaskDuotone aria-hidden="true" />
                                        }
                                        onClick={() =>
                                            openCreateDrawer({
                                                stage: 'POST_CONSOLIDATION',
                                                lotNo: cl.clLotNo,
                                            })
                                        }
                                    >
                                        Inspect
                                    </Button>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* CL-* Weighted Average Quality */}
            {consolidationAverages.length > 0 && (
                <div
                    data-testid="cl-weighted-averages"
                    className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span
                                aria-hidden="true"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-lg text-primary"
                            >
                                <PiFlaskDuotone />
                            </span>
                            <div>
                                <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                    Consolidation Lots — Weighted Average (%FFA / %MC)
                                </h2>
                                <p className="text-xs text-gray-500">
                                    Latest POST_CONSOLIDATION lab test or weighted average from source FG-BT-* batches
                                </p>
                            </div>
                        </div>
                        <Tag className="border-primary/20 bg-primary-subtle font-mono text-xs text-primary">
                            {consolidationAverages.length} lots
                        </Tag>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {consolidationAverages.map((cl) => (
                            <div
                                key={cl.clLotNo}
                                className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40"
                            >
                                <div className="min-w-0 space-y-0.5">
                                    <div className="flex items-center gap-1.5">
                                        <span className="truncate font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                            {cl.clLotNo}
                                        </span>
                                        <StatusPill status={cl.result} />
                                        {cl.sourceMethod === 'LAB_TEST' && (
                                            <Tag className="border-primary/20 bg-primary-subtle font-mono text-[10px] font-semibold text-primary">
                                                Lab
                                            </Tag>
                                        )}
                                    </div>
                                    <div className="font-mono text-[11px] tabular-nums text-gray-600 dark:text-gray-300">
                                        FFA {formatPct(cl.ffaPct)} · MC{' '}
                                        {formatPct(cl.mcPct)}
                                    </div>
                                    <div className="font-mono text-[10px] tabular-nums text-gray-500">
                                        {cl.destTankCode} ·{' '}
                                        {formatKg(cl.outputKg)} kg ·{' '}
                                        {cl.sourceMethod === 'LAB_TEST'
                                            ? 'Lab tested'
                                            : `Avg (${cl.sourceCount} batches)`}
                                    </div>
                                </div>
                                {canWrite && (
                                    <IconActionButton
                                        icon={<PiFlaskDuotone />}
                                        label={`Override ${cl.clLotNo} with lab test`}
                                        tone="neutral"
                                        onClick={() =>
                                            openCreateDrawer({
                                                stage: 'POST_CONSOLIDATION',
                                                lotNo: cl.clLotNo,
                                            })
                                        }
                                    />
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Inspections Table */}
            <ErpDataTable
                data={inspections}
                columns={columns}
                quickFilters={[
                    {
                        id: 'pass',
                        label: 'PASS',
                        predicate: (r) => r.result === 'PASS',
                    },
                    {
                        id: 'fail',
                        label: 'FAIL',
                        predicate: (r) => r.result === 'FAIL',
                    },
                    {
                        id: 'oil',
                        label: 'Oil (FG/CL)',
                        predicate: (r) => r.stage !== 'CRACKLING',
                    },
                    {
                        id: 'crackling',
                        label: 'Crackling',
                        predicate: (r) => r.stage === 'CRACKLING',
                    },
                ]}
                searchPlaceholder="Search lot, stage, spec, result, inspector..."
                emptyLabel="No QA inspections recorded"
                toolbarActions={
                    canWrite ? (
                        <Button
                            size="sm"
                            variant="solid"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={() => openCreateDrawer()}
                        >
                            + Inspect
                        </Button>
                    ) : undefined
                }
            />

            {/* Create / Retest / Edit Drawer */}
            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingRow
                        ? `Edit Inspection #${editingRow.id}`
                        : retestTarget
                          ? `Retest ${retestTarget.lotNo} (#${retestTarget.id})`
                          : 'Record QA Inspection'
                }
                icon={<PiFlaskDuotone />}
                submitLabel={
                    editingRow
                        ? 'Save Changes'
                        : retestTarget
                          ? 'Record Retest'
                          : 'Record Inspection'
                }
                submitting={submitting}
                isDirty={isDrawerDirty}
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

                    {retestTarget && (
                        <Alert showIcon type="warning">
                            Retesting inspection #{retestTarget.id} (
                            {formatDateTimeDisplay(retestTarget.inspectedAt)}).
                            Retest timestamp must be strictly after original.
                        </Alert>
                    )}

                    <FormItem label="QA Stage" asterisk>
                        <Select<SelectOption>
                            isDisabled={Boolean(editingRow || retestTarget)}
                            options={STAGE_OPTIONS}
                            value={
                                STAGE_OPTIONS.find(
                                    (o) => o.value === stageInput,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                if (opt) {
                                    setStageInput(opt.value as QaStageValue)
                                    setLotNoInput('')
                                }
                            }}
                        />
                    </FormItem>

                    <FormItem label="Target Lot" asterisk>
                        {editingRow || retestTarget ? (
                            <Input
                                disabled
                                value={lotNoInput}
                                className="font-mono"
                            />
                        ) : lotOptions.length > 0 ? (
                            <Select<SelectOption>
                                options={lotOptions}
                                placeholder="Select lot..."
                                value={
                                    lotOptions.find(
                                        (o) => o.value === lotNoInput,
                                    ) ?? null
                                }
                                onChange={(opt) =>
                                    setLotNoInput(opt?.value ?? '')
                                }
                            />
                        ) : (
                            <Input
                                value={lotNoInput}
                                placeholder={
                                    stageInput === 'POST_PRODUCTION'
                                        ? 'FG-BT-261210-01'
                                        : stageInput === 'POST_CONSOLIDATION'
                                          ? 'CL-261210-01'
                                          : 'CK-261210-01'
                                }
                                className="font-mono"
                                onChange={(e) => setLotNoInput(e.target.value)}
                            />
                        )}
                    </FormItem>

                    <FormItem label="Inspected At (Asia/Bangkok UTC+7)" asterisk>
                        <Input
                            type="datetime-local"
                            value={inspectedAtInput}
                            className="font-mono tabular-nums"
                            onChange={(e) =>
                                setInspectedAtInput(e.target.value)
                            }
                        />
                    </FormItem>

                    {stageInput === 'CRACKLING' ? (
                        <FormItem
                            label={`Moisture % (Spec <= ${
                                activeCkSpec?.maxMoisturePct != null
                                    ? Number(activeCkSpec.maxMoisturePct).toFixed(2)
                                    : '10.00'
                            }%)`}
                            asterisk
                        >
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                value={moisturePctInput}
                                placeholder="e.g. 8.50"
                                className="font-mono tabular-nums"
                                onChange={(e) =>
                                    setMoisturePctInput(e.target.value)
                                }
                            />
                        </FormItem>
                    ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <FormItem
                                label={`%FFA (Spec <= ${
                                    activeOilSpec?.maxFfaPct != null
                                        ? Number(activeOilSpec.maxFfaPct).toFixed(2)
                                        : '5.00'
                                }%)`}
                                asterisk
                            >
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={ffaPctInput}
                                    placeholder="e.g. 0.42"
                                    className="font-mono tabular-nums"
                                    onChange={(e) =>
                                        setFfaPctInput(e.target.value)
                                    }
                                />
                            </FormItem>
                            <FormItem
                                label={`%MC (Spec <= ${
                                    activeOilSpec?.maxMcPct != null
                                        ? Number(activeOilSpec.maxMcPct).toFixed(2)
                                        : '2.00'
                                }%)`}
                                asterisk
                            >
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={mcPctInput}
                                    placeholder="e.g. 0.14"
                                    className="font-mono tabular-nums"
                                    onChange={(e) =>
                                        setMcPctInput(e.target.value)
                                    }
                                />
                            </FormItem>
                        </div>
                    )}

                    {/* Real-Time Spec Evaluation Preview */}
                    <div
                        data-testid="qa-live-spec-preview"
                        className="rounded-xl border border-gray-200 bg-gray-50/80 p-3 dark:border-gray-700 dark:bg-gray-800/70"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                                Live Spec Preview
                            </span>
                            {specPreview.status === 'PASS' ? (
                                <StatusPill status="PASS" />
                            ) : specPreview.status === 'FAIL' ? (
                                <StatusPill status="FAIL" />
                            ) : (
                                <StatusPill status="PENDING" code="รอระบุค่า" />
                            )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-gray-600 dark:text-gray-300">
                            {specPreview.details.map((line) => (
                                <span key={line}>{line}</span>
                            ))}
                        </div>
                    </div>
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
