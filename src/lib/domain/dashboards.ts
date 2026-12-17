import type { PrismaClient, QaResult, QaStage } from '@prisma/client'
import { BadRequestError } from '@/lib/api/response'
import { round2 } from '@/lib/domain/coa'
import { round3 } from '@/lib/domain/fifo'
import {
    DEFAULT_TARGET_YIELD_RATE,
    simulateBackwardMrp,
    type OpenSalesOrderInput,
} from '@/lib/domain/mrp'
import { computeBatchYieldMetrics } from '@/lib/domain/production'
import { computeRequisitionFulfillment } from '@/lib/domain/store-rm'

export const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000
const MS_PER_DAY = 86_400_000

export type DashboardRangePreset =
    | 'today'
    | 'week'
    | 'month'
    | 'quarter'
    | 'custom'

export interface DashboardRangeInput {
    preset: DashboardRangePreset
    from?: Date
    to?: Date
    now?: Date
}

export type DepartmentSlug =
    | 'purchase'
    | 'planning'
    | 'store'
    | 'production'
    | 'qa'

export const DEPARTMENT_SLUGS: ReadonlyArray<DepartmentSlug> = [
    'purchase',
    'planning',
    'store',
    'production',
    'qa',
]

export interface ResolvedDateRange {
    preset: DashboardRangePreset
    from: Date
    to: Date
}

export interface MonthlyFlowPoint {
    month: string
    rmReceivedKg: number
    oilProducedKg: number
    deliveredKg: number
}

export interface WeeklyYieldFfaPoint {
    week: string
    rmIssuedKg: number
    oilProducedKg: number
    yieldPct: number | null
    avgFfaPct: number | null
    inspectionCount: number
}

export interface TankCapacitySnapshot {
    code: string
    name: string
    capacityKg: number
    currentKg: number
    unconsolidatedKg: number
    consolidatedRemainingKg: number
    availableKg: number
    utilizationPct: number
    active: boolean
}

export interface ColdCabinetSnapshot {
    code: string
    name: string
    room: string
    minTempC: number
    maxTempC: number
    status: string
    putAwayKg: number
    issuedKg: number
    returnedKg: number
    currentKg: number
    activeLotCount: number
}

export interface TopCustomerItem {
    customerCode: string
    customerName: string
    deliveredKg: number
    revenueThb: number
    deliveryCount: number
}

export interface TopSupplierItem {
    supplierCode: string
    supplierName: string
    province: string | null
    billedKg: number
    totalValueThb: number
    avgUnitPriceThb: number
    lotCount: number
}

export interface ExecutiveDashboardDto {
    range: {
        preset: DashboardRangePreset
        from: string
        to: string
    }
    kpis: {
        oilProducedKg: number
        rmIssuedKg: number
        yieldPct: number | null
        deliveredKg: number
        estimatedRevenueThb: number
        rmPurchasedValueThb: number
        grossSpreadThb: number
        rmColdStockKg: number
        oilTankStockKg: number
        readyPackagingKg: number
        cracklingStockKg: number
        qaPassRatePct: number | null
        qaPassCount: number
        qaTotalCount: number
        pendingCoaCount: number
        overdueSoCount: number
    }
    monthlyFlow: MonthlyFlowPoint[]
    weeklyYieldAndFfa: WeeklyYieldFfaPoint[]
    tankCapacities: TankCapacitySnapshot[]
    coldCabinets: ColdCabinetSnapshot[]
    topCustomers: TopCustomerItem[]
    topSuppliers: TopSupplierItem[]
}

export interface PurchaseOpenSalesOrderItem {
    soNumber: string
    customerCode: string
    customerName: string
    customerPoRef: string | null
    orderDate: string
    targetDeliveryDate: string | null
    status: string
    orderedKg: number
    deliveredKg: number
    backlogKg: number
    fulfillmentPct: number
    totalAmountThb: number
    urgency: 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK'
}

export interface PurchaseDepartmentDashboardDto {
    department: 'purchase'
    kpis: {
        openSoCount: number
        openBacklogKg: number
        openBacklogValueThb: number
        overdueSoCount: number
        dueSoonSoCount: number
        totalRmPurchasedKg: number
        avgRmUnitPriceThb: number | null
    }
    openSalesOrders: PurchaseOpenSalesOrderItem[]
    soAlerts: PurchaseOpenSalesOrderItem[]
    rmPriceBySupplier: TopSupplierItem[]
    rmPriceByProvince: Array<{
        province: string
        supplierCount: number
        billedKg: number
        totalValueThb: number
        avgUnitPriceThb: number
    }>
}

export interface PlanningShortageHorizon {
    horizonDays: 7 | 14 | 30
    openOilKg: number
    netOilToProduceKg: number
    requiredRmKg: number
    rmNetShortageKg: number
    estimatedBatches: number
}

export interface PlanningDepartmentDashboardDto {
    department: 'planning'
    kpis: {
        totalPlannedOilKg: number
        totalActualOilKg: number
        linkedActualOilKg: number
        planVsActualPct: number | null
        openSoOilKg: number
        readyOilKg: number
        currentRmStockKg: number
        rmShortage7dKg: number
        rmShortage14dKg: number
        rmShortage30dKg: number
        procurementPlannedKg: number
        procurementReceivedKg: number
        procurementAllocationPct: number | null
    }
    planVsActualSeries: Array<{
        period: string
        plannedOilKg: number
        actualOilKg: number
        plannedRmKg: number
        actualRmKg: number
    }>
    shortageHorizons: PlanningShortageHorizon[]
    procurementAllocation: {
        statusBreakdown: Array<{
            status: string
            count: number
            plannedKg: number
        }>
        byRawMaterial: Array<{
            rawMaterialSku: string
            rawMaterialName: string
            plannedKg: number
            receivedKg: number
            totalCount: number
        }>
    }
}

export interface StorePendingRequisitionItem {
    requisitionNo: string
    requestedAt: string
    neededAt: string
    rawMaterialSku: string
    rawMaterialName: string
    requestedKg: number
    issuedKg: number
    returnedKg: number
    remainingToIssueKg: number
    batchNo: string | null
}

export interface StoreHeadOfFifoItem {
    lotNo: string
    receivingNo: string
    rawMaterialSku: string
    rawMaterialName: string
    receivedAt: string
    netKg: number
    remainingKg: number
    cabinetCodes: string[]
    isHeadOfFifo: boolean
}

export interface StoreDepartmentDashboardDto {
    department: 'store'
    kpis: {
        totalColdStockKg: number
        pendingRequisitionCount: number
        pendingRequisitionKg: number
        totalTankStockKg: number
        readyPackagingCount: number
        readyPackagingKg: number
    }
    coldCabinets: ColdCabinetSnapshot[]
    pendingRequisitions: StorePendingRequisitionItem[]
    headOfFifoQueue: StoreHeadOfFifoItem[]
    tanks: TankCapacitySnapshot[]
    unshippedPackages: Array<{
        packageNo: string
        packagedAt: string
        clLotNo: string
        tankCode: string
        packagingTypeCode: string
        netKg: number
    }>
}

export interface ProductionDepartmentDashboardDto {
    department: 'production'
    kpis: {
        totalBatchCount: number
        openBatchCount: number
        recordedBatchCount: number
        backdatedBatchCount: number
        avgYieldPct: number | null
        unconsolidatedFgCount: number
        unconsolidatedFgKg: number
    }
    recentBackdatedEntries: Array<{
        batchNo: string
        batchDate: string
        recordedAt: string
        batchType: string
        requisitionNo: string
        rawMaterialSku: string
        netRmKg: number
        oilKg: number | null
        cracklingKg: number | null
        yieldPct: number | null
    }>
    batchYields: Array<{
        batchNo: string
        batchDate: string
        batchType: string
        netRmKg: number
        oilKg: number | null
        cracklingKg: number | null
        yieldPct: number | null
        yieldWarning: boolean
        isBackdated: boolean
    }>
    tanksWaitingConsolidation: Array<{
        tankCode: string
        tankName: string
        capacityKg: number
        waitingLotsCount: number
        waitingKg: number
        lots: Array<{
            lotNo: string
            at: string
            kg: number
        }>
    }>
}

