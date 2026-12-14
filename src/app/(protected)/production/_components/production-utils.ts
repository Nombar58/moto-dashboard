export type ProductionTabKey =
    | 'batches'
    | 'backdated'
    | 'finish-goods-crackling'
    | 'consolidations'

export type BatchTypeValue = 'NORMAL' | 'BOMB'
export type BatchOilSourceValue =
    | 'HISTORICAL'
    | 'UNFILTERED_BATCH'
    | 'LOT'
    | 'PURCHASED_OIL'
    | 'UNKNOWN'

export interface SelectOption {
    value: string
    label: string
}

export interface RawMaterialOption {
    sku: string
    name: string
    category: string
}

export interface TankOption {
    code: string
    name: string
    capacityKg: string | number
    active: boolean
}

export interface ProductOption {
    sku: string
    name: string
}

export interface AvailableRequisitionOption {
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
}

export interface BatchRequisitionIssueRow {
    id: number
    round: number
    issuedAt: string
    lotNo: string
    cabinetCode: string
    kg: string | number
}

export interface BatchRequisitionReturnRow {
    id: number
    at: string
    lotNo: string
    cabinetCode: string
    kg: string | number
}

export interface BatchRow {
    batchNo: string
    batchDate: string
    batchType: BatchTypeValue
    requisitionNo: string
    hotOilTempC: string | number | null
    renderingTempC: string | number | null
    source: BatchOilSourceValue
    ref: string | null
    tankCode: string | null
    initialOilKg: string | number
    startedAt: string | null
    endedAt: string | null
    isBackdated: boolean
    recordedAt: string
    note: string | null
    issuedKg: number
    returnedKg: number
    netRmKg: number
    yieldPct: number | null
    yieldWarning: boolean
    requisition?: {
        requisitionNo: string
        requestedAt: string
        neededAt: string
        rawMaterialSku: string
        kg: string | number
        rawMaterial?: {
            sku: string
            name: string
            category?: string
        } | null
        issues: BatchRequisitionIssueRow[]
        returns: BatchRequisitionReturnRow[]
    } | null
    tank?: TankOption | null
    finishGood?: {
        batchNo: string
        startedAt: string
        endedAt: string
        oilKg: string | number
        cracklingKg: string | number
    } | null
    cracklingSources?: Array<{
        id: number
        ckLotNo: string
        batchNo: string
        kg: string | number
        cracklingLot?: {
            ckLotNo: string
            collectedAt: string
            productSku: string
            remainingKg: string | number
        } | null
    }>
    planItems?: Array<{
        id: number
        planNo: string
        soNumber: string
        status: string
    }>
}

export interface FinishGoodRow {
    batchNo: string
    lotNo: string
    startedAt: string
    endedAt: string
    oilKg: string | number
    cracklingKg: string | number
    issuedKg: number
    returnedKg: number
    netRmKg: number
    yieldPct: number | null
    yieldWarning: boolean
    batch?: BatchRow | null
}

export interface CracklingLotRow {
    ckLotNo: string
    collectedAt: string
    productSku: string
    remainingKg: string | number
    product?: {
        sku: string
        name: string
        status?: string
    } | null
    sources: Array<{
        id: number
        ckLotNo: string
        batchNo: string
        kg: string | number
        batch?: {
            batchNo: string
            batchDate: string
            batchType: BatchTypeValue
            startedAt: string | null
            endedAt: string | null
            isBackdated: boolean
        } | null
    }>
    _count?: {
        deliveryItems: number
        coaCertificates: number
    }
}

export interface AvailablePutAwayOption {
    lotNo: string
    at: string
    tankCode: string
    kg: string | number
    tank?: {
        code: string
        name: string
    } | null
}

export interface ConsolidationRow {
    clLotNo: string
    consolidatedAt: string
    destTankCode: string
    outputKg: string | number
    remainingKg: string | number
    destTank?: TankOption | null
    sources: Array<{
        id: number
        clLotNo: string
        lotNo: string
        tankCode: string
        kg: string | number
        tank?: {
            code: string
            name: string
        } | null
        tankPutAway?: {
            lotNo: string
            at: string
            tankCode: string
            kg: string | number
        } | null
    }>
    packaging?: Array<{
        packageNo: string
        packagedAt: string
        netKg: string | number
        tareKg?: string | number
        containerNo?: string | null
        packagingTypeCode: string
    }>
    _count?: {
        packaging: number
        coaCertificates: number
    }
}

export interface AuditDialogRequest {
    title: string
    confirmLabel: string
    onConfirm: (reason: string) => Promise<void>
}

export const YIELD_MIN_NORMAL = 55
export const YIELD_MAX_NORMAL = 85

export function round2(n: number): number {
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100
    return rounded === 0 ? 0 : rounded
}

export function round3(n: number): number {
    const rounded = Math.round(n * 1000) / 1000
    return rounded === 0 ? 0 : rounded
}

export function computeYieldPct(
    oilKg: number,
    netRmKg: number,
): number | null {
    if (!Number.isFinite(oilKg) || !Number.isFinite(netRmKg) || netRmKg <= 0) {
        return null
    }
    if (oilKg < 0) return null
    return round2((oilKg / netRmKg) * 100)
}

export function isAbnormalYield(yieldPct: number | null): boolean {
    if (yieldPct === null) return false
    return yieldPct < YIELD_MIN_NORMAL || yieldPct > YIELD_MAX_NORMAL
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

export function formatDateIsoDisplay(
    value: string | null | undefined,
): string {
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
