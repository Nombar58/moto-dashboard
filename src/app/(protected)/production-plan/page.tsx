'use client'

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiArrowsClockwiseDuotone,
    PiCalculatorDuotone,
    PiCalendarCheckDuotone,
    PiCheckCircleDuotone,
    PiCylinderDuotone,
    PiFactoryDuotone,
    PiFloppyDiskDuotone,
    PiLinkDuotone,
    PiPencilSimpleDuotone,
    PiPlayDuotone,
    PiPlusCircleDuotone,
    PiShoppingCartSimpleDuotone,
    PiSnowflakeDuotone,
    PiTrashDuotone,
    PiTruckDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Card from '@/components/ui/Card'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import Tabs from '@/components/ui/Tabs'
import Tag from '@/components/ui/Tag'
import { Form, FormItem } from '@/components/ui/Form'
import {
    AuditReasonDialog,
    CrudSlideDrawer,
    ErpDataTable,
    IconActionButton,
    KpiMetricCard,
    StatusPill,
    WorkflowActionBanner,
    type StatusPillType,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'
import { useUrlTabState } from '@/utils/hooks/useUrlTabState'
import { notifyPendingWorkUpdated } from '@/utils/pendingWork'
import {
    DailyPlanningCalendar,
    type CalendarDailyTarget,
} from './_components/DailyPlanningCalendar'

type PlanStatus = 'DRAFT' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
type PlanItemStatus = 'PLANNED' | 'SHORTAGE' | 'CONVERTED' | 'CANCELLED'
type ProcurementStatus = 'PLANNED' | 'ORDERED' | 'RECEIVED' | 'CANCELLED'

interface ProductionPlanItemRow {
    id: number
    planNo: string
    soNumber: string
    targetDeliveryDate: string
    plannedBatchDate: string
    neededOilKg: string | number
    plannedRmKg: string | number
    linkedBatchNo: string | null
    status: PlanItemStatus
    salesOrder?: {
        soNumber: string
        customerCode: string
        status: string
    } | null
    linkedBatch?: {
        batchNo: string
        batchDate: string
        requisitionNo: string
        batchType: string
    } | null
}

interface ProcurementRow {
    id: number
    planNo: string
    rawMaterialSku: string
    supplierCode: string | null
    expectedArrivalDate: string
    plannedKg: string | number
    status: ProcurementStatus
    linkedReceivingNo: string | null
    plan?: {
        planNo: string
        planDate: string
        status: PlanStatus
    } | null
    rawMaterial?: {
        sku: string
        name: string
    } | null
    supplier?: {
        code: string
        name: string
    } | null
}

interface ProductionPlanRow {
    planNo: string
    planDate: string
    targetYieldPct: string | number
    status: PlanStatus
    note: string | null
    creator?: {
        id: number
        fullName: string
        email: string
    } | null
    items: ProductionPlanItemRow[]
    procurementPlans: ProcurementRow[]
}

interface MrpSummary {
    openSoKg: number
    readyOilKg: number
    unpackagedPkgKg: number
    consolidationRemainingKg: number
    unconsolidatedTankKg: number
    currentRmStockKg: number
    targetYieldRate: number
    targetYieldPct: number
    batchSizeRmKg: number
    leadTimeDays: number
    productionLeadDays: number
    rawMaterialSku: string
}

interface MrpSimulationResult {
    netOilToProduceKg: number
    estimatedBatches: number
    requiredRmKg: number
    rmNetShortageKg: number
    planItems: Array<{
        soNumber: string
        targetDeliveryDate: string
        plannedBatchDate: string
        neededOilKg: number
        plannedRmKg: number
    }>
    procurementSuggestions: Array<{
        rawMaterialSku: string
        expectedArrivalDate: string
        plannedKg: number
    }>
}

interface LookupOptions {
    salesOrders: Array<{
        soNumber: string
        customerCode: string
        customerName?: string
        targetDeliveryDate: string
        openOilKg: number
    }>
    rawMaterials: Array<{
        sku: string
        name: string
        category: string
    }>
    suppliers: Array<{
        code: string
        name: string
        province: string | null
    }>
}

interface DraftPlanItem {
    id?: number
    soNumber: string
    targetDeliveryDate: string
    plannedBatchDate: string
    neededOilKg: string
    plannedRmKg: string
    linkedBatchNo?: string | null
    status?: PlanItemStatus
}

interface DraftProcurementItem {
    rawMaterialSku: string
    supplierCode: string
    expectedArrivalDate: string
    plannedKg: string
}

interface SelectOption {
    value: string
    label: string
}

function formatKg(value: string | number | null | undefined): string {
    const num = Number(value ?? 0)
    if (!Number.isFinite(num)) {
        return '0'
    }
    return num.toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 3,
    })
}

function formatDateIso(value: string | null | undefined): string {
    if (!value) {
        return '—'
    }
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) {
        return '—'
    }
    return d.toISOString().slice(0, 10)
}

function toDateInputValue(value: string | Date | null | undefined): string {
    if (!value) {
        return new Date().toISOString().slice(0, 10)
    }
    const d = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(d.getTime())) {
        return new Date().toISOString().slice(0, 10)
    }
    return d.toISOString().slice(0, 10)
}

function mapPlanStatusPill(status: PlanStatus): {
    pillStatus: StatusPillType
    code: string
} {
    switch (status) {
        case 'CONFIRMED':
            return { pillStatus: 'FIFO', code: 'CONFIRMED' }
        case 'IN_PROGRESS':
            return { pillStatus: 'BACKDATED', code: 'ACTIVE' }
        case 'COMPLETED':
            return { pillStatus: 'PASS', code: 'DONE' }
        case 'CANCELLED':
            return { pillStatus: 'INACTIVE', code: 'CANCELLED' }
        default:
            return { pillStatus: 'PENDING', code: 'DRAFT' }
    }
}

function mapPlanItemPill(item: ProductionPlanItemRow): {
    pillStatus: StatusPillType
    code: string
} {
    if (item.linkedBatchNo || item.status === 'CONVERTED') {
        return { pillStatus: 'PASS', code: 'LINKED' }
    }
    if (item.status === 'SHORTAGE') {
        return { pillStatus: 'FAIL', code: 'SHORTAGE' }
    }
    if (item.status === 'CANCELLED') {
        return { pillStatus: 'INACTIVE', code: 'CANCELLED' }
    }
    return { pillStatus: 'FIFO', code: 'PLAN' }
}

function mapProcurementPill(status: ProcurementStatus): {
    pillStatus: StatusPillType
    code: string
} {
    switch (status) {
        case 'ORDERED':
            return { pillStatus: 'FIFO', code: 'ORDERED' }
        case 'RECEIVED':
            return { pillStatus: 'PASS', code: 'RECEIVED' }
        case 'CANCELLED':
            return { pillStatus: 'INACTIVE', code: 'CANCELLED' }
        default:
            return { pillStatus: 'PENDING', code: 'PLANNED' }
    }
}

const PLAN_STATUS_OPTIONS: SelectOption[] = [
    { value: 'DRAFT', label: 'DRAFT' },
    { value: 'CONFIRMED', label: 'CONFIRMED' },
    { value: 'IN_PROGRESS', label: 'IN_PROGRESS' },
    { value: 'COMPLETED', label: 'COMPLETED' },
    { value: 'CANCELLED', label: 'CANCELLED' },
]

const PROCUREMENT_STATUS_OPTIONS: SelectOption[] = [
    { value: 'PLANNED', label: 'PLANNED' },
    { value: 'ORDERED', label: 'ORDERED' },
    { value: 'RECEIVED', label: 'RECEIVED' },
    { value: 'CANCELLED', label: 'CANCELLED' },
]

const BATCH_TYPE_OPTIONS: SelectOption[] = [
    { value: 'NORMAL', label: 'NORMAL' },
    { value: 'BOMB', label: 'BOMB' },
]

const PLAN_TABS = ['schedule', 'plans', 'procurement'] as const