export interface QaDepartmentDashboardDto {
    department: 'qa'
    kpis: {
        totalInspections: number
        passCount: number
        failCount: number
        passRatePct: number | null
        pendingFgCount: number
        pendingCkCount: number
        pendingCoaCount: number
        avgFfaPct: number | null
        avgMcPct: number | null
        avgMoisturePct: number | null
    }
    pendingQueue: {
        finishGoods: Array<{
            batchNo: string
            fgLotNo: string
            endedAt: string
            oilKg: number
        }>
        cracklingLots: Array<{
            ckLotNo: string
            collectedAt: string
            productSku: string
            productName: string
            remainingKg: number
        }>
    }
    metricsVsSpecs: Array<{
        specCode: string
        specVersion: number
        stage: QaStage
        maxFfaPct: number | null
        maxMcPct: number | null
        maxMoisturePct: number | null
        avgFfaPct: number | null
        avgMcPct: number | null
        avgMoisturePct: number | null
        latestFfaPct: number | null
        latestMcPct: number | null
        latestMoisturePct: number | null
        sampleCount: number
    }>
    pendingCoaDeliveries: Array<{
        deliveryNo: string
        deliveryDate: string
        customerCode: string
        customerName: string
        soNumber: string | null
        totalKg: number
        itemType: 'PACKAGED_OIL' | 'CRACKLING' | 'EMPTY'
    }>
}

export type DepartmentDashboardDto =
    | PurchaseDepartmentDashboardDto
    | PlanningDepartmentDashboardDto
    | StoreDepartmentDashboardDto
    | ProductionDepartmentDashboardDto
    | QaDepartmentDashboardDto

function toBangkokWall(date: Date): {
    year: number
    month: number
    day: number
    dayOfWeek: number
} {
    const shifted = new Date(date.getTime() + BANGKOK_OFFSET_MS)
    return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth(),
        day: shifted.getUTCDate(),
        dayOfWeek: shifted.getUTCDay(),
    }
}

export function bangkokStartOfDay(
    year: number,
    monthZeroIndexed: number,
    day: number,
): Date {
    return new Date(
        Date.UTC(year, monthZeroIndexed, day, 0, 0, 0, 0) - BANGKOK_OFFSET_MS,
    )
}

export function bangkokEndOfDay(
    year: number,
    monthZeroIndexed: number,
    day: number,
): Date {
    return new Date(
        Date.UTC(year, monthZeroIndexed, day, 23, 59, 59, 999) -
            BANGKOK_OFFSET_MS,
    )
}

function formatBangkokYm(date: Date): string {
    const { year, month } = toBangkokWall(date)
    return `${year}-${String(month + 1).padStart(2, '0')}`
}

function getBangkokWeekStart(date: Date): string {
    const { year, month, day, dayOfWeek } = toBangkokWall(date)
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
    const mondayUtc = new Date(Date.UTC(year, month, day + diffToMonday))
    return mondayUtc.toISOString().slice(0, 10)
}

function assertValidDate(d: Date, label: string): Date {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) {
        throw new BadRequestError(
            `Invalid ${label} date`,
            'INVALID_DATE_RANGE',
            { label },
        )
    }
    return d
}

/**
 * Resolves a dashboard preset (`today | week | month | quarter | custom`)
 * into UTC instants anchored on `Asia/Bangkok` (`UTC+7`) calendar boundaries.
 */
export function resolveBangkokDateRange(
    range: DashboardRangeInput,
): ResolvedDateRange {
    const now = range.now ? assertValidDate(range.now, 'now') : new Date()
    const { year, month, day, dayOfWeek } = toBangkokWall(now)

    if (range.preset === 'today') {
        return {
            preset: 'today',
            from: bangkokStartOfDay(year, month, day),
            to: bangkokEndOfDay(year, month, day),
        }
    }

    if (range.preset === 'week') {
        const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
        const monday = new Date(Date.UTC(year, month, day + diffToMonday))
        const sunday = new Date(Date.UTC(year, month, day + diffToMonday + 6))
        return {
            preset: 'week',
            from: bangkokStartOfDay(
                monday.getUTCFullYear(),
                monday.getUTCMonth(),
                monday.getUTCDate(),
            ),
            to: bangkokEndOfDay(
                sunday.getUTCFullYear(),
                sunday.getUTCMonth(),
                sunday.getUTCDate(),
            ),
        }
    }

    if (range.preset === 'month') {
        const lastDay = new Date(Date.UTC(year, month + 1, 0))
        return {
            preset: 'month',
            from: bangkokStartOfDay(year, month, 1),
            to: bangkokEndOfDay(
                lastDay.getUTCFullYear(),
                lastDay.getUTCMonth(),
                lastDay.getUTCDate(),
            ),
        }
    }

    if (range.preset === 'quarter') {
        const qStartMonth = Math.floor(month / 3) * 3
        const qLastDay = new Date(Date.UTC(year, qStartMonth + 3, 0))
        return {
            preset: 'quarter',
            from: bangkokStartOfDay(year, qStartMonth, 1),
            to: bangkokEndOfDay(
                qLastDay.getUTCFullYear(),
                qLastDay.getUTCMonth(),
                qLastDay.getUTCDate(),
            ),
        }
    }

    if (!range.from && !range.to) {
        throw new BadRequestError(
            'Custom date range requires at least "from" or "to"',
            'INVALID_DATE_RANGE',
        )
    }

    const from = range.from
        ? assertValidDate(range.from, 'from')
        : new Date(0)
    const to = range.to
        ? assertValidDate(range.to, 'to')
        : bangkokEndOfDay(year, month, day)

    if (from.getTime() > to.getTime()) {
        throw new BadRequestError(
            '"from" date must be on or before "to" date',
            'INVALID_DATE_RANGE',
            { from: from.toISOString(), to: to.toISOString() },
        )
    }

    return { preset: 'custom', from, to }
}

function averageMetric(values: Array<number | null>): number | null {
    const nums = values.filter((v): v is number => v !== null && Number.isFinite(v))
    if (nums.length === 0) return null
    const sum = nums.reduce((acc, v) => acc + v, 0)
    return round2(sum / nums.length)
}

function toNullableNumber(val: unknown): number | null {
    if (val === null || val === undefined) return null
    const n = Number(val)
    return Number.isFinite(n) ? n : null
}

async function computeTankCapacities(
    prisma: PrismaClient,
): Promise<TankCapacitySnapshot[]> {
    const [tanks, unconsolidatedPutAways, activeConsolidations] =
        await Promise.all([
            prisma.tank.findMany({
                orderBy: { code: 'asc' },
                select: {
                    code: true,
                    name: true,
                    capacityKg: true,
                    active: true,
                },
            }),
            prisma.tankPutAway.findMany({
                where: { consolidationSource: null },
                select: { tankCode: true, kg: true },
            }),
            prisma.consolidation.findMany({
                where: { remainingKg: { gt: 0 } },
                select: { destTankCode: true, remainingKg: true },
            }),
        ])

    const unconsolidatedByTank = new Map<string, number>()
    for (const tpa of unconsolidatedPutAways) {
        unconsolidatedByTank.set(
            tpa.tankCode,
            round3((unconsolidatedByTank.get(tpa.tankCode) ?? 0) + Number(tpa.kg)),
        )
    }

    const consolidatedByTank = new Map<string, number>()
    for (const cl of activeConsolidations) {
        consolidatedByTank.set(
            cl.destTankCode,
            round3(
                (consolidatedByTank.get(cl.destTankCode) ?? 0) +
                    Number(cl.remainingKg),
            ),
        )
    }

    return tanks.map((tank) => {
        const capacityKg = round3(Number(tank.capacityKg))
        const unconsolidatedKg = round3(
            unconsolidatedByTank.get(tank.code) ?? 0,
        )
        const consolidatedRemainingKg = round3(
            consolidatedByTank.get(tank.code) ?? 0,
        )
        const currentKg = round3(unconsolidatedKg + consolidatedRemainingKg)
        const availableKg = Math.max(0, round3(capacityKg - currentKg))
        const utilizationPct =
            capacityKg > 0 ? round2((currentKg / capacityKg) * 100) : 0

        return {
            code: tank.code,
            name: tank.name,
            capacityKg,
            currentKg,
            unconsolidatedKg,
            consolidatedRemainingKg,
            availableKg,
            utilizationPct,
            active: tank.active,
        }
    })
}

