'use client'

import { useCallback, useContext, useEffect, useState } from 'react'
import {
    PiArrowsClockwiseDuotone,
    PiCertificateDuotone,
    PiChartLineDuotone,
    PiCheckCircleDuotone,
    PiClockDuotone,
    PiFlaskDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Tabs from '@/components/ui/Tabs'
import {
    AuditReasonDialog,
    IconActionButton,
    KpiMetricCard,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'
import { InspectionsTab } from './_components/InspectionsTab'
import { AnalyticsSpecsTab } from './_components/AnalyticsSpecsTab'
import { CoaTab } from './_components/CoaTab'
import { CoaPrintModal } from './_components/CoaPrintModal'
import {
    extractApiErrorMessage,
    type AuditDialogRequest,
    type CoaCertificateRow,
    type CoaFormOptions,
    type PrintableCoaData,
    type QaInspectionOptions,
    type QaInspectionRow,
    type QaSpecRow,
    type QaSummaryData,
    type QaTabKey,
} from './_components/qa-utils'

const { TabNav, TabList, TabContent } = Tabs

const EMPTY_INSPECTION_OPTIONS: QaInspectionOptions = {
    finishGoods: [],
    consolidations: [],
    cracklingLots: [],
    specs: [],
}

const EMPTY_COA_OPTIONS: CoaFormOptions = {
    deliveries: [],
    consolidations: [],
    packages: [],
    cracklingLots: [],
    customers: [],
    products: [],
    specs: [],
}

export default function QaPage() {
    const { session } = useContext(SessionContext)
    const canWrite =
        session?.role === 'QA' || session?.role === 'SUPER_ADMIN'

    const [activeTab, setActiveTab] = useState<QaTabKey>('inspections')
    const [loading, setLoading] = useState(true)
    const [pageError, setPageError] = useState<string | null>(null)
    const [actionMessage, setActionMessage] = useState<string | null>(null)

    const [inspections, setInspections] = useState<QaInspectionRow[]>([])
    const [inspectionOptions, setInspectionOptions] =
        useState<QaInspectionOptions>(EMPTY_INSPECTION_OPTIONS)
    const [summary, setSummary] = useState<QaSummaryData | null>(null)
    const [specs, setSpecs] = useState<QaSpecRow[]>([])
    const [certificates, setCertificates] = useState<CoaCertificateRow[]>([])
    const [coaOptions, setCoaOptions] =
        useState<CoaFormOptions>(EMPTY_COA_OPTIONS)

    const [printingCoa, setPrintingCoa] = useState<PrintableCoaData | null>(
        null,
    )

    const [auditReq, setAuditReq] = useState<AuditDialogRequest | null>(null)
    const [auditSubmitting, setAuditSubmitting] = useState(false)

    const loadAll = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
            const [inspRes, sumRes, specRes, coaRes] = await Promise.all([
                fetch('/api/qa/inspections?includeOptions=1&pageSize=200'),
                fetch('/api/qa/summary'),
                fetch('/api/qa/specs'),
                fetch('/api/qa/coa?includeOptions=1&pageSize=200'),
            ])

            const [inspJson, sumJson, specJson, coaJson] = await Promise.all([
                inspRes.json(),
                sumRes.json(),
                specRes.json(),
                coaRes.json(),
            ])

            if (!inspRes.ok || !inspJson.ok) {
                setPageError(
                    extractApiErrorMessage(
                        inspJson,
                        'Failed to load QA inspections',
                    ),
                )
                return
            }

            setInspections(
                Array.isArray(inspJson.data?.inspections)
                    ? inspJson.data.inspections
                    : [],
            )
            setInspectionOptions(
                inspJson.data?.options ?? EMPTY_INSPECTION_OPTIONS,
            )

            if (sumRes.ok && sumJson.ok) {
                setSummary(sumJson.data ?? null)
            }
            if (specRes.ok && specJson.ok) {
                setSpecs(Array.isArray(specJson.data) ? specJson.data : [])
            }
            if (coaRes.ok && coaJson.ok) {
                setCertificates(
                    Array.isArray(coaJson.data?.certificates)
                        ? coaJson.data.certificates
                        : [],
                )
                setCoaOptions(coaJson.data?.options ?? EMPTY_COA_OPTIONS)
            }
        } catch {
            setPageError('Network error while loading QA data')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void loadAll()
    }, [loadAll])

    const handlePrintCoa = useCallback(async (coaNo: string) => {
        setPageError(null)
        try {
            const res = await fetch(
                `/api/qa/coa/${encodeURIComponent(coaNo)}/print`,
            )
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setPageError(
                    extractApiErrorMessage(
                        json,
                        `Failed to load printable COA ${coaNo}`,
                    ),
                )
                return
            }
            setPrintingCoa(json.data as PrintableCoaData)
        } catch {
            setPageError('Network error while loading printable COA')
        }
    }, [])

    const kpis = summary?.kpis

    return (
        <>
            <div
                className={
                    printingCoa
                        ? 'no-print mx-auto w-full min-w-0 max-w-[1440px] space-y-4'
                        : 'mx-auto w-full min-w-0 max-w-[1440px] space-y-4'
                }
            >
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                        >
                            <PiFlaskDuotone />
                        </span>
                        <div>
                            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                                QA &amp; Certificates (COA)
                            </h1>
                            <p className="text-xs text-gray-500">
                                Lab Inspections • Retest Chains • Specs &amp; Trends • A4 COA
                            </p>
                        </div>
                    </div>

                    <IconActionButton
                        icon={<PiArrowsClockwiseDuotone />}
                        label="Refresh QA data"
                        disabled={loading}
                        onClick={() => void loadAll()}
                    />
                </div>

                {pageError && (
                    <Alert
                        showIcon
                        closable
                        type="danger"
                        onClose={() => setPageError(null)}
                    >
                        {pageError}
                    </Alert>
                )}

                {actionMessage && (
                    <Alert
                        showIcon
                        closable
                        type="success"
                        onClose={() => setActionMessage(null)}
                    >
                        {actionMessage}
                    </Alert>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <KpiMetricCard
                        icon={<PiClockDuotone />}
                        label="Pending QA"
                        value={String(kpis?.pendingQueueCount ?? 0)}
                        unit="FG / CK lots"
                        tone="warning"
                    />
                    <KpiMetricCard
                        icon={<PiCheckCircleDuotone />}
                        label="Pass Rate"
                        value={
                            kpis?.passRatePct != null
                                ? kpis.passRatePct.toFixed(1)
                                : '—'
                        }
                        unit={
                            kpis
                                ? `% (${kpis.passCount}/${kpis.totalInspections})`
                                : '%'
                        }
                        tone="success"
                    />
                    <KpiMetricCard
                        icon={<PiFlaskDuotone />}
                        label="Avg %FFA"
                        value={
                            kpis?.avgFfaPct != null
                                ? kpis.avgFfaPct.toFixed(2)
                                : '—'
                        }
                        unit="%"
                        tone="primary"
                    />
                    <KpiMetricCard
                        icon={<PiCertificateDuotone />}
                        label="Issued COAs"
                        value={String(kpis?.totalCoaCount ?? certificates.length)}
                        unit={`${kpis?.pendingCoaCount ?? 0} pending DN`}
                        tone="neutral"
                    />
                </div>

                <Tabs
                    value={activeTab}
                    onChange={(val) => setActiveTab(val as QaTabKey)}
                >
                    <TabList>
                        <TabNav
                            value="inspections"
                            icon={<PiFlaskDuotone aria-hidden="true" />}
                        >
                            Inspections &amp; Queue
                        </TabNav>
                        <TabNav
                            value="analytics"
                            icon={<PiChartLineDuotone aria-hidden="true" />}
                        >
                            Analytics &amp; Specs
                        </TabNav>
                        <TabNav
                            value="coa"
                            icon={<PiCertificateDuotone aria-hidden="true" />}
                        >
                            Certificates (COA)
                        </TabNav>
                    </TabList>

                    <div className="pt-4">
                        <TabContent value="inspections">
                            <InspectionsTab
                                canWrite={canWrite}
                                inspections={inspections}
                                options={inspectionOptions}
                                pendingFinishGoods={
                                    summary?.pendingQueue.finishGoods ?? []
                                }
                                pendingConsolidations={
                                    summary?.pendingQueue.consolidations ?? []
                                }
                                consolidationAverages={
                                    summary?.consolidationAverages ?? []
                                }
                                pendingCracklingLots={
                                    summary?.pendingQueue.cracklingLots ?? []
                                }
                                onDataChanged={() => void loadAll()}
                                onActionMessage={setActionMessage}
                                onPageError={setPageError}
                                onOpenAuditDialog={setAuditReq}
                                onCloseAuditDialog={() => setAuditReq(null)}
                                onSetAuditSubmitting={setAuditSubmitting}
                            />
                        </TabContent>

                        <TabContent value="analytics">
                            <AnalyticsSpecsTab
                                canWrite={canWrite}
                                weeklyTrends={summary?.weeklyTrends ?? []}
                                specs={specs}
                                onDataChanged={() => void loadAll()}
                                onActionMessage={setActionMessage}
                                onOpenAuditDialog={setAuditReq}
                                onCloseAuditDialog={() => setAuditReq(null)}
                                onSetAuditSubmitting={setAuditSubmitting}
                            />
                        </TabContent>

                        <TabContent value="coa">
                            <CoaTab
                                canWrite={canWrite}
                                certificates={certificates}
                                pendingCoaDeliveries={
                                    summary?.pendingCoaDeliveries ?? []
                                }
                                options={coaOptions}
                                onDataChanged={() => void loadAll()}
                                onActionMessage={setActionMessage}
                                onPageError={setPageError}
                                onPrintCoa={(coaNo) =>
                                    void handlePrintCoa(coaNo)
                                }
                                onOpenAuditDialog={setAuditReq}
                                onCloseAuditDialog={() => setAuditReq(null)}
                                onSetAuditSubmitting={setAuditSubmitting}
                            />
                        </TabContent>
                    </div>
                </Tabs>

                <AuditReasonDialog
                    open={Boolean(auditReq)}
                    title={auditReq?.title ?? 'Confirm Action'}
                    confirmLabel={auditReq?.confirmLabel ?? 'Confirm'}
                    submitting={auditSubmitting}
                    onCancel={() => {
                        if (!auditSubmitting) setAuditReq(null)
                    }}
                    onConfirm={(reason) => {
                        if (auditReq) {
                            void auditReq.onConfirm(reason)
                        }
                    }}
                />
            </div>

            {printingCoa && (
                <CoaPrintModal
                    coa={printingCoa}
                    onClose={() => setPrintingCoa(null)}
                />
            )}
        </>
    )
}
