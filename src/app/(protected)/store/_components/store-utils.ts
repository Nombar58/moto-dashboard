import { formatColdLocation } from '@/lib/domain/cold-zones'

export type StoreTabKey =
    | 'receiving'
    | 'cold-storage'
    | 'issues-returns'
    | 'tank-put-away'
    | 'packaging'
    | 'deliveries'

export interface ReceivingSupplierRow {
    id: number
    lotNo: string
    supplierCode: string
    billedKg: string | number
    unitPrice: string | number
    supplier?: {
        code: string
        name: string
        province?: string | null
        contactName?: string | null
        phone?: string | null
    } | null
}

export interface ColdPutAwayRow {
    id: number
    at: string
    lotNo: string
    cabinetCode: string
    zoneCode?: string | null
    kg: string | number
    cabinet?: {
        code: string
        name: string
        room: string
    } | null
}

export interface ReceivingRow {
    lotNo: string
    receivingNo: string
    receivedAt: string
    rawMaterialSku: string
    vehicleNo: string | null
    grossKg: string | number
    tareKg: string | number
    netKg: string | number
    remainingKg: string | number
    note: string | null
    rawMaterial?: {
        sku: string
        name: string
        category?: string
    } | null
    suppliers: ReceivingSupplierRow[]
    coldPutAways: ColdPutAwayRow[]
    _count?: {
        requisitionIssues: number
        requisitionReturns: number
    }
}

export interface RcvSupplierSummary {
    supplierCode: string
    supplierName: string
    province: string | null
    contactName: string | null
    phone: string | null
    billedKg: number
    totalValueThb: number
}

export interface RcvGroupRow {
    receivingNo: string
    receivedAt: string
    vehicleNo: string | null
    lots: ReceivingRow[]
    lotCount: number
    totalGrossKg: number
    totalTareKg: number
    totalNetKg: number
    totalRemainingKg: number
    totalUnstoredKg: number
    totalValueThb: number
    rawMaterialSkus: string[]
    suppliersSummary: RcvSupplierSummary[]
    cabinetCodes: string[]
    coldLocations?: string[]
    notes: string[]
}

export interface SelectOption {
    value: string
    label: string
}

export interface TankSummary {
    code: string
    name: string
    capacityKg: number
    active: boolean
    currentKg: number
    availableKg: number
    utilizationPct: number
    activeClCount: number
}

export interface TankPutAwayRow {
    lotNo: string
    at: string
    tankCode: string
    kg: string | number
    tank?: {
        code: string
        name: string
        capacityKg: string | number
        active: boolean
    } | null
    consolidationSource?: {
        id: number
        clLotNo: string
        tankCode: string
        kg: string | number
        consolidation?: {
            clLotNo: string
            consolidatedAt: string
            destTankCode: string
        } | null
    } | null
    finishGood?: {
        batchNo: string
        startedAt: string
        endedAt: string
        oilKg: string | number
        cracklingKg: string | number
    } | null
}

export interface AvailableFinishGood {
    batchNo: string
    lotNo: string
    startedAt: string
    endedAt: string
    oilKg: string | number
    cracklingKg: string | number
    batch?: {
        batchNo: string
        batchDate: string
        batchType: string
        tankCode: string | null
    } | null
}

export interface ConsolidationRow {
    clLotNo: string
    consolidatedAt: string
    destTankCode: string
    outputKg: string | number
    remainingKg: string | number
    isHeadOfFifo?: boolean
    destTank?: {
        code: string
        name: string
        capacityKg: string | number
        active: boolean
    } | null
    packaging?: Array<{
        packageNo: string
        packagingTypeCode: 'DRUM' | 'IBC' | 'TANK_CAR'
        containerNo?: string | null
        tareKg: string | number
        netKg: string | number
    }>
}

export interface PackagingTypeOption {
    code: 'DRUM' | 'IBC' | 'TANK_CAR'
    name: string
    unit: string
    active: boolean
}

export interface PackagingRow {
    packageNo: string
    packagedAt: string
    clLotNo: string
    tankCode: string
    packagingTypeCode: 'DRUM' | 'IBC' | 'TANK_CAR'
    containerNo: string | null
    grossKg: string | number
    tareKg: string | number
    netKg: string | number
    consolidation?: {
        clLotNo: string
        consolidatedAt: string
        destTankCode: string
        outputKg: string | number
        remainingKg: string | number
    } | null
    tank?: {
        code: string
        name: string
    } | null
    packagingType?: {
        code: string
        name: string
        unit: string
    } | null
    deliveryItem?: {
        id: number
        deliveryNo: string
        kg: string | number
        delivery?: {
            deliveryNo: string
            customerCode: string
            deliveryDate: string
            dispatchedAt: string | null
        } | null
    } | null
}