async function computeColdCabinets(
    prisma: PrismaClient,
): Promise<ColdCabinetSnapshot[]> {
    const [cabinets, activeReceivings, putAways, issues, returns] =
        await Promise.all([
            prisma.coldCabinet.findMany({
                orderBy: { code: 'asc' },
                select: {
                    code: true,
                    name: true,
                    room: true,
                    minTempC: true,
                    maxTempC: true,
                    status: true,
                },
            }),
            prisma.receiving.findMany({
                where: { remainingKg: { gt: 0 } },
                select: { lotNo: true, remainingKg: true },
            }),
            prisma.coldPutAway.findMany({
                select: { lotNo: true, cabinetCode: true, kg: true },
            }),
            prisma.requisitionIssue.findMany({
                select: { lotNo: true, cabinetCode: true, kg: true },
            }),
            prisma.requisitionReturn.findMany({
                select: { lotNo: true, cabinetCode: true, kg: true },
            }),
        ])

    const putAwayByCab = new Map<string, number>()
    const issuedByCab = new Map<string, number>()
    const returnedByCab = new Map<string, number>()
    const lotCabinetNet = new Map<string, Map<string, number>>()
    const lotCabinetPutAway = new Map<string, Map<string, number>>()

    const addToLotCab = (
        target: Map<string, Map<string, number>>,
        lotNo: string,
        cabCode: string,
        delta: number,
    ) => {
        let map = target.get(lotNo)
        if (!map) {
            map = new Map<string, number>()
            target.set(lotNo, map)
        }
        map.set(cabCode, round3((map.get(cabCode) ?? 0) + delta))
    }

    for (const pa of putAways) {
        const kg = Number(pa.kg)
        putAwayByCab.set(
            pa.cabinetCode,
            round3((putAwayByCab.get(pa.cabinetCode) ?? 0) + kg),
        )
        addToLotCab(lotCabinetNet, pa.lotNo, pa.cabinetCode, kg)
        addToLotCab(lotCabinetPutAway, pa.lotNo, pa.cabinetCode, kg)
    }
    for (const iss of issues) {
        const kg = Number(iss.kg)
        issuedByCab.set(
            iss.cabinetCode,
            round3((issuedByCab.get(iss.cabinetCode) ?? 0) + kg),
        )
        addToLotCab(lotCabinetNet, iss.lotNo, iss.cabinetCode, -kg)
    }
    for (const ret of returns) {
        const kg = Number(ret.kg)
        returnedByCab.set(
            ret.cabinetCode,
            round3((returnedByCab.get(ret.cabinetCode) ?? 0) + kg),
        )
        addToLotCab(lotCabinetNet, ret.lotNo, ret.cabinetCode, kg)
    }

    // Reconcile per-cabinet current stock against authoritative Receiving.remainingKg
    // so historical cabinet-code discrepancies cannot create phantom negative/positive offsets.
    const currentByCab = new Map<string, number>()
    const activeLotsByCab = new Map<string, Set<string>>()

    for (const rec of activeReceivings) {
        const remKg = round3(Number(rec.remainingKg))
        if (remKg <= 0) continue

        const paMap = lotCabinetPutAway.get(rec.lotNo)
        if (!paMap || paMap.size === 0) continue

        const netMap = lotCabinetNet.get(rec.lotNo)
        const cabWeights: Array<{ cab: string; weight: number }> = []
        let positiveNetSum = 0

        for (const cab of paMap.keys()) {
            const net = Math.max(0, netMap?.get(cab) ?? 0)
            if (net > 0) {
                cabWeights.push({ cab, weight: net })
                positiveNetSum += net
            }
        }

        const effectiveWeights =
            positiveNetSum > 0
                ? cabWeights
                : Array.from(paMap.entries()).map(([cab, kg]) => ({
                      cab,
                      weight: Math.max(0, kg),
                  }))
        const totalWeight = effectiveWeights.reduce((s, w) => s + w.weight, 0)
        if (totalWeight <= 0) continue

        let allocated = 0
        for (let i = 0; i < effectiveWeights.length; i++) {
            const { cab, weight } = effectiveWeights[i]
            const share =
                i === effectiveWeights.length - 1
                    ? round3(remKg - allocated)
                    : round3((remKg * weight) / totalWeight)
            allocated = round3(allocated + share)
            if (share > 0) {
                currentByCab.set(
                    cab,
                    round3((currentByCab.get(cab) ?? 0) + share),
                )
                let set = activeLotsByCab.get(cab)
                if (!set) {
                    set = new Set<string>()
                    activeLotsByCab.set(cab, set)
                }
                set.add(rec.lotNo)
            }
        }
    }

    return cabinets.map((cab) => {
        const putAwayKg = round3(putAwayByCab.get(cab.code) ?? 0)
        const issuedKg = round3(issuedByCab.get(cab.code) ?? 0)
        const returnedKg = round3(returnedByCab.get(cab.code) ?? 0)
        const currentKg = round3(currentByCab.get(cab.code) ?? 0)
        const activeLotCount = activeLotsByCab.get(cab.code)?.size ?? 0

        return {
            code: cab.code,
            name: cab.name,
            room: cab.room,
            minTempC: Number(cab.minTempC),
            maxTempC: Number(cab.maxTempC),
            status: cab.status,
            putAwayKg,
            issuedKg,
            returnedKg,
            currentKg,
            activeLotCount,
        }
    })
}

interface DeliveryRevenueInput {
    salesOrder: {
        lines: ReadonlyArray<{
            productSku: string
            kg: unknown
            unitPrice: unknown
        }>
    } | null
    items: ReadonlyArray<{
        packageNo: string | null
        ckLotNo: string | null
        kg: unknown
        cracklingLot?: { productSku: string } | null
    }>
}

function resolveSalesOrderLinePrice(
    lines: ReadonlyArray<{
        productSku: string
        kg: unknown
        unitPrice: unknown
    }>,
    predicate: (sku: string) => boolean,
): number {
    const matched = lines.filter((l) => predicate(l.productSku))
    const pool = matched.length > 0 ? matched : lines
    if (pool.length === 0) return 0

    let totalWeight = 0
    let weightedSum = 0
    for (const l of pool) {
        const kg = Number(l.kg)
        const price = Number(l.unitPrice)
        if (kg > 0) {
            totalWeight += kg
            weightedSum += kg * price
        }
    }
    if (totalWeight > 0) {
        return weightedSum / totalWeight
    }
    return Number(pool[0].unitPrice) || 0
}

function estimateDeliveryMetrics(delivery: DeliveryRevenueInput): {
    deliveredKg: number
    revenueThb: number
} {
    const lines = delivery.salesOrder?.lines ?? []
    let deliveredKgRaw = 0
    let revenueRaw = 0

    for (const item of delivery.items) {
        const kg = Number(item.kg ?? 0)
        deliveredKgRaw += kg

        if (lines.length > 0 && kg > 0) {
            const unitPrice = item.packageNo
                ? resolveSalesOrderLinePrice(
                      lines,
                      (sku) => sku !== 'CRACKLING',
                  )
                : resolveSalesOrderLinePrice(
                      lines,
                      (sku) =>
                          sku ===
                          (item.cracklingLot?.productSku ?? 'CRACKLING'),
                  )
            revenueRaw += kg * unitPrice
        }
    }

    return {
        deliveredKg: round3(deliveredKgRaw),
        revenueThb: round2(revenueRaw),
    }
}

function computeSoBacklogSummary(
    so: {
        soNumber: string
        customerCode: string
        customer?: { name: string } | null
        customerPoRef: string | null
        orderDate: Date
        targetDeliveryDate: Date | null
        status: string
        lines: ReadonlyArray<{
            productSku: string
            kg: unknown
            unitPrice: unknown
        }>
        deliveries: ReadonlyArray<{
            items: ReadonlyArray<{
                packageNo: string | null
                ckLotNo: string | null
                kg: unknown
                packaging?: { netKg: unknown } | null
            }>
        }>
    },
    now: Date,
): PurchaseOpenSalesOrderItem & { openOilKg: number; backlogValueThb: number } {
    const orderedKg = round3(
        so.lines.reduce((s, l) => s + Number(l.kg ?? 0), 0),
    )
    const oilOrderedKg = round3(
        so.lines
            .filter((l) => l.productSku !== 'CRACKLING')
            .reduce((s, l) => s + Number(l.kg ?? 0), 0),
    )
    const totalAmountThb = round2(
        so.lines.reduce(
            (s, l) => s + Number(l.kg ?? 0) * Number(l.unitPrice ?? 0),
            0,
        ),
    )

    let deliveredKgRaw = 0
    let oilDeliveredKgRaw = 0
    for (const del of so.deliveries) {
        for (const item of del.items) {
            const kg = Number(item.packaging?.netKg ?? item.kg ?? 0)
            deliveredKgRaw += kg
            if (item.packageNo) {
                oilDeliveredKgRaw += kg
            }
        }
    }

    const deliveredKg = round3(deliveredKgRaw)
    const backlogKg = round3(Math.max(0, orderedKg - deliveredKg))
    const openOilKg = round3(Math.max(0, oilOrderedKg - oilDeliveredKgRaw))
    const fulfillmentPct =
        orderedKg > 0 ? round2((deliveredKg / orderedKg) * 100) : 0
    const avgUnitPrice = orderedKg > 0 ? totalAmountThb / orderedKg : 0
    const backlogValueThb = round2(backlogKg * avgUnitPrice)

    let urgency: 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK' = 'ON_TRACK'
    if (backlogKg > 0.001 && so.targetDeliveryDate) {
        const targetMs = new Date(so.targetDeliveryDate).getTime()
        const nowMs = now.getTime()
        if (targetMs < nowMs) {
            urgency = 'OVERDUE'
        } else if (targetMs <= nowMs + 7 * MS_PER_DAY) {
            urgency = 'DUE_SOON'
        }
    }

    return {
        soNumber: so.soNumber,
        customerCode: so.customerCode,
        customerName: so.customer?.name ?? so.customerCode,
        customerPoRef: so.customerPoRef,
        orderDate: new Date(so.orderDate).toISOString(),
        targetDeliveryDate: so.targetDeliveryDate
            ? new Date(so.targetDeliveryDate).toISOString()
            : null,
        status: so.status,
        orderedKg,
        deliveredKg,
        backlogKg,
        fulfillmentPct,
        totalAmountThb,
        urgency,
        openOilKg,
        backlogValueThb,
    }
}

