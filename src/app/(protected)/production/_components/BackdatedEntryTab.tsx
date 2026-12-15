'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiCheckCircleDuotone,
    PiClockCounterClockwiseDuotone,
    PiCylinderDuotone,
    PiKeyboardDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Card from '@/components/ui/Card'
import Checkbox from '@/components/ui/Checkbox'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import { Form, FormItem } from '@/components/ui/Form'
import { ErpDataTable, StatusPill } from '@/components/erp'
import {
    computeYieldPct,
    extractApiErrorMessage,
    formatDateTimeDisplay,
    formatKg,
    isAbnormalYield,
    toDateTimeLocalValue,
    toIsoStringFromLocal,
    YIELD_MAX_NORMAL,
    YIELD_MIN_NORMAL,
    type BatchRow,
    type ProductOption,
    type SelectOption,
    type TankOption,
} from './production-utils'

export interface BackdatedEntryTabProps {
    canWrite: boolean
    batches: BatchRow[]
    tanks: TankOption[]
    products: ProductOption[]
    cracklingLots: Array<{
        ckLotNo: string
        collectedAt: string
        productSku: string
        remainingKg: string | number
    }>
    preselectedBatchNo: string | null
    onClearPreselectedBatch: () => void
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
}

export function BackdatedEntryTab({
    canWrite,
    batches,
    tanks,
    products,
    cracklingLots,
    preselectedBatchNo,
    onClearPreselectedBatch,
    onDataChanged,
    onActionMessage,
}: BackdatedEntryTabProps) {
    const formContainerRef = useRef<HTMLDivElement>(null)

    const [selectedBatchNo, setSelectedBatchNo] = useState('')
    const [startedAtInput, setStartedAtInput] = useState('')
    const [endedAtInput, setEndedAtInput] = useState('')
    const [filteredAtInput, setFilteredAtInput] = useState('')
    const [oilKgInput, setOilKgInput] = useState('')
    const [cracklingKgInput, setCracklingKgInput] = useState('')
    const [hotOilTempInput, setHotOilTempInput] = useState('')
    const [renderingTempInput, setRenderingTempInput] = useState('')
    const [noteInput, setNoteInput] = useState('')

    const [enableTankPutAway, setEnableTankPutAway] = useState(false)
    const [tankCodeInput, setTankCodeInput] = useState('')

    const [enableCracklingLot, setEnableCracklingLot] = useState(false)
    const [cracklingMode, setCracklingMode] = useState<'new' | 'append'>('new')
    const [existingCkLotNo, setExistingCkLotNo] = useState('')
    const [ckProductSku, setCkProductSku] = useState('CRACKLING')

    const [formError, setFormError] = useState<string | null>(null)
    const [lastWarning, setLastWarning] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const batchOptions = useMemo<SelectOption[]>(
        () =>
            batches.map((b) => {
                const tag = b.finishGood ? 'Recorded' : 'Pending'
                return {
                    value: b.batchNo,
                    label: `${b.batchNo} (${tag} · Net RM ${formatKg(b.netRmKg)} kg)`,
                }
            }),
        [batches],
    )

    const selectedBatch = useMemo(
        () => batches.find((b) => b.batchNo === selectedBatchNo) ?? null,
        [batches, selectedBatchNo],
    )

    const activeTankOptions = useMemo<SelectOption[]>(
        () =>
            tanks
                .filter((t) => t.active)
                .map((t) => ({
                    value: t.code,
                    label: `${t.code} — ${t.name} (${formatKg(t.capacityKg)} kg)`,
                })),
        [tanks],
    )

    const productOptions = useMemo<SelectOption[]>(
        () =>
            products.map((p) => ({
                value: p.sku,
                label: `${p.sku} — ${p.name}`,
            })),
        [products],
    )

    const existingCkOptions = useMemo<SelectOption[]>(
        () =>
            cracklingLots.map((c) => ({
                value: c.ckLotNo,
                label: `${c.ckLotNo} (${c.productSku} · ${formatKg(c.remainingKg)} kg)`,
            })),
        [cracklingLots],
    )

    const applyBatchDefaults = (batch: BatchRow) => {
        const baseDate = batch.startedAt ?? batch.batchDate
        setStartedAtInput(toDateTimeLocalValue(baseDate))
        setEndedAtInput(
            toDateTimeLocalValue(batch.finishGood?.endedAt ?? batch.endedAt ?? baseDate),
        )
        setFilteredAtInput(
            toDateTimeLocalValue(batch.finishGood?.endedAt ?? batch.endedAt ?? baseDate),
        )
        setOilKgInput(
            batch.finishGood ? String(batch.finishGood.oilKg) : '',
        )
        setCracklingKgInput(
            batch.finishGood ? String(batch.finishGood.cracklingKg) : '',
        )
        setHotOilTempInput(
            batch.hotOilTempC !== null && batch.hotOilTempC !== undefined
                ? String(batch.hotOilTempC)
                : '',
        )
        setRenderingTempInput(
            batch.renderingTempC !== null && batch.renderingTempC !== undefined
                ? String(batch.renderingTempC)
                : '',
        )
        setNoteInput(batch.note ?? '')
        setTankCodeInput(
            batch.tankCode ?? activeTankOptions[0]?.value ?? '',
        )
        setCkProductSku(
            products.find((p) => p.sku === 'CRACKLING')?.sku ??
                products[0]?.sku ??
                'CRACKLING',
        )
        setExistingCkLotNo(cracklingLots[0]?.ckLotNo ?? '')
        setFormError(null)
    }

    useEffect(() => {
        if (preselectedBatchNo) {
            const found = batches.find((b) => b.batchNo === preselectedBatchNo)
            if (found) {
                setSelectedBatchNo(found.batchNo)
                applyBatchDefaults(found)
                onClearPreselectedBatch()
            }
        } else if (!selectedBatchNo && batches.length > 0) {
            const firstUnrecorded =
                batches.find((b) => !b.finishGood) ?? batches[0]
            setSelectedBatchNo(firstUnrecorded.batchNo)
            applyBatchDefaults(firstUnrecorded)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [preselectedBatchNo, batches])

    const netRmKg = selectedBatch?.netRmKg ?? 0
    const parsedOilKg = oilKgInput.trim() === '' ? NaN : Number(oilKgInput)
    const liveYieldPct = computeYieldPct(parsedOilKg, netRmKg)
    const liveYieldAbnormal = isAbnormalYield(liveYieldPct)

    const handleFieldKeyDown = (e: KeyboardEvent<HTMLElement>) => {
        if (e.key !== 'Enter') return
        const target = e.target as HTMLElement
        if (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') {
            return
        }
        if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            void handleSubmit()
            return
        }
        e.preventDefault()
        const container = formContainerRef.current
        if (!container) return
        const focusables = Array.from(
            container.querySelectorAll<HTMLElement>(
                'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button[type="submit"]:not([disabled])',
            ),
        ).filter((el) => el.offsetParent !== null)
        const idx = focusables.indexOf(target)
        if (idx >= 0 && idx + 1 < focusables.length) {
            focusables[idx + 1].focus()
        }
    }

    const handleSubmit = async () => {
        if (!selectedBatchNo) {
            setFormError('Please select a batch')
            return
        }
        if (!startedAtInput || !endedAtInput || !filteredAtInput) {
            setFormError(
                'Started At, Ended At, and Filtered At timestamps are required',
            )
            return
        }
        const oilKg = Number(oilKgInput)
        const cracklingKg = Number(cracklingKgInput)
        if (!Number.isFinite(oilKg) || oilKg < 0) {
            setFormError('Oil kg must be >= 0')
            return
        }
        if (!Number.isFinite(cracklingKg) || cracklingKg < 0) {
            setFormError('Crackling kg must be >= 0')
            return
        }

        setSubmitting(true)
        setFormError(null)
        setLastWarning(null)
        try {
            const payload: Record<string, unknown> = {
                batchNo: selectedBatchNo,
                startedAt: toIsoStringFromLocal(startedAtInput),
                endedAt: toIsoStringFromLocal(endedAtInput),
                filteredAt: toIsoStringFromLocal(filteredAtInput),
                oilKg,
                cracklingKg,
                ...(hotOilTempInput.trim() !== ''
                    ? { hotOilTempC: Number(hotOilTempInput) }
                    : {}),
                ...(renderingTempInput.trim() !== ''
                    ? { renderingTempC: Number(renderingTempInput) }
                    : {}),
                note: noteInput.trim() || null,
            }

            if (enableTankPutAway && tankCodeInput) {
                payload.tankPutAway = {
                    tankCode: tankCodeInput,
                    kg: oilKg,
                }
            }

            if (enableCracklingLot) {
                payload.crackling =
                    cracklingMode === 'append' && existingCkLotNo
                        ? { ckLotNo: existingCkLotNo, kg: cracklingKg }
                        : { productSku: ckProductSku || 'CRACKLING', kg: cracklingKg }
            }

            const res = await fetch('/api/production/backdated-recording', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(payload),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setFormError(
                    extractApiErrorMessage(
                        json,
                        'Failed to save backdated paper entry',
                    ),
                )
                return
            }

            const savedYield = json.data?.yieldPct
            if (json.data?.yieldWarning) {
                setLastWarning(
                    `Recorded ${selectedBatchNo} with abnormal yield ${savedYield}% (outside ${YIELD_MIN_NORMAL}%–${YIELD_MAX_NORMAL}%).`,
                )
            }
            onActionMessage(
                `Saved backdated entry for ${selectedBatchNo} (Yield ${savedYield !== null && savedYield !== undefined ? `${savedYield}%` : 'N/A'})`,
            )
            onDataChanged()

            // Advance to next unrecorded batch for continuous keyboard entry
            const nextPending = batches.find(
                (b) => b.batchNo !== selectedBatchNo && !b.finishGood,
            )
            if (nextPending) {
                setSelectedBatchNo(nextPending.batchNo)
                applyBatchDefaults(nextPending)
            }
        } catch {
            setFormError('Network error while saving backdated paper entry')
        } finally {
            setSubmitting(false)
        }
    }

    const backdatedRows = useMemo(
        () => batches.filter((b) => b.isBackdated),
        [batches],
    )

    const columns = useMemo<ColumnDef<BatchRow>[]>(
        () => [
            {
                header: 'Batch No.',
                accessorKey: 'batchNo',
                cell: ({ row }) => (
                    <span className="font-mono font-semibold tabular-nums">
                        {row.original.batchNo}
                    </span>
                ),
            },
            {
                header: 'Status',
                accessorFn: (row) => (row.isBackdated ? 'BACKDATED' : 'LIVE'),
                cell: () => <StatusPill status="BACKDATED" />,
            },
            {
                header: 'Started → Ended',
                accessorFn: (row) =>
                    `${row.startedAt ?? ''} ${row.endedAt ?? ''}`,
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateTimeDisplay(row.original.startedAt)} →{' '}
                        {formatDateTimeDisplay(row.original.endedAt)}
                    </span>
                ),
            },
            {
                header: 'Recorded At',
                accessorFn: (row) => row.recordedAt,
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-gray-500 tabular-nums">
                        {formatDateTimeDisplay(row.original.recordedAt)}
                    </span>
                ),
            },
            {
                header: 'Oil / Crackling (kg)',
                accessorFn: (row) =>
                    Number(row.finishGood?.oilKg ?? 0),
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatKg(row.original.finishGood?.oilKg)} /{' '}
                        {formatKg(row.original.finishGood?.cracklingKg)} kg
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
        ],
        [],
    )

    return (
        <div className="space-y-4">
            <Card>
                <div
                    ref={formContainerRef}
                    onKeyDown={handleFieldKeyDown}
                    className="space-y-4"
                >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-3 dark:border-gray-700">
                        <div className="flex items-center gap-2.5">
                            <span
                                aria-hidden="true"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                            >
                                <PiClockCounterClockwiseDuotone />
                            </span>
                            <div>
                                <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">
                                    Backdated Paper-to-Digital Entry
                                </h3>
                                <p className="inline-flex items-center gap-1 text-xs text-gray-500">
                                    <PiKeyboardDuotone aria-hidden="true" />
                                    Tab / Enter advances fields · Ctrl+Enter submits
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40">
                            <div className="text-right">
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                                    Net RM Issued
                                </div>
                                <div className="font-mono text-sm font-bold text-gray-900 tabular-nums dark:text-gray-100">
                                    {formatKg(netRmKg)} kg
                                </div>
                            </div>
                            <div className="h-7 w-px bg-gray-200 dark:bg-gray-700" />
                            <div className="text-right">
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                                    Live Yield %
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <span
                                        data-testid="live-yield-readout"
                                        className="font-mono text-base font-bold text-gray-900 tabular-nums dark:text-gray-100"
                                    >
                                        {liveYieldPct !== null
                                            ? `${liveYieldPct.toFixed(2)}%`
                                            : '—'}
                                    </span>
                                    {liveYieldPct !== null && (
                                        <StatusPill
                                            status={
                                                liveYieldAbnormal
                                                    ? 'BACKDATED'
                                                    : 'PASS'
                                            }
                                            code={
                                                liveYieldAbnormal
                                                    ? liveYieldPct <
                                                      YIELD_MIN_NORMAL
                                                        ? `LOW <${YIELD_MIN_NORMAL}%`
                                                        : `HIGH >${YIELD_MAX_NORMAL}%`
                                                    : 'NORMAL'
                                            }
                                        />
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    {formError && (
                        <Alert showIcon type="danger">
                            {formError}
                        </Alert>
                    )}

                    {lastWarning && (
                        <Alert showIcon type="warning">
                            {lastWarning}
                        </Alert>
                    )}

                    {liveYieldAbnormal && liveYieldPct !== null && (
                        <Alert
                            showIcon
                            type="warning"
                            customIcon={
                                <PiWarningCircleDuotone className="text-lg" />
                            }
                        >
                            Yield {liveYieldPct.toFixed(2)}% is outside the
                            normal {YIELD_MIN_NORMAL}%–{YIELD_MAX_NORMAL}%
                            range. Double-check paper figures — submission is
                            allowed if verified.
                        </Alert>
                    )}

                    <Form className="space-y-4">
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                            <FormItem
                                label="Batch"
                                asterisk
                                className="md:col-span-2"
                            >
                                <Select<SelectOption>
                                    options={batchOptions}
                                    value={batchOptions.find(
                                        (o) => o.value === selectedBatchNo,
                                    )}
                                    isDisabled={!canWrite}
                                    onChange={(opt) => {
                                        const nextNo = opt?.value ?? ''
                                        setSelectedBatchNo(nextNo)
                                        const found = batches.find(
                                            (b) => b.batchNo === nextNo,
                                        )
                                        if (found) applyBatchDefaults(found)
                                    }}
                                />
                            </FormItem>
                            <FormItem label="Oil Output (kg)" asterisk>
                                <Input
                                    type="number"
                                    step="0.001"
                                    min="0"
                                    disabled={!canWrite}
                                    className="font-mono tabular-nums"
                                    placeholder="0.000"
                                    value={oilKgInput}
                                    onChange={(e) =>
                                        setOilKgInput(e.target.value)
                                    }
                                />
                            </FormItem>
                            <FormItem label="Crackling Output (kg)" asterisk>
                                <Input
                                    type="number"
                                    step="0.001"
                                    min="0"
                                    disabled={!canWrite}
                                    className="font-mono tabular-nums"
                                    placeholder="0.000"
                                    value={cracklingKgInput}
                                    onChange={(e) =>
                                        setCracklingKgInput(e.target.value)
                                    }
                                />
                            </FormItem>
                        </div>

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                            <FormItem label="Started At" asterisk>
                                <Input
                                    type="datetime-local"
                                    disabled={!canWrite}
                                    value={startedAtInput}
                                    onChange={(e) =>
                                        setStartedAtInput(e.target.value)
                                    }
                                />
                            </FormItem>
                            <FormItem label="Ended At" asterisk>
                                <Input
                                    type="datetime-local"
                                    disabled={!canWrite}
                                    value={endedAtInput}
                                    onChange={(e) =>
                                        setEndedAtInput(e.target.value)
                                    }
                                />
                            </FormItem>
                            <FormItem label="Filtered At" asterisk>
                                <Input
                                    type="datetime-local"
                                    disabled={!canWrite}
                                    value={filteredAtInput}
                                    onChange={(e) =>
                                        setFilteredAtInput(e.target.value)
                                    }
                                />
                            </FormItem>
                            <FormItem label="Hot Oil (°C)">
                                <Input
                                    type="number"
                                    step="0.1"
                                    min="0"
                                    disabled={!canWrite}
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
                                    disabled={!canWrite}
                                    className="font-mono tabular-nums"
                                    value={renderingTempInput}
                                    onChange={(e) =>
                                        setRenderingTempInput(e.target.value)
                                    }
                                />
                            </FormItem>
                        </div>

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <div className="rounded-lg border border-gray-200 p-3 space-y-2 dark:border-gray-700">
                                <Checkbox
                                    checked={enableTankPutAway}
                                    disabled={!canWrite}
                                    onChange={(val) =>
                                        setEnableTankPutAway(val)
                                    }
                                >
                                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                                        <PiCylinderDuotone
                                            aria-hidden="true"
                                            className="text-primary"
                                        />
                                        Put Away FG-{selectedBatchNo || '...'} to
                                        Tank
                                    </span>
                                </Checkbox>
                                {enableTankPutAway && (
                                    <FormItem label="Destination Tank">
                                        <Select<SelectOption>
                                            options={activeTankOptions}
                                            value={activeTankOptions.find(
                                                (o) => o.value === tankCodeInput,
                                            )}
                                            onChange={(opt) =>
                                                setTankCodeInput(
                                                    opt?.value ?? '',
                                                )
                                            }
                                        />
                                    </FormItem>
                                )}
                            </div>

                            <div className="rounded-lg border border-gray-200 p-3 space-y-2 dark:border-gray-700">
                                <Checkbox
                                    checked={enableCracklingLot}
                                    disabled={!canWrite}
                                    onChange={(val) =>
                                        setEnableCracklingLot(val)
                                    }
                                >
                                    <span className="text-sm font-semibold">
                                        Create / Append Crackling Lot (CK-*)
                                    </span>
                                </Checkbox>
                                {enableCracklingLot && (
                                    <div className="space-y-2">
                                        <div className="flex items-center gap-2">
                                            <Button
                                                type="button"
                                                size="xs"
                                                variant={
                                                    cracklingMode === 'new'
                                                        ? 'solid'
                                                        : 'default'
                                                }
                                                onClick={() =>
                                                    setCracklingMode('new')
                                                }
                                            >
                                                New CK Lot
                                            </Button>
                                            <Button
                                                type="button"
                                                size="xs"
                                                variant={
                                                    cracklingMode === 'append'
                                                        ? 'solid'
                                                        : 'default'
                                                }
                                                onClick={() =>
                                                    setCracklingMode('append')
                                                }
                                            >
                                                Append Existing
                                            </Button>
                                        </div>
                                        {cracklingMode === 'new' ? (
                                            <FormItem label="Crackling Product SKU">
                                                <Select<SelectOption>
                                                    options={productOptions}
                                                    value={productOptions.find(
                                                        (o) =>
                                                            o.value ===
                                                            ckProductSku,
                                                    )}
                                                    onChange={(opt) =>
                                                        setCkProductSku(
                                                            opt?.value ??
                                                                'CRACKLING',
                                                        )
                                                    }
                                                />
                                            </FormItem>
                                        ) : (
                                            <FormItem label="Target CK Lot">
                                                <Select<SelectOption>
                                                    options={existingCkOptions}
                                                    value={existingCkOptions.find(
                                                        (o) =>
                                                            o.value ===
                                                            existingCkLotNo,
                                                    )}
                                                    onChange={(opt) =>
                                                        setExistingCkLotNo(
                                                            opt?.value ?? '',
                                                        )
                                                    }
                                                />
                                            </FormItem>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-end justify-between gap-3">
                            <FormItem
                                label="Paper Sheet Note"
                                className="mb-0 w-full min-w-0 flex-1 sm:min-w-[240px]"
                            >
                                <Input
                                    disabled={!canWrite}
                                    value={noteInput}
                                    placeholder="Optional shift / paper log reference..."
                                    onChange={(e) =>
                                        setNoteInput(e.target.value)
                                    }
                                />
                            </FormItem>

                            {canWrite && (
                                <Button
                                    type="submit"
                                    variant="solid"
                                    loading={submitting}
                                    icon={
                                        <PiCheckCircleDuotone aria-hidden="true" />
                                    }
                                    onClick={(e) => {
                                        e.preventDefault()
                                        void handleSubmit()
                                    }}
                                >
                                    Record Entry
                                </Button>
                            )}
                        </div>
                    </Form>
                </div>
            </Card>

            <ErpDataTable
                data={backdatedRows}
                columns={columns}
                searchPlaceholder="Search backdated batchNo..."
                emptyLabel="No backdated entries recorded yet"
            />
        </div>
    )
}