export default function ProductionPlanPage() {
    const { session } = useContext(SessionContext)
    const canWrite =
        session?.role === 'PLANNER' || session?.role === 'SUPER_ADMIN'

    const [activeTab, setActiveTab] = useUrlTabState(PLAN_TABS, 'schedule')
    const [loading, setLoading] = useState(false)
    const [simulating, setSimulating] = useState(false)
    const [pageError, setPageError] = useState<string | null>(null)
    const [actionMessage, setActionMessage] = useState<string | null>(null)
    const [showConvertedBatchAction, setShowConvertedBatchAction] =
        useState(false)

    const [plans, setPlans] = useState<ProductionPlanRow[]>([])
    const [procurements, setProcurements] = useState<ProcurementRow[]>([])
    const [summary, setSummary] = useState<MrpSummary | null>(null)
    const [simulation, setSimulation] = useState<MrpSimulationResult | null>(
        null,
    )
    const [options, setOptions] = useState<LookupOptions>({
        salesOrders: [],
        rawMaterials: [],
        suppliers: [],
    })

    // MRP simulation parameters
    const [simYieldPct, setSimYieldPct] = useState('69.8')
    const [simBatchSizeKg, setSimBatchSizeKg] = useState('2500')
    const [simLeadDays, setSimLeadDays] = useState('2')
    const [simProdLeadDays, setSimProdLeadDays] = useState('1')
    const [simRmSku, setSimRmSku] = useState('RM-BEEF-FAT')
    const initializedRmRef = useRef(false)

    // Plan Create / Edit Drawer
    const [planDrawerOpen, setPlanDrawerOpen] = useState(false)
    const [editingPlan, setEditingPlan] = useState<ProductionPlanRow | null>(
        null,
    )
    const [planDate, setPlanDate] = useState(() =>
        new Date().toISOString().slice(0, 10),
    )
    const [planYieldPct, setPlanYieldPct] = useState('69.8')
    const [planStatus, setPlanStatus] = useState<PlanStatus>('DRAFT')
    const [planNote, setPlanNote] = useState('')
    const [planItemsDraft, setPlanItemsDraft] = useState<DraftPlanItem[]>([])
    const [planProcsDraft, setPlanProcsDraft] = useState<
        DraftProcurementItem[]
    >([])
    const [planFormError, setPlanFormError] = useState<string | null>(null)
    const [planSubmitting, setPlanSubmitting] = useState(false)

    // Procurement Create / Edit Drawer
    const [procDrawerOpen, setProcDrawerOpen] = useState(false)
    const [editingProc, setEditingProc] = useState<ProcurementRow | null>(null)
    const [procPlanNo, setProcPlanNo] = useState('')
    const [procRmSku, setProcRmSku] = useState('RM-BEEF-FAT')
    const [procSupplierCode, setProcSupplierCode] = useState('')
    const [procArrivalDate, setProcArrivalDate] = useState(() =>
        new Date().toISOString().slice(0, 10),
    )
    const [procPlannedKg, setProcPlannedKg] = useState('2500')
    const [procStatus, setProcStatus] = useState<ProcurementStatus>('PLANNED')
    const [procReceivedAt, setProcReceivedAt] = useState(() =>
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(
            new Date(),
        ),
    )
    const [procGrossKg, setProcGrossKg] = useState('')
    const [procTareKg, setProcTareKg] = useState('0')
    const [procVehicleNo, setProcVehicleNo] = useState('')
    const [procUnitPrice, setProcUnitPrice] = useState('0')
    const [procFormError, setProcFormError] = useState<string | null>(null)
    const [procSubmitting, setProcSubmitting] = useState(false)

    // Convert Plan Item -> Batch Drawer
    const [convertingItem, setConvertingItem] =
        useState<ProductionPlanItemRow | null>(null)
    const [convertBatchDate, setConvertBatchDate] = useState('')
    const [convertRmSku, setConvertRmSku] = useState('RM-BEEF-FAT')
    const [convertBatchType, setConvertBatchType] = useState<'NORMAL' | 'BOMB'>(
        'NORMAL',
    )
    const [convertTankCode, setConvertTankCode] = useState('')
    const [convertNote, setConvertNote] = useState('')
    const [convertError, setConvertError] = useState<string | null>(null)
    const [convertSubmitting, setConvertSubmitting] = useState(false)

    // Audit Reason Dialog for Edit / Delete
    const [auditDialog, setAuditDialog] = useState<{
        title: string
        confirmLabel: string
        onConfirm: (reason: string) => Promise<void>
    } | null>(null)
    const [auditSubmitting, setAuditSubmitting] = useState(false)

    const loadAll = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
            const [mrpRes, plansRes, procRes] = await Promise.all([
                fetch('/api/production-plan/mrp-simulate', {
                    cache: 'no-store',
                }),
                fetch('/api/production-plan/plans?pageSize=100', {
                    cache: 'no-store',
                }),
                fetch('/api/production-plan/procurement?pageSize=100', {
                    cache: 'no-store',
                }),
            ])

            const [mrpJson, plansJson, procJson] = await Promise.all([
                mrpRes.json(),
                plansRes.json(),
                procRes.json(),
            ])

            if (!mrpRes.ok || !mrpJson.ok) {
                setPageError(
                    mrpJson.error?.message ?? 'Failed to load MRP data',
                )
                return
            }
            if (!plansRes.ok || !plansJson.ok) {
                setPageError(
                    plansJson.error?.message ??
                        'Failed to load production plans',
                )
                return
            }
            if (!procRes.ok || !procJson.ok) {
                setPageError(
                    procJson.error?.message ??
                        'Failed to load RM procurement plans',
                )
                return
            }

            setSummary(mrpJson.data.summary)
            setSimulation(mrpJson.data.simulation)
            if (mrpJson.data.options) {
                setOptions(mrpJson.data.options)
                if (
                    !initializedRmRef.current &&
                    mrpJson.data.options.rawMaterials.length > 0
                ) {
                    initializedRmRef.current = true
                    const hasDefault = mrpJson.data.options.rawMaterials.some(
                        (r: { sku: string }) => r.sku === 'RM-BEEF-FAT',
                    )
                    if (!hasDefault) {
                        setSimRmSku(mrpJson.data.options.rawMaterials[0].sku)
                    }
                }
            }
            setPlans(plansJson.data)
            setProcurements(procJson.data)
        } catch {
            setPageError('Unable to reach production plan service')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void loadAll()
    }, [loadAll])

    const handleSimulateMrp = async () => {
        if (!canWrite) return
        setSimulating(true)
        setPageError(null)
        setActionMessage(null)
        try {
            const res = await fetch('/api/production-plan/mrp-simulate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    targetYieldPct: Number(simYieldPct),
                    batchSizeRmKg: Number(simBatchSizeKg),
                    leadTimeDays: Number(simLeadDays),
                    productionLeadDays: Number(simProdLeadDays),
                    rawMaterialSku: simRmSku,
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setPageError(
                    json.error?.message ?? 'MRP simulation failed',
                )
                return
            }
            setSummary(json.data.summary)
            setSimulation(json.data.simulation)
            setActionMessage(
                `MRP simulated: ${json.data.simulation.estimatedBatches} batches, ${formatKg(json.data.simulation.rmNetShortageKg)} kg RM shortage`,
            )
        } catch {
            setPageError('MRP simulation request failed')
        } finally {
            setSimulating(false)
        }
    }

    const openCreatePlanDrawer = (fromSimulation = false) => {
        setEditingPlan(null)
        setPlanDate(new Date().toISOString().slice(0, 10))
        setPlanYieldPct(simYieldPct || '69.8')
        setPlanStatus('DRAFT')
        setPlanNote(fromSimulation ? 'Generated from Backward MRP' : '')
        setPlanFormError(null)

        if (fromSimulation && simulation) {
            setPlanItemsDraft(
                simulation.planItems.map((item) => ({
                    soNumber: item.soNumber,
                    targetDeliveryDate: toDateInputValue(
                        item.targetDeliveryDate,
                    ),
                    plannedBatchDate: toDateInputValue(item.plannedBatchDate),
                    neededOilKg: String(item.neededOilKg),
                    plannedRmKg: String(item.plannedRmKg),
                    status:
                        simulation.rmNetShortageKg > 0 ? 'SHORTAGE' : 'PLANNED',
                })),
            )
            setPlanProcsDraft(
                simulation.procurementSuggestions.map((proc) => ({
                    rawMaterialSku: proc.rawMaterialSku,
                    supplierCode: options.suppliers[0]?.code ?? '',
                    expectedArrivalDate: toDateInputValue(
                        proc.expectedArrivalDate,
                    ),
                    plannedKg: String(proc.plannedKg),
                })),
            )
        } else {
            const defaultSo = options.salesOrders[0]
            setPlanItemsDraft(
                defaultSo
                    ? [
                          {
                              soNumber: defaultSo.soNumber,
                              targetDeliveryDate: toDateInputValue(
                                  defaultSo.targetDeliveryDate,
                              ),
                              plannedBatchDate: new Date()
                                  .toISOString()
                                  .slice(0, 10),
                              neededOilKg: String(
                                  defaultSo.openOilKg > 0
                                      ? defaultSo.openOilKg
                                      : 1750,
                              ),
                              plannedRmKg: '2500',
                              status: 'PLANNED',
                          },
                      ]
                    : [],
            )
            setPlanProcsDraft([])
        }

        setPlanDrawerOpen(true)
    }

    const handleSaveCalendarPlan = useCallback(
        (
            targets: CalendarDailyTarget[],
            yieldPctValue: number,
            periodLabel: string,
        ) => {
            if (targets.length === 0) return
            setEditingPlan(null)
            setPlanDate(targets[0].dateIso)
            setPlanYieldPct(String(yieldPctValue))
            setPlanStatus('DRAFT')
            setPlanNote(`Daily Planning (${periodLabel})`)
            setPlanFormError(null)

            const fallbackSo = options.salesOrders[0]
            setPlanItemsDraft(
                targets.map((t) => {
                    const matchedSo =
                        options.salesOrders.find(
                            (so) =>
                                so.openOilKg > 0 &&
                                toDateInputValue(so.targetDeliveryDate) >=
                                    t.dateIso,
                        ) ?? fallbackSo
                    return {
                        soNumber: matchedSo?.soNumber ?? '',
                        targetDeliveryDate: matchedSo
                            ? toDateInputValue(matchedSo.targetDeliveryDate)
                            : t.dateIso,
                        plannedBatchDate: t.dateIso,
                        neededOilKg: String(t.fgKg),
                        plannedRmKg: String(t.rmKg),
                        status: 'PLANNED',
                    }
                }),
            )
            setPlanProcsDraft([])
            setPlanDrawerOpen(true)
        },
        [options.salesOrders],
    )

    const openEditPlanDrawer = (plan: ProductionPlanRow) => {
        setEditingPlan(plan)
        setPlanDate(toDateInputValue(plan.planDate))
        setPlanYieldPct(String(plan.targetYieldPct))
        setPlanStatus(plan.status)
        setPlanNote(plan.note ?? '')
        setPlanItemsDraft(
            plan.items.map((item) => ({
                id: item.id,
                soNumber: item.soNumber,
                targetDeliveryDate: toDateInputValue(item.targetDeliveryDate),
                plannedBatchDate: toDateInputValue(item.plannedBatchDate),
                neededOilKg: String(item.neededOilKg),
                plannedRmKg: String(item.plannedRmKg),
                linkedBatchNo: item.linkedBatchNo,
                status: item.status,
            })),
        )
        setPlanProcsDraft([])
        setPlanFormError(null)
        setPlanDrawerOpen(true)
    }

    const submitPlanCreate = async () => {
        setPlanSubmitting(true)
        setPlanFormError(null)
        try {
            const res = await fetch('/api/production-plan/plans', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    planDate: `${planDate}T00:00:00.000Z`,
                    targetYieldPct: Number(planYieldPct),
                    status: planStatus,
                    note: planNote.trim() || null,
                    items: planItemsDraft.map((item) => ({
                        soNumber: item.soNumber,
                        targetDeliveryDate: `${item.targetDeliveryDate}T00:00:00.000Z`,
                        plannedBatchDate: `${item.plannedBatchDate}T00:00:00.000Z`,
                        neededOilKg: Number(item.neededOilKg),
                        plannedRmKg: Number(item.plannedRmKg),
                        status: item.status ?? 'PLANNED',
                    })),
                    procurementPlans: planProcsDraft.map((proc) => ({
                        rawMaterialSku: proc.rawMaterialSku,
                        supplierCode: proc.supplierCode || null,
                        expectedArrivalDate: `${proc.expectedArrivalDate}T00:00:00.000Z`,
                        plannedKg: Number(proc.plannedKg),
                    })),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setPlanFormError(
                    json.error?.message ?? 'Failed to create production plan',
                )
                return
            }
            setPlanDrawerOpen(false)
            setActionMessage(`Created ${json.data.planNo}`)
            await loadAll()
        } catch {
            setPlanFormError('Network error while saving plan')
        } finally {
            setPlanSubmitting(false)
        }
    }

    const handlePlanDrawerSubmit = () => {
        if (planItemsDraft.some((item) => !item.soNumber)) {
            setPlanFormError('Each plan item must select a Sales Order')
            return
        }
        if (
            planItemsDraft.some(
                (item) => !item.targetDeliveryDate || !item.plannedBatchDate,
            )
        ) {
            setPlanFormError(
                'Each plan item requires Deliv. Date and Batch Date',
            )
            return
        }
        if (!editingPlan) {
            void submitPlanCreate()
            return
        }
        setAuditDialog({
            title: `Update ${editingPlan.planNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/production-plan/plans/${editingPlan.planNo}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                planDate: `${planDate}T00:00:00.000Z`,
                                targetYieldPct: Number(planYieldPct),
                                status: planStatus,
                                note: planNote.trim() || null,
                                items: planItemsDraft.map((item) => ({
                                    ...(item.id ? { id: item.id } : {}),
                                    soNumber: item.soNumber,
                                    targetDeliveryDate: `${item.targetDeliveryDate}T00:00:00.000Z`,
                                    plannedBatchDate: `${item.plannedBatchDate}T00:00:00.000Z`,
                                    neededOilKg: Number(item.neededOilKg),
                                    plannedRmKg: Number(item.plannedRmKg),
                                    ...(item.status
                                        ? { status: item.status }
                                        : {}),
                                })),
                                reason,
                            }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPlanFormError(
                            json.error?.message ?? 'Failed to update plan',
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setPlanDrawerOpen(false)
                    setActionMessage(`Updated ${editingPlan.planNo}`)
                    await loadAll()
                } catch {
                    setPlanFormError('Network error while updating plan')
                    setAuditDialog(null)
                }
            },
        })
    }

    const requestDeletePlan = (plan: ProductionPlanRow) => {
        setAuditDialog({
            title: `Delete ${plan.planNo}`,
            confirmLabel: 'Delete Plan',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/production-plan/plans/${plan.planNo}`,
                        {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            json.error?.message ?? 'Failed to delete plan',
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(`Deleted ${plan.planNo}`)
                    await loadAll()
                } catch {
                    setPageError('Network error while deleting plan')
                    setAuditDialog(null)
                }
            },
        })
    }

    const requestDeletePlanItem = (item: ProductionPlanItemRow) => {
        const parentPlan = plans.find((p) => p.planNo === item.planNo)
        if (!parentPlan) return
        setAuditDialog({
            title: `Remove ${item.soNumber} from ${item.planNo}`,
            confirmLabel: 'Remove Item',
            onConfirm: async (reason: string) => {
                try {
                    const remaining = parentPlan.items
                        .filter((i) => i.id !== item.id)
                        .map((i) => ({
                            id: i.id,
                            soNumber: i.soNumber,
                            targetDeliveryDate: i.targetDeliveryDate,
                            plannedBatchDate: i.plannedBatchDate,
                            neededOilKg: Number(i.neededOilKg),
                            plannedRmKg: Number(i.plannedRmKg),
                            status: i.status,
                        }))
                    const res = await fetch(
                        `/api/production-plan/plans/${item.planNo}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ items: remaining, reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            json.error?.message ??
                                'Failed to remove plan item',
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(
                        `Removed item #${item.id} from ${item.planNo}`,
                    )
                    await loadAll()
                } catch {
                    setPageError('Network error while removing plan item')
                    setAuditDialog(null)
                }
            },
        })
    }

    const getTodayBangkokDate = () =>
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(
            new Date(),
        )

    const openCreateProcDrawer = () => {
        setEditingProc(null)
        setProcPlanNo(plans[0]?.planNo ?? '')
        setProcRmSku(options.rawMaterials[0]?.sku ?? 'RM-BEEF-FAT')
        setProcSupplierCode(options.suppliers[0]?.code ?? '')
        setProcArrivalDate(new Date().toISOString().slice(0, 10))
        setProcPlannedKg('2500')
        setProcStatus('PLANNED')
        setProcReceivedAt(getTodayBangkokDate())
        setProcGrossKg('')
        setProcTareKg('0')
        setProcVehicleNo('')
        setProcUnitPrice('0')
        setProcFormError(null)
        setProcDrawerOpen(true)
    }

    const openEditProcDrawer = (proc: ProcurementRow) => {
        setEditingProc(proc)
        setProcPlanNo(proc.planNo)
        setProcRmSku(proc.rawMaterialSku)
        setProcSupplierCode(proc.supplierCode ?? '')
        setProcArrivalDate(toDateInputValue(proc.expectedArrivalDate))
        setProcPlannedKg(String(proc.plannedKg))
        setProcStatus(proc.status)
        setProcReceivedAt(getTodayBangkokDate())
        setProcGrossKg('')
        setProcTareKg('0')
        setProcVehicleNo('')
        setProcUnitPrice('0')
        setProcFormError(null)
        setProcDrawerOpen(true)
    }

    const buildReceivingOptionalFields = () => {
        if (procStatus !== 'RECEIVED' || editingProc?.linkedReceivingNo) {
            return {}
        }
        const todayBkk = getTodayBangkokDate()
        const grossNum = Number(procGrossKg)
        const tareNum = Number(procTareKg || 0)
        const priceNum = Number(procUnitPrice || 0)
        return {
            ...(procReceivedAt && procReceivedAt !== todayBkk
                ? { receivedAt: `${procReceivedAt}T00:00:00+07:00` }
                : {}),
            ...(procVehicleNo.trim()
                ? { vehicleNo: procVehicleNo.trim() }
                : {}),
            ...(procGrossKg.trim() && Number.isFinite(grossNum) && grossNum > 0
                ? { grossKg: grossNum }
                : {}),
            ...(Number.isFinite(tareNum) && tareNum > 0
                ? { tareKg: tareNum }
                : {}),
            ...(Number.isFinite(priceNum) && priceNum > 0
                ? { unitPrice: priceNum }
                : {}),
        }
    }

    const handleProcDrawerSubmit = () => {
        if (!procPlanNo) {
            setProcFormError('Production Plan is required')
            return
        }
        const receivingFields = buildReceivingOptionalFields()
        if (!editingProc) {
            void (async () => {
                setProcSubmitting(true)
                setProcFormError(null)
                try {
                    const res = await fetch(
                        '/api/production-plan/procurement',
                        {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                planNo: procPlanNo,
                                rawMaterialSku: procRmSku,
                                supplierCode: procSupplierCode || null,
                                expectedArrivalDate: `${procArrivalDate}T00:00:00.000Z`,
                                plannedKg: Number(procPlannedKg),
                                status: procStatus,
                                ...receivingFields,
                            }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setProcFormError(
                            json.error?.message ??
                                'Failed to create RM procurement',
                        )
                        return
                    }
                    setProcDrawerOpen(false)
                    const rc = json.data?.createdReceiving
                    setActionMessage(
                        rc
                            ? `Added RM procurement to ${procPlanNo} · สร้างใบรับวัตถุดิบ ${rc.receivingNo} (${rc.lotNo}) ใน Store แล้ว`
                            : `Added RM procurement to ${procPlanNo}`,
                    )
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setProcFormError('Network error while saving procurement')
                } finally {
                    setProcSubmitting(false)
                }
            })()
            return
        }

        setAuditDialog({
            title: `Update RM Order #${editingProc.id}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch('/api/production-plan/procurement', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            id: editingProc.id,
                            rawMaterialSku: procRmSku,
                            supplierCode: procSupplierCode || null,
                            expectedArrivalDate: `${procArrivalDate}T00:00:00.000Z`,
                            plannedKg: Number(procPlannedKg),
                            status: procStatus,
                            ...receivingFields,
                            reason,
                        }),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setProcFormError(
                            json.error?.message ??
                                'Failed to update RM procurement',
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setProcDrawerOpen(false)
                    const rc = json.data?.createdReceiving
                    setActionMessage(
                        rc
                            ? `Updated RM Order #${editingProc.id} · สร้างใบรับวัตถุดิบ ${rc.receivingNo} (${rc.lotNo}) ใน Store แล้ว`
                            : `Updated RM Order #${editingProc.id}`,
                    )
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setProcFormError(
                        'Network error while updating RM procurement',
                    )
                    setAuditDialog(null)
                }
            },
        })
    }

    const requestDeleteProc = (proc: ProcurementRow) => {
        setAuditDialog({
            title: `Delete RM Order #${proc.id}`,
            confirmLabel: 'Delete Order',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch('/api/production-plan/procurement', {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ id: proc.id, reason }),
                    })
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            json.error?.message ??
                                'Failed to delete RM procurement',
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(`Deleted RM Order #${proc.id}`)
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setPageError('Network error while deleting RM procurement')
                    setAuditDialog(null)
                }
            },
        })
    }

    const openConvertDrawer = (item: ProductionPlanItemRow) => {
        setConvertingItem(item)
        setConvertBatchDate(toDateInputValue(item.plannedBatchDate))
        setConvertRmSku(options.rawMaterials[0]?.sku ?? 'RM-BEEF-FAT')
        setConvertBatchType('NORMAL')
        setConvertTankCode('')
        setConvertNote('')
        setConvertError(null)
    }

    const handleConvertBatchSubmit = async () => {
        if (!convertingItem) return
        setConvertSubmitting(true)
        setConvertError(null)
        try {
            const res = await fetch(
                `/api/production-plan/items/${convertingItem.id}/convert-batch`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        batchDate: `${convertBatchDate}T00:00:00.000Z`,
                        rawMaterialSku: convertRmSku,
                        batchType: convertBatchType,
                        tankCode: convertTankCode.trim() || null,
                        note: convertNote.trim() || null,
                    }),
                },
            )
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setConvertError(
                    json.error?.message ?? 'Failed to convert to batch',
                )
                return
            }
            setConvertingItem(null)
            setActionMessage(
                `Converted item #${convertingItem.id} -> ${json.data.batch.batchNo} (${json.data.requisition.requisitionNo})`,
            )
            setShowConvertedBatchAction(true)
            notifyPendingWorkUpdated()
            await loadAll()
        } catch {
            setConvertError('Network error during batch conversion')
        } finally {
            setConvertSubmitting(false)
        }
    }

    const allPlanItems = useMemo(
        () => plans.flatMap((p) => p.items),
        [plans],
    )

    const soOptions = useMemo<SelectOption[]>(
        () =>
            options.salesOrders.map((so) => ({
                value: so.soNumber,
                label: `${so.soNumber} (${formatKg(so.openOilKg)} kg)`,
            })),
        [options.salesOrders],
    )

    const rmOptions = useMemo<SelectOption[]>(
        () =>
            options.rawMaterials.length > 0
                ? options.rawMaterials.map((rm) => ({
                      value: rm.sku,
                      label: `${rm.sku} - ${rm.name}`,
                  }))
                : [{ value: 'RM-BEEF-FAT', label: 'RM-BEEF-FAT' }],
        [options.rawMaterials],
    )

    const supplierOptions = useMemo<SelectOption[]>(
        () => [
            { value: '', label: 'Unassigned' },
            ...options.suppliers.map((sup) => ({
                value: sup.code,
                label: `${sup.code} - ${sup.name}`,
            })),
        ],
        [options.suppliers],
    )

    const planNoOptions = useMemo<SelectOption[]>(
        () =>
            plans.map((p) => ({
                value: p.planNo,
                label: `${p.planNo} (${formatDateIso(p.planDate)})`,
            })),
        [plans],
    )

    const itemColumns = useMemo<ColumnDef<ProductionPlanItemRow>[]>(
        () => [
            {
                accessorKey: 'planNo',
                header: 'Plan',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                        {row.original.planNo}
                    </span>
                ),
            },
            {
                accessorKey: 'soNumber',
                header: 'SO',
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="font-mono text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                            {row.original.soNumber}
                        </span>
                        {row.original.salesOrder?.customerCode && (
                            <span className="font-mono text-[11px] text-gray-500">
                                {row.original.salesOrder.customerCode}
                            </span>
                        )}
                    </div>
                ),
            },
            {
                accessorKey: 'plannedBatchDate',
                header: 'Batch Date',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateIso(row.original.plannedBatchDate)}
                    </span>
                ),
            },
            {
                accessorKey: 'targetDeliveryDate',
                header: 'Delivery',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-500">
                        {formatDateIso(row.original.targetDeliveryDate)}
                    </span>
                ),
            },
            {
                accessorKey: 'neededOilKg',
                header: 'Oil (kg)',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {formatKg(row.original.neededOilKg)}
                    </span>
                ),
            },
            {
                accessorKey: 'plannedRmKg',
                header: 'RM (kg)',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {formatKg(row.original.plannedRmKg)}
                    </span>
                ),
            },
            {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => {
                    const pill = mapPlanItemPill(row.original)
                    return (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill
                                status={pill.pillStatus}
                                code={pill.code}
                            />
                            {row.original.linkedBatchNo && (
                                <Tag className="inline-flex items-center gap-1 rounded-full bg-primary-subtle px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary">
                                    <PiLinkDuotone aria-hidden="true" />
                                    {row.original.linkedBatchNo}
                                </Tag>
                            )}
                        </div>
                    )
                },
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const item = row.original
                    const isConverted = item.linkedBatchNo !== null
                    const parentPlan = plans.find(
                        (p) => p.planNo === item.planNo,
                    )
                    return (
                        <div className="flex items-center gap-2">
                            {canWrite && (
                                <>
                                    <IconActionButton
                                        icon={<PiFactoryDuotone />}
                                        label="Convert -> Batch"
                                        tone="primary"
                                        disabled={
                                            isConverted ||
                                            item.status === 'CANCELLED'
                                        }
                                        onClick={() => openConvertDrawer(item)}
                                    />
                                    <IconActionButton
                                        icon={<PiPencilSimpleDuotone />}
                                        label="Edit Plan"
                                        tone="neutral"
                                        disabled={!parentPlan}
                                        onClick={() =>
                                            parentPlan &&
                                            openEditPlanDrawer(parentPlan)
                                        }
                                    />
                                    <IconActionButton
                                        icon={<PiTrashDuotone />}
                                        label="Delete Item"
                                        tone="danger"
                                        disabled={isConverted}
                                        onClick={() =>
                                            requestDeletePlanItem(item)
                                        }
                                    />
                                </>
                            )}
                        </div>
                    )
                },
            },
        ],
        [canWrite, plans],
    )

    const planColumns = useMemo<ColumnDef<ProductionPlanRow>[]>(
        () => [
            {
                accessorKey: 'planNo',
                header: 'Plan No',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                        {row.original.planNo}
                    </span>
                ),
            },
            {
                accessorKey: 'planDate',
                header: 'Plan Date',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateIso(row.original.planDate)}
                    </span>
                ),
            },
            {
                accessorKey: 'targetYieldPct',
                header: 'Yield %',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {Number(row.original.targetYieldPct).toFixed(2)}%
                    </span>
                ),
            },
            {
                id: 'itemCount',
                header: 'Items',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {row.original.items.length}
                    </span>
                ),
            },
            {
                id: 'totalRmKg',
                header: 'Total RM (kg)',
                cell: ({ row }) => {
                    const total = row.original.items.reduce(
                        (sum, item) => sum + Number(item.plannedRmKg),
                        0,
                    )
                    return (
                        <span className="font-mono text-xs font-semibold tabular-nums">
                            {formatKg(total)}
                        </span>
                    )
                },
            },
            {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => {
                    const pill = mapPlanStatusPill(row.original.status)
                    return (
                        <StatusPill
                            status={pill.pillStatus}
                            code={pill.code}
                        />
                    )
                },
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const plan = row.original
                    const hasConverted = plan.items.some(
                        (i) => i.linkedBatchNo !== null,
                    )
                    return (
                        <div className="flex items-center gap-2">
                            {canWrite && (
                                <>
                                    <IconActionButton
                                        icon={<PiPencilSimpleDuotone />}
                                        label="Edit Plan"
                                        tone="neutral"
                                        onClick={() => openEditPlanDrawer(plan)}
                                    />
                                    <IconActionButton
                                        icon={<PiTrashDuotone />}
                                        label="Delete Plan"
                                        tone="danger"
                                        disabled={hasConverted}
                                        onClick={() => requestDeletePlan(plan)}
                                    />
                                </>
                            )}
                        </div>
                    )
                },
            },
        ],
        [canWrite],
    )

    const procurementColumns = useMemo<ColumnDef<ProcurementRow>[]>(
        () => [
            {
                accessorKey: 'planNo',
                header: 'Plan',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                        {row.original.planNo}
                    </span>
                ),
            },
            {
                accessorKey: 'rawMaterialSku',
                header: 'RM SKU',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {row.original.rawMaterialSku}
                    </span>
                ),
            },
            {
                accessorKey: 'supplierCode',
                header: 'Supplier',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {row.original.supplierCode ?? '—'}
                    </span>
                ),
            },
            {
                accessorKey: 'expectedArrivalDate',
                header: 'Arrival',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateIso(row.original.expectedArrivalDate)}
                    </span>
                ),
            },
            {
                accessorKey: 'plannedKg',
                header: 'Planned (kg)',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {formatKg(row.original.plannedKg)}
                    </span>
                ),
            },
            {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => {
                    const pill = mapProcurementPill(row.original.status)
                    return (
                        <StatusPill
                            status={pill.pillStatus}
                            code={pill.code}
                        />
                    )
                },
            },
            {
                accessorKey: 'linkedReceivingNo',
                header: 'Receiving (RCV)',
                cell: ({ row }) =>
                    row.original.linkedReceivingNo ? (
                        <Link
                            href="/store?tab=receiving"
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-600 transition-colors hover:bg-emerald-500/20 dark:text-emerald-400"
                        >
                            <PiLinkDuotone className="text-sm" />
                            {row.original.linkedReceivingNo}
                        </Link>
                    ) : (
                        <span className="font-mono text-xs text-gray-400">
                            —
                        </span>
                    ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const proc = row.original
                    return (
                        <div className="flex items-center gap-2">
                            {canWrite && (
                                <>
                                    <IconActionButton
                                        icon={<PiPencilSimpleDuotone />}
                                        label="Edit RM Order"
                                        tone="neutral"
                                        onClick={() => openEditProcDrawer(proc)}
                                    />
                                    <IconActionButton
                                        icon={<PiTrashDuotone />}
                                        label="Delete RM Order"
                                        tone="danger"
                                        onClick={() => requestDeleteProc(proc)}
                                    />
                                </>
                            )}
                        </div>
                    )
                },
            },
        ],
        [canWrite],
    )

    const shortageKg = simulation?.rmNetShortageKg ?? 0

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
            {/* Compact Icon-First Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                    >
                        <PiCalendarCheckDuotone />
                    </span>
                    <div>
                        <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                            Production Plan
                        </h3>
                        <p className="font-mono text-xs uppercase tracking-wider text-gray-500">
                            Backward MRP &amp; RM Schedule
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <IconActionButton
                        icon={<PiArrowsClockwiseDuotone />}
                        label="Refresh"
                        onClick={() => void loadAll()}
                    />
                    {canWrite && (
                        <>
                            <Button
                                size="sm"
                                variant="default"
                                loading={simulating}
                                icon={
                                    <PiCalculatorDuotone aria-hidden="true" />
                                }
                                onClick={() => void handleSimulateMrp()}
                            >
                                Simulate MRP
                            </Button>
                            <Button
                                size="sm"
                                variant="default"
                                icon={<PiTruckDuotone aria-hidden="true" />}
                                onClick={openCreateProcDrawer}
                            >
                                + RM Order
                            </Button>
                            <Button
                                size="sm"
                                variant="solid"
                                icon={
                                    <PiPlusCircleDuotone aria-hidden="true" />
                                }
                                onClick={() => openCreatePlanDrawer(false)}
                            >
                                + Plan
                            </Button>
                        </>
                    )}
                </div>
            </div>

            {pageError && (
                <Alert showIcon type="danger">
                    {pageError}
                </Alert>
            )}
            {actionMessage && (
                <WorkflowActionBanner
                    message={actionMessage}
                    actions={
                        showConvertedBatchAction
                            ? [
                                  {
                                      label: 'เปิดดูใน Production',
                                      icon: (
                                          <PiFactoryDuotone aria-hidden="true" />
                                      ),
                                      tone: 'primary',
                                      href: '/production?tab=batches',
                                  },
                              ]
                            : undefined
                    }
                    onDismiss={() => {
                        setActionMessage(null)
                        setShowConvertedBatchAction(false)
                    }}
                />
            )}

            {/* Daily Planning Calendar Grid (Stitch Layout + Week/Month Filter) */}
            <DailyPlanningCalendar
                canWrite={canWrite}
                yieldPct={Number(simYieldPct) || summary?.targetYieldPct || 73}
                onYieldPctChange={(nextYield) =>
                    setSimYieldPct(String(nextYield))
                }
                initialRmStockKg={summary?.currentRmStockKg ?? 0}
                initialReadyOilKg={summary?.readyOilKg ?? 0}
                planItems={allPlanItems}
                procurements={procurements}
                salesOrders={options.salesOrders}
                onSaveCalendarPlan={handleSaveCalendarPlan}
            />

            {/* 4-Card KPI Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <KpiMetricCard
                    icon={<PiShoppingCartSimpleDuotone />}
                    label="Open SO kg"
                    value={formatKg(summary?.openSoKg ?? 0)}
                    unit="kg"
                    tone="primary"
                />
                <KpiMetricCard
                    icon={<PiSnowflakeDuotone />}
                    label="RM Stock"
                    value={formatKg(summary?.currentRmStockKg ?? 0)}
                    unit="kg"
                    tone="neutral"
                />
                <KpiMetricCard
                    icon={<PiWarningCircleDuotone />}
                    label="RM Shortage"
                    value={formatKg(shortageKg)}
                    unit="kg"
                    tone={shortageKg > 0 ? 'danger' : 'success'}
                />
                <KpiMetricCard
                    icon={<PiFactoryDuotone />}
                    label="Batches Needed"
                    value={simulation?.estimatedBatches ?? 0}
                    unit="batches"
                    tone={
                        (simulation?.estimatedBatches ?? 0) > 0
                            ? 'warning'
                            : 'success'
                    }
                />
            </div>

            {/* Backward MRP Simulation Bar */}
            <Card className="border border-gray-200 dark:border-gray-700">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        <div>
                            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">
                                Yield %
                            </label>
                            <Input
                                size="sm"
                                type="number"
                                step="0.1"
                                className="font-mono tabular-nums"
                                value={simYieldPct}
                                onChange={(e) => setSimYieldPct(e.target.value)}
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">
                                Batch RM (kg)
                            </label>
                            <Input
                                size="sm"
                                type="number"
                                className="font-mono tabular-nums"
                                value={simBatchSizeKg}
                                onChange={(e) =>
                                    setSimBatchSizeKg(e.target.value)
                                }
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">
                                RM Lead (d)
                            </label>
                            <Input
                                size="sm"
                                type="number"
                                className="font-mono tabular-nums"
                                value={simLeadDays}
                                onChange={(e) => setSimLeadDays(e.target.value)}
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">
                                Prod Lead (d)
                            </label>
                            <Input
                                size="sm"
                                type="number"
                                className="font-mono tabular-nums"
                                value={simProdLeadDays}
                                onChange={(e) =>
                                    setSimProdLeadDays(e.target.value)
                                }
                            />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">
                                RM SKU
                            </label>
                            <Select<SelectOption>
                                size="sm"
                                options={rmOptions}
                                value={
                                    rmOptions.find(
                                        (o) => o.value === simRmSku,
                                    ) ?? rmOptions[0]
                                }
                                onChange={(opt) =>
                                    opt && setSimRmSku(opt.value)
                                }
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 dark:border-gray-700 dark:bg-gray-900">
                            <div className="inline-flex items-center gap-1 text-xs">
                                <PiCylinderDuotone
                                    aria-hidden="true"
                                    className="text-sm text-success"
                                />
                                <span className="text-gray-500">
                                    Ready Oil:{' '}
                                </span>
                                <span className="font-mono font-bold tabular-nums text-success">
                                    {formatKg(summary?.readyOilKg ?? 0)} kg
                                </span>
                            </div>
                            <div className="text-xs">
                                <span className="text-gray-500">Net Oil: </span>
                                <span className="font-mono font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                    {formatKg(
                                        simulation?.netOilToProduceKg ?? 0,
                                    )}{' '}
                                    kg
                                </span>
                            </div>
                            <div className="text-xs">
                                <span className="text-gray-500">Req RM: </span>
                                <span className="font-mono font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                    {formatKg(simulation?.requiredRmKg ?? 0)} kg
                                </span>
                            </div>
                        </div>

                        {canWrite && (
                            <div className="flex items-center gap-2">
                                <IconActionButton
                                    icon={<PiPlayDuotone />}
                                    label="Run MRP Simulation"
                                    tone="primary"
                                    onClick={() => void handleSimulateMrp()}
                                />
                                <Button
                                    size="sm"
                                    variant="solid"
                                    disabled={
                                        !simulation ||
                                        simulation.planItems.length === 0
                                    }
                                    icon={
                                        <PiFloppyDiskDuotone aria-hidden="true" />
                                    }
                                    onClick={() => openCreatePlanDrawer(true)}
                                >
                                    Save Plan
                                </Button>
                            </div>
                        )}
                    </div>
                </div>
            </Card>

            {/* Tabs: Schedule & Plans vs RM Procurement */}
            <Tabs
                value={activeTab}
                onChange={(val) =>
                    setActiveTab(val as (typeof PLAN_TABS)[number])
                }
            >
                <Tabs.TabList>
                    <Tabs.TabNav
                        value="schedule"
                        icon={<PiFactoryDuotone aria-hidden="true" />}
                    >
                        Plan Items ({allPlanItems.length})
                    </Tabs.TabNav>
                    <Tabs.TabNav
                        value="plans"
                        icon={<PiCalendarCheckDuotone aria-hidden="true" />}
                    >
                        Plans ({plans.length})
                    </Tabs.TabNav>
                    <Tabs.TabNav
                        value="procurement"
                        icon={<PiTruckDuotone aria-hidden="true" />}
                    >
                        RM Procurement ({procurements.length})
                    </Tabs.TabNav>
                </Tabs.TabList>

                <div className="mt-4">
                    <Tabs.TabContent value="schedule">
                        <ErpDataTable
                            data={allPlanItems}
                            columns={itemColumns}
                            searchPlaceholder="Search PLAN-, SO-, BT-..."
                            emptyLabel={
                                loading
                                    ? 'Loading plan items...'
                                    : 'No production plan items'
                            }
                        />
                    </Tabs.TabContent>

                    <Tabs.TabContent value="plans">
                        <ErpDataTable
                            data={plans}
                            columns={planColumns}
                            searchPlaceholder="Search PLAN-..."
                            emptyLabel={
                                loading
                                    ? 'Loading plans...'
                                    : 'No production plans'
                            }
                        />
                    </Tabs.TabContent>

                    <Tabs.TabContent value="procurement">
                        <ErpDataTable
                            data={procurements}
                            columns={procurementColumns}
                            searchPlaceholder="Search PLAN-, RM-, TH-..."
                            emptyLabel={
                                loading
                                    ? 'Loading RM orders...'
                                    : 'No RM procurement orders'
                            }
                        />
                    </Tabs.TabContent>
                </div>
            </Tabs>

            {/* Create / Edit Production Plan Drawer */}
            <CrudSlideDrawer
                open={planDrawerOpen}
                title={
                    editingPlan
                        ? `Edit ${editingPlan.planNo}`
                        : 'New Production Plan'
                }
                icon={<PiCalendarCheckDuotone />}
                width={620}
                submitting={planSubmitting}
                submitLabel={editingPlan ? 'Review & Save' : 'Create Plan'}
                onClose={() => setPlanDrawerOpen(false)}
                onSubmit={handlePlanDrawerSubmit}
            >
                <Form className="space-y-4">
                    {planFormError && (
                        <Alert showIcon type="danger">
                            {planFormError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormItem label="Plan Date">
                            <Input
                                type="date"
                                className="font-mono tabular-nums"
                                value={planDate}
                                onChange={(e) => setPlanDate(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Target Yield %">
                            <Input
                                type="number"
                                step="0.1"
                                className="font-mono tabular-nums"
                                value={planYieldPct}
                                onChange={(e) =>
                                    setPlanYieldPct(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Status">
                            <Select<SelectOption>
                                options={PLAN_STATUS_OPTIONS}
                                value={PLAN_STATUS_OPTIONS.find(
                                    (o) => o.value === planStatus,
                                )}
                                onChange={(opt) =>
                                    opt &&
                                    setPlanStatus(opt.value as PlanStatus)
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Note">
                        <Input
                            value={planNote}
                            placeholder="Optional planning note"
                            onChange={(e) => setPlanNote(e.target.value)}
                        />
                    </FormItem>

                    <div className="space-y-2 border-t border-gray-200 pt-3 dark:border-gray-700">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-gray-600">
                                Plan Items ({planItemsDraft.length})
                            </span>
                            <Button
                                type="button"
                                size="xs"
                                variant="default"
                                icon={
                                    <PiPlusCircleDuotone aria-hidden="true" />
                                }
                                onClick={() => {
                                    const defaultSo = options.salesOrders[0]
                                    setPlanItemsDraft((prev) => [
                                        ...prev,
                                        {
                                            soNumber: defaultSo?.soNumber ?? '',
                                            targetDeliveryDate:
                                                toDateInputValue(
                                                    defaultSo?.targetDeliveryDate,
                                                ),
                                            plannedBatchDate: planDate,
                                            neededOilKg: '1750',
                                            plannedRmKg: '2500',
                                            status: 'PLANNED',
                                        },
                                    ])
                                }}
                            >
                                + Item
                            </Button>
                        </div>

                        {planItemsDraft.map((item, idx) => {
                            const locked = Boolean(item.linkedBatchNo)
                            return (
                                <div
                                    key={item.id ?? `draft-${idx}`}
                                    className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-xs font-semibold text-gray-500">
                                            Item #{idx + 1}
                                            {item.linkedBatchNo
                                                ? ` (${item.linkedBatchNo})`
                                                : ''}
                                        </span>
                                        {!locked && (
                                            <IconActionButton
                                                icon={<PiTrashDuotone />}
                                                label="Remove Draft Item"
                                                tone="danger"
                                                onClick={() =>
                                                    setPlanItemsDraft((prev) =>
                                                        prev.filter(
                                                            (_, i) => i !== idx,
                                                        ),
                                                    )
                                                }
                                            />
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        <div className="sm:col-span-2">
                                            <label
                                                htmlFor={`plan-item-so-${idx}`}
                                                className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                                            >
                                                SO
                                            </label>
                                            <Select<SelectOption>
                                                inputId={`plan-item-so-${idx}`}
                                                size="sm"
                                                isDisabled={locked}
                                                options={soOptions}
                                                value={
                                                    soOptions.find(
                                                        (o) =>
                                                            o.value ===
                                                            item.soNumber,
                                                    ) ?? null
                                                }
                                                onChange={(opt) => {
                                                    const nextSo =
                                                        opt?.value ?? ''
                                                    const matchedSo =
                                                        options.salesOrders.find(
                                                            (so) =>
                                                                so.soNumber ===
                                                                nextSo,
                                                        )
                                                    setPlanItemsDraft((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      soNumber:
                                                                          nextSo,
                                                                      targetDeliveryDate:
                                                                          matchedSo
                                                                              ? toDateInputValue(
                                                                                    matchedSo.targetDeliveryDate,
                                                                                )
                                                                              : '',
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }}
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor={`plan-item-deliv-${idx}`}
                                                className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                                            >
                                                Deliv. Date
                                            </label>
                                            <Input
                                                id={`plan-item-deliv-${idx}`}
                                                size="sm"
                                                type="date"
                                                disabled={locked}
                                                className="font-mono tabular-nums"
                                                value={item.targetDeliveryDate}
                                                onChange={(e) =>
                                                    setPlanItemsDraft((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      targetDeliveryDate:
                                                                          e
                                                                              .target
                                                                              .value,
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor={`plan-item-batch-${idx}`}
                                                className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                                            >
                                                Batch Date
                                            </label>
                                            <Input
                                                id={`plan-item-batch-${idx}`}
                                                size="sm"
                                                type="date"
                                                disabled={locked}
                                                className="font-mono tabular-nums"
                                                value={item.plannedBatchDate}
                                                onChange={(e) =>
                                                    setPlanItemsDraft((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      plannedBatchDate:
                                                                          e
                                                                              .target
                                                                              .value,
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor={`plan-item-oil-${idx}`}
                                                className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                                            >
                                                Oil kg
                                            </label>
                                            <Input
                                                id={`plan-item-oil-${idx}`}
                                                size="sm"
                                                type="number"
                                                disabled={locked}
                                                placeholder="Oil kg"
                                                className="font-mono tabular-nums"
                                                value={item.neededOilKg}
                                                onChange={(e) =>
                                                    setPlanItemsDraft((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      neededOilKg:
                                                                          e
                                                                              .target
                                                                              .value,
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor={`plan-item-rm-${idx}`}
                                                className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                                            >
                                                RM kg
                                            </label>
                                            <Input
                                                id={`plan-item-rm-${idx}`}
                                                size="sm"
                                                type="number"
                                                disabled={locked}
                                                placeholder="RM kg"
                                                className="font-mono tabular-nums"
                                                value={item.plannedRmKg}
                                                onChange={(e) =>
                                                    setPlanItemsDraft((prev) =>
                                                        prev.map((row, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...row,
                                                                      plannedRmKg:
                                                                          e
                                                                              .target
                                                                              .value,
                                                                  }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                            />
                                        </div>
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </Form>
            </CrudSlideDrawer>

            {/* Create / Edit RM Procurement Drawer */}
            <CrudSlideDrawer
                open={procDrawerOpen}
                title={
                    editingProc
                        ? `Edit RM Order #${editingProc.id}`
                        : 'New RM Procurement Order'
                }
                icon={<PiTruckDuotone />}
                width={480}
                submitting={procSubmitting}
                submitLabel={editingProc ? 'Review & Save' : 'Create Order'}
                onClose={() => setProcDrawerOpen(false)}
                onSubmit={handleProcDrawerSubmit}
            >
                <Form className="space-y-4">
                    {procFormError && (
                        <Alert showIcon type="danger">
                            {procFormError}
                        </Alert>
                    )}

                    <FormItem label="Production Plan">
                        <Select<SelectOption>
                            isDisabled={Boolean(editingProc)}
                            options={planNoOptions}
                            value={
                                planNoOptions.find(
                                    (o) => o.value === procPlanNo,
                                ) ?? null
                            }
                            onChange={(opt) =>
                                opt && setProcPlanNo(opt.value)
                            }
                        />
                    </FormItem>

                    <FormItem label="Raw Material SKU">
                        <Select<SelectOption>
                            options={rmOptions}
                            value={
                                rmOptions.find((o) => o.value === procRmSku) ??
                                rmOptions[0]
                            }
                            onChange={(opt) => opt && setProcRmSku(opt.value)}
                        />
                    </FormItem>

                    <FormItem label="Supplier">
                        <Select<SelectOption>
                            options={supplierOptions}
                            value={
                                supplierOptions.find(
                                    (o) => o.value === procSupplierCode,
                                ) ?? supplierOptions[0]
                            }
                            onChange={(opt) =>
                                setProcSupplierCode(opt?.value ?? '')
                            }
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Expected Arrival">
                            <Input
                                type="date"
                                className="font-mono tabular-nums"
                                value={procArrivalDate}
                                onChange={(e) =>
                                    setProcArrivalDate(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Planned kg">
                            <Input
                                type="number"
                                step="0.001"
                                className="font-mono tabular-nums"
                                value={procPlannedKg}
                                onChange={(e) =>
                                    setProcPlannedKg(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Status">
                        <Select<SelectOption>
                            options={PROCUREMENT_STATUS_OPTIONS}
                            value={PROCUREMENT_STATUS_OPTIONS.find(
                                (o) => o.value === procStatus,
                            )}
                            onChange={(opt) =>
                                opt &&
                                setProcStatus(opt.value as ProcurementStatus)
                            }
                        />
                    </FormItem>

                    {procStatus === 'RECEIVED' &&
                        editingProc?.linkedReceivingNo && (
                            <Alert showIcon type="info">
                                รายการนี้เชื่อมโยงกับใบรับวัตถุดิบ{' '}
                                <span className="font-mono font-semibold">
                                    {editingProc.linkedReceivingNo}
                                </span>{' '}
                                ใน Store แล้ว (จะไม่สร้างซ้ำ)
                            </Alert>
                        )}

                    {procStatus === 'RECEIVED' &&
                        !editingProc?.linkedReceivingNo && (
                            <div className="space-y-3 rounded-lg border border-primary/25 bg-primary-subtle/50 p-3 dark:border-primary/30 dark:bg-primary/10">
                                <div className="text-xs font-semibold text-primary">
                                    เมื่อบันทึกสถานะ RECEIVED ระบบจะสร้างรายการรับวัตถุดิบ (RCV + RM Lot) ใน Store → RM Receiving ให้อัตโนมัติ
                                </div>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <FormItem label="Received Date">
                                        <Input
                                            type="date"
                                            className="font-mono tabular-nums"
                                            value={procReceivedAt}
                                            onChange={(e) =>
                                                setProcReceivedAt(
                                                    e.target.value,
                                                )
                                            }
                                        />
                                    </FormItem>
                                    <FormItem label="Vehicle No. (Optional)">
                                        <Input
                                            placeholder="เช่น 82-1234"
                                            value={procVehicleNo}
                                            onChange={(e) =>
                                                setProcVehicleNo(e.target.value)
                                            }
                                        />
                                    </FormItem>
                                    <FormItem label="Gross kg (Optional)">
                                        <Input
                                            type="number"
                                            step="0.001"
                                            placeholder={
                                                procPlannedKg || '2500'
                                            }
                                            className="font-mono tabular-nums"
                                            value={procGrossKg}
                                            onChange={(e) =>
                                                setProcGrossKg(e.target.value)
                                            }
                                        />
                                    </FormItem>
                                    <FormItem label="Tare kg (Optional)">
                                        <Input
                                            type="number"
                                            step="0.001"
                                            className="font-mono tabular-nums"
                                            value={procTareKg}
                                            onChange={(e) =>
                                                setProcTareKg(e.target.value)
                                            }
                                        />
                                    </FormItem>
                                    <FormItem label="Unit Price ฿/kg (Optional)">
                                        <Input
                                            type="number"
                                            step="0.01"
                                            className="font-mono tabular-nums"
                                            value={procUnitPrice}
                                            onChange={(e) =>
                                                setProcUnitPrice(e.target.value)
                                            }
                                        />
                                    </FormItem>
                                </div>
                            </div>
                        )}
                </Form>
            </CrudSlideDrawer>

            {/* Convert Plan Item -> Production Batch Drawer */}
            <CrudSlideDrawer
                open={Boolean(convertingItem)}
                title={
                    convertingItem
                        ? `Convert ${convertingItem.soNumber} -> Batch`
                        : 'Convert to Batch'
                }
                icon={<PiFactoryDuotone />}
                width={480}
                submitting={convertSubmitting}
                submitLabel="Create RQ & Batch"
                onClose={() => setConvertingItem(null)}
                onSubmit={() => void handleConvertBatchSubmit()}
            >
                <Form className="space-y-4">
                    {convertError && (
                        <Alert showIcon type="danger">
                            {convertError}
                        </Alert>
                    )}

                    {convertingItem && (
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono text-xs tabular-nums dark:border-gray-700 dark:bg-gray-900">
                            <div>
                                Plan: <strong>{convertingItem.planNo}</strong> |
                                SO: <strong>{convertingItem.soNumber}</strong>
                            </div>
                            <div className="mt-1 text-gray-600 dark:text-gray-400">
                                Planned RM:{' '}
                                {formatKg(convertingItem.plannedRmKg)} kg |
                                Needed Oil:{' '}
                                {formatKg(convertingItem.neededOilKg)} kg
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Batch Date">
                            <Input
                                type="date"
                                className="font-mono tabular-nums"
                                value={convertBatchDate}
                                onChange={(e) =>
                                    setConvertBatchDate(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Batch Type">
                            <Select<SelectOption>
                                options={BATCH_TYPE_OPTIONS}
                                value={BATCH_TYPE_OPTIONS.find(
                                    (o) => o.value === convertBatchType,
                                )}
                                onChange={(opt) =>
                                    opt &&
                                    setConvertBatchType(
                                        opt.value as 'NORMAL' | 'BOMB',
                                    )
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Raw Material SKU">
                        <Select<SelectOption>
                            options={rmOptions}
                            value={
                                rmOptions.find(
                                    (o) => o.value === convertRmSku,
                                ) ?? rmOptions[0]
                            }
                            onChange={(opt) =>
                                opt && setConvertRmSku(opt.value)
                            }
                        />
                    </FormItem>

                    <FormItem label="Target Tank (Optional)">
                        <Input
                            value={convertTankCode}
                            placeholder="e.g. TANK-01"
                            className="font-mono"
                            onChange={(e) => setConvertTankCode(e.target.value)}
                        />
                    </FormItem>

                    <FormItem label="Note">
                        <Input
                            value={convertNote}
                            placeholder="Optional batch note"
                            onChange={(e) => setConvertNote(e.target.value)}
                        />
                    </FormItem>
                </Form>
            </CrudSlideDrawer>

            {/* Mandatory Audit Reason Dialog for Edit / Delete */}
            <AuditReasonDialog
                open={Boolean(auditDialog)}
                title={auditDialog?.title ?? 'Confirm Action'}
                confirmLabel={auditDialog?.confirmLabel ?? 'Confirm'}
                submitting={auditSubmitting}
                onCancel={() => {
                    if (!auditSubmitting) {
                        setAuditDialog(null)
                    }
                }}
                onConfirm={(reason) => {
                    if (!auditDialog) return
                    setAuditSubmitting(true)
                    void auditDialog.onConfirm(reason).finally(() => {
                        setAuditSubmitting(false)
                    })
                }}
            />
        </div>
    )
}