function fetchActiveSalesOrders(prisma: PrismaClient) {
    return prisma.salesOrder.findMany({
        where: { status: { notIn: ['CLOSED', 'CANCELLED'] } },
        select: {
            soNumber: true,
            customerCode: true,
            customerPoRef: true,
            orderDate: true,
            targetDeliveryDate: true,
            status: true,
            customer: { select: { name: true } },
            lines: {
                select: { productSku: true, kg: true, unitPrice: true },
            },
            deliveries: {
                select: {
                    items: {
                        select: {
                            packageNo: true,
                            ckLotNo: true,
                            kg: true,
                            packaging: { select: { netKg: true } },
                        },
                    },
                },
            },
        },
    })
}

function accumulateSupplierRow(
    supplierMap: Map<
        string,
        {
            supplierCode: string
            supplierName: string
            province: string | null
            billedKg: number
            totalValueThb: number
            lotCount: number
        }
    >,
    rs: {
        supplierCode: string
        billedKg: unknown
        unitPrice: unknown
        supplier: { name: string; province: string | null } | null
    },
): { billedKg: number; lineValue: number; province: string | null } {
    const billedKg = Number(rs.billedKg)
    const unitPrice = Number(rs.unitPrice)
    const lineValue = billedKg * unitPrice
    const province = rs.supplier?.province?.trim() || null

    let sup = supplierMap.get(rs.supplierCode)
    if (!sup) {
        sup = {
            supplierCode: rs.supplierCode,
            supplierName: rs.supplier?.name ?? rs.supplierCode,
            province,
            billedKg: 0,
            totalValueThb: 0,
            lotCount: 0,
        }
        supplierMap.set(rs.supplierCode, sup)
    }
    sup.billedKg = round3(sup.billedKg + billedKg)
    sup.totalValueThb = round2(sup.totalValueThb + lineValue)
    sup.lotCount += 1

    return { billedKg, lineValue, province }
}

function finalizeSupplierItems(
    supplierMap: Map<
        string,
        {
            supplierCode: string
            supplierName: string
            province: string | null
            billedKg: number
            totalValueThb: number
            lotCount: number
        }
    >,
): TopSupplierItem[] {
    return Array.from(supplierMap.values())
        .map((s) => ({
            ...s,
            avgUnitPriceThb:
                s.billedKg > 0 ? round2(s.totalValueThb / s.billedKg) : 0,
        }))
        .sort(
            (a, b) =>
                b.billedKg - a.billedKg ||
                b.totalValueThb - a.totalValueThb ||
                a.supplierCode.localeCompare(b.supplierCode),
        )
}

/**
 * Aggregates Executive Dashboard KPIs and visualizations (SPEC §3.1).
 * Safe on empty ranges (`yieldPct: null`, `qaPassRatePct: null`, never `NaN`).
 */
export async function getExecutiveDashboardData(
    prisma: PrismaClient,
    range: DashboardRangeInput,
): Promise<ExecutiveDashboardDto> {
    const resolved = resolveBangkokDateRange(range)
    const { from, to } = resolved
    const now = range.now ?? new Date()

    const [
        finishGoodsInRange,
        issuesInRange,
        returnsInRange,
        receivingsInRange,
        deliveriesInRange,
        qaInRange,
        tankCapacities,
        coldCabinets,
        unshippedPackages,
        activeCracklingLots,
        pendingCoaCount,
        activeSalesOrders,
    ] = await Promise.all([
        prisma.finishGood.findMany({
            where: { endedAt: { gte: from, lte: to } },
            select: { endedAt: true, oilKg: true },
        }),
        prisma.requisitionIssue.findMany({
            where: { issuedAt: { gte: from, lte: to } },
            select: { issuedAt: true, kg: true },
        }),
        prisma.requisitionReturn.findMany({
            where: { at: { gte: from, lte: to } },
            select: { at: true, kg: true },
        }),
        prisma.receiving.findMany({
            where: { receivedAt: { gte: from, lte: to } },
            select: {
                lotNo: true,
                receivedAt: true,
                netKg: true,
                suppliers: {
                    select: {
                        supplierCode: true,
                        billedKg: true,
                        unitPrice: true,
                        supplier: {
                            select: {
                                code: true,
                                name: true,
                                province: true,
                            },
                        },
                    },
                },
            },
        }),
        prisma.delivery.findMany({
            where: { deliveryDate: { gte: from, lte: to } },
            select: {
                deliveryNo: true,
                deliveryDate: true,
                customerCode: true,
                customer: { select: { code: true, name: true } },
                salesOrder: {
                    select: {
                        lines: {
                            select: {
                                productSku: true,
                                kg: true,
                                unitPrice: true,
                            },
                        },
                    },
                },
                items: {
                    select: {
                        packageNo: true,
                        ckLotNo: true,
                        kg: true,
                        cracklingLot: { select: { productSku: true } },
                    },
                },
            },
        }),
        prisma.qaInspection.findMany({
            where: { inspectedAt: { gte: from, lte: to } },
            select: { inspectedAt: true, ffaPct: true, result: true },
        }),
        computeTankCapacities(prisma),
        computeColdCabinets(prisma),
        prisma.packaging.findMany({
            where: { deliveryItem: null },
            select: { netKg: true },
        }),
        prisma.cracklingLot.findMany({
            where: { remainingKg: { gt: 0 } },
            select: { remainingKg: true },
        }),
        prisma.delivery.count({
            where: {
                coaCertificates: { none: { status: { not: 'VOID' } } },
            },
        }),
        fetchActiveSalesOrders(prisma),
    ])

    const oilProducedKg = round3(
        finishGoodsInRange.reduce((s, r) => s + Number(r.oilKg), 0),
    )
    const rawIssuedKg = round3(
        issuesInRange.reduce((s, r) => s + Number(r.kg), 0),
    )
    const rawReturnedKg = round3(
        returnsInRange.reduce((s, r) => s + Number(r.kg), 0),
    )
    const rmIssuedKg = round3(rawIssuedKg - rawReturnedKg)
    const yieldPct =
        rmIssuedKg > 0 ? round2((oilProducedKg / rmIssuedKg) * 100) : null

    let deliveredKgRaw = 0
    let estimatedRevenueRaw = 0
    const customerMap = new Map<
        string,
        {
            customerCode: string
            customerName: string
            deliveredKg: number
            revenueThb: number
            deliveryCount: number
        }
    >()

    const monthlyMap = new Map<
        string,
        {
            month: string
            rmReceivedKg: number
            oilProducedKg: number
            deliveredKg: number
        }
    >()
    const getMonthBucket = (ym: string) => {
        let bucket = monthlyMap.get(ym)
        if (!bucket) {
            bucket = {
                month: ym,
                rmReceivedKg: 0,
                oilProducedKg: 0,
                deliveredKg: 0,
            }
            monthlyMap.set(ym, bucket)
        }
        return bucket
    }

    for (const del of deliveriesInRange) {
        const metrics = estimateDeliveryMetrics(del)
        deliveredKgRaw += metrics.deliveredKg
        estimatedRevenueRaw += metrics.revenueThb

        const ym = formatBangkokYm(new Date(del.deliveryDate))
        const mBucket = getMonthBucket(ym)
        mBucket.deliveredKg = round3(mBucket.deliveredKg + metrics.deliveredKg)

        const custCode = del.customerCode
        const custName = del.customer?.name ?? custCode
        let cust = customerMap.get(custCode)
        if (!cust) {
            cust = {
                customerCode: custCode,
                customerName: custName,
                deliveredKg: 0,
                revenueThb: 0,
                deliveryCount: 0,
            }
            customerMap.set(custCode, cust)
        }
        cust.deliveredKg = round3(cust.deliveredKg + metrics.deliveredKg)
        cust.revenueThb = round2(cust.revenueThb + metrics.revenueThb)
        cust.deliveryCount += 1
    }

    let rmPurchasedValueRaw = 0
    const supplierMap = new Map<
        string,
        {
            supplierCode: string
            supplierName: string
            province: string | null
            billedKg: number
            totalValueThb: number
            lotCount: number
        }
    >()

    for (const rec of receivingsInRange) {
        const ym = formatBangkokYm(new Date(rec.receivedAt))
        const mBucket = getMonthBucket(ym)
        mBucket.rmReceivedKg = round3(mBucket.rmReceivedKg + Number(rec.netKg))

        for (const rs of rec.suppliers) {
            const { lineValue } = accumulateSupplierRow(supplierMap, rs)
            rmPurchasedValueRaw += lineValue
        }
    }

    const weeklyMap = new Map<
        string,
        {
            week: string
            rmIssuedKg: number
            oilProducedKg: number
            ffaValues: number[]
            inspectionCount: number
        }
    >()
    const getWeekBucket = (wk: string) => {
        let bucket = weeklyMap.get(wk)
        if (!bucket) {
            bucket = {
                week: wk,
                rmIssuedKg: 0,
                oilProducedKg: 0,
                ffaValues: [],
                inspectionCount: 0,
            }
            weeklyMap.set(wk, bucket)
        }
        return bucket
    }

    for (const fg of finishGoodsInRange) {
        const fgDate = new Date(fg.endedAt)
        const oil = Number(fg.oilKg)
        const mBucket = getMonthBucket(formatBangkokYm(fgDate))
        mBucket.oilProducedKg = round3(mBucket.oilProducedKg + oil)

        const wBucket = getWeekBucket(getBangkokWeekStart(fgDate))
        wBucket.oilProducedKg = round3(wBucket.oilProducedKg + oil)
    }

    for (const iss of issuesInRange) {
        const wBucket = getWeekBucket(getBangkokWeekStart(new Date(iss.issuedAt)))
        wBucket.rmIssuedKg = round3(wBucket.rmIssuedKg + Number(iss.kg))
    }
    for (const ret of returnsInRange) {
        const wBucket = getWeekBucket(getBangkokWeekStart(new Date(ret.at)))
        wBucket.rmIssuedKg = round3(wBucket.rmIssuedKg - Number(ret.kg))
    }

    let qaPassCount = 0
    for (const qa of qaInRange) {
        if (qa.result === 'PASS') qaPassCount += 1
        const wBucket = getWeekBucket(getBangkokWeekStart(new Date(qa.inspectedAt)))
        wBucket.inspectionCount += 1
        const ffa = toNullableNumber(qa.ffaPct)
        if (ffa !== null) wBucket.ffaValues.push(ffa)
    }

    const qaTotalCount = qaInRange.length
    const qaPassRatePct =
        qaTotalCount > 0 ? round2((qaPassCount / qaTotalCount) * 100) : null

    const deliveredKg = round3(deliveredKgRaw)
    const estimatedRevenueThb = round2(estimatedRevenueRaw)
    const rmPurchasedValueThb = round2(rmPurchasedValueRaw)
    const grossSpreadThb = round2(estimatedRevenueThb - rmPurchasedValueThb)

    const rmColdStockKg = round3(
        coldCabinets.reduce((s, c) => s + c.currentKg, 0),
    )
    const oilTankStockKg = round3(
        tankCapacities.reduce((s, t) => s + t.currentKg, 0),
    )
    const readyPackagingKg = round3(
        unshippedPackages.reduce((s, p) => s + Number(p.netKg), 0),
    )
    const cracklingStockKg = round3(
        activeCracklingLots.reduce((s, ck) => s + Number(ck.remainingKg), 0),
    )

    let overdueSoCount = 0
    for (const so of activeSalesOrders) {
        const summary = computeSoBacklogSummary(so, now)
        if (summary.urgency === 'OVERDUE') overdueSoCount += 1
    }

    const monthlyFlow = Array.from(monthlyMap.values()).sort((a, b) =>
        a.month.localeCompare(b.month),
    )

    const weeklyYieldAndFfa: WeeklyYieldFfaPoint[] = Array.from(
        weeklyMap.values(),
    )
        .sort((a, b) => a.week.localeCompare(b.week))
        .map((w) => ({
            week: w.week,
            rmIssuedKg: w.rmIssuedKg,
            oilProducedKg: w.oilProducedKg,
            yieldPct:
                w.rmIssuedKg > 0
                    ? round2((w.oilProducedKg / w.rmIssuedKg) * 100)
                    : null,
            avgFfaPct: averageMetric(w.ffaValues),
            inspectionCount: w.inspectionCount,
        }))

    const topCustomers = Array.from(customerMap.values())
        .sort(
            (a, b) =>
                b.deliveredKg - a.deliveredKg ||
                b.revenueThb - a.revenueThb ||
                a.customerCode.localeCompare(b.customerCode),
        )
        .slice(0, 5)

    const topSuppliers: TopSupplierItem[] =
        finalizeSupplierItems(supplierMap).slice(0, 5)

    return {
        range: {
            preset: resolved.preset,
            from: from.toISOString(),
            to: to.toISOString(),
        },
        kpis: {
            oilProducedKg,
            rmIssuedKg,
            yieldPct,
            deliveredKg,
            estimatedRevenueThb,
            rmPurchasedValueThb,
            grossSpreadThb,
            rmColdStockKg,
            oilTankStockKg,
            readyPackagingKg,
            cracklingStockKg,
            qaPassRatePct,
            qaPassCount,
            qaTotalCount,
            pendingCoaCount,
            overdueSoCount,
        },
        monthlyFlow,
        weeklyYieldAndFfa,
        tankCapacities,
        coldCabinets,
        topCustomers,
        topSuppliers,
    }
}

