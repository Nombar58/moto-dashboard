export type StoreTabKey =
    | 'receiving'
    | 'cold-storage'
    | 'issues-returns'
    | 'tank-put-away'
    | 'packaging'
    | 'deliveries'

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
