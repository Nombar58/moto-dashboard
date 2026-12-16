'use client'

import {
    Suspense,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FormEvent,
    type ReactNode,
} from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
    PiArrowBendUpLeftDuotone,
    PiArrowBendUpRightDuotone,
    PiArrowRightDuotone,
    PiBuildingsDuotone,
    PiCheckCircleDuotone,
    PiClockDuotone,
    PiCylinderDuotone,
    PiFactoryDuotone,
    PiFileXlsDuotone,
    PiFlaskDuotone,
    PiGitForkDuotone,
    PiMagnifyingGlassDuotone,
    PiPackageDuotone,
    PiPathDuotone,
    PiQueueDuotone,
    PiShoppingCartSimpleDuotone,
    PiSnowflakeDuotone,
    PiTruckDuotone,
    PiUploadSimpleDuotone,
    PiUsersThreeDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Card from '@/components/ui/Card'
import Input from '@/components/ui/Input'
import Tag from '@/components/ui/Tag'
import {
    IconActionButton,
    KpiMetricCard,
    StatusPill,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'

type TraceDirection = 'BACKWARD' | 'FORWARD'

type TraceStage =
    | 'SUPPLIER'
    | 'RECEIVING'
    | 'REQUISITION'
    | 'BATCH'
    | 'FINISH_GOOD'
    | 'CONSOLIDATION'
    | 'CRACKLING'
    | 'PACKAGING'
    | 'DELIVERY'
    | 'SALES_ORDER'
    | 'CUSTOMER'

interface TraceNode {
    id: string
    stage: TraceStage
    code: string
    label: string
    timestamp: string | null
    kg?: number | null
    status?: string | null
    meta?: Record<string, unknown>
}

interface TraceEdge {
    id: string
    from: string
    to: string
    stage: string
    kg?: number | null
    at?: string | null
    label?: string
}

interface TraceGraph {
    direction: TraceDirection
    rootKey: string
    scopedToRole: string
    scopeMode: 'FULL' | 'RM_SO_ONLY'
    nodes: TraceNode[]
    edges: TraceEdge[]
    summary: {
        nodeCount: number
        edgeCount: number
        stagesPresent: TraceStage[]
        timeValid: boolean
        earliestAt: string | null
        latestAt: string | null
    }
}

interface TraceSearchMatch {
    code: string
    stage: TraceStage
    label: string
    recommendedDirection: TraceDirection
    timestamp: string | null
    subtitle?: string
}

const STAGE_ORDER: TraceStage[] = [
    'SUPPLIER',
    'RECEIVING',
    'REQUISITION',
    'BATCH',
    'FINISH_GOOD',
    'CONSOLIDATION',
    'CRACKLING',
    'PACKAGING',
    'DELIVERY',
    'SALES_ORDER',
    'CUSTOMER',
]

const STAGE_META: Record<
    TraceStage,
    { label: string; icon: ReactNode; accent: string }
> = {
    SUPPLIER: {
        label: 'Supplier',
        icon: <PiUsersThreeDuotone />,
        accent: 'bg-primary-subtle text-primary',
    },
    RECEIVING: {
        label: 'RM Lot',
        icon: <PiSnowflakeDuotone />,
        accent: 'bg-primary-subtle text-primary',
    },
    REQUISITION: {
        label: 'Requisition',
        icon: <PiQueueDuotone />,
        accent: 'bg-warning-subtle text-warning',
    },
    BATCH: {
        label: 'Batch',
        icon: <PiFactoryDuotone />,
        accent: 'bg-primary-subtle text-primary',
    },
    FINISH_GOOD: {
        label: 'Finish Good',
        icon: <PiCylinderDuotone />,
        accent: 'bg-success-subtle text-success',
    },
    CONSOLIDATION: {
        label: 'Consolidation',
        icon: <PiCylinderDuotone />,
        accent: 'bg-primary-subtle text-primary',
    },
    CRACKLING: {
        label: 'Crackling',
        icon: <PiFlaskDuotone />,
        accent: 'bg-warning-subtle text-warning',
    },
    PACKAGING: {
        label: 'Packaging',
        icon: <PiPackageDuotone />,
        accent: 'bg-primary-subtle text-primary',
    },
    DELIVERY: {
        label: 'Delivery',
        icon: <PiTruckDuotone />,
        accent: 'bg-success-subtle text-success',
    },
    SALES_ORDER: {
        label: 'Sales Order',
        icon: <PiShoppingCartSimpleDuotone />,
        accent: 'bg-primary-subtle text-primary',
    },
    CUSTOMER: {
        label: 'Customer',
        icon: <PiBuildingsDuotone />,
        accent: 'bg-success-subtle text-success',
    },
}

function inferDirection(key: string): TraceDirection {
    const upper = key.trim().toUpperCase()
    if (
        upper.startsWith('DN-') ||
        upper.startsWith('PK-') ||
        upper.startsWith('CL-') ||
        upper.startsWith('CK-') ||
        upper.startsWith('SO-')
    ) {
        return 'BACKWARD'
    }
    return 'FORWARD'
}

function formatTimestamp(iso: string | null): string {
    if (!iso) {
        return '—'
    }
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) {
        return '—'
    }
    return d.toISOString().slice(0, 16).replace('T', ' ')
}

