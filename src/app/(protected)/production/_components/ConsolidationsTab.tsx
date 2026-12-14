'use client'

import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiCylinderDuotone,
    PiGitMergeDuotone,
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
    round3,
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    type AuditDialogRequest,
    type AvailablePutAwayOption,
    type ConsolidationRow,
    type SelectOption,
    type TankOption,
} from './production-utils'
import { summarizeDrumIbcTare } from '@/lib/packaging-summary'

export interface ConsolidationsTabProps {
    canWrite: boolean
    consolidations: ConsolidationRow[]
    tanks: TankOption[]
    availablePutAways: AvailablePutAwayOption[]
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onPageError: (err: string) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

interface DraftConsolidationSource {
    lotNo: string
    kg: string
}

export function ConsolidationsTab({
    canWrite,
    consolidations,
    tanks,
    availablePutAways,
    onDataChanged,
    onActionMessage,
    onPageError,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: ConsolidationsTabProps) {
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingRow, setEditingRow] = useState<ConsolidationRow | null>(null)
    const [consolidatedAtInput, setConsolidatedAtInput] = useState('')
    const [destTankCodeInput, setDestTankCodeInput] = useState('')
    const [outputKgInput, setOutputKgInput] = useState('')
    const [sourcesInput, setSourcesInput] = useState<DraftConsolidationSource[]>(
        [{ lotNo: '', kg: '' }],
    )
    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const activeTankOptions = useMemo<SelectOption[]>(
        () =>
            tanks
                .filter((t) => t.active)
                .map((t) => ({
                    value: t.code,
                    label: `${t.code} — ${t.name} (Cap ${formatKg(t.capacityKg)} kg)`,
                })),
        [tanks],
    )

    const sourceLotOptions = useMemo<SelectOption[]>(() => {
        const list = availablePutAways.map((pa) => ({
            value: pa.lotNo,
            label: `${pa.lotNo} (${pa.tankCode} · ${formatKg(pa.kg)} kg)`,
        }))
        if (editingRow) {
            for (const s of editingRow.sources) {
                if (!list.some((o) => o.value === s.lotNo)) {
                    list.push({
                        value: s.lotNo,
                        label: `${s.lotNo} (${s.tankCode} · ${formatKg(s.kg)} kg)`,
                    })
                }
            }
        }
        return list
    }, [availablePutAways, editingRow])

    const sumSourcesKg = useMemo(
        () =>
            round3(
                sourcesInput.reduce(
                    (sum, s) => sum + (Number(s.kg) > 0 ? Number(s.kg) : 0),
                    0,
                ),
            ),
        [sourcesInput],
    )

    const openCreateDrawer = () => {
        setEditingRow(null)
        setConsolidatedAtInput(toDateTimeLocalValue())
        setDestTankCodeInput(activeTankOptions[0]?.value ?? '')
        const firstPa = availablePutAways[0]
        setSourcesInput(
            firstPa
                ? [{ lotNo: firstPa.lotNo, kg: String(firstPa.kg) }]
                : [{ lotNo: '', kg: '' }],
        )
        setOutputKgInput(firstPa ? String(firstPa.kg) : '')
        setFormError(null)
        setDrawerOpen(true)
    }

    const openEditDrawer = (row: ConsolidationRow) => {
        setEditingRow(row)
        setConsolidatedAtInput(toDateTimeLocalValue(row.consolidatedAt))
        setDestTankCodeInput(row.destTankCode)
        setOutputKgInput(String(row.outputKg))
        setSourcesInput(
            row.sources.map((s) => ({
                lotNo: s.lotNo,
                kg: String(s.kg),
            })),
        )
        setFormError(null)
        setDrawerOpen(true)
    }

    const findPutAwayKg = (lotNo: string): string => {
        const pa = availablePutAways.find((p) => p.lotNo === lotNo)
        if (pa) return String(pa.kg)
        const existingSrc = editingRow?.sources.find((s) => s.lotNo === lotNo)
        return existingSrc ? String(existingSrc.kg) : ''
    }

    const syncOutputFromSources = (nextSources: DraftConsolidationSource[]) => {
        const total = round3(
            nextSources.reduce(
                (sum, s) => sum + (Number(s.kg) > 0 ? Number(s.kg) : 0),
                0,
            ),
        )
        setOutputKgInput(total > 0 ? String(total) : '')
    }

    const parseSourcesPayload = () =>
        sourcesInput
            .filter((s) => s.lotNo.trim() !== '')
            .map((s) => ({
                lotNo: s.lotNo.trim(),
                kg: Number(s.kg),
            }))

    const submitCreate = async () => {
        const sources = parseSourcesPayload()
        const outputKg = Number(outputKgInput)
        if (sources.length === 0 || sources.some((s) => !(s.kg > 0))) {
            setFormError('At least one source TankPutAway with kg > 0 is required')
            return
        }
        if (!(outputKg > 0)) {
            setFormError('Output kg must be greater than 0')
            return
        }
        setSubmitting(true)
        setFormError(null)
        try {
            const res = await fetch('/api/production/consolidations', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    consolidatedAt: toIsoStringFromLocal(consolidatedAtInput),
                    destTankCode: destTankCodeInput,
                    outputKg,
                    sources,
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setFormError(
                    extractApiErrorMessage(
                        json,
                        'Failed to create consolidation',
                    ),
                )
                return
            }
            setDrawerOpen(false)
            onActionMessage(`Created consolidation ${json.data.clLotNo}`)
            onDataChanged()
        } catch {
            setFormError('Network error while creating consolidation')
        } finally {
            setSubmitting(false)
        }
    }

    const submitEdit = () => {
        if (!editingRow) return
        const sources = parseSourcesPayload()
        const outputKg = Number(outputKgInput)
        if (sources.length === 0 || sources.some((s) => !(s.kg > 0))) {
            setFormError('At least one source TankPutAway with kg > 0 is required')
            return
        }
        const clLotNo = editingRow.clLotNo
        const payload = {
            consolidatedAt: toIsoStringFromLocal(consolidatedAtInput),
            destTankCode: destTankCodeInput,
            outputKg,
            sources,
        }

        onOpenAuditDialog({
            title: `Update Consolidation ${clLotNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/production/consolidations/${encodeURIComponent(clLotNo)}`,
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
                                'Failed to update consolidation',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(`Updated consolidation ${clLotNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    setFormError('Network error while updating consolidation')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const handleDelete = (row: ConsolidationRow) => {
        onOpenAuditDialog({
            title: `Delete Consolidation ${row.clLotNo}`,
            confirmLabel: 'Delete',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/production/consolidations/${encodeURIComponent(row.clLotNo)}`,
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
                                'Failed to delete consolidation',
                            ),
                        )
                        return
                    }
                    onCloseAuditDialog()
                    onActionMessage(`Deleted consolidation ${row.clLotNo}`)
                    onDataChanged()
                } catch {
                    onCloseAuditDialog()
                    onPageError('Network error while deleting consolidation')
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const columns = useMemo<ColumnDef<ConsolidationRow>[]>(
        () => [
            {
                header: 'CL Lot No.',
                accessorKey: 'clLotNo',
                cell: ({ row }) => (
                    <span className="font-mono font-semibold text-gray-900 tabular-nums dark:text-gray-100">
                        {row.original.clLotNo}
                    </span>
                ),
            },
            {
                header: 'Consolidated At',
                accessorKey: 'consolidatedAt',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateTimeDisplay(row.original.consolidatedAt)}
                    </span>
                ),
            },
            {
                header: 'Dest Tank',
                accessorFn: (row) =>
                    `${row.destTankCode} ${row.destTank?.name ?? ''}`,
                cell: ({ row }) => (
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-primary tabular-nums">
                        <PiCylinderDuotone aria-hidden="true" />
                        {row.original.destTankCode}
                    </span>
                ),
            },
            {
                header: 'Source Lots (FG-*)',
                accessorFn: (row) =>
                    row.sources.map((s) => s.lotNo).join(' '),
                cell: ({ row }) => (
                    <div className="flex flex-wrap gap-1">
                        {row.original.sources.map((s) => (
                            <span
                                key={s.id}
                                className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums dark:bg-gray-700"
                            >
                                {s.lotNo} ({formatKg(s.kg)} kg)
                            </span>
                        ))}
                    </div>
                ),
            },
            {
                header: 'Output (kg)',
                accessorFn: (row) => Number(row.outputKg ?? 0),
                cell: ({ row }) => (
                    <span className="font-mono font-semibold tabular-nums">
                        {formatKg(row.original.outputKg)}
                    </span>
                ),
            },
            {
                header: 'Remaining (kg)',
                accessorFn: (row) => Number(row.remainingKg ?? 0),
                cell: ({ row }) => {
                    const rem = Number(row.original.remainingKg)
                    return (
                        <StatusPill
                            status={rem > 0 ? 'FIFO' : 'INACTIVE'}
                            code={`${formatKg(rem)} kg`}
                        />
                    )
                },
            },
            {
                header: 'น้ำหนักถังรวม (Drum/IBC)',
                id: 'containerTareSummary',
                accessorFn: (row) =>
                    summarizeDrumIbcTare(row.packaging).totalTareKg,
                cell: ({ row }) => {
                    const summary = summarizeDrumIbcTare(
                        row.original.packaging,
                    )
                    if (summary.packageCount === 0) {
                        return <span className="text-xs text-gray-400">—</span>
                    }
                    return (
                        <div className="font-mono text-xs tabular-nums">
                            <div className="font-semibold text-gray-900 dark:text-gray-100">
                                {formatKg(summary.totalTareKg)} kg
                            </div>
                            <div className="text-[11px] text-gray-500">
                                {summary.totalContainers} ถัง
                            </div>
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
                          cell: ({
                              row,
                          }: {
                              row: { original: ConsolidationRow }
                          }) => (
                              <div className="flex items-center gap-1.5">
                                  <IconActionButton
                                      icon={<PiPencilSimpleDuotone />}
                                      label={`Edit ${row.original.clLotNo}`}
                                      onClick={() =>
                                          openEditDrawer(row.original)
                                      }
                                  />
                                  <IconActionButton
                                      icon={<PiTrashDuotone />}
                                      label={`Delete ${row.original.clLotNo}`}
                                      tone="danger"
                                      onClick={() => handleDelete(row.original)}
                                  />
                              </div>
                          ),
                      } satisfies ColumnDef<ConsolidationRow>,
                  ]
                : []),
        ],
        [canWrite],
    )

