'use client'

import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
    PiArrowsClockwiseDuotone,
    PiClockCounterClockwiseDuotone,
    PiCylinderDuotone,
    PiFactoryDuotone,
    PiGaugeDuotone,
    PiPackageDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Tabs from '@/components/ui/Tabs'
import {
    AuditReasonDialog,
    IconActionButton,
    KpiMetricCard,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'
import { useUrlTabState } from '@/utils/hooks/useUrlTabState'
import { notifyPendingWorkUpdated } from '@/utils/pendingWork'
import { BatchesTab } from './_components/BatchesTab'
import { BackdatedEntryTab } from './_components/BackdatedEntryTab'
import { FinishGoodsCracklingTab } from './_components/FinishGoodsCracklingTab'
import { ConsolidationsTab } from './_components/ConsolidationsTab'
import {
    extractApiErrorMessage,
    formatKg,
    round2,
    round3,
    type AuditDialogRequest,
    type AvailablePutAwayOption,
    type AvailableRequisitionOption,
    type BatchRow,
    type ConsolidationRow,
    type CracklingLotRow,
    type FinishGoodRow,
    type ProductOption,
    type ProductionTabKey,
    type RawMaterialOption,
    type TankOption,
} from './_components/production-utils'

const { TabNav, TabList, TabContent } = Tabs

const PRODUCTION_TABS: readonly ProductionTabKey[] = [
    'batches',
    'backdated',
    'finish-goods-crackling',
    'consolidations',
]

export default function ProductionPage() {
    const { session } = useContext(SessionContext)
    const canWrite =
        session?.role === 'PRODUCTION' || session?.role === 'SUPER_ADMIN'

    const [activeTab, setActiveTab] = useUrlTabState<ProductionTabKey>(
        PRODUCTION_TABS,
        'batches',
    )
    const [loading, setLoading] = useState(true)
    const [pageError, setPageError] = useState<string | null>(null)
    const [actionMessage, setActionMessage] = useState<string | null>(null)

    const [batches, setBatches] = useState<BatchRow[]>([])
    const [finishGoods, setFinishGoods] = useState<FinishGoodRow[]>([])
    const [cracklingLots, setCracklingLots] = useState<CracklingLotRow[]>([])
    const [consolidations, setConsolidations] = useState<ConsolidationRow[]>([])

    const [rawMaterials, setRawMaterials] = useState<RawMaterialOption[]>([])
    const [tanks, setTanks] = useState<TankOption[]>([])
    const [products, setProducts] = useState<ProductOption[]>([])
    const [availableRequisitions, setAvailableRequisitions] = useState<
        AvailableRequisitionOption[]
    >([])
    const [availablePutAways, setAvailablePutAways] = useState<
        AvailablePutAwayOption[]
    >([])

    const [preselectedBatchNo, setPreselectedBatchNo] = useState<string | null>(
        null,
    )

    // Audit Reason Dialog state
    const [auditReq, setAuditReq] = useState<AuditDialogRequest | null>(null)
    const [auditSubmitting, setAuditSubmitting] = useState(false)

    const loadAll = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
            const [batchRes, fgRes, ckRes, clRes] = await Promise.all([
                fetch('/api/production/batches?includeOptions=1&pageSize=200'),
                fetch('/api/production/finish-goods?pageSize=200'),
                fetch('/api/production/crackling-lots?pageSize=200'),
                fetch(
                    '/api/production/consolidations?includeOptions=1&pageSize=200',
                ),
            ])

            const [batchJson, fgJson, ckJson, clJson] = await Promise.all([
                batchRes.json(),
                fgRes.json(),
                ckRes.json(),
                clRes.json(),
            ])

            if (!batchRes.ok || !batchJson.ok) {
                setPageError(
                    extractApiErrorMessage(
                        batchJson,
                        'Failed to load production batches',
                    ),
                )
                return
            }

            setBatches(
                Array.isArray(batchJson.data?.batches)
                    ? batchJson.data.batches
                    : [],
            )
            setRawMaterials(
                Array.isArray(batchJson.data?.options?.rawMaterials)
                    ? batchJson.data.options.rawMaterials
                    : [],
            )
            setTanks(
                Array.isArray(batchJson.data?.options?.tanks)
                    ? batchJson.data.options.tanks
                    : [],
            )
            setProducts(
                Array.isArray(batchJson.data?.options?.products)
                    ? batchJson.data.options.products
                    : [],
            )
            setAvailableRequisitions(
                Array.isArray(batchJson.data?.options?.availableRequisitions)
                    ? batchJson.data.options.availableRequisitions
                    : [],
            )

            if (fgRes.ok && fgJson.ok) {
                setFinishGoods(Array.isArray(fgJson.data) ? fgJson.data : [])
            }
            if (ckRes.ok && ckJson.ok) {
                setCracklingLots(Array.isArray(ckJson.data) ? ckJson.data : [])
            }
            if (clRes.ok && clJson.ok) {
                setConsolidations(
                    Array.isArray(clJson.data?.consolidations)
                        ? clJson.data.consolidations
                        : [],
                )
                setAvailablePutAways(
                    Array.isArray(clJson.data?.options?.availablePutAways)
                        ? clJson.data.options.availablePutAways
                        : [],
                )
            }
        } catch {
            setPageError('Network error while loading production data')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void loadAll()
    }, [loadAll])

    const kpis = useMemo(() => {
        const backdatedCount = batches.filter((b) => b.isBackdated).length
        const unrecordedCount = batches.filter((b) => !b.finishGood).length
        const yieldSamples = batches
            .map((b) => b.yieldPct)
            .filter((y): y is number => y !== null)
        const avgYieldPct =
            yieldSamples.length > 0
                ? round2(
                      yieldSamples.reduce((sum, y) => sum + y, 0) /
                          yieldSamples.length,
                  )
                : null
        const clRemainingKg = round3(
            consolidations.reduce((sum, c) => sum + Number(c.remainingKg), 0),
        )
        return {
            totalBatches: batches.length,
            backdatedCount,
            unrecordedCount,
            avgYieldPct,
            clRemainingKg,
        }
    }, [batches, consolidations])

    const handleDataChanged = useCallback(() => {
        void loadAll()
        notifyPendingWorkUpdated()
    }, [loadAll])

    const handleStartBackdatedForBatch = useCallback((batchNo: string) => {
        setPreselectedBatchNo(batchNo)
        setActiveTab('backdated')
    }, [])

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                    >
                        <PiFactoryDuotone />
                    </span>
                    <div>
                        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                            Production
                        </h1>
                        <p className="text-xs text-gray-500">
                            Batches, Auto-RQ, Backdated Paper Entry, Crackling &amp; Tank Consolidations
                        </p>
                    </div>
                </div>

                <IconActionButton
                    icon={<PiArrowsClockwiseDuotone />}
                    label="Refresh production data"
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
                    icon={<PiFactoryDuotone />}
                    label="Batches"
                    value={String(kpis.totalBatches)}
                    unit={`${kpis.unrecordedCount} pending`}
                    tone="primary"
                />
                <KpiMetricCard
                    icon={<PiClockCounterClockwiseDuotone />}
                    label="Backdated"
                    value={String(kpis.backdatedCount)}
                    unit="paper logs"
                    tone="warning"
                />
                <KpiMetricCard
                    icon={<PiGaugeDuotone />}
                    label="Avg Oil Yield"
                    value={
                        kpis.avgYieldPct !== null
                            ? kpis.avgYieldPct.toFixed(1)
                            : '—'
                    }
                    unit="%"
                    tone="success"
                />
                <KpiMetricCard
                    icon={<PiCylinderDuotone />}
                    label="Active CL Oil"
                    value={formatKg(kpis.clRemainingKg)}
                    unit="kg"
                    tone="neutral"
                />
            </div>

            <Tabs
                value={activeTab}
                onChange={(val) => setActiveTab(val as ProductionTabKey)}
            >
                <TabList>
                    <TabNav
                        value="batches"
                        icon={<PiFactoryDuotone aria-hidden="true" />}
                    >
                        Batches &amp; RQ
                    </TabNav>
                    <TabNav
                        value="backdated"
                        icon={
                            <PiClockCounterClockwiseDuotone aria-hidden="true" />
                        }
                    >
                        Backdated Paper Entry
                    </TabNav>
                    <TabNav
                        value="finish-goods-crackling"
                        icon={<PiPackageDuotone aria-hidden="true" />}
                    >
                        Finish Goods &amp; Crackling
                    </TabNav>
                    <TabNav
                        value="consolidations"
                        icon={<PiCylinderDuotone aria-hidden="true" />}
                    >
                        Consolidations (CL)
                    </TabNav>
                </TabList>

                <div className="pt-4">
                    <TabContent value="batches">
                        <BatchesTab
                            canWrite={canWrite}
                            batches={batches}
                            rawMaterials={rawMaterials}
                            tanks={tanks}
                            availableRequisitions={availableRequisitions}
                            onDataChanged={handleDataChanged}
                            onActionMessage={setActionMessage}
                            onPageError={setPageError}
                            onStartBackdatedForBatch={
                                handleStartBackdatedForBatch
                            }
                            onOpenAuditDialog={setAuditReq}
                            onCloseAuditDialog={() => setAuditReq(null)}
                            onSetAuditSubmitting={setAuditSubmitting}
                        />
                    </TabContent>

                    <TabContent value="backdated">
                        <BackdatedEntryTab
                            canWrite={canWrite}
                            batches={batches}
                            tanks={tanks}
                            products={products}
                            cracklingLots={cracklingLots}
                            preselectedBatchNo={preselectedBatchNo}
                            onClearPreselectedBatch={() =>
                                setPreselectedBatchNo(null)
                            }
                            onDataChanged={handleDataChanged}
                            onActionMessage={setActionMessage}
                        />
                    </TabContent>

                    <TabContent value="finish-goods-crackling">
                        <FinishGoodsCracklingTab
                            canWrite={canWrite}
                            batches={batches}
                            finishGoods={finishGoods}
                            cracklingLots={cracklingLots}
                            products={products}
                            onDataChanged={handleDataChanged}
                            onActionMessage={setActionMessage}
                            onPageError={setPageError}
                            onOpenAuditDialog={setAuditReq}
                            onCloseAuditDialog={() => setAuditReq(null)}
                            onSetAuditSubmitting={setAuditSubmitting}
                        />
                    </TabContent>

                    <TabContent value="consolidations">
                        <ConsolidationsTab
                            canWrite={canWrite}
                            consolidations={consolidations}
                            tanks={tanks}
                            availablePutAways={availablePutAways}
                            onDataChanged={handleDataChanged}
                            onActionMessage={setActionMessage}
                            onPageError={setPageError}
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
    )
}
