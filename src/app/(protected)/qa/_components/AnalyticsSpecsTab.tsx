'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import type { ColumnDef } from '@tanstack/react-table'
import type { ApexOptions } from 'apexcharts'
import {
    PiChartLineDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiSlidersDuotone,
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
import useApexChartTheme from '@/components/charts/useApexChartTheme'
import {
    extractApiErrorMessage,
    formatPct,
    stageLabel,
    type AuditDialogRequest,
    type QaSpecRow,
    type QaStageValue,
    type SelectOption,
    type WeeklyTrendPoint,
} from './qa-utils'

const ReactApexChart = dynamic(() => import('react-apexcharts'), {
    ssr: false,
})

export interface AnalyticsSpecsTabProps {
    canWrite: boolean
    weeklyTrends: WeeklyTrendPoint[]
    specs: QaSpecRow[]
    onDataChanged: () => void
    onActionMessage: (msg: string) => void
    onOpenAuditDialog: (req: AuditDialogRequest) => void
    onCloseAuditDialog: () => void
    onSetAuditSubmitting: (submitting: boolean) => void
}

const SPEC_CODE_OPTIONS: SelectOption[] = [
    { value: 'FG-OIL', label: 'FG-OIL (Tallow Oil %FFA / %MC)' },
    { value: 'CK-MOIST', label: 'CK-MOIST (Crackling %Moisture)' },
]

export function AnalyticsSpecsTab({
    canWrite,
    weeklyTrends,
    specs,
    onDataChanged,
    onActionMessage,
    onOpenAuditDialog,
    onCloseAuditDialog,
    onSetAuditSubmitting,
}: AnalyticsSpecsTabProps) {
    const chartTheme = useApexChartTheme()
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [editingSpec, setEditingSpec] = useState<QaSpecRow | null>(null)
    const [specCodeInput, setSpecCodeInput] = useState<'FG-OIL' | 'CK-MOIST'>(
        'FG-OIL',
    )
    const [maxFfaInput, setMaxFfaInput] = useState('5.00')
    const [maxMcInput, setMaxMcInput] = useState('2.00')
    const [maxMoistureInput, setMaxMoistureInput] = useState('10.00')
    const [activeInput, setActiveInput] = useState(true)
    const [formError, setFormError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const weekCategories = useMemo(
        () => weeklyTrends.map((w) => w.week),
        [weeklyTrends],
    )

    const oilSeries = useMemo(
        () => [
            {
                name: 'Avg %FFA',
                data: weeklyTrends.map((w) => w.avgFfaPct),
            },
            {
                name: 'Avg %MC',
                data: weeklyTrends.map((w) => w.avgMcPct),
            },
        ],
        [weeklyTrends],
    )

    const moistureSeries = useMemo(
        () => [
            {
                name: 'Avg %Moisture',
                data: weeklyTrends.map((w) => w.avgMoisturePct),
            },
        ],
        [weeklyTrends],
    )

    const oilChartOptions = useMemo<ApexOptions>(
        () => ({
            chart: {
                type: 'line',
                toolbar: { show: false },
                zoom: { enabled: false },
                foreColor: chartTheme.foreColor,
            },
            theme: { mode: chartTheme.mode },
            colors: [chartTheme.palette.primary, chartTheme.palette.warning],
            grid: { borderColor: chartTheme.gridColor },
            stroke: { width: 2.5, curve: 'smooth' },
            dataLabels: { enabled: false },
            xaxis: { categories: weekCategories },
            yaxis: {
                min: 0,
                labels: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? `${val.toFixed(2)}%` : '',
                },
            },
            tooltip: { theme: chartTheme.mode },
            legend: {
                position: 'top',
                labels: { colors: chartTheme.foreColor },
            },
        }),
        [weekCategories, chartTheme],
    )

    const moistureChartOptions = useMemo<ApexOptions>(
        () => ({
            chart: {
                type: 'area',
                toolbar: { show: false },
                zoom: { enabled: false },
                foreColor: chartTheme.foreColor,
            },
            theme: { mode: chartTheme.mode },
            colors: [chartTheme.palette.success],
            grid: { borderColor: chartTheme.gridColor },
            stroke: { width: 2.5, curve: 'smooth' },
            fill: {
                type: 'gradient',
                gradient: { opacityFrom: 0.35, opacityTo: 0.08 },
            },
            dataLabels: { enabled: false },
            xaxis: { categories: weekCategories },
            yaxis: {
                min: 0,
                labels: {
                    formatter: (val: number) =>
                        Number.isFinite(val) ? `${val.toFixed(1)}%` : '',
                },
            },
            tooltip: { theme: chartTheme.mode },
            legend: {
                position: 'top',
                labels: { colors: chartTheme.foreColor },
            },
        }),
        [weekCategories, chartTheme],
    )

    const openCreateSpec = () => {
        setEditingSpec(null)
        setSpecCodeInput('FG-OIL')
        setMaxFfaInput('0.50')
        setMaxMcInput('0.20')
        setMaxMoistureInput('10.00')
        setActiveInput(true)
        setFormError(null)
        setDrawerOpen(true)
    }

    const openEditSpec = (spec: QaSpecRow) => {
        setEditingSpec(spec)
        setSpecCodeInput(
            spec.specCode === 'CK-MOIST' ? 'CK-MOIST' : 'FG-OIL',
        )
        setMaxFfaInput(
            spec.maxFfaPct != null ? String(Number(spec.maxFfaPct)) : '',
        )
        setMaxMcInput(
            spec.maxMcPct != null ? String(Number(spec.maxMcPct)) : '',
        )
        setMaxMoistureInput(
            spec.maxMoisturePct != null
                ? String(Number(spec.maxMoisturePct))
                : '',
        )
        setActiveInput(spec.active)
        setFormError(null)
        setDrawerOpen(true)
    }

    const handleSubmit = async () => {
        setFormError(null)
        const stage: QaStageValue =
            specCodeInput === 'CK-MOIST' ? 'CRACKLING' : 'POST_PRODUCTION'

        if (stage === 'CRACKLING') {
            if (
                maxMoistureInput.trim() === '' ||
                !Number.isFinite(Number(maxMoistureInput))
            ) {
                setFormError('Max Moisture % is required')
                return
            }
        } else {
            if (
                maxFfaInput.trim() === '' ||
                !Number.isFinite(Number(maxFfaInput)) ||
                maxMcInput.trim() === '' ||
                !Number.isFinite(Number(maxMcInput))
            ) {
                setFormError('Max %FFA and Max %MC are required')
                return
            }
        }

        if (!editingSpec) {
            setSubmitting(true)
            try {
                const payload =
                    stage === 'CRACKLING'
                        ? {
                              specCode: specCodeInput,
                              stage,
                              maxMoisturePct: Number(maxMoistureInput),
                              active: activeInput,
                          }
                        : {
                              specCode: specCodeInput,
                              stage,
                              maxFfaPct: Number(maxFfaInput),
                              maxMcPct: Number(maxMcInput),
                              active: activeInput,
                          }

                const res = await fetch('/api/qa/specs', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(payload),
                })
                const json = await res.json()
                if (!res.ok || !json.ok) {
                    setFormError(
                        extractApiErrorMessage(json, 'Failed to create spec'),
                    )
                    return
                }
                setDrawerOpen(false)
                onActionMessage(
                    `Created ${json.data.specCode} v${json.data.specVersion}`,
                )
                onDataChanged()
            } catch {
                setFormError('Network error while creating QA spec')
            } finally {
                setSubmitting(false)
            }
            return
        }

        const specId = editingSpec.id
        onOpenAuditDialog({
            title: `Update ${editingSpec.specCode} v${editingSpec.specVersion}`,
            confirmLabel: 'Save Spec',
            onConfirm: async (reason) => {
                onSetAuditSubmitting(true)
                try {
                    const payload =
                        stage === 'CRACKLING'
                            ? {
                                  id: specId,
                                  maxMoisturePct: Number(maxMoistureInput),
                                  active: activeInput,
                                  reason,
                              }
                            : {
                                  id: specId,
                                  maxFfaPct: Number(maxFfaInput),
                                  maxMcPct: Number(maxMcInput),
                                  active: activeInput,
                                  reason,
                              }

                    const res = await fetch('/api/qa/specs', {
                        method: 'PATCH',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify(payload),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update QA spec',
                            ),
                        )
                        onCloseAuditDialog()
                        return
                    }
                    onCloseAuditDialog()
                    setDrawerOpen(false)
                    onActionMessage(
                        `Updated ${json.data.specCode} v${json.data.specVersion}`,
                    )
                    onDataChanged()
                } catch {
                    setFormError('Network error while updating QA spec')
                    onCloseAuditDialog()
                } finally {
                    onSetAuditSubmitting(false)
                }
            },
        })
    }

    const columns = useMemo<ColumnDef<QaSpecRow, unknown>[]>(
        () => [
            {
                id: 'specCode',
                header: 'Spec Code',
                accessorKey: 'specCode',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                        {row.original.specCode}
                    </span>
                ),
            },
            {
                id: 'specVersion',
                header: 'Version',
                accessorKey: 'specVersion',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        v{row.original.specVersion}
                    </span>
                ),
            },
            {
                id: 'stage',
                header: 'Stage',
                accessorKey: 'stage',
                cell: ({ row }) => (
                    <span className="text-xs">
                        {stageLabel(row.original.stage)}
                    </span>
                ),
            },
            {
                id: 'maxFfaPct',
                header: 'Max %FFA',
                accessorFn: (r) =>
                    r.maxFfaPct != null ? Number(r.maxFfaPct) : -1,
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatPct(row.original.maxFfaPct)}
                    </span>
                ),
            },
            {
                id: 'maxMcPct',
                header: 'Max %MC',
                accessorFn: (r) =>
                    r.maxMcPct != null ? Number(r.maxMcPct) : -1,
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatPct(row.original.maxMcPct)}
                    </span>
                ),
            },
            {
                id: 'maxMoisturePct',
                header: 'Max %Moist',
                accessorFn: (r) =>
                    r.maxMoisturePct != null ? Number(r.maxMoisturePct) : -1,
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatPct(row.original.maxMoisturePct)}
                    </span>
                ),
            },
            {
                id: 'active',
                header: 'Status',
                accessorFn: (r) => (r.active ? 'ACTIVE' : 'INACTIVE'),
                cell: ({ row }) => (
                    <StatusPill
                        status={row.original.active ? 'ACTIVE' : 'INACTIVE'}
                    />
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) =>
                    canWrite ? (
                        <IconActionButton
                            icon={<PiPencilSimpleDuotone />}
                            label={`Edit spec ${row.original.specCode} v${row.original.specVersion}`}
                            tone="primary"
                            onClick={() => openEditSpec(row.original)}
                        />
                    ) : (
                        <span className="text-xs text-gray-400">Read-only</span>
                    ),
            },
        ],
        [canWrite],
    )

    return (
        <div className="space-y-4">
            {/* Weekly Trend Charts */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                    <div className="mb-2 flex items-center gap-2">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-lg text-primary"
                        >
                            <PiChartLineDuotone />
                        </span>
                        <div>
                            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Weekly Oil Quality Trend (%FFA &amp; %M&amp;I)
                            </h3>
                            <p className="text-xs text-gray-500">
                                Weekly averages across POST_PRODUCTION &amp; POST_CONSOLIDATION
                            </p>
                        </div>
                    </div>
                    {weeklyTrends.length === 0 ? (
                        <div className="flex h-[240px] items-center justify-center text-xs text-gray-400">
                            No weekly oil inspection trend data yet
                        </div>
                    ) : (
                        <ReactApexChart
                            type="line"
                            height={240}
                            options={oilChartOptions}
                            series={oilSeries}
                        />
                    )}
                </div>

                <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                    <div className="mb-2 flex items-center gap-2">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-success-subtle text-lg text-success"
                        >
                            <PiChartLineDuotone />
                        </span>
                        <div>
                            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                Weekly Crackling Moisture Trend (%Moisture)
                            </h3>
                            <p className="text-xs text-gray-500">
                                Weekly averages across CRACKLING lots
                            </p>
                        </div>
                    </div>
                    {weeklyTrends.length === 0 ? (
                        <div className="flex h-[240px] items-center justify-center text-xs text-gray-400">
                            No weekly crackling moisture trend data yet
                        </div>
                    ) : (
                        <ReactApexChart
                            type="area"
                            height={240}
                            options={moistureChartOptions}
                            series={moistureSeries}
                        />
                    )}
                </div>
            </div>

            {/* Specs Table */}
            <ErpDataTable
                data={specs}
                columns={columns}
                searchPlaceholder="Search specCode, stage, status..."
                emptyLabel="No QA specifications configured"
                toolbarActions={
                    canWrite ? (
                        <Button
                            size="sm"
                            variant="solid"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={openCreateSpec}
                        >
                            + Spec Version
                        </Button>
                    ) : undefined
                }
            />

            <CrudSlideDrawer
                open={drawerOpen}
                title={
                    editingSpec
                        ? `Edit ${editingSpec.specCode} v${editingSpec.specVersion}`
                        : 'New QA Spec Version'
                }
                icon={<PiSlidersDuotone />}
                submitLabel={editingSpec ? 'Save Spec' : 'Create Spec'}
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

                    <FormItem label="Spec Code" asterisk>
                        <Select<SelectOption>
                            isDisabled={Boolean(editingSpec)}
                            options={SPEC_CODE_OPTIONS}
                            value={
                                SPEC_CODE_OPTIONS.find(
                                    (o) => o.value === specCodeInput,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                if (opt) {
                                    setSpecCodeInput(
                                        opt.value as 'FG-OIL' | 'CK-MOIST',
                                    )
                                }
                            }}
                        />
                    </FormItem>

                    {specCodeInput === 'CK-MOIST' ? (
                        <FormItem label="Max Moisture (%)" asterisk>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                value={maxMoistureInput}
                                className="font-mono tabular-nums"
                                onChange={(e) =>
                                    setMaxMoistureInput(e.target.value)
                                }
                            />
                        </FormItem>
                    ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <FormItem label="Max %FFA" asterisk>
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={maxFfaInput}
                                    className="font-mono tabular-nums"
                                    onChange={(e) =>
                                        setMaxFfaInput(e.target.value)
                                    }
                                />
                            </FormItem>
                            <FormItem label="Max %MC" asterisk>
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={maxMcInput}
                                    className="font-mono tabular-nums"
                                    onChange={(e) =>
                                        setMaxMcInput(e.target.value)
                                    }
                                />
                            </FormItem>
                        </div>
                    )}

                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700 dark:text-gray-200">
                        <input
                            type="checkbox"
                            checked={activeInput}
                            onChange={(e) => setActiveInput(e.target.checked)}
                        />
                        Set as Active Spec Version
                    </label>
                </Form>
            </CrudSlideDrawer>
        </div>
    )
}