export interface CustomerOption {
    code: string
    name: string
    taxId: string | null
    contactName: string | null
    phone: string | null
    email: string | null
    address: string | null
    status: string
}

export interface SalesOrderOption {
    soNumber: string
    customerCode: string
    orderDate: string
    targetDeliveryDate: string | null
    customerPoRef: string | null
    status: string
    customer?: {
        code: string
        name: string
    } | null
}

export interface CracklingLotOption {
    ckLotNo: string
    collectedAt: string
    productSku: string
    remainingKg: string | number
    product?: {
        sku: string
        name: string
    } | null
}

export interface DeliveryItemRow {
    id: number
    deliveryNo: string
    packageNo: string | null
    ckLotNo: string | null
    kg: string | number
    packaging?: {
        packageNo: string
        packagedAt: string
        clLotNo: string
        tankCode: string
        packagingTypeCode: 'DRUM' | 'IBC' | 'TANK_CAR'
        containerNo: string | null
        grossKg: string | number
        tareKg: string | number
        netKg: string | number
        packagingType?: {
            code: string
            name: string
            unit: string
        } | null
        consolidation?: {
            clLotNo: string
            consolidatedAt: string
            destTankCode: string
        } | null
    } | null
    cracklingLot?: {
        ckLotNo: string
        collectedAt: string
        productSku: string
        remainingKg: string | number
        product?: {
            sku: string
            name: string
        } | null
    } | null
}

export interface DeliveryRow {
    deliveryNo: string
    soNumber: string | null
    customerCode: string
    deliveryDate: string
    dispatchedAt: string | null
    vehicleNo: string | null
    customer?: CustomerOption | null
    salesOrder?: SalesOrderOption | null
    items: DeliveryItemRow[]
    _count?: {
        coaCertificates: number
    }
}

export function round3(n: number): number {
    const rounded = Math.round(n * 1000) / 1000
    return rounded === 0 ? 0 : rounded
}

export function round2(n: number): number {
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100
    return rounded === 0 ? 0 : rounded
}

export function formatThb(value: string | number | null | undefined): string {
    const num = Number(value ?? 0)
    if (!Number.isFinite(num)) {
        return '0.00'
    }
    return num.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })
}

/**
 * Groups individual `ReceivingRow` lots (`RM-*`) by their parent `receivingNo` (`RCV-*`),
 * sorting child lots by `lotNo ASC` and parent groups newest-first by `receivedAt DESC, receivingNo DESC`.
 */