async function getPurchaseDashboard(
    prisma: PrismaClient,
    now: Date,
): Promise<PurchaseDepartmentDashboardDto> {
    const [salesOrders, receivingSuppliers] = await Promise.all([
        fetchActiveSalesOrders(prisma),
        prisma.receivingSupplier.findMany({
            select: {
                supplierCode: true,
                billedKg: true,
                unitPrice: true,
                supplier: {
                    select: { code: true, name: true, province: true },
                },
            },
        }),
    ])

    const openSalesOrders = salesOrders
        .map((so) => computeSoBacklogSummary(so, now))
        .filter((s) => s.backlogKg > 0.001)
        .sort((a, b) => {
            const ta = a.targetDeliveryDate
                ? new Date(a.targetDeliveryDate).getTime()
                : Number.MAX_SAFE_INTEGER
            const tb = b.targetDeliveryDate
                ? new Date(b.targetDeliveryDate).getTime()
                : Number.MAX_SAFE_INTEGER
            return ta - tb || a.soNumber.localeCompare(b.soNumber)
        })

    const soAlerts = openSalesOrders.filter(
        (s) => s.urgency === 'OVERDUE' || s.urgency === 'DUE_SOON',
    )

    const supplierAgg = new Map<
        string,
        {
            supplierCode: string
            supplierName: string
            province: string | null
            billedKg: number
            totalValueThb: number
            lotCount: number
        }
    >()
    const provinceAgg = new Map<
        string,
        {
            province: string
            suppliers: Set<string>
            billedKg: number
            totalValueThb: number
        }
    >()

    let totalRmPurchasedKgRaw = 0
    let totalRmValueRaw = 0

    for (const rs of receivingSuppliers) {
        const { billedKg, lineValue, province } = accumulateSupplierRow(
            supplierAgg,
            rs,
        )
        totalRmPurchasedKgRaw += billedKg
        totalRmValueRaw += lineValue

        const provKey = province ?? 'ไม่ระบุจังหวัด'
        let pEntry = provinceAgg.get(provKey)
        if (!pEntry) {
            pEntry = {
                province: provKey,
                suppliers: new Set(),
                billedKg: 0,
                totalValueThb: 0,
            }
            provinceAgg.set(provKey, pEntry)
        }
        pEntry.suppliers.add(rs.supplierCode)
        pEntry.billedKg = round3(pEntry.billedKg + billedKg)
        pEntry.totalValueThb = round2(pEntry.totalValueThb + lineValue)
    }

    const rmPriceBySupplier: TopSupplierItem[] =
        finalizeSupplierItems(supplierAgg)

    const rmPriceByProvince = Array.from(provinceAgg.values())
        .map((p) => ({
            province: p.province,
            supplierCount: p.suppliers.size,
            billedKg: p.billedKg,
            totalValueThb: p.totalValueThb,
            avgUnitPriceThb:
                p.billedKg > 0 ? round2(p.totalValueThb / p.billedKg) : 0,
        }))
        .sort((a, b) => b.billedKg - a.billedKg)

    const totalRmPurchasedKg = round3(totalRmPurchasedKgRaw)
    const avgRmUnitPriceThb =
        totalRmPurchasedKg > 0
            ? round2(totalRmValueRaw / totalRmPurchasedKg)
            : null

    return {
        department: 'purchase',
        kpis: {
            openSoCount: openSalesOrders.length,
            openBacklogKg: round3(
                openSalesOrders.reduce((s, o) => s + o.backlogKg, 0),
            ),
            openBacklogValueThb: round2(
                openSalesOrders.reduce((s, o) => s + o.backlogValueThb, 0),
            ),
            overdueSoCount: openSalesOrders.filter(
                (o) => o.urgency === 'OVERDUE',
            ).length,
            dueSoonSoCount: openSalesOrders.filter(
                (o) => o.urgency === 'DUE_SOON',
            ).length,
            totalRmPurchasedKg,
            avgRmUnitPriceThb,
        },
        openSalesOrders: openSalesOrders.map(
            ({ openOilKg: _o, backlogValueThb: _v, ...rest }) => rest,
        ),
        soAlerts: soAlerts.map(
            ({ openOilKg: _o, backlogValueThb: _v, ...rest }) => rest,
        ),
        rmPriceBySupplier,
        rmPriceByProvince,
    }
}