function mapStatusPill(
    status?: string | null,
): 'PASS' | 'FAIL' | 'BACKDATED' | 'ACTIVE' | 'PENDING' | null {
    if (!status) return null
    const upper = status.toUpperCase()
    if (upper === 'PASS') return 'PASS'
    if (upper === 'FAIL') return 'FAIL'
    if (upper === 'BACKDATED') return 'BACKDATED'
    if (upper === 'ACTIVE') return 'ACTIVE'
    if (upper === 'OPEN' || upper === 'PENDING') return 'PENDING'
    return null
}

function TraceabilityExplorerInner() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const { session } = useContext(SessionContext)
    const initialQuery = searchParams.get('q') ?? ''

    const [query, setQuery] = useState(initialQuery)
    const [direction, setDirection] = useState<TraceDirection>(() =>
        inferDirection(initialQuery || 'DN-'),
    )
    const [graph, setGraph] = useState<TraceGraph | null>(null)
    const [matches, setMatches] = useState<TraceSearchMatch[]>([])
    const [loading, setLoading] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [replaying, setReplaying] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const lastAutoTracedRef = useRef<string | null>(null)

    const isSuperAdmin = session?.role === 'SUPER_ADMIN'
    const isPurchase = session?.role === 'PURCHASE'

    const runTrace = useCallback(
        async (targetKey: string, dir: TraceDirection) => {
            const trimmed = targetKey.trim()
            if (!trimmed) {
                return
            }

            setLoading(true)
            setError(null)
            setNotice(null)
            try {
                const endpoint =
                    dir === 'BACKWARD'
                        ? `/api/traceability/backward/${encodeURIComponent(trimmed)}`
                        : `/api/traceability/forward/${encodeURIComponent(trimmed)}`

                const res = await fetch(endpoint, { cache: 'no-store' })
                const json = (await res.json()) as {
                    ok?: boolean
                    data?: TraceGraph
                    error?: { message?: string }
                }

                if (!res.ok || !json.ok || !json.data) {
                    setGraph(null)
                    setError(
                        json.error?.message ??
                            `No traceability chain found for ${trimmed}`,
                    )
                    return
                }

                setGraph(json.data)
                setDirection(json.data.direction)
            } catch {
                setError('Unable to load traceability graph')
            } finally {
                setLoading(false)
            }
        },
        [],
    )

    const runSearch = useCallback(
        async (searchTerm: string) => {
            const trimmed = searchTerm.trim()
            if (!trimmed) {
                setMatches([])
                return
            }

            setLoading(true)
            setError(null)
            try {
                const res = await fetch(
                    `/api/traceability/search?q=${encodeURIComponent(trimmed)}`,
                    { cache: 'no-store' },
                )
                const json = (await res.json()) as {
                    ok?: boolean
                    data?: { matches: TraceSearchMatch[] }
                    error?: { message?: string }
                }
                if (!res.ok || !json.ok || !json.data) {
                    setError(json.error?.message ?? 'Search failed')
                    return
                }
                setMatches(json.data.matches)

                const exact = json.data.matches.find(
                    (m) => m.code.toUpperCase() === trimmed.toUpperCase(),
                )
                if (exact) {
                    await runTrace(exact.code, exact.recommendedDirection)
                }
            } catch {
                setError('Unable to search traceability records')
            } finally {
                setLoading(false)
            }
        },
        [runTrace],
    )

    useEffect(() => {
        const trimmed = initialQuery.trim()
        if (!trimmed || lastAutoTracedRef.current === trimmed) {
            return
        }
        lastAutoTracedRef.current = trimmed
        setQuery(trimmed)
        const inferred = inferDirection(trimmed)
        setDirection(inferred)
        void runTrace(trimmed, inferred)
    }, [initialQuery, runTrace])

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        const trimmed = query.trim()
        if (!trimmed) {
            return
        }
        const inferredDir = inferDirection(trimmed)
        setDirection(inferredDir)
        lastAutoTracedRef.current = trimmed
        router.replace(`/traceability?q=${encodeURIComponent(trimmed)}`)

        if (/^(DN|PK|CL|CK|SO|BT|RM|RQ|TH)-/i.test(trimmed)) {
            await runTrace(trimmed, inferredDir)
        } else {
            await runSearch(trimmed)
        }
    }

    const handleDownloadAuditReport = async () => {
        setExporting(true)
        setError(null)
        try {
            const res = await fetch('/api/import-export/audit-report')
            if (!res.ok) {
                setError('Unable to export audit report')
                return
            }
            const blob = await res.blob()
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = 'MotoFood_Traceability_Audit_Report.xlsx'
            document.body.appendChild(a)
            a.click()
            a.remove()
            URL.revokeObjectURL(url)
            setNotice('Audit report downloaded.')
        } catch {
            setError('Unable to export audit report')
        } finally {
            setExporting(false)
        }
    }

    const handleDownloadHistoryReplay = async () => {
        setExporting(true)
        setError(null)
        try {
            const res = await fetch('/api/import-export/history-replay')
            if (!res.ok) {
                setError('Unable to export 26-sheet workbook')
                return
            }
            const blob = await res.blob()
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = 'MotoFood_History_Replay_26Sheets.xlsx'
            document.body.appendChild(a)
            a.click()
            a.remove()
            URL.revokeObjectURL(url)
            setNotice('26-sheet History Replay workbook downloaded.')
        } catch {
            setError('Unable to export 26-sheet workbook')
        } finally {
            setExporting(false)
        }
    }

    const handleUploadHistoryReplay = async (file: File | undefined) => {
        if (!file) return
        setReplaying(true)
        setError(null)
        setNotice(null)
        try {
            const formData = new FormData()
            formData.append('file', file)
            const res = await fetch('/api/import-export/history-replay', {
                method: 'POST',
                body: formData,
            })
            const json = (await res.json()) as {
                ok?: boolean
                error?: { message?: string }
            }
            if (!res.ok || !json.ok) {
                setError(json.error?.message ?? 'History replay import failed')
                return
            }
            setNotice('26-sheet Excel history replay imported successfully.')
        } catch {
            setError('History replay import failed')
        } finally {
            setReplaying(false)
        }
    }

    const groupedStages = useMemo(() => {
        if (!graph) {
            return []
        }
        const byStage = new Map<TraceStage, TraceNode[]>()
        for (const node of graph.nodes) {
            const list = byStage.get(node.stage) ?? []
            list.push(node)
            byStage.set(node.stage, list)
        }
        const ordered =
            graph.direction === 'BACKWARD'
                ? [...STAGE_ORDER].reverse()
                : STAGE_ORDER

        return ordered
            .filter((stage) => byStage.has(stage))
            .map((stage) => ({
                stage,
                nodes: byStage.get(stage)!,
            }))
    }, [graph])

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                    >
                        <PiGitForkDuotone />
                    </span>
                    <div>
                        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                                Traceability Explorer
                            </h1>
                            {(isPurchase || graph?.scopeMode === 'RM_SO_ONLY') && (
                                <Tag className="font-mono text-xs">
                                    RM-SO Scope
                                </Tag>
                            )}
                        </div>
                        <p className="text-xs text-gray-500">
                            End-to-end FIFO chain across Supplier, RM, Batch,
                            Consolidation, Packaging, and Delivery
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <IconActionButton
                        icon={<PiFileXlsDuotone />}
                        label="Export Audit Report"
                        tone="success"
                        disabled={exporting}
                        onClick={handleDownloadAuditReport}
                    />
                    {isSuperAdmin && (
                        <>
                            <IconActionButton
                                icon={<PiFileXlsDuotone />}
                                label="Export 26-Sheet Replay Workbook"
                                tone="primary"
                                disabled={exporting}
                                onClick={handleDownloadHistoryReplay}
                            />
                            <label className="inline-flex cursor-pointer items-center">
                                <input
                                    type="file"
                                    accept=".xlsx"
                                    className="sr-only"
                                    aria-label="Import 26-Sheet Replay Workbook"
                                    disabled={replaying}
                                    onChange={(e) =>
                                        void handleUploadHistoryReplay(
                                            e.target.files?.[0],
                                        )
                                    }
                                />
                                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/20 bg-primary-subtle px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-white">
                                    <PiUploadSimpleDuotone
                                        aria-hidden="true"
                                        className="text-base"
                                    />
                                    <span>
                                        {replaying ? 'Importing...' : 'Replay'}
                                    </span>
                                </span>
                            </label>
                        </>
                    )}
                </div>
            </div>

            <Card className="border border-gray-200 dark:border-gray-700">
                <form
                    onSubmit={handleSubmit}
                    className="flex flex-wrap items-center gap-3"
                >
                    <div className="w-full min-w-0 flex-1 sm:min-w-[260px]">
                        <Input
                            type="search"
                            value={query}
                            placeholder="DN-260703-01 / SO- / CL- / BT- / RM- / PK- / CK- / TH-"
                            aria-label="Search lot or document code"
                            className="font-mono text-sm"
                            prefix={
                                <PiMagnifyingGlassDuotone
                                    aria-hidden="true"
                                    className="text-lg text-gray-400"
                                />
                            }
                            onChange={(e) => setQuery(e.target.value)}
                        />
                    </div>
                    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                        <Button
                            type="button"
                            size="sm"
                            variant={
                                direction === 'BACKWARD' ? 'solid' : 'default'
                            }
                            icon={
                                <PiArrowBendUpLeftDuotone aria-hidden="true" />
                            }
                            onClick={() => {
                                setDirection('BACKWARD')
                                if (query.trim()) {
                                    void runTrace(query, 'BACKWARD')
                                }
                            }}
                        >
                            Backward
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={
                                direction === 'FORWARD' ? 'solid' : 'default'
                            }
                            icon={
                                <PiArrowBendUpRightDuotone aria-hidden="true" />
                            }
                            onClick={() => {
                                setDirection('FORWARD')
                                if (query.trim()) {
                                    void runTrace(query, 'FORWARD')
                                }
                            }}
                        >
                            Forward
                        </Button>
                        <Button
                            type="submit"
                            size="sm"
                            variant="solid"
                            loading={loading}
                            icon={<PiPathDuotone aria-hidden="true" />}
                        >
                            Trace
                        </Button>
                    </div>
                </form>

                {matches.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-200 pt-3 dark:border-gray-700">
                        <span className="text-xs font-semibold text-gray-500">
                            Matches:
                        </span>
                        {matches.slice(0, 10).map((m) => (
                            <button
                                key={`${m.stage}:${m.code}`}
                                type="button"
                                onClick={() => {
                                    setQuery(m.code)
                                    setDirection(m.recommendedDirection)
                                    void runTrace(
                                        m.code,
                                        m.recommendedDirection,
                                    )
                                }}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 font-mono text-xs text-gray-700 transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-200 dark:hover:border-primary dark:hover:bg-primary-subtle dark:hover:text-primary"
                            >
                                <span aria-hidden="true">
                                    {STAGE_META[m.stage].icon}
                                </span>
                                <span>{m.code}</span>
                            </button>
                        ))}
                    </div>
                )}
            </Card>

            {error && (
                <Alert showIcon type="danger">
                    <span>{error}</span>
                </Alert>
            )}

            {notice && (
                <Alert showIcon type="success">
                    <span>{notice}</span>
                </Alert>
            )}

            {graph && (
                <>
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                        <KpiMetricCard
                            icon={<PiGitForkDuotone />}
                            label="Trace Nodes"
                            value={graph.summary.nodeCount}
                            tone="primary"
                        />
                        <KpiMetricCard
                            icon={<PiPathDuotone />}
                            label="Trace Links"
                            value={graph.summary.edgeCount}
                            tone="neutral"
                        />
                        <KpiMetricCard
                            icon={
                                graph.summary.timeValid ? (
                                    <PiCheckCircleDuotone />
                                ) : (
                                    <PiWarningCircleDuotone />
                                )
                            }
                            label="Chronology"
                            value={graph.summary.timeValid ? 'VALID' : 'CHECK'}
                            tone={graph.summary.timeValid ? 'success' : 'warning'}
                        />
                        <KpiMetricCard
                            icon={<PiClockDuotone />}
                            label="Direction"
                            value={graph.direction}
                            tone="primary"
                        />
                    </div>

                    <div className="flex items-stretch gap-3 overflow-x-auto overscroll-x-contain pb-2 [-webkit-overflow-scrolling:touch]">
                        {groupedStages.map((group, idx) => {
                            const meta = STAGE_META[group.stage]
                            return (
                                <div
                                    key={group.stage}
                                    className="flex items-stretch gap-3"
                                >
                                    <div className="w-[82vw] max-w-[280px] shrink-0 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800 sm:w-64">
                                        <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2 dark:border-gray-700">
                                            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                                                <span
                                                    aria-hidden="true"
                                                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-base ${meta.accent}`}
                                                >
                                                    {meta.icon}
                                                </span>
                                                <span className="text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-200">
                                                    {meta.label}
                                                </span>
                                            </div>
                                            <Tag className="font-mono text-xs tabular-nums">
                                                {group.nodes.length}
                                            </Tag>
                                        </div>

                                        <div className="space-y-2">
                                            {group.nodes.map((node) => {
                                                const pill = mapStatusPill(
                                                    node.status,
                                                )
                                                return (
                                                    <div
                                                        key={node.id}
                                                        className="rounded-lg border border-gray-200 bg-gray-50/70 p-2.5 dark:border-gray-700 dark:bg-gray-900/40"
                                                    >
                                                        <div className="flex items-center justify-between gap-1">
                                                            <span className="truncate font-mono text-xs font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                                                {node.code}
                                                            </span>
                                                            <IconActionButton
                                                                icon={
                                                                    <PiPathDuotone />
                                                                }
                                                                label={`Trace ${node.code}`}
                                                                onClick={() => {
                                                                    setQuery(
                                                                        node.code,
                                                                    )
                                                                    const nextDir =
                                                                        inferDirection(
                                                                            node.code,
                                                                        )
                                                                    setDirection(
                                                                        nextDir,
                                                                    )
                                                                    void runTrace(
                                                                        node.code,
                                                                        nextDir,
                                                                    )
                                                                }}
                                                            />
                                                        </div>
                                                        <div className="mt-1 truncate text-xs text-gray-600 dark:text-gray-300">
                                                            {node.label}
                                                        </div>
                                                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-gray-500">
                                                            <span className="font-mono tabular-nums">
                                                                {typeof node.kg ===
                                                                'number'
                                                                    ? `${node.kg.toLocaleString()} kg`
                                                                    : '—'}
                                                            </span>
                                                            <span className="font-mono tabular-nums">
                                                                {formatTimestamp(
                                                                    node.timestamp,
                                                                )}
                                                            </span>
                                                        </div>
                                                        {pill && (
                                                            <div className="mt-2">
                                                                <StatusPill
                                                                    status={pill}
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </div>
                                    {idx < groupedStages.length - 1 && (
                                        <div
                                            aria-hidden="true"
                                            className="flex items-center text-xl text-gray-400"
                                        >
                                            <PiArrowRightDuotone />
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </>
            )}

            {!graph && !loading && !error && (
                <Card className="border border-dashed border-gray-300 text-center dark:border-gray-700">
                    <div className="flex flex-col items-center gap-2 py-8">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-subtle text-2xl text-primary"
                        >
                            <PiGitForkDuotone />
                        </span>
                        <div className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                            Enter a Lot or Document Code to Trace
                        </div>
                        <div className="font-mono text-xs text-gray-500">
                            DN-260703-01 · SO-260702-01 · CL-260610-01 ·
                            BT-260610-01 · RM-260401-01 · TH-MCY
                        </div>
                    </div>
                </Card>
            )}
        </div>
    )
}

export default function TraceabilityPage() {
    return (
        <Suspense
            fallback={
                <div className="mx-auto w-full min-w-0 max-w-[1440px] p-4 text-sm text-gray-500">
                    Loading Traceability Explorer...
                </div>
            }
        >
            <TraceabilityExplorerInner />
        </Suspense>
    )
}
