'use client'

import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiArrowUUpLeftDuotone,
    PiArrowsClockwiseDuotone,
    PiArrowsLeftRightDuotone,
    PiCheckCircleDuotone,
    PiClockCounterClockwiseDuotone,
    PiCylinderDuotone,
    PiEyeDuotone,
    PiFunnelSimpleDuotone,
    PiMapPinDuotone,
    PiPackageDuotone,
    PiPlusCircleDuotone,
    PiPrinterDuotone,
    PiQueueDuotone,
    PiScalesDuotone,
    PiSnowflakeDuotone,
    PiTrashDuotone,
    PiTruckDuotone,
    PiWarehouseDuotone,
    PiXDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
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
    type WorkflowBannerAction,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'
import { useUrlTabState } from '@/utils/hooks/useUrlTabState'
import { notifyPendingWorkUpdated } from '@/utils/pendingWork'
import { TankPutAwayTab } from './_components/TankPutAwayTab'
import { PackagingTab } from './_components/PackagingTab'
import { DeliveriesTab } from './_components/DeliveriesTab'
import { DeliveryNotePrintModal } from './_components/DeliveryNotePrintModal'
import { RmReceivingTab } from './_components/RmReceivingTab'
import { ReceivingSlipPrintModal } from './_components/ReceivingSlipPrintModal'
import { RequisitionSlipPrintModal } from './_components/RequisitionSlipPrintModal'
import { PackagingReceiptPrintModal } from './_components/PackagingReceiptPrintModal'
import { RequisitionDetailModal } from './_components/RequisitionDetailModal'
import {
    ColdZoneMapPanel,
    type ColdCabinetZoneMapModel,
} from './_components/ColdZoneMapPanel'
import {
    buildCabinetZones,
    formatColdLocation,
    normalizeZoneCode,
    resolveCabinetZoneCount,
} from '@/lib/domain/cold-zones'
import {
    formatDateIsoDisplay,
    groupReceivingsByRcv,
    toDateInputBangkok,
    toIsoDateStartBangkok,
    type DeliveryRow,
    type PackagingRow,
    type ReceivingRow,
} from './_components/store-utils'

type StoreTabKey =
    | 'receiving'
    | 'cold-storage'
    | 'issues-returns'
    | 'tank-put-away'
    | 'packaging'
    | 'deliveries'

const STORE_TABS: readonly StoreTabKey[] = [
    'receiving',
    'cold-storage',
    'issues-returns',
    'tank-put-away',
    'packaging',
    'deliveries',
]

interface RawMaterialOption {
    sku: string
    name: string
    category: string
}

interface SupplierOption {
    code: string
    name: string
    province?: string | null
}

interface ColdLotLocation {
    cabinetCode: string
    zoneCode: string | null
    kg: number
}

interface ColdCabinetSummary extends ColdCabinetZoneMapModel {
    minTempC: string | number
    maxTempC: string | number
    activeLotCount: number
}

interface ColdLotRow extends ReceivingRow {
    putAwayTotalKg: number
    unstoredKg: number
    cabinetCodes: string[]
    locations?: ColdLotLocation[]
    zoneLabels?: string[]
    isHeadOfFifo: boolean
}

interface RequisitionIssueRow {
    id: number
    requisitionNo: string
    round: number
    issuedAt: string
    lotNo: string
    cabinetCode: string
    zoneCode?: string | null
    kg: string | number
    requisition?: {
        requisitionNo: string
        rawMaterialSku: string
        rawMaterial?: { sku: string; name: string } | null
    } | null
    receiving?: {
        lotNo: string
        receivingNo: string
        receivedAt: string
        suppliers?: Array<{
            id: number
            supplierCode: string
            supplier?: { code: string; name: string } | null
        }>
    } | null
    cabinet?: {
        code: string
        name: string
        room: string
    } | null
}

interface RequisitionReturnRow {
    id: number
    requisitionNo: string
    at: string
    lotNo: string
    cabinetCode: string
    zoneCode?: string | null
    kg: string | number
    requisition?: {
        requisitionNo: string
        rawMaterialSku: string
        rawMaterial?: { sku: string; name: string } | null
    } | null
    receiving?: {
        lotNo: string
        receivingNo: string
        receivedAt: string
        suppliers?: Array<{
            id: number
            supplierCode: string
            supplier?: { code: string; name: string } | null
        }>
    } | null
    cabinet?: {
        code: string
        name: string
        room: string
    } | null
}

interface RequisitionRow {
    requisitionNo: string
    requestedAt: string
    neededAt: string
    rawMaterialSku: string
    kg: string | number
    note: string | null
    rawMaterial?: {
        sku: string
        name: string
    } | null
    issues: RequisitionIssueRow[]
    returns: RequisitionReturnRow[]
    batch?: {
        batchNo: string
        startedAt: string | null
        endedAt?: string | null
    } | null
    requestedKg: number
    issuedKg: number
    returnedKg: number
    netIssuedKg: number
    shortfallKg?: number
    pendingKg: number
    status?: 'FULFILLED' | 'CLOSED_PARTIAL' | 'PENDING'
    isFulfilled?: boolean
    isClosed?: boolean
    isClosedPartial?: boolean
    isProductionStarted?: boolean
    nextRound: number
}

interface DraftSupplierLine {
    supplierCode: string
    billedKg: string
    unitPrice: string
}

interface SelectOption {
    value: string
    label: string
}

const STORE_EXTENSION_TABS: ReadonlyArray<{
    key: StoreTabKey
    label: string
}> = [
    { key: 'tank-put-away', label: 'FG Tank Put-Away' },
    { key: 'packaging', label: 'Packaging' },
    { key: 'deliveries', label: 'Deliveries' },
]

function round3(n: number): number {
    const rounded = Math.round(n * 1000) / 1000
    return rounded === 0 ? 0 : rounded
}

function extractApiErrorMessage(
    payload:
        | {
              error?: {
                  message?: string
                  details?: unknown
              }
          }
        | null
        | undefined,
    fallback: string,
): string {
    const details = payload?.error?.details
    if (Array.isArray(details) && details.length > 0) {
        const detailMessage = details
            .map((issue) =>
                issue && typeof issue === 'object' && 'message' in issue
                    ? String((issue as { message?: unknown }).message ?? '').trim()
                    : '',
            )
            .find(Boolean)
        if (detailMessage) {
            return detailMessage
        }
    }
    return payload?.error?.message?.trim() || fallback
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

const BANGKOK_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
})

function extractBangkokParts(d: Date): {
    year: string
    month: string
    day: string
    hour: string
    minute: string
} {
    const parts = BANGKOK_DATETIME_FORMATTER.formatToParts(d)
    const get = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((p) => p.type === type)?.value ?? '00'
    return {
        year: get('year'),
        month: get('month'),
        day: get('day'),
        hour: get('hour'),
        minute: get('minute'),
    }
}

function formatDateTimeDisplay(value: string | null | undefined): string {
    if (!value) {
        return '—'
    }
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) {
        return '—'
    }
    const { year, month, day, hour, minute } = extractBangkokParts(d)
    return `${year}-${month}-${day} ${hour}:${minute}`
}

function toDateTimeLocalValue(value?: string | Date | null): string {
    const d = value ? new Date(value) : new Date()
    const valid = Number.isNaN(d.getTime()) ? new Date() : d
    const { year, month, day, hour, minute } = extractBangkokParts(valid)
    return `${year}-${month}-${day}T${hour}:${minute}`
}

function toIsoStringFromLocal(value: string): string {
    if (!value) {
        return new Date().toISOString()
    }
    const trimmed = value.trim()
    // datetime-local strings lack an offset; interpret them in Asia/Bangkok (+07:00)
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
        const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed
        const bangkokDate = new Date(`${withSeconds}+07:00`)
        if (!Number.isNaN(bangkokDate.getTime())) {
            return bangkokDate.toISOString()
        }
    }
    const d = new Date(trimmed)
    return Number.isNaN(d.getTime()) ? trimmed : d.toISOString()
}