async function getPlanningDashboard(
    prisma: PrismaClient,
    now: Date,
): Promise<PlanningDepartmentDashboardDto> {
    const [
        planItems,
        finishGoods,
        procurementPlans,
        salesOrders,
        unshippedPackages,
        consolidations,
        unconsolidatedPutAways,
        activeReceivings,
        requisitionIssues,
        requisitionReturns,
    ] = await Promise.all([
        prisma.productionPlanItem.findMany({
            select: {
                plannedBatchDate: true,
                neededOilKg: true,
                plannedRmKg: true,
                linkedBatchNo: true,
                linkedBatch: {
                    select: {
                        finishGood: { select: { oilKg: true } },
                    },
                },
            },
        }),
        prisma.finishGood.findMany({
            select: { endedAt: true, oilKg: true },
        }),
        prisma.rmProcurementPlan.findMany({
            select: {
                rawMaterialSku: true,
                plannedKg: true,
                status: true,
                linkedReceivingNo: true,
                rawMaterial: { select: { name: true } },
            },
        }),
        fetchActiveSalesOrders(prisma),
        prisma.packaging.findMany({
            where: { deliveryItem: null },
            select: { netKg: true },
        }),
        prisma.consolidation.findMany({
            where: { remainingKg: { gt: 0 } },
            select: { remainingKg: true },
        }),
        prisma.tankPutAway.findMany({
            where: { consolidationSource: null },
            select: { kg: true },
        }),
        prisma.receiving.findMany({
            where: { remainingKg: { gt: 0 } },
            select: { remainingKg: true },
        }),
        prisma.requisitionIssue.findMany({
            select: { issuedAt: true, kg: true },
        }),
        prisma.requisitionReturn.findMany({
            select: { at: true, kg: true },
        }),
    ])

    const readyOilKg = round3(
        unshippedPackages.reduce((s, p) => s + Number(p.netKg), 0) +
            consolidations.reduce((s, c) => s + Number(c.remainingKg), 0) +
            unconsolidatedPutAways.reduce((s, t) => s + Number(t.kg), 0),
    )
    const currentRmStockKg = round3(
        activeReceivings.reduce((s, r) => s + Number(r.remainingKg), 0),
    )

    const openOilOrders: OpenSalesOrderInput[] = []
    for (const so of salesOrders) {
        const summary = computeSoBacklogSummary(so, now)
        if (summary.openOilKg > 0) {
            openOilOrders.push({
                soNumber: so.soNumber,
                targetDeliveryDate:
                    so.targetDeliveryDate ?? so.orderDate,
                openOilKg: summary.openOilKg,
            })
        }
    }
    const openSoOilKg = round3(
        openOilOrders.reduce((s, o) => s + o.openOilKg, 0),
    )

    const horizons: Array<7 | 14 | 30> = [7, 14, 30]
    const shortageHorizons: PlanningShortageHorizon[] = horizons.map(
        (horizonDays) => {
            const cutoffMs = now.getTime() + horizonDays * MS_PER_DAY
            const horizonOrders = openOilOrders.filter(
                (o) => o.targetDeliveryDate.getTime() <= cutoffMs,
            )
            const mrp = simulateBackwardMrp({
                openSalesOrders: horizonOrders,
                readyOilKg,
                currentRmStockKg,
                targetYieldRate: DEFAULT_TARGET_YIELD_RATE,
            })
            return {
                horizonDays,
                openOilKg: round3(
                    horizonOrders.reduce((s, o) => s + o.openOilKg, 0),
                ),
                netOilToProduceKg: mrp.netOilToProduceKg,
                requiredRmKg: mrp.requiredRmKg,
                rmNetShortageKg: mrp.rmNetShortageKg,
                estimatedBatches: mrp.estimatedBatches,
            }
        },
    )

    const periodMap = new Map<
        string,
        {
            period: string
            plannedOilKg: number
            actualOilKg: number
            plannedRmKg: number
            actualRmKg: number
        }
    >()
    const getPeriod = (ym: string) => {
        let entry = periodMap.get(ym)
        if (!entry) {
            entry = {
                period: ym,
                plannedOilKg: 0,
                actualOilKg: 0,
                plannedRmKg: 0,
                actualRmKg: 0,
            }
            periodMap.set(ym, entry)
        }
        return entry
    }

    let totalPlannedOilKg = 0
    let linkedActualOilKg = 0
    for (const item of planItems) {
        const plannedOil = Number(item.neededOilKg)
        const plannedRm = Number(item.plannedRmKg)
        totalPlannedOilKg = round3(totalPlannedOilKg + plannedOil)
        const linkedOil = Number(item.linkedBatch?.finishGood?.oilKg ?? 0)
        linkedActualOilKg = round3(linkedActualOilKg + linkedOil)

        const entry = getPeriod(formatBangkokYm(new Date(item.plannedBatchDate)))
        entry.plannedOilKg = round3(entry.plannedOilKg + plannedOil)
        entry.plannedRmKg = round3(entry.plannedRmKg + plannedRm)
    }

    let totalActualOilKg = 0
    for (const fg of finishGoods) {
        const oil = Number(fg.oilKg)
        totalActualOilKg = round3(totalActualOilKg + oil)
        const entry = getPeriod(formatBangkokYm(new Date(fg.endedAt)))
        entry.actualOilKg = round3(entry.actualOilKg + oil)
    }

    for (const issue of requisitionIssues) {
        const entry = getPeriod(formatBangkokYm(new Date(issue.issuedAt)))
        entry.actualRmKg = round3(entry.actualRmKg + Number(issue.kg))
    }

    for (const ret of requisitionReturns) {
        const entry = getPeriod(formatBangkokYm(new Date(ret.at)))
        entry.actualRmKg = round3(entry.actualRmKg - Number(ret.kg))
    }

    const planVsActualPct =
        totalPlannedOilKg > 0
            ? round2((totalActualOilKg / totalPlannedOilKg) * 100)
            : null

    let procurementPlannedKg = 0
    let procurementReceivedKg = 0
    const statusMap = new Map<
        string,
        { status: string; count: number; plannedKg: number }
    >()
    const skuMap = new Map<
        string,
        {
            rawMaterialSku: string
            rawMaterialName: string
            plannedKg: number
            receivedKg: number
            totalCount: number
        }
    >()

    for (const p of procurementPlans) {
        const kg = Number(p.plannedKg)
        const isReceived =
            p.status === 'RECEIVED' || p.linkedReceivingNo !== null
        procurementPlannedKg = round3(procurementPlannedKg + kg)
        if (isReceived) {
            procurementReceivedKg = round3(procurementReceivedKg + kg)
        }

        let st = statusMap.get(p.status)
        if (!st) {
            st = { status: p.status, count: 0, plannedKg: 0 }
            statusMap.set(p.status, st)
        }
        st.count += 1
        st.plannedKg = round3(st.plannedKg + kg)

        let sku = skuMap.get(p.rawMaterialSku)
        if (!sku) {
            sku = {
                rawMaterialSku: p.rawMaterialSku,
                rawMaterialName: p.rawMaterial?.name ?? p.rawMaterialSku,
                plannedKg: 0,
                receivedKg: 0,
                totalCount: 0,
            }
            skuMap.set(p.rawMaterialSku, sku)
        }
        sku.plannedKg = round3(sku.plannedKg + kg)
        if (isReceived) sku.receivedKg = round3(sku.receivedKg + kg)
        sku.totalCount += 1
    }

    const procurementAllocationPct =
        procurementPlannedKg > 0
            ? round2((procurementReceivedKg / procurementPlannedKg) * 100)
            : null

    return {
        department: 'planning',
        kpis: {
            totalPlannedOilKg,
            totalActualOilKg,
            linkedActualOilKg,
            planVsActualPct,
            openSoOilKg,
            readyOilKg,
            currentRmStockKg,
            rmShortage7dKg: shortageHorizons[0].rmNetShortageKg,
            rmShortage14dKg: shortageHorizons[1].rmNetShortageKg,
            rmShortage30dKg: shortageHorizons[2].rmNetShortageKg,
            procurementPlannedKg,
            procurementReceivedKg,
            procurementAllocationPct,
        },
        planVsActualSeries: Array.from(periodMap.values()).sort((a, b) =>
            a.period.localeCompare(b.period),
        ),
        shortageHorizons,
        procurementAllocation: {
            statusBreakdown: Array.from(statusMap.values()),
            byRawMaterial: Array.from(skuMap.values()),
        },
    }
}