    return (
        <div className="space-y-4">
            <ErpDataTable
                data={consolidations}
                columns={columns}
                searchPlaceholder="Search clLotNo, destTank, source FG lot..."
                emptyLabel="No consolidations recorded"
                toolbarActions={
                    canWrite ? (
                        <Button
                            size="sm"
                            variant="solid"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={openCreateDrawer}
                        >
                            + Consolidate
                        </Button>
                    ) : null
                }
            />

            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingRow
                        ? `Edit Consolidation ${editingRow.clLotNo}`
                        : 'New Tank Consolidation (CL-YYMMDD-NN)'
                }
                icon={<PiGitMergeDuotone />}
                submitLabel={editingRow ? 'Save Changes' : 'Consolidate'}
                submitting={submitting}
                onClose={() => setDrawerOpen(false)}
                onSubmit={editingRow ? submitEdit : () => void submitCreate()}
            >
                <Form className="space-y-3">
                    {formError && (
                        <Alert showIcon type="danger">
                            {formError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Consolidated At" asterisk>
                            <Input
                                type="datetime-local"
                                value={consolidatedAtInput}
                                onChange={(e) =>
                                    setConsolidatedAtInput(e.target.value)
                                }
                            />
                        </FormItem>

                        <FormItem label="Destination Tank" asterisk>
                            <Select<SelectOption>
                                options={activeTankOptions}
                                value={activeTankOptions.find(
                                    (o) => o.value === destTankCodeInput,
                                )}
                                onChange={(opt) =>
                                    setDestTankCodeInput(opt?.value ?? '')
                                }
                            />
                        </FormItem>
                    </div>

                    <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200">
                                <PiGitMergeDuotone
                                    aria-hidden="true"
                                    className="text-base text-primary"
                                />
                                Source TankPutAways (Sum:{' '}
                                <span className="font-mono tabular-nums">
                                    {formatKg(sumSourcesKg)} kg
                                </span>
                                )
                            </span>
                            <Button
                                type="button"
                                size="xs"
                                icon={<PiPlusCircleDuotone aria-hidden="true" />}
                                onClick={() =>
                                    setSourcesInput((prev) => [
                                        ...prev,
                                        { lotNo: '', kg: '' },
                                    ])
                                }
                            >
                                Add Lot
                            </Button>
                        </div>

                        {sourcesInput.map((src, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                                <div className="flex-1">
                                    <Select<SelectOption>
                                        options={sourceLotOptions}
                                        value={sourceLotOptions.find(
                                            (o) => o.value === src.lotNo,
                                        )}
                                        placeholder="Select FG lot..."
                                        onChange={(opt) => {
                                            const lotNo = opt?.value ?? ''
                                            const kg = findPutAwayKg(lotNo)
                                            const next = sourcesInput.map(
                                                (item, i) =>
                                                    i === idx
                                                        ? { lotNo, kg }
                                                        : item,
                                            )
                                            setSourcesInput(next)
                                            syncOutputFromSources(next)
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
                                        onChange={(e) => {
                                            const next = sourcesInput.map(
                                                (item, i) =>
                                                    i === idx
                                                        ? {
                                                              ...item,
                                                              kg: e.target
                                                                  .value,
                                                          }
                                                        : item,
                                            )
                                            setSourcesInput(next)
                                            syncOutputFromSources(next)
                                        }}
                                    />
                                </div>
                                {sourcesInput.length > 1 && (
                                    <IconActionButton
                                        icon={<PiXDuotone />}
                                        label="Remove lot"
                                        tone="danger"
                                        onClick={() => {
                                            const next = sourcesInput.filter(
                                                (_, i) => i !== idx,
                                            )
                                            setSourcesInput(next)
                                            syncOutputFromSources(next)
                                        }}
                                    />
                                )}
                            </div>
                        ))}
                    </div>

                    <FormItem
                        label="Output Weight (kg) — must equal sum of sources"
                        asterisk
                    >
                        <Input
                            type="number"
                            step="0.001"
                            min="0.001"
                            className="font-mono tabular-nums"
                            value={outputKgInput}
                            onChange={(e) => setOutputKgInput(e.target.value)}
                        />
                    </FormItem>
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