export default function StorePage() {
    const { session } = useContext(SessionContext)
    const canWrite =
        session?.role === 'STORE' || session?.role === 'SUPER_ADMIN'

    const [activeTab, setActiveTab] = useUrlTabState<StoreTabKey>(
        STORE_TABS,
        'receiving',
    )
    const [loading, setLoading] = useState(true)
    const [pageError, setPageError] = useState<string | null>(null)
    const [actionMessage, setActionMessage] = useState<string | null>(null)
    const [actionLinks, setActionLinks] = useState<WorkflowBannerAction[]>([])

    const [receivings, setReceivings] = useState<ReceivingRow[]>([])
    const [cabinets, setCabinets] = useState<ColdCabinetSummary[]>([])
    const [coldLots, setColdLots] = useState<ColdLotRow[]>([])
    const [selectedCabinetCode, setSelectedCabinetCode] = useState<
        string | null
    >(null)
    const [selectedZoneCode, setSelectedZoneCode] = useState<string | null>(
        null,
    )
    const [zoneMapCabinetCode, setZoneMapCabinetCode] = useState<string | null>(
        null,
    )
    const [showColdHistory, setShowColdHistory] = useState(false)
    const [rawMaterials, setRawMaterials] = useState<RawMaterialOption[]>([])
    const [suppliers, setSuppliers] = useState<SupplierOption[]>([])
    const [requisitions, setRequisitions] = useState<RequisitionRow[]>([])
    const [issues, setIssues] = useState<RequisitionIssueRow[]>([])
    const [returns, setReturns] = useState<RequisitionReturnRow[]>([])

    // Audit confirmation dialog state
    const [auditDialog, setAuditDialog] = useState<{
        title: string
        confirmLabel: string
        onConfirm: (reason: string) => Promise<void>
    } | null>(null)
    const [auditSubmitting, setAuditSubmitting] = useState(false)
    const [fgRefreshVersion, setFgRefreshVersion] = useState(0)
    const [printingDn, setPrintingDn] = useState<DeliveryRow | null>(null)
    const [printingRcvState, setPrintingRcvState] = useState<{
        open: boolean
        receivingNo: string | null
    }>({ open: false, receivingNo: null })
    const [printingRqState, setPrintingRqState] = useState<{
        open: boolean
        requisitionNo: string | null
    }>({ open: false, requisitionNo: null })
    const [printingPkgState, setPrintingPkgState] = useState<{
        open: boolean
        packages: PackagingRow[]
        packageNo: string | null
    }>({ open: false, packages: [], packageNo: null })
    const [detailRequisition, setDetailRequisition] =
        useState<RequisitionRow | null>(null)

    const rcvGroups = useMemo(
        () => groupReceivingsByRcv(receivings),
        [receivings],
    )

    const handleFgDataChanged = useCallback(() => {
        setFgRefreshVersion((v) => v + 1)
        notifyPendingWorkUpdated()
    }, [])
    const handleCloseAuditDialog = useCallback(() => {
        setAuditDialog(null)
    }, [])
    const handleSetPageError = useCallback((err: string) => {
        setPageError(err)
    }, [])
    const handleSetActionMessage = useCallback((msg: string) => {
        setActionLinks([])
        setActionMessage(msg)
        notifyPendingWorkUpdated()
    }, [])

    // Receiving Create/Edit Drawer
    const [recDrawerOpen, setRecDrawerOpen] = useState(false)
    const [editingReceiving, setEditingReceiving] =
        useState<ReceivingRow | null>(null)
    const [recReceivedAt, setRecReceivedAt] = useState('')
    const [recRawMaterialSku, setRecRawMaterialSku] = useState('')
    const [recVehicleNo, setRecVehicleNo] = useState('')
    const [recGrossKg, setRecGrossKg] = useState('')
    const [recTareKg, setRecTareKg] = useState('0')
    const [recNote, setRecNote] = useState('')
    const [recSuppliersDraft, setRecSuppliersDraft] = useState<
        DraftSupplierLine[]
    >([])
    const [recFormError, setRecFormError] = useState<string | null>(null)
    const [recSubmitting, setRecSubmitting] = useState(false)

    // Cold Put-Away Drawer
    const [putAwayDrawerOpen, setPutAwayDrawerOpen] = useState(false)
    const [putAwayLotNo, setPutAwayLotNo] = useState('')
    const [putAwayCabinetCode, setPutAwayCabinetCode] = useState('CS-001')
    const [putAwayZoneCode, setPutAwayZoneCode] = useState('Z1')
    const [putAwayAt, setPutAwayAt] = useState('')
    const [putAwayKg, setPutAwayKg] = useState('')
    const [putAwayError, setPutAwayError] = useState<string | null>(null)
    const [putAwaySubmitting, setPutAwaySubmitting] = useState(false)

    // Zone Assign / Move Drawer
    const [zoneEditLot, setZoneEditLot] = useState<ColdLotRow | null>(null)
    const [zoneEditPutAwayId, setZoneEditPutAwayId] = useState<number | null>(
        null,
    )
    const [zoneEditCabinetCode, setZoneEditCabinetCode] = useState('CS-001')
    const [zoneEditZoneCode, setZoneEditZoneCode] = useState('Z1')
    const [zoneEditError, setZoneEditError] = useState<string | null>(null)
    const [zoneEditSubmitting, setZoneEditSubmitting] = useState(false)

    // Auto-FIFO Issue Drawer
    const [issueDrawerOpen, setIssueDrawerOpen] = useState(false)
    const [issueReqNo, setIssueReqNo] = useState('')
    const [issueAt, setIssueAt] = useState('')
    const [issueKg, setIssueKg] = useState('')
    const [issueSelectedLotNo, setIssueSelectedLotNo] = useState('')
    const [issueError, setIssueError] = useState<string | null>(null)
    const [issueSubmitting, setIssueSubmitting] = useState(false)

    // Return Drawer
    const [returnDrawerOpen, setReturnDrawerOpen] = useState(false)
    const [returnReqNo, setReturnReqNo] = useState('')
    const [returnLotNo, setReturnLotNo] = useState('')
    const [returnCabinetCode, setReturnCabinetCode] = useState('CS-001')
    const [returnZoneCode, setReturnZoneCode] = useState('')
    const [returnAt, setReturnAt] = useState('')
    const [returnKg, setReturnKg] = useState('')
    const [returnError, setReturnError] = useState<string | null>(null)
    const [returnSubmitting, setReturnSubmitting] = useState(false)

    const loadAll = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
            const [recRes, coldRes, reqRes] = await Promise.all([
                fetch('/api/store/receivings?pageSize=200'),
                fetch('/api/store/cold-put-aways'),
                fetch('/api/store/requisition-issues'),
            ])

            const [recJson, coldJson, reqJson] = await Promise.all([
                recRes.json(),
                coldRes.json(),
                reqRes.json(),
            ])

            if (!recRes.ok || !recJson.ok) {
                throw new Error(
                    extractApiErrorMessage(
                        recJson,
                        'Failed to load RM receivings',
                    ),
                )
            }
            if (!coldRes.ok || !coldJson.ok) {
                throw new Error(
                    extractApiErrorMessage(
                        coldJson,
                        'Failed to load cold storage data',
                    ),
                )
            }
            if (!reqRes.ok || !reqJson.ok) {
                throw new Error(
                    extractApiErrorMessage(
                        reqJson,
                        'Failed to load requisition issues',
                    ),
                )
            }

            setReceivings(Array.isArray(recJson.data) ? recJson.data : [])
            setCabinets(
                Array.isArray(coldJson.data?.cabinets)
                    ? coldJson.data.cabinets
                    : [],
            )
            setColdLots(
                Array.isArray(coldJson.data?.lots) ? coldJson.data.lots : [],
            )
            setRawMaterials(
                Array.isArray(coldJson.data?.rawMaterials)
                    ? coldJson.data.rawMaterials
                    : [],
            )
            setSuppliers(
                Array.isArray(coldJson.data?.suppliers)
                    ? coldJson.data.suppliers
                    : [],
            )
            setRequisitions(
                Array.isArray(reqJson.data?.requisitions)
                    ? reqJson.data.requisitions
                    : [],
            )
            setIssues(
                Array.isArray(reqJson.data?.issues) ? reqJson.data.issues : [],
            )
            setReturns(
                Array.isArray(reqJson.data?.returns) ? reqJson.data.returns : [],
            )
        } catch (err) {
            setPageError(
                err instanceof Error
                    ? err.message
                    : 'Failed to load store workspace',
            )
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void loadAll()
    }, [loadAll])

    // Derived KPIs & lookups
    const headOfFifoSet = useMemo(() => {
        const set = new Set<string>()
        for (const lot of coldLots) {
            if (lot.isHeadOfFifo) {
                set.add(lot.lotNo)
            }
        }
        return set
    }, [coldLots])

    const headOfFifoLot = useMemo(
        () => coldLots.find((lot) => lot.isHeadOfFifo) ?? null,
        [coldLots],
    )

    const kpis = useMemo(() => {
        const totalRemainingKg = round3(
            receivings.reduce((sum, r) => sum + Number(r.remainingKg ?? 0), 0),
        )
        const totalColdStoredKg = round3(
            cabinets.reduce((sum, cab) => sum + Number(cab.storedKg ?? 0), 0),
        )
        const pendingReqs = requisitions.filter((r) => r.pendingKg > 0)
        const pendingIssueKg = round3(
            pendingReqs.reduce((sum, r) => sum + Number(r.pendingKg ?? 0), 0),
        )
        const unputawayCount = receivings.filter(
            (r) =>
                Number(r.remainingKg ?? 0) > 0 &&
                (r.coldPutAways?.length ?? 0) === 0,
        ).length
        return {
            totalRemainingKg,
            totalColdStoredKg,
            activeCabinetsCount: cabinets.filter((c) => c.status === 'ACTIVE')
                .length,
            pendingReqCount: pendingReqs.length,
            pendingIssueKg,
            unputawayCount,
        }
    }, [receivings, cabinets, requisitions])

    const totalCabinetStoredKg = useMemo(
        () =>
            Math.max(
                1,
                round3(
                    cabinets.reduce(
                        (sum, cab) => sum + Number(cab.storedKg ?? 0),
                        0,
                    ),
                ),
            ),
        [cabinets],
    )

    const activeZoneMapCabinet = useMemo(() => {
        if (cabinets.length === 0) return null
        if (selectedCabinetCode) {
            return (
                cabinets.find((c) => c.code === selectedCabinetCode) ??
                cabinets[0]
            )
        }
        if (zoneMapCabinetCode) {
            const match = cabinets.find((c) => c.code === zoneMapCabinetCode)
            if (match) return match
        }
        const cabWithFifo = cabinets.find((c) => Boolean(c.headOfFifoLotNo))
        return cabWithFifo ?? cabinets[0]
    }, [cabinets, selectedCabinetCode, zoneMapCabinetCode])

    const headOfFifoLocationLabel = useMemo(() => {
        if (!headOfFifoLot) return ''
        if (headOfFifoLot.zoneLabels && headOfFifoLot.zoneLabels.length > 0) {
            return headOfFifoLot.zoneLabels.join(', ')
        }
        if (headOfFifoLot.cabinetCodes.length > 0) {
            return headOfFifoLot.cabinetCodes.join(', ')
        }
        return ''
    }, [headOfFifoLot])

    const filteredColdLots = useMemo(() => {
        const targetCab =
            selectedCabinetCode ??
            (selectedZoneCode ? activeZoneMapCabinet?.code ?? null : null)
        return coldLots.filter((lot) => {
            if (!showColdHistory && Number(lot.remainingKg) <= 0) {
                return false
            }
            if (targetCab && !lot.cabinetCodes.includes(targetCab)) {
                return false
            }
            if (selectedZoneCode && targetCab) {
                const locs = lot.locations ?? []
                if (locs.length > 0) {
                    const matched = locs.some((loc) => {
                        if (loc.cabinetCode !== targetCab) return false
                        if (selectedZoneCode === 'UNASSIGNED') {
                            return !loc.zoneCode
                        }
                        return (
                            normalizeZoneCode(loc.zoneCode) === selectedZoneCode
                        )
                    })
                    if (!matched) return false
                } else {
                    const matchedPa = (lot.coldPutAways ?? []).some((pa) => {
                        if (pa.cabinetCode !== targetCab) return false
                        if (selectedZoneCode === 'UNASSIGNED') {
                            return !pa.zoneCode
                        }
                        return (
                            normalizeZoneCode(pa.zoneCode) === selectedZoneCode
                        )
                    })
                    if (!matchedPa) return false
                }
            }
            return true
        })
    }, [
        coldLots,
        selectedCabinetCode,
        selectedZoneCode,
        activeZoneMapCabinet,
        showColdHistory,
    ])

    const rawMaterialOptions = useMemo<SelectOption[]>(
        () =>
            rawMaterials.map((rm) => ({
                value: rm.sku,
                label: `${rm.sku} — ${rm.name}`,
            })),
        [rawMaterials],
    )

    const supplierOptions = useMemo<SelectOption[]>(
        () =>
            suppliers.map((sup) => ({
                value: sup.code,
                label: `${sup.code} — ${sup.name}`,
            })),
        [suppliers],
    )

    const activeCabinetOptions = useMemo<SelectOption[]>(
        () =>
            cabinets
                .filter((c) => c.status === 'ACTIVE')
                .map((c) => ({
                    value: c.code,
                    label: `${c.code} (${c.room} • ${resolveCabinetZoneCount(c.code, c.zoneCount)} Zones)`,
                })),
        [cabinets],
    )

    const pickDefaultZoneForCabinet = useCallback(
        (cabinetCode: string): string => {
            const cab = cabinets.find((c) => c.code === cabinetCode)
            const emptyZone = cab?.zones?.find((z) => z.storedKg <= 0)
            return emptyZone?.zoneCode ?? 'Z1'
        },
        [cabinets],
    )

    const putAwayZoneOptions = useMemo(() => {
        const cab = cabinets.find((c) => c.code === putAwayCabinetCode)
        const count = resolveCabinetZoneCount(
            putAwayCabinetCode,
            cab?.zoneCount,
        )
        const codes = buildCabinetZones(putAwayCabinetCode, count)
        return codes.map((zoneCode) => {
            const summary = cab?.zones?.find((z) => z.zoneCode === zoneCode)
            return {
                zoneCode,
                storedKg: summary?.storedKg ?? 0,
                headOfFifoLotNo: summary?.headOfFifoLotNo ?? null,
            }
        })
    }, [cabinets, putAwayCabinetCode])

    const zoneEditZoneOptions = useMemo(() => {
        const cab = cabinets.find((c) => c.code === zoneEditCabinetCode)
        const count = resolveCabinetZoneCount(
            zoneEditCabinetCode,
            cab?.zoneCount,
        )
        const codes = buildCabinetZones(zoneEditCabinetCode, count)
        return codes.map((zoneCode) => {
            const summary = cab?.zones?.find((z) => z.zoneCode === zoneCode)
            return {
                zoneCode,
                storedKg: summary?.storedKg ?? 0,
                headOfFifoLotNo: summary?.headOfFifoLotNo ?? null,
            }
        })
    }, [cabinets, zoneEditCabinetCode])

    const returnZoneOptions = useMemo<SelectOption[]>(() => {
        const cab = cabinets.find((c) => c.code === returnCabinetCode)
        const codes = buildCabinetZones(returnCabinetCode, cab?.zoneCount)
        return [
            { value: '', label: 'ไม่ระบุ Zone' },
            ...codes.map((z) => ({
                value: z,
                label: `${returnCabinetCode} · ${z}`,
            })),
        ]
    }, [cabinets, returnCabinetCode])

    const putAwayLotOptions = useMemo<SelectOption[]>(
        () =>
            coldLots
                .filter((l) => l.unstoredKg > 0)
                .map((l) => ({
                    value: l.lotNo,
                    label: `${l.lotNo} (${l.rawMaterialSku} • Unstored ${formatKg(l.unstoredKg)} kg)`,
                })),
        [coldLots],
    )

    const requisitionOptions = useMemo<SelectOption[]>(
        () =>
            requisitions.map((r) => ({
                value: r.requisitionNo,
                label: r.isClosedPartial
                    ? `${r.requisitionNo} (${r.rawMaterialSku} • ปิดเบิกแล้ว)`
                    : `${r.requisitionNo} (${r.rawMaterialSku} • Pending ${formatKg(r.pendingKg)} kg)`,
            })),
        [requisitions],
    )

    const selectedIssueReq = useMemo(
        () =>
            requisitions.find((r) => r.requisitionNo === issueReqNo) ?? null,
        [requisitions, issueReqNo],
    )

    const issuePickPreview = useMemo(() => {
        if (!selectedIssueReq) return []
        const targetKg = Number(issueKg)
        if (!Number.isFinite(targetKg) || targetKg <= 0) return []
        const eligibleLots = coldLots
            .filter(
                (l) =>
                    l.rawMaterialSku === selectedIssueReq.rawMaterialSku &&
                    Number(l.remainingKg) > 0,
            )
            .sort(
                (a, b) =>
                    new Date(a.receivedAt).getTime() -
                        new Date(b.receivedAt).getTime() ||
                    (a.lotNo < b.lotNo ? -1 : a.lotNo > b.lotNo ? 1 : 0),
            )

        const picks: Array<{
            lotNo: string
            location: string
            takeKg: number
        }> = []
        let needed = round3(targetKg)
        for (const lot of eligibleLots) {
            if (needed <= 0) break
            const lotRem = round3(Number(lot.remainingKg))
            const locs =
                lot.locations && lot.locations.length > 0
                    ? lot.locations
                    : lot.cabinetCodes.map((c) => ({
                          cabinetCode: c,
                          zoneCode: null,
                          kg: lotRem,
                      }))
            if (locs.length === 0) {
                const take = round3(Math.min(needed, lotRem))
                if (take > 0) {
                    picks.push({
                        lotNo: lot.lotNo,
                        location: 'ยังไม่จัดเก็บ',
                        takeKg: take,
                    })
                    needed = round3(needed - take)
                }
                continue
            }
            for (const loc of locs) {
                if (needed <= 0) break
                const available = round3(Math.min(lotRem, Number(loc.kg)))
                const take = round3(Math.min(needed, available))
                if (take <= 0) continue
                picks.push({
                    lotNo: lot.lotNo,
                    location: formatColdLocation(loc.cabinetCode, loc.zoneCode),
                    takeKg: take,
                })
                needed = round3(needed - take)
            }
        }
        return picks
    }, [coldLots, selectedIssueReq, issueKg])

    const issueOverrideLotOptions = useMemo<SelectOption[]>(() => {
        if (!selectedIssueReq) {
            return [{ value: '', label: 'Auto-FIFO (Oldest Remaining Lot)' }]
        }
        const skuLots = coldLots.filter(
            (l) =>
                l.rawMaterialSku === selectedIssueReq.rawMaterialSku &&
                Number(l.remainingKg) > 0,
        )
        return [
            { value: '', label: 'Auto-FIFO (Oldest Remaining Lot)' },
            ...skuLots.map((l) => ({
                value: l.lotNo,
                label: `${l.lotNo} (${formatKg(l.remainingKg)} kg${l.isHeadOfFifo ? ' • FIFO HEAD' : ''})`,
            })),
        ]
    }, [coldLots, selectedIssueReq])

    const selectedReturnReq = useMemo(
        () =>
            requisitions.find((r) => r.requisitionNo === returnReqNo) ?? null,
        [requisitions, returnReqNo],
    )

    const returnLotOptions = useMemo<SelectOption[]>(() => {
        if (!selectedReturnReq) {
            return []
        }
        const issuedMap = new Map<string, number>()
        for (const issue of selectedReturnReq.issues) {
            issuedMap.set(
                issue.lotNo,
                round3((issuedMap.get(issue.lotNo) ?? 0) + Number(issue.kg)),
            )
        }
        for (const ret of selectedReturnReq.returns) {
            issuedMap.set(
                ret.lotNo,
                round3((issuedMap.get(ret.lotNo) ?? 0) - Number(ret.kg)),
            )
        }
        return Array.from(issuedMap.entries())
            .filter(([, netKg]) => netKg > 0)
            .map(([lotNo, netKg]) => ({
                value: lotNo,
                label: `${lotNo} (Net Issued ${formatKg(netKg)} kg)`,
            }))
    }, [selectedReturnReq])

    const draftReceivingTotals = useMemo(() => {
        const gross = Number(recGrossKg) || 0
        const tare = Number(recTareKg) || 0
        const netKg = round3(gross - tare)
        const suppliersSum = round3(
            recSuppliersDraft.reduce(
                (sum, row) => sum + (Number(row.billedKg) || 0),
                0,
            ),
        )
        const diffKg = round3(netKg - suppliersSum)
        return {
            netKg,
            suppliersSum,
            diffKg,
            isBalanced: netKg > 0 && Math.abs(diffKg) <= 0.001,
        }
    }, [recGrossKg, recTareKg, recSuppliersDraft])

    // ========================================================================
    // Receiving CRUD Handlers
    // ========================================================================

    const openCreateReceivingDrawer = () => {
        setEditingReceiving(null)
        setRecReceivedAt(toDateInputBangkok())
        setRecRawMaterialSku(rawMaterials[0]?.sku ?? '')
        setRecVehicleNo('')
        setRecGrossKg('1050')
        setRecTareKg('50')
        setRecNote('')
        setRecSuppliersDraft([
            {
                supplierCode: suppliers[0]?.code ?? '',
                billedKg: '1000',
                unitPrice: '12',
            },
        ])
        setRecFormError(null)
        setRecDrawerOpen(true)
    }

    const openEditReceivingDrawer = (rec: ReceivingRow) => {
        setEditingReceiving(rec)
        setRecReceivedAt(toDateInputBangkok(rec.receivedAt))
        setRecRawMaterialSku(rec.rawMaterialSku)
        setRecVehicleNo(rec.vehicleNo ?? '')
        setRecGrossKg(String(rec.grossKg))
        setRecTareKg(String(rec.tareKg))
        setRecNote(rec.note ?? '')
        setRecSuppliersDraft(
            rec.suppliers.length > 0
                ? rec.suppliers.map((s) => ({
                      supplierCode: s.supplierCode,
                      billedKg: String(s.billedKg),
                      unitPrice: String(s.unitPrice),
                  }))
                : [{ supplierCode: suppliers[0]?.code ?? '', billedKg: '0', unitPrice: '0' }],
        )
        setRecFormError(null)
        setRecDrawerOpen(true)
    }

    const submitCreateReceiving = async () => {
        setRecSubmitting(true)
        setRecFormError(null)
        try {
            const res = await fetch('/api/store/receivings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    receivedAt: toIsoDateStartBangkok(recReceivedAt),
                    rawMaterialSku: recRawMaterialSku,
                    vehicleNo: recVehicleNo.trim() || null,
                    grossKg: Number(recGrossKg),
                    tareKg: Number(recTareKg || 0),
                    note: recNote.trim() || null,
                    suppliers: recSuppliersDraft.map((s) => ({
                        supplierCode: s.supplierCode,
                        billedKg: Number(s.billedKg),
                        unitPrice: Number(s.unitPrice),
                    })),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setRecFormError(
                    extractApiErrorMessage(json, 'Failed to create receiving'),
                )
                return
            }
            setRecDrawerOpen(false)
            const createdRcvNo = String(json.data.receivingNo ?? '')
            setActionMessage(
                `Created ${createdRcvNo} (${json.data.lotNo})`,
            )
            setActionLinks([
                {
                    label: 'จัดเก็บเข้าห้องเย็น',
                    icon: <PiSnowflakeDuotone aria-hidden="true" />,
                    tone: 'primary',
                    onClick: () => setActiveTab('cold-storage'),
                },
                ...(createdRcvNo
                    ? [
                          {
                              label: 'พิมพ์ใบรับ (RCV)',
                              icon: <PiPrinterDuotone aria-hidden="true" />,
                              tone: 'neutral' as const,
                              onClick: () =>
                                  setPrintingRcvState({
                                      open: true,
                                      receivingNo: createdRcvNo,
                                  }),
                          },
                      ]
                    : []),
            ])
            notifyPendingWorkUpdated()
            await loadAll()
        } catch {
            setRecFormError('Network error while creating receiving')
        } finally {
            setRecSubmitting(false)
        }
    }

    const handleReceivingDrawerSubmit = () => {
        if (!recRawMaterialSku) {
            setRecFormError('Raw material SKU is required')
            return
        }
        if (draftReceivingTotals.netKg <= 0) {
            setRecFormError('Net weight (grossKg - tareKg) must be greater than 0')
            return
        }
        if (recSuppliersDraft.length === 0) {
            setRecFormError('At least one supplier line is required')
            return
        }
        if (
            recSuppliersDraft.some(
                (s) =>
                    !s.supplierCode ||
                    !Number.isFinite(Number(s.billedKg)) ||
                    Number(s.billedKg) <= 0 ||
                    !Number.isFinite(Number(s.unitPrice)) ||
                    Number(s.unitPrice) < 0,
            )
        ) {
            setRecFormError(
                'Each supplier line requires code, billedKg > 0, and unitPrice >= 0',
            )
            return
        }
        if (!draftReceivingTotals.isBalanced) {
            setRecFormError(
                `Supplier billed kg (${formatKg(draftReceivingTotals.suppliersSum)}) must equal Net kg (${formatKg(draftReceivingTotals.netKg)})`,
            )
            return
        }

        if (!editingReceiving) {
            void submitCreateReceiving()
            return
        }

        setAuditDialog({
            title: `Update ${editingReceiving.lotNo}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                setAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/store/receivings/${encodeURIComponent(editingReceiving.lotNo)}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                receivedAt: toIsoDateStartBangkok(recReceivedAt),
                                rawMaterialSku: recRawMaterialSku,
                                vehicleNo: recVehicleNo.trim() || null,
                                grossKg: Number(recGrossKg),
                                tareKg: Number(recTareKg || 0),
                                note: recNote.trim() || null,
                                suppliers: recSuppliersDraft.map((s) => ({
                                    supplierCode: s.supplierCode,
                                    billedKg: Number(s.billedKg),
                                    unitPrice: Number(s.unitPrice),
                                })),
                                reason,
                            }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setRecFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update receiving',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setRecDrawerOpen(false)
                    setActionMessage(`Updated ${editingReceiving.lotNo}`)
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setRecFormError('Network error while updating receiving')
                    setAuditDialog(null)
                } finally {
                    setAuditSubmitting(false)
                }
            },
        })
    }

    const requestDeleteReceiving = (rec: ReceivingRow) => {
        setAuditDialog({
            title: `Delete ${rec.lotNo} (${rec.receivingNo})`,
            confirmLabel: 'Delete Lot',
            onConfirm: async (reason: string) => {
                setAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/store/receivings/${encodeURIComponent(rec.lotNo)}`,
                        {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to delete receiving',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(`Deleted ${rec.lotNo}`)
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setPageError('Network error while deleting receiving')
                    setAuditDialog(null)
                } finally {
                    setAuditSubmitting(false)
                }
            },
        })
    }

    const requestDeleteRequisition = (reqRow: RequisitionRow) => {
        setAuditDialog({
            title: `Delete ${reqRow.requisitionNo}`,
            confirmLabel: 'Delete RQ',
            onConfirm: async (reason: string) => {
                setAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/store/requisitions/${encodeURIComponent(reqRow.requisitionNo)}`,
                        {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to delete requisition',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(`Deleted ${reqRow.requisitionNo}`)
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setPageError('Network error while deleting requisition')
                    setAuditDialog(null)
                } finally {
                    setAuditSubmitting(false)
                }
            },
        })
    }

    const requestCloseRequisition = (reqRow: RequisitionRow) => {
        const shortfallKg =
            reqRow.shortfallKg ??
            Math.max(0, round3(reqRow.requestedKg - reqRow.netIssuedKg))
        setAuditDialog({
            title: `ปิดการเบิก ${reqRow.requisitionNo} (${formatKg(reqRow.netIssuedKg)} / ${formatKg(reqRow.requestedKg)} kg • ขาด ${formatKg(shortfallKg)} kg)`,
            confirmLabel: 'ปิดการเบิก (เริ่มผลิต)',
            onConfirm: async (reason: string) => {
                setAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/store/requisitions/${encodeURIComponent(reqRow.requisitionNo)}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'close', reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to close requisition',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(
                        `Closed ${reqRow.requisitionNo} at ${formatKg(reqRow.netIssuedKg)} / ${formatKg(reqRow.requestedKg)} kg`,
                    )
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setPageError('Network error while closing requisition')
                    setAuditDialog(null)
                } finally {
                    setAuditSubmitting(false)
                }
            },
        })
    }

    // ========================================================================
    // Cold Put-Away Handlers
    // ========================================================================

    const openPutAwayDrawer = (
        lot?: {
            lotNo: string
            unstoredKg?: number
            netKg?: string | number
            receivedAt?: string
        },
        preset?: { cabinetCode?: string; zoneCode?: string },
    ) => {
        const fallbackLot =
            lot ?? coldLots.find((l) => l.unstoredKg > 0) ?? coldLots[0]
        const nextCab =
            preset?.cabinetCode ?? activeCabinetOptions[0]?.value ?? 'CS-001'
        const nextZone = preset?.zoneCode ?? pickDefaultZoneForCabinet(nextCab)
        setPutAwayLotNo(fallbackLot?.lotNo ?? '')
        setPutAwayCabinetCode(nextCab)
        setPutAwayZoneCode(nextZone)
        setPutAwayAt(toDateTimeLocalValue())
        setPutAwayKg(
            fallbackLot
                ? String(
                      fallbackLot.unstoredKg ?? Number(fallbackLot.netKg ?? 0),
                  )
                : '',
        )
        setPutAwayError(null)
        setPutAwayDrawerOpen(true)
    }

    const submitColdPutAway = async () => {
        if (!putAwayLotNo || !putAwayCabinetCode) {
            setPutAwayError('Lot and active cabinet are required')
            return
        }
        const kgVal = Number(putAwayKg)
        if (!Number.isFinite(kgVal) || kgVal <= 0) {
            setPutAwayError('Put-away kg must be greater than 0')
            return
        }
        setPutAwaySubmitting(true)
        setPutAwayError(null)
        try {
            const res = await fetch('/api/store/cold-put-aways', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    lotNo: putAwayLotNo,
                    cabinetCode: putAwayCabinetCode,
                    zoneCode: putAwayZoneCode || null,
                    at: toIsoStringFromLocal(putAwayAt),
                    kg: kgVal,
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setPutAwayError(
                    extractApiErrorMessage(json, 'Failed to record put-away'),
                )
                return
            }
            setPutAwayDrawerOpen(false)
            setActionMessage(
                `Stored ${formatKg(kgVal)} kg of ${putAwayLotNo} in ${formatColdLocation(putAwayCabinetCode, putAwayZoneCode)}`,
            )
            notifyPendingWorkUpdated()
            await loadAll()
        } catch {
            setPutAwayError('Network error while recording cold put-away')
        } finally {
            setPutAwaySubmitting(false)
        }
    }

    const openZoneEditDrawer = (lot: ColdLotRow) => {
        const firstPa = lot.coldPutAways?.[0]
        if (!firstPa) return
        setZoneEditLot(lot)
        setZoneEditPutAwayId(firstPa.id)
        setZoneEditCabinetCode(firstPa.cabinetCode)
        setZoneEditZoneCode(
            normalizeZoneCode(firstPa.zoneCode) ??
                pickDefaultZoneForCabinet(firstPa.cabinetCode),
        )
        setZoneEditError(null)
    }

    const submitZoneEdit = async () => {
        if (!zoneEditLot || !zoneEditPutAwayId || !zoneEditCabinetCode) {
            setZoneEditError('Put-away record and cabinet are required')
            return
        }
        setZoneEditSubmitting(true)
        setZoneEditError(null)
        try {
            const res = await fetch('/api/store/cold-put-aways', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: zoneEditPutAwayId,
                    cabinetCode: zoneEditCabinetCode,
                    zoneCode: zoneEditZoneCode || null,
                    reason: `Assign zone ${formatColdLocation(zoneEditCabinetCode, zoneEditZoneCode)} for ${zoneEditLot.lotNo}`,
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setZoneEditError(
                    extractApiErrorMessage(json, 'Failed to update zone'),
                )
                return
            }
            const updatedLotNo = zoneEditLot.lotNo
            setZoneEditLot(null)
            setActionMessage(
                `Updated zone for ${updatedLotNo} → ${formatColdLocation(zoneEditCabinetCode, zoneEditZoneCode)}`,
            )
            notifyPendingWorkUpdated()
            await loadAll()
        } catch {
            setZoneEditError('Network error while updating zone')
        } finally {
            setZoneEditSubmitting(false)
        }
    }

    // ========================================================================
    // Auto-FIFO Issue & Reversal & Return Handlers
    // ========================================================================

    const openIssueDrawer = (req?: RequisitionRow) => {
        const target =
            req ?? requisitions.find((r) => r.pendingKg > 0) ?? requisitions[0]
        setIssueReqNo(target?.requisitionNo ?? '')
        setIssueAt(toDateTimeLocalValue())
        setIssueKg(target ? String(target.pendingKg || target.requestedKg) : '')
        setIssueSelectedLotNo('')
        setIssueError(null)
        setIssueDrawerOpen(true)
    }

    const submitAutoFifoIssue = async () => {
        if (!issueReqNo) {
            setIssueError('Requisition is required')
            return
        }
        const kgVal = Number(issueKg)
        if (!Number.isFinite(kgVal) || kgVal <= 0) {
            setIssueError('Issue kg must be greater than 0')
            return
        }
        setIssueSubmitting(true)
        setIssueError(null)
        try {
            const res = await fetch('/api/store/requisition-issues/auto-fifo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    requisitionNo: issueReqNo,
                    issuedAt: toIsoStringFromLocal(issueAt),
                    kg: kgVal,
                    ...(issueSelectedLotNo
                        ? { selectedLotNo: issueSelectedLotNo }
                        : {}),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setIssueError(
                    extractApiErrorMessage(json, 'Failed to issue raw material'),
                )
                return
            }
            const allocCount = json.data?.allocations?.length ?? 0
            setIssueDrawerOpen(false)
            setActionMessage(
                `Issued ${formatKg(kgVal)} kg for ${issueReqNo} (${allocCount} FIFO allocation${allocCount === 1 ? '' : 's'})`,
            )
            notifyPendingWorkUpdated()
            await loadAll()
        } catch {
            setIssueError('Network error while issuing raw material')
        } finally {
            setIssueSubmitting(false)
        }
    }

    const requestReverseIssue = (issue: RequisitionIssueRow) => {
        setAuditDialog({
            title: `Reverse Issue ${issue.requisitionNo} Round #${issue.round} (${issue.lotNo})`,
            confirmLabel: 'Reverse Issue',
            onConfirm: async (reason: string) => {
                setAuditSubmitting(true)
                try {
                    const res = await fetch(
                        `/api/store/requisition-issues?id=${issue.id}`,
                        {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to reverse requisition issue',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(
                        `Reversed ${formatKg(issue.kg)} kg back to ${issue.lotNo}`,
                    )
                    notifyPendingWorkUpdated()
                    await loadAll()
                } catch {
                    setPageError('Network error while reversing issue')
                    setAuditDialog(null)
                } finally {
                    setAuditSubmitting(false)
                }
            },
        })
    }

    const openReturnDrawer = (req?: RequisitionRow) => {
        const target =
            req ?? requisitions.find((r) => r.netIssuedKg > 0) ?? requisitions[0]
        setReturnReqNo(target?.requisitionNo ?? '')
        const firstIssue = target?.issues[0]
        setReturnLotNo(firstIssue?.lotNo ?? '')
        setReturnCabinetCode(
            firstIssue?.cabinetCode ?? activeCabinetOptions[0]?.value ?? 'CS-001',
        )
        setReturnZoneCode(normalizeZoneCode(firstIssue?.zoneCode) ?? '')
        setReturnAt(toDateTimeLocalValue())
        setReturnKg('')
        setReturnError(null)
        setReturnDrawerOpen(true)
    }

    const submitReturn = async () => {
        if (!returnReqNo || !returnLotNo || !returnCabinetCode) {
            setReturnError('Requisition, RM lot, and cabinet are required')
            return
        }
        const kgVal = Number(returnKg)
        if (!Number.isFinite(kgVal) || kgVal <= 0) {
            setReturnError('Return kg must be greater than 0')
            return
        }
        setReturnSubmitting(true)
        setReturnError(null)
        try {
            const res = await fetch('/api/store/requisition-returns', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    requisitionNo: returnReqNo,
                    lotNo: returnLotNo,
                    cabinetCode: returnCabinetCode,
                    zoneCode: returnZoneCode || null,
                    at: toIsoStringFromLocal(returnAt),
                    kg: kgVal,
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setReturnError(
                    extractApiErrorMessage(json, 'Failed to record return'),
                )
                return
            }
            setReturnDrawerOpen(false)
            setActionMessage(
                `Returned ${formatKg(kgVal)} kg to ${returnLotNo} (${formatColdLocation(returnCabinetCode, returnZoneCode)})`,
            )
            notifyPendingWorkUpdated()
            await loadAll()
        } catch {
            setReturnError('Network error while recording return')
        } finally {
            setReturnSubmitting(false)
        }
    }

    // ========================================================================
    // Table Columns (with accessorFn covering all searchable fields)
    // ========================================================================

    const coldLotColumns = useMemo<ColumnDef<ColdLotRow, unknown>[]>(
        () => [
            {
                id: 'fifoOrder',
                header: 'FIFO Queue',
                accessorFn: (row) =>
                    `${row.lotNo} ${row.isHeadOfFifo ? 'HEAD FIFO' : ''} ${row.receivedAt}`,
                cell: ({ row }) => (
                    <div className="flex items-center gap-2">
                        {row.original.isHeadOfFifo ? (
                            <StatusPill status="FIFO" code="FIFO" />
                        ) : Number(row.original.remainingKg) > 0 ? (
                            <StatusPill status="ACTIVE" code="QUEUED" />
                        ) : (
                            <StatusPill status="INACTIVE" code="EMPTY" />
                        )}
                        <div>
                            <div className="font-mono font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                                {row.original.lotNo}
                            </div>
                            <div className="font-mono text-xs tabular-nums text-gray-500">
                                {formatDateIsoDisplay(row.original.receivedAt)}
                            </div>
                        </div>
                    </div>
                ),
            },
            {
                id: 'rawMaterial',
                header: 'Raw Material',
                accessorFn: (row) =>
                    `${row.rawMaterialSku} ${row.rawMaterial?.name ?? ''}`,
                cell: ({ row }) => (
                    <div>
                        <div className="font-mono text-xs font-semibold">
                            {row.original.rawMaterialSku}
                        </div>
                        <div className="text-xs text-gray-500">
                            {row.original.rawMaterial?.name ?? '—'}
                        </div>
                    </div>
                ),
            },
            {
                id: 'suppliers',
                header: 'Sup Code',
                accessorFn: (row) =>
                    (row.suppliers ?? [])
                        .map(
                            (s) =>
                                `${s.supplierCode} ${s.supplier?.name ?? ''}`,
                        )
                        .join(' '),
                cell: ({ row }) => {
                    const uniqueSuppliers = Array.from(
                        new Map(
                            (row.original.suppliers ?? []).map((s) => [
                                s.supplierCode,
                                s.supplier?.name ?? s.supplierCode,
                            ]),
                        ).entries(),
                    )
                    if (uniqueSuppliers.length === 0) {
                        return <span className="text-xs text-gray-400">—</span>
                    }
                    return (
                        <div className="flex flex-wrap gap-1">
                            {uniqueSuppliers.map(([code, name]) => (
                                <span key={code} title={name}>
                                    <Tag className="font-mono text-xs font-semibold">
                                        {code}
                                    </Tag>
                                </span>
                            ))}
                        </div>
                    )
                },
            },
            {
                id: 'cabinets',
                header: 'Cabinet / Zone',
                accessorFn: (row) =>
                    [
                        ...row.cabinetCodes,
                        ...(row.zoneLabels ?? []),
                    ].join(' '),
                cell: ({ row }) => {
                    const locs = row.original.locations ?? []
                    if (locs.length > 0) {
                        return (
                            <div className="flex flex-wrap gap-1">
                                {locs.map((loc, idx) => (
                                    <Tag
                                        key={`${loc.cabinetCode}-${loc.zoneCode ?? 'none'}-${idx}`}
                                        className="inline-flex items-center gap-1 font-mono text-xs tabular-nums"
                                    >
                                        <PiSnowflakeDuotone aria-hidden="true" />
                                        {loc.zoneCode
                                            ? formatColdLocation(
                                                  loc.cabinetCode,
                                                  loc.zoneCode,
                                              )
                                            : `${loc.cabinetCode} · ยังไม่ระบุ Zone`}
                                        {locs.length > 1 && (
                                            <span className="text-gray-400">
                                                ({formatKg(loc.kg)} kg)
                                            </span>
                                        )}
                                    </Tag>
                                ))}
                            </div>
                        )
                    }
                    return row.original.cabinetCodes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                            {row.original.cabinetCodes.map((cab) => (
                                <Tag
                                    key={cab}
                                    className="inline-flex items-center gap-1 font-mono text-xs"
                                >
                                    <PiSnowflakeDuotone aria-hidden="true" />
                                    {cab}
                                </Tag>
                            ))}
                        </div>
                    ) : (
                        <StatusPill status="PENDING" code="UNASSIGNED" />
                    )
                },
            },
            {
                id: 'remaining',
                header: 'Remaining / Put-Away',
                accessorFn: (row) =>
                    `${row.remainingKg} ${row.putAwayTotalKg} ${row.unstoredKg}`,
                cell: ({ row }) => (
                    <div className="font-mono text-xs tabular-nums">
                        <div className="font-semibold text-gray-900 dark:text-gray-100">
                            {formatKg(row.original.remainingKg)} kg remaining
                        </div>
                        <div className="text-gray-500">
                            Stored {formatKg(row.original.putAwayTotalKg)} /{' '}
                            {formatKg(row.original.netKg)} kg
                        </div>
                    </div>
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const hasPutAways =
                        (row.original.coldPutAways?.length ?? 0) > 0
                    const isDepleted = Number(row.original.remainingKg) <= 0
                    if (!canWrite) {
                        return (
                            <span className="text-xs text-gray-400">
                                {row.original.unstoredKg <= 0
                                    ? isDepleted
                                        ? 'Depleted'
                                        : 'Stored'
                                    : 'Read'}
                            </span>
                        )
                    }
                    if (row.original.unstoredKg <= 0 && (!hasPutAways || isDepleted)) {
                        return (
                            <span className="text-xs text-gray-400">
                                {isDepleted ? 'Depleted' : 'Stored'}
                            </span>
                        )
                    }
                    return (
                        <div className="flex items-center gap-1.5">
                            {row.original.unstoredKg > 0 && (
                                <IconActionButton
                                    icon={<PiSnowflakeDuotone />}
                                    label={`Put away ${row.original.lotNo}`}
                                    tone="primary"
                                    onClick={() =>
                                        openPutAwayDrawer(row.original)
                                    }
                                />
                            )}
                            {hasPutAways && !isDepleted && (
                                <IconActionButton
                                    icon={<PiMapPinDuotone />}
                                    label={`Assign zone ${row.original.lotNo}`}
                                    tone="neutral"
                                    onClick={() =>
                                        openZoneEditDrawer(row.original)
                                    }
                                />
                            )}
                        </div>
                    )
                },
            },
        ],
        [canWrite],
    )

    const requisitionColumns = useMemo<ColumnDef<RequisitionRow, unknown>[]>(
        () => [
            {
                id: 'requisitionNo',
                header: 'Requisition',
                accessorFn: (row) =>
                    `${row.requisitionNo} ${row.rawMaterialSku} ${row.rawMaterial?.name ?? ''} ${row.batch?.batchNo ?? ''}`,
                cell: ({ row }) => (
                    <div>
                        <div className="font-mono font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                            {row.original.requisitionNo}
                        </div>
                        <div className="font-mono text-xs tabular-nums text-gray-500">
                            {row.original.rawMaterialSku}
                            {row.original.batch?.batchNo
                                ? ` • ${row.original.batch.batchNo}`
                                : ''}
                        </div>
                    </div>
                ),
            },
            {
                id: 'dates',
                header: 'Requested / Needed',
                accessorFn: (row) =>
                    `${formatDateIsoDisplay(row.requestedAt)} ${formatDateIsoDisplay(row.neededAt)}`,
                cell: ({ row }) => (
                    <div className="font-mono text-xs tabular-nums">
                        <div>{formatDateIsoDisplay(row.original.requestedAt)}</div>
                        <div className="text-gray-500">
                            Need: {formatDateIsoDisplay(row.original.neededAt)}
                        </div>
                    </div>
                ),
            },
            {
                id: 'quantities',
                header: 'Requested / Net Issued / Pending',
                accessorFn: (row) =>
                    `${row.requestedKg} ${row.netIssuedKg} ${row.pendingKg}`,
                cell: ({ row }) => (
                    <div className="flex items-center justify-between gap-2">
                        <div className="font-mono text-xs tabular-nums">
                            <div className="font-semibold text-gray-900 dark:text-gray-100">
                                {formatKg(row.original.netIssuedKg)} /{' '}
                                {formatKg(row.original.requestedKg)} kg
                            </div>
                            <div className="text-gray-500">
                                {row.original.isClosedPartial ? (
                                    <>
                                        ปิดเบิกแล้ว (ขาด{' '}
                                        {formatKg(
                                            row.original.shortfallKg ??
                                                Math.max(
                                                    0,
                                                    round3(
                                                        row.original
                                                            .requestedKg -
                                                            row.original
                                                                .netIssuedKg,
                                                    ),
                                                ),
                                        )}{' '}
                                        kg) • Ret:{' '}
                                        {formatKg(row.original.returnedKg)} kg
                                    </>
                                ) : (
                                    <>
                                        Pending:{' '}
                                        {formatKg(row.original.pendingKg)} kg •
                                        Ret: {formatKg(row.original.returnedKg)}{' '}
                                        kg
                                    </>
                                )}
                            </div>
                        </div>
                        <IconActionButton
                            icon={<PiEyeDuotone />}
                            label={`ดูรายละเอียดวัตถุดิบ ${row.original.requisitionNo}`}
                            tone="primary"
                            onClick={() => setDetailRequisition(row.original)}
                        />
                    </div>
                ),
            },
            {
                id: 'status',
                header: 'Status',
                accessorFn: (row) =>
                    row.isClosedPartial
                        ? row.isProductionStarted
                            ? 'CLOSED · PROD'
                            : 'CLOSED'
                        : row.pendingKg <= 0
                          ? 'FULFILLED'
                          : 'PENDING',
                cell: ({ row }) => {
                    if (row.original.isClosedPartial) {
                        return (
                            <StatusPill
                                status="PASS"
                                code={
                                    row.original.isProductionStarted
                                        ? 'CLOSED · PROD'
                                        : 'CLOSED'
                                }
                            />
                        )
                    }
                    return row.original.pendingKg <= 0 ? (
                        <StatusPill status="PASS" code="FULFILLED" />
                    ) : (
                        <StatusPill status="PENDING" code="PENDING" />
                    )
                },
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const req = row.original
                    if (!canWrite) {
                        return (
                            <div className="flex items-center gap-2">
                                <IconActionButton
                                    icon={<PiPrinterDuotone />}
                                    label={`Print ${req.requisitionNo}`}
                                    tone="neutral"
                                    onClick={() =>
                                        setPrintingRqState({
                                            open: true,
                                            requisitionNo: req.requisitionNo,
                                        })
                                    }
                                />
                            </div>
                        )
                    }
                    const isClosed =
                        Boolean(req.isClosed) || req.pendingKg <= 0
                    const canManualClose =
                        req.netIssuedKg > 0 && req.pendingKg > 0 && !isClosed
                    const hasLinkedBatch = Boolean(req.batch)
                    const hasMovements =
                        req.issues.length > 0 || req.returns.length > 0
                    const canDeleteRq = !hasLinkedBatch && !hasMovements
                    const blockers = [
                        hasLinkedBatch ? 'Batch' : '',
                        hasMovements ? 'Issues/Returns' : '',
                    ]
                        .filter(Boolean)
                        .join(' & ')
                    return (
                        <div className="flex items-center gap-2">
                            <IconActionButton
                                icon={<PiPrinterDuotone />}
                                label={`Print ${req.requisitionNo}`}
                                tone="neutral"
                                onClick={() =>
                                    setPrintingRqState({
                                        open: true,
                                        requisitionNo: req.requisitionNo,
                                    })
                                }
                            />
                            <IconActionButton
                                icon={<PiQueueDuotone />}
                                label={
                                    isClosed
                                        ? `${req.requisitionNo} is closed`
                                        : `Auto-FIFO issue ${req.requisitionNo}`
                                }
                                tone="primary"
                                disabled={isClosed}
                                onClick={() => openIssueDrawer(req)}
                            />
                            {canManualClose && (
                                <IconActionButton
                                    icon={<PiCheckCircleDuotone />}
                                    label={`ปิดการเบิก ${req.requisitionNo} (ไม่ต้องครบตาม Plan)`}
                                    tone="success"
                                    onClick={() => requestCloseRequisition(req)}
                                />
                            )}
                            {req.netIssuedKg > 0 && (
                                <IconActionButton
                                    icon={<PiArrowUUpLeftDuotone />}
                                    label={`Return RM ${req.requisitionNo}`}
                                    onClick={() => openReturnDrawer(req)}
                                />
                            )}
                            <IconActionButton
                                icon={<PiTrashDuotone />}
                                label={
                                    canDeleteRq
                                        ? `Delete ${req.requisitionNo}`
                                        : `Cannot delete ${req.requisitionNo}: remove linked ${blockers} first`
                                }
                                tone="danger"
                                disabled={!canDeleteRq}
                                onClick={() => requestDeleteRequisition(req)}
                            />
                        </div>
                    )
                },
            },
        ],
        [canWrite],
    )

    const issueColumns = useMemo<ColumnDef<RequisitionIssueRow, unknown>[]>(
        () => [
            {
                id: 'requisitionRound',
                header: 'RQ / Round',
                accessorFn: (row) =>
                    `${row.requisitionNo} R${row.round} ${row.lotNo} ${row.cabinetCode}`,
                cell: ({ row }) => (
                    <div className="font-mono text-xs tabular-nums">
                        <span className="font-semibold text-gray-900 dark:text-gray-100">
                            {row.original.requisitionNo}
                        </span>{' '}
                        <Tag className="font-mono text-xs">
                            R{row.original.round}
                        </Tag>
                    </div>
                ),
            },
            {
                id: 'issuedAt',
                header: 'Issued At',
                accessorFn: (row) => formatDateTimeDisplay(row.issuedAt),
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateTimeDisplay(row.original.issuedAt)}
                    </span>
                ),
            },
            {
                id: 'lotCabinet',
                header: 'RM Lot / Cabinet · Zone',
                accessorFn: (row) =>
                    `${row.lotNo} ${row.cabinetCode} ${row.zoneCode ?? ''}`,
                cell: ({ row }) => (
                    <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                        <span className="font-semibold">
                            {row.original.lotNo}
                        </span>
                        <Tag className="inline-flex items-center gap-1 font-mono text-xs">
                            <PiSnowflakeDuotone aria-hidden="true" />
                            {formatColdLocation(
                                row.original.cabinetCode,
                                row.original.zoneCode,
                            )}
                        </Tag>
                    </div>
                ),
            },
            {
                id: 'kg',
                header: 'Issued Kg',
                accessorFn: (row) => String(row.kg),
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {formatKg(row.original.kg)} kg
                    </span>
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) =>
                    canWrite ? (
                        <IconActionButton
                            icon={<PiTrashDuotone />}
                            label={`Reverse issue ${row.original.requisitionNo} R${row.original.round}`}
                            tone="danger"
                            onClick={() => requestReverseIssue(row.original)}
                        />
                    ) : (
                        <span className="text-xs text-gray-400">Read</span>
                    ),
            },
        ],
        [canWrite],
    )

    const returnColumns = useMemo<ColumnDef<RequisitionReturnRow, unknown>[]>(
        () => [
            {
                id: 'requisitionNo',
                header: 'Requisition',
                accessorFn: (row) =>
                    `${row.requisitionNo} ${row.lotNo} ${row.cabinetCode}`,
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {row.original.requisitionNo}
                    </span>
                ),
            },
            {
                id: 'at',
                header: 'Returned At',
                accessorFn: (row) => formatDateTimeDisplay(row.at),
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatDateTimeDisplay(row.original.at)}
                    </span>
                ),
            },
            {
                id: 'lotCabinet',
                header: 'RM Lot / Cabinet · Zone',
                accessorFn: (row) =>
                    `${row.lotNo} ${row.cabinetCode} ${row.zoneCode ?? ''}`,
                cell: ({ row }) => (
                    <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                        <span className="font-semibold">
                            {row.original.lotNo}
                        </span>
                        <Tag className="inline-flex items-center gap-1 font-mono text-xs">
                            <PiSnowflakeDuotone aria-hidden="true" />
                            {formatColdLocation(
                                row.original.cabinetCode,
                                row.original.zoneCode,
                            )}
                        </Tag>
                    </div>
                ),
            },
            {
                id: 'kg',
                header: 'Returned Kg',
                accessorFn: (row) => String(row.kg),
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-success">
                        +{formatKg(row.original.kg)} kg
                    </span>
                ),
            },
        ],
        [],
    )

    return (
        <>
            <div
                className={
                    printingDn ||
                    printingRcvState.open ||
                    printingRqState.open ||
                    printingPkgState.open
                        ? 'no-print mx-auto w-full min-w-0 max-w-[1440px] space-y-5'
                        : 'mx-auto w-full min-w-0 max-w-[1440px] space-y-5'
                }
            >
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <span
                            aria-hidden="true"
                            className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                        >
                            <PiWarehouseDuotone />
                        </span>
                        <div>
                            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                                Store &amp; Cold Storage
                            </h1>
                            <p className="text-xs text-gray-500">
                                RM Receiving • CS-001..003 • FG Tanks • Packaging
                                • Deliveries
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <IconActionButton
                            icon={<PiArrowsClockwiseDuotone />}
                            label="Refresh store data"
                            onClick={() => {
                                void loadAll()
                                handleFgDataChanged()
                            }}
                        />
                    {canWrite && (
                        <Button
                            variant="solid"
                            size="sm"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={openCreateReceivingDrawer}
                        >
                            + RCV
                        </Button>
                    )}
                </div>
            </div>

            {actionMessage && (
                <WorkflowActionBanner
                    message={actionMessage}
                    actions={actionLinks}
                    onDismiss={() => {
                        setActionMessage(null)
                        setActionLinks([])
                    }}
                />
            )}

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

            {/* KPI Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiMetricCard
                    icon={<PiScalesDuotone />}
                    label="RM Remaining"
                    value={formatKg(kpis.totalRemainingKg)}
                    unit="kg"
                    tone="primary"
                />
                <KpiMetricCard
                    icon={<PiSnowflakeDuotone />}
                    label="Cold Stored"
                    value={formatKg(kpis.totalColdStoredKg)}
                    unit={`kg (${kpis.activeCabinetsCount} active)`}
                    tone="success"
                />
                <KpiMetricCard
                    icon={<PiQueueDuotone />}
                    label="Head of FIFO"
                    value={headOfFifoLot?.lotNo ?? '—'}
                    unit={
                        headOfFifoLot
                            ? `${formatKg(headOfFifoLot.remainingKg)} kg${headOfFifoLocationLabel ? ` · ${headOfFifoLocationLabel}` : ''}`
                            : undefined
                    }
                    tone="warning"
                />
                <KpiMetricCard
                    icon={<PiArrowsLeftRightDuotone />}
                    label="Pending RQ"
                    value={kpis.pendingReqCount}
                    unit={`${formatKg(kpis.pendingIssueKg)} kg`}
                    tone="neutral"
                />
            </div>

            {/* Store Tabs (Tabs 1–6 Active) */}
            <Tabs
                value={activeTab}
                onChange={(val) => setActiveTab(val as StoreTabKey)}
            >
                <Tabs.TabList>
                    <Tabs.TabNav
                        value="receiving"
                        icon={<PiTruckDuotone aria-hidden="true" />}
                    >
                        RM Receiving
                    </Tabs.TabNav>
                    <Tabs.TabNav
                        value="cold-storage"
                        icon={<PiSnowflakeDuotone aria-hidden="true" />}
                    >
                        <span>Cold Storage</span>
                        {kpis.unputawayCount > 0 && (
                            <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-primary-subtle px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-primary">
                                {kpis.unputawayCount}
                            </span>
                        )}
                    </Tabs.TabNav>
                    <Tabs.TabNav
                        value="issues-returns"
                        icon={<PiQueueDuotone aria-hidden="true" />}
                    >
                        <span>FIFO Issues & Returns</span>
                        {kpis.pendingReqCount > 0 && (
                            <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-warning-subtle px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-warning">
                                {kpis.pendingReqCount}
                            </span>
                        )}
                    </Tabs.TabNav>
                    {STORE_EXTENSION_TABS.map((tab) => (
                        <Tabs.TabNav
                            key={tab.key}
                            value={tab.key}
                            icon={
                                tab.key === 'tank-put-away' ? (
                                    <PiCylinderDuotone aria-hidden="true" />
                                ) : tab.key === 'packaging' ? (
                                    <PiPackageDuotone aria-hidden="true" />
                                ) : (
                                    <PiTruckDuotone aria-hidden="true" />
                                )
                            }
                        >
                            {tab.label}
                        </Tabs.TabNav>
                    ))}
                </Tabs.TabList>

                <div className="pt-4">
                    {/* Tab 1: RM Receiving (Grouped by RCV) */}
                    <Tabs.TabContent value="receiving">
                        <RmReceivingTab
                            receivings={receivings}
                            loading={loading}
                            canWrite={canWrite}
                            headOfFifoSet={headOfFifoSet}
                            onCreateRcv={openCreateReceivingDrawer}
                            onEditLot={openEditReceivingDrawer}
                            onDeleteLot={requestDeleteReceiving}
                            onPutAwayLot={openPutAwayDrawer}
                            onPrintRcv={(receivingNo) =>
                                setPrintingRcvState({
                                    open: true,
                                    receivingNo: receivingNo ?? null,
                                })
                            }
                        />
                    </Tabs.TabContent>

                    {/* Tab 2: Cold Storage CS-001..003 */}
                    <Tabs.TabContent value="cold-storage">
                        <div className="space-y-5">
                            {headOfFifoLot && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning-subtle/40 px-4 py-2.5 text-xs dark:bg-warning-subtle/15">
                                    <div className="flex flex-wrap items-center gap-2 font-mono">
                                        <StatusPill
                                            status="FIFO"
                                            code="NEXT FIFO PICK"
                                        />
                                        <span className="font-bold text-gray-900 dark:text-gray-100">
                                            {headOfFifoLot.lotNo}
                                        </span>
                                        <span className="text-gray-600 dark:text-gray-300">
                                            ({headOfFifoLot.rawMaterialSku}) •{' '}
                                            {formatKg(headOfFifoLot.remainingKg)}{' '}
                                            kg
                                        </span>
                                        <span className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-semibold text-primary shadow-sm dark:bg-gray-800">
                                            <PiMapPinDuotone aria-hidden="true" />
                                            {headOfFifoLocationLabel ||
                                                'ยังไม่ระบุตำแหน่ง'}
                                        </span>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                {cabinets.map((cab) => {
                                    const sharePct = Math.min(
                                        100,
                                        Math.round(
                                            (cab.storedKg /
                                                totalCabinetStoredKg) *
                                                100,
                                        ),
                                    )
                                    const isSelected =
                                        selectedCabinetCode === cab.code
                                    return (
                                        <button
                                            key={cab.code}
                                            type="button"
                                            aria-pressed={isSelected}
                                            onClick={() => {
                                                setSelectedCabinetCode(
                                                    (prev) =>
                                                        prev === cab.code
                                                            ? null
                                                            : cab.code,
                                                )
                                                setSelectedZoneCode(null)
                                                setZoneMapCabinetCode(cab.code)
                                            }}
                                            className={`w-full cursor-pointer rounded-xl border p-4 text-left transition-all ${
                                                isSelected
                                                    ? 'border-primary bg-primary-subtle/20 ring-2 ring-primary/25 dark:bg-primary-subtle/10'
                                                    : 'border-gray-200 bg-white hover:border-primary/50 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-primary/50'
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex items-center gap-2.5">
                                                    <span
                                                        aria-hidden="true"
                                                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-lg text-primary"
                                                    >
                                                        <PiSnowflakeDuotone />
                                                    </span>
                                                    <div>
                                                        <div className="font-mono text-sm font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                                            {cab.code}
                                                        </div>
                                                        <div className="text-xs text-gray-500">
                                                            {cab.name} •{' '}
                                                            {cab.room}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    {isSelected && (
                                                        <span className="inline-flex items-center gap-1 rounded-md bg-primary-subtle px-2 py-0.5 font-mono text-[11px] font-bold text-primary">
                                                            <PiFunnelSimpleDuotone
                                                                aria-hidden="true"
                                                            />
                                                            Filtered
                                                        </span>
                                                    )}
                                                    <StatusPill
                                                        status={
                                                            cab.status ===
                                                            'ACTIVE'
                                                                ? 'ACTIVE'
                                                                : 'INACTIVE'
                                                        }
                                                        code={cab.status}
                                                    />
                                                </div>
                                            </div>

                                            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-1 font-mono text-xs tabular-nums">
                                                <span className="text-lg font-bold text-gray-900 dark:text-gray-100">
                                                    {formatKg(cab.storedKg)} kg
                                                </span>
                                                <span className="text-gray-500">
                                                    {Number(cab.minTempC)}°C ..{' '}
                                                    {Number(cab.maxTempC)}°C •{' '}
                                                    {cab.activeLotCount} lots •{' '}
                                                    {cab.occupiedZoneCount}/
                                                    {cab.zoneCount} Zones
                                                </span>
                                            </div>

                                            <div
                                                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700"
                                                role="progressbar"
                                                aria-label={`${cab.code} cold storage occupancy`}
                                                aria-valuenow={sharePct}
                                                aria-valuemin={0}
                                                aria-valuemax={100}
                                            >
                                                <div
                                                    className="h-full rounded-full bg-primary transition-all"
                                                    style={{
                                                        width: `${sharePct}%`,
                                                    }}
                                                />
                                            </div>

                                            {cab.headOfFifoLotNo && (
                                                <div className="mt-3 flex items-center gap-1.5">
                                                    <StatusPill
                                                        status="FIFO"
                                                        code={`FIFO ${cab.headOfFifoLotNo}${cab.headOfFifoZoneCode ? ` · ${cab.headOfFifoZoneCode}` : ''}`}
                                                    />
                                                </div>
                                            )}
                                        </button>
                                    )
                                })}
                            </div>

                            {activeZoneMapCabinet && (
                                <ColdZoneMapPanel
                                    cabinet={activeZoneMapCabinet}
                                    allCabinets={cabinets}
                                    cabinetLocked={Boolean(selectedCabinetCode)}
                                    selectedZoneCode={selectedZoneCode}
                                    canWrite={canWrite}
                                    hasUnstoredLots={putAwayLotOptions.length > 0}
                                    onSwitchCabinet={(nextCab) => {
                                        setZoneMapCabinetCode(nextCab)
                                        setSelectedZoneCode(null)
                                    }}
                                    onSelectZone={(nextZone) =>
                                        setSelectedZoneCode(nextZone)
                                    }
                                    onQuickPutAway={(cabCode, zoneCode) =>
                                        openPutAwayDrawer(undefined, {
                                            cabinetCode: cabCode,
                                            zoneCode,
                                        })
                                    }
                                />
                            )}

                            <ErpDataTable
                                data={filteredColdLots}
                                columns={coldLotColumns}
                                loading={loading}
                                searchPlaceholder="Search FIFO lot queue, sup code, cabinet, or zone..."
                                emptyLabel={
                                    loading
                                        ? 'Loading cold storage lots...'
                                        : selectedCabinetCode || selectedZoneCode
                                          ? `No RM lots in ${selectedCabinetCode ?? activeZoneMapCabinet?.code ?? ''}${selectedZoneCode ? ` · ${selectedZoneCode === 'UNASSIGNED' ? 'ยังไม่ระบุ Zone' : selectedZoneCode}` : ''}${showColdHistory ? '' : ' (toggle History for past lots)'}`
                                          : showColdHistory
                                            ? 'No cold storage lots found'
                                            : 'No active RM lots currently in cold storage'
                                }
                                toolbarActions={
                                    <div className="flex flex-wrap items-center gap-2">
                                        {(selectedCabinetCode ||
                                            selectedZoneCode) && (
                                            <Button
                                                size="sm"
                                                variant="plain"
                                                icon={
                                                    <PiXDuotone aria-hidden="true" />
                                                }
                                                onClick={() => {
                                                    setSelectedCabinetCode(null)
                                                    setSelectedZoneCode(null)
                                                }}
                                            >
                                                Filter:{' '}
                                                {selectedCabinetCode ??
                                                    activeZoneMapCabinet?.code ??
                                                    ''}
                                                {selectedZoneCode
                                                    ? ` · ${selectedZoneCode === 'UNASSIGNED' ? 'ยังไม่ระบุ Zone' : selectedZoneCode}`
                                                    : ''}
                                            </Button>
                                        )}
                                        <Button
                                            size="sm"
                                            variant={
                                                showColdHistory
                                                    ? 'solid'
                                                    : 'plain'
                                            }
                                            aria-pressed={showColdHistory}
                                            icon={
                                                <PiClockCounterClockwiseDuotone aria-hidden="true" />
                                            }
                                            onClick={() =>
                                                setShowColdHistory(
                                                    (prev) => !prev,
                                                )
                                            }
                                        >
                                            History
                                        </Button>
                                        {canWrite && (
                                            <Button
                                                size="sm"
                                                variant="solid"
                                                icon={
                                                    <PiSnowflakeDuotone aria-hidden="true" />
                                                }
                                                onClick={() =>
                                                    openPutAwayDrawer()
                                                }
                                            >
                                                + Put-Away
                                            </Button>
                                        )}
                                    </div>
                                }
                            />
                        </div>
                    </Tabs.TabContent>

                    {/* Tab 3: FIFO Issues & Returns */}
                    <Tabs.TabContent value="issues-returns">
                        <div className="space-y-6">
                            <div>
                                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                    <h2 className="text-sm font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
                                        Production Requisitions
                                    </h2>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Button
                                            size="sm"
                                            variant="default"
                                            disabled={requisitions.length === 0}
                                            icon={
                                                <PiPrinterDuotone aria-hidden="true" />
                                            }
                                            onClick={() =>
                                                setPrintingRqState({
                                                    open: true,
                                                    requisitionNo:
                                                        requisitions[0]
                                                            ?.requisitionNo ??
                                                        null,
                                                })
                                            }
                                        >
                                            Print RQ
                                        </Button>
                                        {canWrite && (
                                            <>
                                                <Button
                                                    size="sm"
                                                    variant="default"
                                                    icon={
                                                        <PiArrowUUpLeftDuotone aria-hidden="true" />
                                                    }
                                                    onClick={() =>
                                                        openReturnDrawer()
                                                    }
                                                >
                                                    + Return
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="solid"
                                                    icon={
                                                        <PiQueueDuotone aria-hidden="true" />
                                                    }
                                                    onClick={() =>
                                                        openIssueDrawer()
                                                    }
                                                >
                                                    + Auto-FIFO
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </div>
                                <ErpDataTable
                                    data={requisitions}
                                    columns={requisitionColumns}
                                    loading={loading}
                                    quickFilters={[
                                        {
                                            id: 'pending',
                                            label: 'รอจ่าย (Pending)',
                                            predicate: (r) => r.pendingKg > 0,
                                        },
                                        {
                                            id: 'done',
                                            label: 'ปิดการเบิก / ครบแล้ว',
                                            predicate: (r) =>
                                                Boolean(r.isClosed) ||
                                                r.pendingKg <= 0,
                                        },
                                    ]}
                                    searchPlaceholder="Search RQ number, RM SKU, batch..."
                                    emptyLabel={
                                        loading
                                            ? 'Loading requisitions...'
                                            : 'No requisitions found'
                                    }
                                />
                            </div>

                            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                                <div>
                                    <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
                                        Requisition Issues
                                    </h3>
                                    <ErpDataTable
                                        data={issues}
                                        columns={issueColumns}
                                        searchPlaceholder="Search issues (RQ, lot, cabinet)..."
                                        emptyLabel="No requisition issues yet"
                                    />
                                </div>
                                <div>
                                    <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
                                        Requisition Returns
                                    </h3>
                                    <ErpDataTable
                                        data={returns}
                                        columns={returnColumns}
                                        searchPlaceholder="Search returns (RQ, lot, cabinet)..."
                                        emptyLabel="No requisition returns yet"
                                    />
                                </div>
                            </div>
                        </div>
                    </Tabs.TabContent>

                    {/* Tab 4: FG Tank Put-Away */}
                    <Tabs.TabContent value="tank-put-away">
                        <TankPutAwayTab
                            canWrite={canWrite}
                            refreshVersion={fgRefreshVersion}
                            onDataChanged={handleFgDataChanged}
                            onActionMessage={handleSetActionMessage}
                            onPageError={handleSetPageError}
                            onOpenAuditDialog={setAuditDialog}
                            onCloseAuditDialog={handleCloseAuditDialog}
                            onSetAuditSubmitting={setAuditSubmitting}
                        />
                    </Tabs.TabContent>

                    {/* Tab 5: Packaging (Strict Oil FIFO) */}
                    <Tabs.TabContent value="packaging">
                        <PackagingTab
                            canWrite={canWrite}
                            refreshVersion={fgRefreshVersion}
                            onDataChanged={handleFgDataChanged}
                            onActionMessage={handleSetActionMessage}
                            onPageError={handleSetPageError}
                            onPrintReceipt={(packages, packageNo) =>
                                setPrintingPkgState({
                                    open: true,
                                    packages,
                                    packageNo,
                                })
                            }
                            onOpenAuditDialog={setAuditDialog}
                            onCloseAuditDialog={handleCloseAuditDialog}
                            onSetAuditSubmitting={setAuditSubmitting}
                        />
                    </Tabs.TabContent>

                    {/* Tab 6: Deliveries & Delivery Note A4 */}
                    <Tabs.TabContent value="deliveries">
                        <DeliveriesTab
                            canWrite={canWrite}
                            refreshVersion={fgRefreshVersion}
                            onDataChanged={handleFgDataChanged}
                            onActionMessage={handleSetActionMessage}
                            onPageError={handleSetPageError}
                            onPrintDelivery={setPrintingDn}
                            onOpenAuditDialog={setAuditDialog}
                            onCloseAuditDialog={handleCloseAuditDialog}
                            onSetAuditSubmitting={setAuditSubmitting}
                        />
                    </Tabs.TabContent>
                </div>
            </Tabs>

            {/* Drawer 1: Create / Edit RM Receiving */}
            <CrudSlideDrawer
                open={recDrawerOpen}
                title={
                    editingReceiving
                        ? `Edit ${editingReceiving.lotNo}`
                        : 'New RM Receiving'
                }
                icon={<PiTruckDuotone />}
                onClose={() => setRecDrawerOpen(false)}
                onSubmit={handleReceivingDrawerSubmit}
                submitting={recSubmitting}
                submitLabel={editingReceiving ? 'Update Lot' : 'Create RCV'}
                width={600}
            >
                <Form className="space-y-4">
                    {recFormError && (
                        <Alert showIcon type="danger">
                            {recFormError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Received At">
                            <Input
                                type="date"
                                className="font-mono tabular-nums"
                                value={recReceivedAt}
                                onChange={(e) =>
                                    setRecReceivedAt(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Raw Material SKU">
                            <Select
                                options={rawMaterialOptions}
                                value={
                                    rawMaterialOptions.find(
                                        (o) => o.value === recRawMaterialSku,
                                    ) ?? null
                                }
                                onChange={(opt) =>
                                    setRecRawMaterialSku(opt?.value ?? '')
                                }
                            />
                        </FormItem>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormItem label="Vehicle No">
                            <Input
                                value={recVehicleNo}
                                placeholder="e.g. 70-1234"
                                onChange={(e) =>
                                    setRecVehicleNo(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Gross (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={recGrossKg}
                                onChange={(e) => setRecGrossKg(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Tare (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={recTareKg}
                                onChange={(e) => setRecTareKg(e.target.value)}
                            />
                        </FormItem>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-xs tabular-nums dark:border-gray-700 dark:bg-gray-800/50">
                        <span>
                            Net: <strong>{formatKg(draftReceivingTotals.netKg)} kg</strong>
                        </span>
                        <span>
                            Suppliers:{' '}
                            <strong>
                                {formatKg(draftReceivingTotals.suppliersSum)} kg
                            </strong>
                        </span>
                        <StatusPill
                            status={
                                draftReceivingTotals.isBalanced ? 'PASS' : 'FAIL'
                            }
                            code={
                                draftReceivingTotals.isBalanced
                                    ? 'BALANCED'
                                    : `DIFF ${formatKg(draftReceivingTotals.diffKg)}`
                            }
                        />
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                                Supplier Splits
                            </span>
                            <Button
                                type="button"
                                size="xs"
                                variant="default"
                                icon={<PiPlusCircleDuotone aria-hidden="true" />}
                                onClick={() =>
                                    setRecSuppliersDraft((prev) => [
                                        ...prev,
                                        {
                                            supplierCode:
                                                suppliers[0]?.code ?? '',
                                            billedKg: '0',
                                            unitPrice: '0',
                                        },
                                    ])
                                }
                            >
                                Add Supplier
                            </Button>
                        </div>

                        {recSuppliersDraft.map((line, idx) => (
                            <div
                                key={idx}
                                className="grid grid-cols-1 items-center gap-2 rounded-lg border border-gray-100 p-2 dark:border-gray-800 sm:grid-cols-12 sm:border-0 sm:p-0"
                            >
                                <div className="sm:col-span-5">
                                    <Select
                                        size="sm"
                                        options={supplierOptions}
                                        value={
                                            supplierOptions.find(
                                                (o) =>
                                                    o.value ===
                                                    line.supplierCode,
                                            ) ?? null
                                        }
                                        onChange={(opt) =>
                                            setRecSuppliersDraft((prev) =>
                                                prev.map((row, i) =>
                                                    i === idx
                                                        ? {
                                                              ...row,
                                                              supplierCode:
                                                                  opt?.value ??
                                                                  '',
                                                          }
                                                        : row,
                                                ),
                                            )
                                        }
                                    />
                                </div>
                                <div className="sm:col-span-3">
                                    <Input
                                        size="sm"
                                        type="number"
                                        step="0.001"
                                        placeholder="Billed kg"
                                        value={line.billedKg}
                                        onChange={(e) =>
                                            setRecSuppliersDraft((prev) =>
                                                prev.map((row, i) =>
                                                    i === idx
                                                        ? {
                                                              ...row,
                                                              billedKg:
                                                                  e.target
                                                                      .value,
                                                          }
                                                        : row,
                                                ),
                                            )
                                        }
                                    />
                                </div>
                                <div className="sm:col-span-3">
                                    <Input
                                        size="sm"
                                        type="number"
                                        step="0.01"
                                        placeholder="Price/kg"
                                        value={line.unitPrice}
                                        onChange={(e) =>
                                            setRecSuppliersDraft((prev) =>
                                                prev.map((row, i) =>
                                                    i === idx
                                                        ? {
                                                              ...row,
                                                              unitPrice:
                                                                  e.target
                                                                      .value,
                                                          }
                                                        : row,
                                                ),
                                            )
                                        }
                                    />
                                </div>
                                <div className="flex justify-end sm:col-span-1">
                                    {recSuppliersDraft.length > 1 && (
                                        <IconActionButton
                                            icon={<PiXDuotone />}
                                            label={`Remove supplier row ${idx + 1}`}
                                            tone="danger"
                                            onClick={() =>
                                                setRecSuppliersDraft((prev) =>
                                                    prev.filter(
                                                        (_, i) => i !== idx,
                                                    ),
                                                )
                                            }
                                        />
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    <FormItem label="Note">
                        <Input
                            textArea
                            rows={2}
                            value={recNote}
                            onChange={(e) => setRecNote(e.target.value)}
                        />
                    </FormItem>
                </Form>
            </CrudSlideDrawer>

            {/* Drawer 2: Cold Put-Away */}
            <CrudSlideDrawer
                open={putAwayDrawerOpen}
                title="Cold Storage Put-Away"
                icon={<PiSnowflakeDuotone />}
                onClose={() => setPutAwayDrawerOpen(false)}
                onSubmit={() => void submitColdPutAway()}
                submitting={putAwaySubmitting}
                submitLabel="Store in Cabinet"
            >
                <Form className="space-y-4">
                    {putAwayError && (
                        <Alert showIcon type="danger">
                            {putAwayError}
                        </Alert>
                    )}

                    <FormItem label="RM Lot">
                        <Select
                            options={putAwayLotOptions}
                            value={
                                putAwayLotOptions.find(
                                    (o) => o.value === putAwayLotNo,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                const nextLot = opt?.value ?? ''
                                setPutAwayLotNo(nextLot)
                                const found = coldLots.find(
                                    (l) => l.lotNo === nextLot,
                                )
                                if (found) {
                                    setPutAwayKg(String(found.unstoredKg))
                                }
                            }}
                        />
                    </FormItem>

                    <FormItem label="Cold Cabinet (CS-001..003)">
                        <Select
                            options={activeCabinetOptions}
                            value={
                                activeCabinetOptions.find(
                                    (o) => o.value === putAwayCabinetCode,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                const nextCab = opt?.value ?? ''
                                setPutAwayCabinetCode(nextCab)
                                if (nextCab) {
                                    setPutAwayZoneCode(
                                        pickDefaultZoneForCabinet(nextCab),
                                    )
                                }
                            }}
                        />
                    </FormItem>

                    <FormItem
                        label={`Zone (${putAwayCabinetCode}: Z1–Z${putAwayZoneOptions.length})`}
                    >
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                            {putAwayZoneOptions.map((z) => {
                                const active = putAwayZoneCode === z.zoneCode
                                return (
                                    <button
                                        key={z.zoneCode}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() =>
                                            setPutAwayZoneCode(z.zoneCode)
                                        }
                                        className={`cursor-pointer rounded-lg border px-2 py-2 text-center font-mono text-xs tabular-nums transition-all ${
                                            active
                                                ? 'border-primary bg-primary text-white shadow-sm'
                                                : z.headOfFifoLotNo
                                                  ? 'border-warning/60 bg-warning-subtle/30 text-gray-900 hover:border-warning dark:text-gray-100'
                                                  : 'border-gray-200 bg-white text-gray-700 hover:border-primary/50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200'
                                        }`}
                                    >
                                        <div className="font-bold">
                                            {z.zoneCode}
                                        </div>
                                        <div
                                            className={`mt-0.5 text-[10px] ${
                                                active
                                                    ? 'text-white/90'
                                                    : 'text-gray-500'
                                            }`}
                                        >
                                            {z.storedKg > 0
                                                ? `${formatKg(z.storedKg)} kg`
                                                : 'ว่าง'}
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Put-Away Time">
                            <Input
                                type="datetime-local"
                                value={putAwayAt}
                                onChange={(e) => setPutAwayAt(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Quantity (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={putAwayKg}
                                onChange={(e) => setPutAwayKg(e.target.value)}
                            />
                        </FormItem>
                    </div>
                </Form>
            </CrudSlideDrawer>

            {/* Drawer 3: Auto-FIFO Issue */}
            <CrudSlideDrawer
                open={issueDrawerOpen}
                title="Auto-FIFO RM Issue"
                icon={<PiQueueDuotone />}
                onClose={() => setIssueDrawerOpen(false)}
                onSubmit={() => void submitAutoFifoIssue()}
                submitting={issueSubmitting}
                submitLabel="Issue FIFO"
            >
                <Form className="space-y-4">
                    {issueError && (
                        <Alert showIcon type="danger">
                            {issueError}
                        </Alert>
                    )}

                    <FormItem label="Requisition">
                        <Select
                            options={requisitionOptions}
                            value={
                                requisitionOptions.find(
                                    (o) => o.value === issueReqNo,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                const nextReqNo = opt?.value ?? ''
                                setIssueReqNo(nextReqNo)
                                const found = requisitions.find(
                                    (r) => r.requisitionNo === nextReqNo,
                                )
                                if (found) {
                                    setIssueKg(
                                        String(
                                            found.pendingKg ||
                                                found.requestedKg,
                                        ),
                                    )
                                }
                            }}
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Issued At">
                            <Input
                                type="datetime-local"
                                value={issueAt}
                                onChange={(e) => setIssueAt(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Quantity (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={issueKg}
                                onChange={(e) => setIssueKg(e.target.value)}
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Lot Selection (Strict FIFO Enforced)">
                        <Select
                            options={issueOverrideLotOptions}
                            value={
                                issueOverrideLotOptions.find(
                                    (o) => o.value === issueSelectedLotNo,
                                ) ?? issueOverrideLotOptions[0]
                            }
                            onChange={(opt) =>
                                setIssueSelectedLotNo(opt?.value ?? '')
                            }
                        />
                    </FormItem>

                    {issuePickPreview.length > 0 && (
                        <div className="rounded-lg border border-primary/25 bg-primary-subtle/20 p-3">
                            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-primary">
                                <PiMapPinDuotone aria-hidden="true" />
                                ตำแหน่งหยิบตาม FIFO (Pick Preview)
                            </div>
                            <ul className="space-y-1 font-mono text-xs tabular-nums">
                                {issuePickPreview.map((pick, idx) => (
                                    <li
                                        key={`${pick.lotNo}-${pick.location}-${idx}`}
                                        className="flex items-center justify-between gap-2"
                                    >
                                        <span className="text-gray-800 dark:text-gray-100">
                                            R{idx + 1}: <strong>{pick.lotNo}</strong>{' '}
                                            <span className="text-primary">
                                                ({pick.location})
                                            </span>
                                        </span>
                                        <span className="font-semibold">
                                            {formatKg(pick.takeKg)} kg
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </Form>
            </CrudSlideDrawer>

            {/* Drawer 4: Requisition Return */}
            <CrudSlideDrawer
                open={returnDrawerOpen}
                title="Return RM to Cold Storage"
                icon={<PiArrowUUpLeftDuotone />}
                onClose={() => setReturnDrawerOpen(false)}
                onSubmit={() => void submitReturn()}
                submitting={returnSubmitting}
                submitLabel="Record Return"
            >
                <Form className="space-y-4">
                    {returnError && (
                        <Alert showIcon type="danger">
                            {returnError}
                        </Alert>
                    )}

                    <FormItem label="Requisition">
                        <Select
                            options={requisitionOptions}
                            value={
                                requisitionOptions.find(
                                    (o) => o.value === returnReqNo,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                setReturnReqNo(opt?.value ?? '')
                                setReturnLotNo('')
                            }}
                        />
                    </FormItem>

                    <FormItem label="Issued RM Lot">
                        <Select
                            options={returnLotOptions}
                            value={
                                returnLotOptions.find(
                                    (o) => o.value === returnLotNo,
                                ) ?? null
                            }
                            onChange={(opt) => setReturnLotNo(opt?.value ?? '')}
                        />
                    </FormItem>

                    <FormItem label="Return Cabinet">
                        <Select
                            options={activeCabinetOptions}
                            value={
                                activeCabinetOptions.find(
                                    (o) => o.value === returnCabinetCode,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                const nextCab = opt?.value ?? ''
                                setReturnCabinetCode(nextCab)
                                setReturnZoneCode('')
                            }}
                        />
                    </FormItem>

                    <FormItem label="Return Zone">
                        <Select
                            options={returnZoneOptions}
                            value={
                                returnZoneOptions.find(
                                    (o) => o.value === returnZoneCode,
                                ) ?? returnZoneOptions[0]
                            }
                            onChange={(opt) =>
                                setReturnZoneCode(opt?.value ?? '')
                            }
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Return Time">
                            <Input
                                type="datetime-local"
                                value={returnAt}
                                onChange={(e) => setReturnAt(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Return Quantity (kg)">
                            <Input
                                type="number"
                                step="0.001"
                                value={returnKg}
                                onChange={(e) => setReturnKg(e.target.value)}
                            />
                        </FormItem>
                    </div>
                </Form>
            </CrudSlideDrawer>

            {/* Drawer 5: Assign / Move Cold Storage Zone */}
            <CrudSlideDrawer
                open={Boolean(zoneEditLot)}
                title={
                    zoneEditLot
                        ? `Assign / Move Zone · ${zoneEditLot.lotNo}`
                        : 'Assign / Move Zone'
                }
                icon={<PiMapPinDuotone />}
                onClose={() => setZoneEditLot(null)}
                onSubmit={() => void submitZoneEdit()}
                submitting={zoneEditSubmitting}
                submitLabel="Save Zone"
            >
                <Form className="space-y-4">
                    {zoneEditError && (
                        <Alert showIcon type="danger">
                            {zoneEditError}
                        </Alert>
                    )}

                    {zoneEditLot && zoneEditLot.coldPutAways.length > 1 && (
                        <FormItem label="Put-Away Record">
                            <Select
                                options={zoneEditLot.coldPutAways.map((pa) => ({
                                    value: String(pa.id),
                                    label: `${formatColdLocation(pa.cabinetCode, pa.zoneCode)} • ${formatKg(pa.kg)} kg`,
                                }))}
                                value={
                                    zoneEditPutAwayId
                                        ? {
                                              value: String(zoneEditPutAwayId),
                                              label: (() => {
                                                  const found =
                                                      zoneEditLot.coldPutAways.find(
                                                          (p) =>
                                                              p.id ===
                                                              zoneEditPutAwayId,
                                                      )
                                                  return found
                                                      ? `${formatColdLocation(found.cabinetCode, found.zoneCode)} • ${formatKg(found.kg)} kg`
                                                      : ''
                                              })(),
                                          }
                                        : null
                                }
                                onChange={(opt) => {
                                    const nextId = Number(opt?.value)
                                    const found = zoneEditLot.coldPutAways.find(
                                        (p) => p.id === nextId,
                                    )
                                    if (found) {
                                        setZoneEditPutAwayId(found.id)
                                        setZoneEditCabinetCode(found.cabinetCode)
                                        setZoneEditZoneCode(
                                            normalizeZoneCode(found.zoneCode) ??
                                                pickDefaultZoneForCabinet(
                                                    found.cabinetCode,
                                                ),
                                        )
                                    }
                                }}
                            />
                        </FormItem>
                    )}

                    <FormItem label="Cold Cabinet">
                        <Select
                            options={activeCabinetOptions}
                            value={
                                activeCabinetOptions.find(
                                    (o) => o.value === zoneEditCabinetCode,
                                ) ?? null
                            }
                            onChange={(opt) => {
                                const nextCab = opt?.value ?? ''
                                setZoneEditCabinetCode(nextCab)
                                if (nextCab) {
                                    setZoneEditZoneCode(
                                        pickDefaultZoneForCabinet(nextCab),
                                    )
                                }
                            }}
                        />
                    </FormItem>

                    <FormItem
                        label={`Zone (${zoneEditCabinetCode}: Z1–Z${zoneEditZoneOptions.length})`}
                    >
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                            {zoneEditZoneOptions.map((z) => {
                                const active = zoneEditZoneCode === z.zoneCode
                                return (
                                    <button
                                        key={z.zoneCode}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() =>
                                            setZoneEditZoneCode(z.zoneCode)
                                        }
                                        className={`cursor-pointer rounded-lg border px-2 py-2 text-center font-mono text-xs tabular-nums transition-all ${
                                            active
                                                ? 'border-primary bg-primary text-white shadow-sm'
                                                : 'border-gray-200 bg-white text-gray-700 hover:border-primary/50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200'
                                        }`}
                                    >
                                        <div className="font-bold">
                                            {z.zoneCode}
                                        </div>
                                        <div
                                            className={`mt-0.5 text-[10px] ${
                                                active
                                                    ? 'text-white/90'
                                                    : 'text-gray-500'
                                            }`}
                                        >
                                            {z.storedKg > 0
                                                ? `${formatKg(z.storedKg)} kg`
                                                : 'ว่าง'}
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    </FormItem>
                </Form>
            </CrudSlideDrawer>

            {/* Mandatory Audit Reason Dialog */}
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
                    if (auditDialog) {
                        void auditDialog.onConfirm(reason)
                    }
                }}
            />

            <RequisitionDetailModal
                requisition={detailRequisition}
                onClose={() => setDetailRequisition(null)}
            />
            </div>

            {printingDn && (
                <DeliveryNotePrintModal
                    delivery={printingDn}
                    onClose={() => setPrintingDn(null)}
                />
            )}

            {printingRcvState.open && rcvGroups.length > 0 && (
                <ReceivingSlipPrintModal
                    rcvGroups={rcvGroups}
                    initialReceivingNo={printingRcvState.receivingNo}
                    onClose={() =>
                        setPrintingRcvState({ open: false, receivingNo: null })
                    }
                />
            )}

            {printingRqState.open && requisitions.length > 0 && (
                <RequisitionSlipPrintModal
                    requisitions={requisitions}
                    initialRequisitionNo={printingRqState.requisitionNo}
                    onClose={() =>
                        setPrintingRqState({ open: false, requisitionNo: null })
                    }
                />
            )}

            {printingPkgState.open && printingPkgState.packages.length > 0 && (
                <PackagingReceiptPrintModal
                    packages={printingPkgState.packages}
                    initialPackageNo={printingPkgState.packageNo}
                    onClose={() =>
                        setPrintingPkgState({
                            open: false,
                            packages: [],
                            packageNo: null,
                        })
                    }
                />
            )}
        </>
    )
}