async function getStoreDashboard(
    prisma: PrismaClient,
): Promise<StoreDepartmentDashboardDto> {
    const [
        coldCabinets,
        tanks,
        requisitions,
        activeReceivings,
        unshippedPackages,
    ] = await Promise.all([
        computeColdCabinets(prisma),
        computeTankCapacities(prisma),
        prisma.requisition.findMany({
            orderBy: [{ neededAt: 'asc' }, { requisitionNo: 'asc' }],
            select: {
                requisitionNo: true,
                requestedAt: true,
                neededAt: true,
                rawMaterialSku: true,
                kg: true,
                note: true,
                rawMaterial: { select: { name: true } },
                issues: { select: { kg: true } },
                returns: { select: { kg: true } },
                batch: {
                    select: {
                        batchNo: true,
                        startedAt: true,
                        endedAt: true,
                    },
                },
            },
        }),
        prisma.receiving.findMany({
            where: { remainingKg: { gt: 0 } },
            orderBy: [{ receivedAt: 'asc' }, { lotNo: 'asc' }],
            select: {
                lotNo: true,
                receivingNo: true,
                rawMaterialSku: true,
                receivedAt: true,
                netKg: true,
                remainingKg: true,
                rawMaterial: { select: { name: true } },
                coldPutAways: { select: { cabinetCode: true } },
            },
        }),
        prisma.packaging.findMany({
            where: { deliveryItem: null },
            orderBy: [{ packagedAt: 'asc' }, { packageNo: 'asc' }],
            select: {
                packageNo: true,
                packagedAt: true,
                clLotNo: true,
                tankCode: true,
                packagingTypeCode: true,
                netKg: true,
            },
        }),
    ])

    const pendingRequisitions: StorePendingRequisitionItem[] = []
    for (const req of requisitions) {
        const issuedKg = req.issues.reduce((s, i) => s + Number(i.kg), 0)
        const returnedKg = req.returns.reduce((s, r) => s + Number(r.kg), 0)
        const fulfillment = computeRequisitionFulfillment({
            requestedKg: Number(req.kg),
            issuedKg,
            returnedKg,
            note: req.note,
            batchStartedAt: req.batch?.startedAt,
            batchEndedAt: req.batch?.endedAt,
        })
        if (fulfillment.pendingKg > 0.001) {
            pendingRequisitions.push({
                requisitionNo: req.requisitionNo,
                requestedAt: new Date(req.requestedAt).toISOString(),
                neededAt: new Date(req.neededAt).toISOString(),
                rawMaterialSku: req.rawMaterialSku,
                rawMaterialName: req.rawMaterial?.name ?? req.rawMaterialSku,
                requestedKg: fulfillment.requestedKg,
                issuedKg: fulfillment.issuedKg,
                returnedKg: fulfillment.returnedKg,
                remainingToIssueKg: fulfillment.pendingKg,
                batchNo: req.batch?.batchNo ?? null,
            })
        }
    }

    const headSeenSkus = new Set<string>()
    const headOfFifoQueue: StoreHeadOfFifoItem[] = activeReceivings.map(
        (rec) => {
            const isHead = !headSeenSkus.has(rec.rawMaterialSku)
            headSeenSkus.add(rec.rawMaterialSku)
            return {
                lotNo: rec.lotNo,
                receivingNo: rec.receivingNo,
                rawMaterialSku: rec.rawMaterialSku,
                rawMaterialName: rec.rawMaterial?.name ?? rec.rawMaterialSku,
                receivedAt: new Date(rec.receivedAt).toISOString(),
                netKg: round3(Number(rec.netKg)),
                remainingKg: round3(Number(rec.remainingKg)),
                cabinetCodes: Array.from(
                    new Set(rec.coldPutAways.map((pa) => pa.cabinetCode)),
                ),
                isHeadOfFifo: isHead,
            }
        },
    )

    const readyPackagingKg = round3(
        unshippedPackages.reduce((s, p) => s + Number(p.netKg), 0),
    )

    return {
        department: 'store',
        kpis: {
            totalColdStockKg: round3(
                coldCabinets.reduce((s, c) => s + c.currentKg, 0),
            ),
            pendingRequisitionCount: pendingRequisitions.length,
            pendingRequisitionKg: round3(
                pendingRequisitions.reduce(
                    (s, r) => s + r.remainingToIssueKg,
                    0,
                ),
            ),
            totalTankStockKg: round3(
                tanks.reduce((s, t) => s + t.currentKg, 0),
            ),
            readyPackagingCount: unshippedPackages.length,
            readyPackagingKg,
        },
        coldCabinets,
        pendingRequisitions,
        headOfFifoQueue,
        tanks,
        unshippedPackages: unshippedPackages.map((p) => ({
            packageNo: p.packageNo,
            packagedAt: new Date(p.packagedAt).toISOString(),
            clLotNo: p.clLotNo,
            tankCode: p.tankCode,
            packagingTypeCode: p.packagingTypeCode,
            netKg: round3(Number(p.netKg)),
        })),
    }
}

async function getProductionDashboard(
    prisma: PrismaClient,
): Promise<ProductionDepartmentDashboardDto> {
    const [batches, unconsolidatedPutAways] = await Promise.all([
        prisma.batch.findMany({
            orderBy: [{ batchDate: 'desc' }, { batchNo: 'desc' }],
            select: {
                batchNo: true,
                batchDate: true,
                batchType: true,
                requisitionNo: true,
                isBackdated: true,
                recordedAt: true,
                requisition: {
                    select: {
                        rawMaterialSku: true,
                        issues: { select: { kg: true } },
                        returns: { select: { kg: true } },
                    },
                },
                finishGood: {
                    select: {
                        oilKg: true,
                        cracklingKg: true,
                    },
                },
            },
        }),
        prisma.tankPutAway.findMany({
            where: { consolidationSource: null },
            orderBy: [{ at: 'asc' }, { lotNo: 'asc' }],
            select: {
                lotNo: true,
                at: true,
                tankCode: true,
                kg: true,
                tank: {
                    select: {
                        code: true,
                        name: true,
                        capacityKg: true,
                    },
                },
            },
        }),
    ])

    let openBatchCount = 0
    let recordedBatchCount = 0
    let backdatedBatchCount = 0
    let totalRecordedNetRmKg = 0
    let totalRecordedOilKg = 0

    const backdatedList: ProductionDepartmentDashboardDto['recentBackdatedEntries'] =
        []
    const batchYields: ProductionDepartmentDashboardDto['batchYields'] = []

    for (const b of batches) {
        const hasFg = b.finishGood !== null
        if (hasFg) recordedBatchCount += 1
        else openBatchCount += 1

        if (b.isBackdated) backdatedBatchCount += 1

        const oilKg = b.finishGood ? round3(Number(b.finishGood.oilKg)) : null
        const cracklingKg = b.finishGood
            ? round3(Number(b.finishGood.cracklingKg))
            : null
        const metrics = computeBatchYieldMetrics({
            issues: b.requisition?.issues ?? [],
            returns: b.requisition?.returns ?? [],
            oilKg,
        })

        if (hasFg && oilKg !== null) {
            totalRecordedNetRmKg = round3(totalRecordedNetRmKg + metrics.netRmKg)
            totalRecordedOilKg = round3(totalRecordedOilKg + oilKg)
            if (batchYields.length < 20) {
                batchYields.push({
                    batchNo: b.batchNo,
                    batchDate: new Date(b.batchDate).toISOString(),
                    batchType: b.batchType,
                    netRmKg: metrics.netRmKg,
                    oilKg,
                    cracklingKg,
                    yieldPct: metrics.yieldPct,
                    yieldWarning: metrics.yieldWarning,
                    isBackdated: b.isBackdated,
                })
            }
        }

        if (b.isBackdated) {
            backdatedList.push({
                batchNo: b.batchNo,
                batchDate: new Date(b.batchDate).toISOString(),
                recordedAt: new Date(b.recordedAt).toISOString(),
                batchType: b.batchType,
                requisitionNo: b.requisitionNo,
                rawMaterialSku: b.requisition?.rawMaterialSku ?? '',
                netRmKg: metrics.netRmKg,
                oilKg,
                cracklingKg,
                yieldPct: metrics.yieldPct,
            })
        }
    }

    backdatedList.sort(
        (a, b) =>
            new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime() ||
            b.batchNo.localeCompare(a.batchNo),
    )

    const tankWaitingMap = new Map<
        string,
        {
            tankCode: string
            tankName: string
            capacityKg: number
            waitingLotsCount: number
            waitingKg: number
            lots: Array<{ lotNo: string; at: string; kg: number }>
        }
    >()

    let unconsolidatedFgKg = 0
    for (const tpa of unconsolidatedPutAways) {
        const kg = round3(Number(tpa.kg))
        unconsolidatedFgKg = round3(unconsolidatedFgKg + kg)
        let entry = tankWaitingMap.get(tpa.tankCode)
        if (!entry) {
            entry = {
                tankCode: tpa.tankCode,
                tankName: tpa.tank?.name ?? tpa.tankCode,
                capacityKg: round3(Number(tpa.tank?.capacityKg ?? 0)),
                waitingLotsCount: 0,
                waitingKg: 0,
                lots: [],
            }
            tankWaitingMap.set(tpa.tankCode, entry)
        }
        entry.waitingLotsCount += 1
        entry.waitingKg = round3(entry.waitingKg + kg)
        entry.lots.push({
            lotNo: tpa.lotNo,
            at: new Date(tpa.at).toISOString(),
            kg,
        })
    }

    const avgYieldPct =
        totalRecordedNetRmKg > 0
            ? round2((totalRecordedOilKg / totalRecordedNetRmKg) * 100)
            : null

    return {
        department: 'production',
        kpis: {
            totalBatchCount: batches.length,
            openBatchCount,
            recordedBatchCount,
            backdatedBatchCount,
            avgYieldPct,
            unconsolidatedFgCount: unconsolidatedPutAways.length,
            unconsolidatedFgKg,
        },
        recentBackdatedEntries: backdatedList.slice(0, 15),
        batchYields,
        tanksWaitingConsolidation: Array.from(tankWaitingMap.values()).sort(
            (a, b) => a.tankCode.localeCompare(b.tankCode),
        ),
    }
}