export function groupReceivingsByRcv(receivings: ReceivingRow[]): RcvGroupRow[] {
    const map = new Map<string, ReceivingRow[]>()
    for (const row of receivings) {
        const list = map.get(row.receivingNo) ?? []
        list.push(row)
        map.set(row.receivingNo, list)
    }

    const groups: RcvGroupRow[] = []
    for (const [receivingNo, rawLots] of map.entries()) {
        const lots = [...rawLots].sort((a, b) => a.lotNo.localeCompare(b.lotNo))

        let totalGrossKg = 0
        let totalTareKg = 0
        let totalNetKg = 0
        let totalRemainingKg = 0
        let totalUnstoredKg = 0
        let totalValueThb = 0
        let earliestReceivedAt = lots[0]?.receivedAt ?? ''
        let vehicleNo: string | null = null

        const skuSet = new Set<string>()
        const cabinetSet = new Set<string>()
        const locationSet = new Set<string>()
        const noteSet = new Set<string>()
        const supplierMap = new Map<string, RcvSupplierSummary>()

        for (const lot of lots) {
            if (
                lot.receivedAt &&
                (!earliestReceivedAt ||
                    new Date(lot.receivedAt).getTime() <
                        new Date(earliestReceivedAt).getTime())
            ) {
                earliestReceivedAt = lot.receivedAt
            }
            if (!vehicleNo && lot.vehicleNo) {
                vehicleNo = lot.vehicleNo
            }

            const gross = Number(lot.grossKg ?? 0)
            const tare = Number(lot.tareKg ?? 0)
            const net = Number(lot.netKg ?? 0)
            const rem = Number(lot.remainingKg ?? 0)
            const putAwayKg = round3(
                lot.coldPutAways.reduce((s, pa) => s + Number(pa.kg ?? 0), 0),
            )
            const unstored = Math.max(0, round3(net - putAwayKg))

            totalGrossKg = round3(totalGrossKg + gross)
            totalTareKg = round3(totalTareKg + tare)
            totalNetKg = round3(totalNetKg + net)
            totalRemainingKg = round3(totalRemainingKg + rem)
            totalUnstoredKg = round3(totalUnstoredKg + unstored)

            if (lot.rawMaterialSku) skuSet.add(lot.rawMaterialSku)
            for (const pa of lot.coldPutAways) {
                if (pa.cabinetCode) {
                    cabinetSet.add(pa.cabinetCode)
                    locationSet.add(
                        formatColdLocation(pa.cabinetCode, pa.zoneCode),
                    )
                }
            }
            if (lot.note?.trim()) {
                noteSet.add(lot.note.trim())
            }

            for (const sup of lot.suppliers) {
                const billed = Number(sup.billedKg ?? 0)
                const price = Number(sup.unitPrice ?? 0)
                const value = round2(billed * price)
                totalValueThb = round2(totalValueThb + value)

                const existing = supplierMap.get(sup.supplierCode)
                if (existing) {
                    existing.billedKg = round3(existing.billedKg + billed)
                    existing.totalValueThb = round2(
                        existing.totalValueThb + value,
                    )
                } else {
                    supplierMap.set(sup.supplierCode, {
                        supplierCode: sup.supplierCode,
                        supplierName:
                            sup.supplier?.name ?? sup.supplierCode,
                        province: sup.supplier?.province ?? null,
                        contactName: sup.supplier?.contactName ?? null,
                        phone: sup.supplier?.phone ?? null,
                        billedKg: round3(billed),
                        totalValueThb: value,
                    })
                }
            }
        }

        groups.push({
            receivingNo,
            receivedAt: earliestReceivedAt,
            vehicleNo,
            lots,
            lotCount: lots.length,
            totalGrossKg,
            totalTareKg,
            totalNetKg,
            totalRemainingKg,
            totalUnstoredKg,
            totalValueThb,
            rawMaterialSkus: Array.from(skuSet),
            suppliersSummary: Array.from(supplierMap.values()),
            cabinetCodes: Array.from(cabinetSet),
            coldLocations: Array.from(locationSet),
            notes: Array.from(noteSet),
        })
    }

    return groups.sort(
        (a, b) =>
            new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime() ||
            b.receivingNo.localeCompare(a.receivingNo),
    )
}

export function extractApiErrorMessage(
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
        const firstMsg =
            details[0] &&
            typeof details[0] === 'object' &&
            'message' in details[0]
                ? String((details[0] as { message?: unknown }).message ?? '').trim()
                : ''
        if (firstMsg) {
            return firstMsg
        }
    }
    return payload?.error?.message?.trim() || fallback
}

export function formatKg(value: string | number | null | undefined): string {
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

export function formatDateTimeDisplay(
    value: string | null | undefined,
): string {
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

export function formatDateIsoDisplay(value: string | null | undefined): string {
    if (!value) {
        return '—'
    }
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) {
        return '—'
    }
    const { year, month, day } = extractBangkokParts(d)
    return `${year}-${month}-${day}`
}

export function formatDateSlashDisplay(value: string | null | undefined): string {
    if (!value) {
        return '—'
    }
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) {
        return '—'
    }
    const { year, month, day } = extractBangkokParts(d)
    return `${day}/${month}/${year}`
}

export function toDateInputBangkok(value?: string | Date | null): string {
    const d = value ? new Date(value) : new Date()
    const valid = Number.isNaN(d.getTime()) ? new Date() : d
    const { year, month, day } = extractBangkokParts(valid)
    return `${year}-${month}-${day}`
}

export function toIsoDateStartBangkok(value: string): string {
    const trimmed = value.trim()
    if (!trimmed) {
        return new Date().toISOString()
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const d = new Date(`${trimmed}T00:00:00+07:00`)
        if (!Number.isNaN(d.getTime())) {
            return d.toISOString()
        }
    }
    return toIsoStringFromLocal(trimmed)
}

export function toDateTimeLocalValue(value?: string | Date | null): string {
    const d = value ? new Date(value) : new Date()
    const valid = Number.isNaN(d.getTime()) ? new Date() : d
    const { year, month, day, hour, minute } = extractBangkokParts(valid)
    return `${year}-${month}-${day}T${hour}:${minute}`
}

export function toIsoStringFromLocal(value: string): string {
    if (!value) {
        return new Date().toISOString()
    }
    const trimmed = value.trim()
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