async function getQaDashboard(
    prisma: PrismaClient,
): Promise<QaDepartmentDashboardDto> {
    const [
        inspections,
        finishGoods,
        cracklingLots,
        activeSpecs,
        pendingCoaDeliveries,
    ] = await Promise.all([
        prisma.qaInspection.findMany({
            orderBy: [{ inspectedAt: 'asc' }, { id: 'asc' }],
            select: {
                lotNo: true,
                stage: true,
                inspectedAt: true,
                specCode: true,
                ffaPct: true,
                mcPct: true,
                moisturePct: true,
                result: true,
            },
        }),
        prisma.finishGood.findMany({
            orderBy: [{ endedAt: 'desc' }, { batchNo: 'desc' }],
            select: { batchNo: true, endedAt: true, oilKg: true },
        }),
        prisma.cracklingLot.findMany({
            orderBy: [{ collectedAt: 'desc' }, { ckLotNo: 'desc' }],
            select: {
                ckLotNo: true,
                collectedAt: true,
                productSku: true,
                remainingKg: true,
                product: { select: { name: true } },
            },
        }),
        prisma.qaSpec.findMany({
            where: { active: true },
            orderBy: [{ specCode: 'asc' }, { specVersion: 'desc' }],
        }),
        prisma.delivery.findMany({
            where: {
                coaCertificates: { none: { status: { not: 'VOID' } } },
            },
            orderBy: [{ deliveryDate: 'desc' }, { deliveryNo: 'desc' }],
            select: {
                deliveryNo: true,
                deliveryDate: true,
                customerCode: true,
                soNumber: true,
                customer: { select: { name: true } },
                items: {
                    select: { packageNo: true, ckLotNo: true, kg: true },
                },
            },
        }),
    ])

    const inspectedPostProd = new Set(
        inspections
            .filter((i) => i.stage === ('POST_PRODUCTION' satisfies QaStage))
            .map((i) => i.lotNo),
    )
    const inspectedCk = new Set(
        inspections
            .filter((i) => i.stage === ('CRACKLING' satisfies QaStage))
            .map((i) => i.lotNo),
    )

    const pendingFinishGoods = finishGoods
        .filter((fg) => !inspectedPostProd.has(`FG-${fg.batchNo}`))
        .map((fg) => ({
            batchNo: fg.batchNo,
            fgLotNo: `FG-${fg.batchNo}`,
            endedAt: new Date(fg.endedAt).toISOString(),
            oilKg: round3(Number(fg.oilKg)),
        }))

    const pendingCracklingLots = cracklingLots
        .filter((ck) => !inspectedCk.has(ck.ckLotNo))
        .map((ck) => ({
            ckLotNo: ck.ckLotNo,
            collectedAt: new Date(ck.collectedAt).toISOString(),
            productSku: ck.productSku,
            productName: ck.product?.name ?? ck.productSku,
            remainingKg: round3(Number(ck.remainingKg)),
        }))

    const totalInspections = inspections.length
    const passCount = inspections.filter(
        (i) => i.result === ('PASS' satisfies QaResult),
    ).length
    const failCount = totalInspections - passCount
    const passRatePct =
        totalInspections > 0
            ? round2((passCount / totalInspections) * 100)
            : null

    const avgFfaPct = averageMetric(
        inspections.map((i) => toNullableNumber(i.ffaPct)),
    )
    const avgMcPct = averageMetric(
        inspections.map((i) => toNullableNumber(i.mcPct)),
    )
    const avgMoisturePct = averageMetric(
        inspections.map((i) => toNullableNumber(i.moisturePct)),
    )

    const latestSpecByCode = new Map<string, (typeof activeSpecs)[number]>()
    for (const spec of activeSpecs) {
        if (!latestSpecByCode.has(spec.specCode)) {
            latestSpecByCode.set(spec.specCode, spec)
        }
    }

    const metricsVsSpecs = Array.from(latestSpecByCode.values()).map((spec) => {
        const matching = inspections.filter(
            (i) => i.specCode === spec.specCode,
        )
        const latest = matching[matching.length - 1] ?? null
        return {
            specCode: spec.specCode,
            specVersion: spec.specVersion,
            stage: spec.stage,
            maxFfaPct: toNullableNumber(spec.maxFfaPct),
            maxMcPct: toNullableNumber(spec.maxMcPct),
            maxMoisturePct: toNullableNumber(spec.maxMoisturePct),
            avgFfaPct: averageMetric(
                matching.map((i) => toNullableNumber(i.ffaPct)),
            ),
            avgMcPct: averageMetric(
                matching.map((i) => toNullableNumber(i.mcPct)),
            ),
            avgMoisturePct: averageMetric(
                matching.map((i) => toNullableNumber(i.moisturePct)),
            ),
            latestFfaPct: latest ? toNullableNumber(latest.ffaPct) : null,
            latestMcPct: latest ? toNullableNumber(latest.mcPct) : null,
            latestMoisturePct: latest
                ? toNullableNumber(latest.moisturePct)
                : null,
            sampleCount: matching.length,
        }
    })

    const formattedPendingCoas = pendingCoaDeliveries.map((del) => {
        const totalKg = round3(
            del.items.reduce((s, item) => s + Number(item.kg), 0),
        )
        const itemType: 'PACKAGED_OIL' | 'CRACKLING' | 'EMPTY' =
            del.items.length === 0
                ? 'EMPTY'
                : del.items[0].packageNo
                  ? 'PACKAGED_OIL'
                  : 'CRACKLING'

        return {
            deliveryNo: del.deliveryNo,
            deliveryDate: new Date(del.deliveryDate).toISOString(),
            customerCode: del.customerCode,
            customerName: del.customer?.name ?? del.customerCode,
            soNumber: del.soNumber,
            totalKg,
            itemType,
        }
    })

    return {
        department: 'qa',
        kpis: {
            totalInspections,
            passCount,
            failCount,
            passRatePct,
            pendingFgCount: pendingFinishGoods.length,
            pendingCkCount: pendingCracklingLots.length,
            pendingCoaCount: formattedPendingCoas.length,
            avgFfaPct,
            avgMcPct,
            avgMoisturePct,
        },
        pendingQueue: {
            finishGoods: pendingFinishGoods,
            cracklingLots: pendingCracklingLots,
        },
        metricsVsSpecs,
        pendingCoaDeliveries: formattedPendingCoas,
    }
}

/**
 * Aggregates department-specific operational analytics (SPEC §3.2).
 */
export async function getDepartmentDashboardData(
    prisma: PrismaClient,
    dept: DepartmentSlug,
    options?: { now?: Date },
): Promise<DepartmentDashboardDto> {
    const now = options?.now ?? new Date()

    switch (dept) {
        case 'purchase':
            return getPurchaseDashboard(prisma, now)
        case 'planning':
            return getPlanningDashboard(prisma, now)
        case 'store':
            return getStoreDashboard(prisma)
        case 'production':
            return getProductionDashboard(prisma)
        case 'qa':
            return getQaDashboard(prisma)
    }
}
