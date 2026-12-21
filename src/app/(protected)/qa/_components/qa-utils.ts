export type QaTabKey = 'inspections' | 'analytics' | 'coa'
export type QaStageValue = 'POST_PRODUCTION' | 'POST_CONSOLIDATION' | 'CRACKLING'
export type QaResultValue = 'PASS' | 'FAIL'
export type CoaStatusValue = 'ISSUED' | 'DRAFT' | 'VOID'

export interface QaSpecRow {
    id: number
    specCode: string
    specVersion: number
    stage: QaStageValue
    maxFfaPct: string | number | null
    maxMcPct: string | number | null
    maxMoisturePct: string | number | null
    active: boolean
}

export interface QaInspectionRow {
    id: number
    lotNo: string
    stage: QaStageValue
    inspectedAt: string
    specCode: string
    specVersion: number
    ffaPct: string | number | null
    mcPct: string | number | null
    moisturePct: string | number | null
    result: QaResultValue
    retestOfId: number | null
    inspectorId: number | null
    spec?: QaSpecRow | null
    inspector?: {
        id: number
        fullName: string
        email: string
    } | null
    retestOf?: {
        id: number
        lotNo: string
        stage: QaStageValue
        inspectedAt: string
        result: QaResultValue
    } | null
    retests?: Array<{
        id: number
        inspectedAt: string
        result: QaResultValue
    }>
}

export interface PendingFinishGoodItem {
    batchNo: string
    fgLotNo: string
    startedAt: string
    endedAt: string
    oilKg: number
    cracklingKg: number
}

export interface PendingConsolidationItem {
    clLotNo: string
    consolidatedAt: string
    destTankCode: string
    outputKg: number
    remainingKg: number
}

export interface ConsolidationAverageItem {
    clLotNo: string
    consolidatedAt: string
    destTankCode: string
    outputKg: number
    remainingKg: number
    ffaPct: number | null
    mcPct: number | null
    specCode: string
    specVersion: number
    result: QaResultValue
    sourceCount: number
    sourceMethod?: 'LAB_TEST' | 'WEIGHTED_AVG'
    inspectionId?: number
}

export interface PendingCracklingItem {
    ckLotNo: string
    collectedAt: string
    productSku: string
    productName: string
    remainingKg: number
}

export interface PendingCoaDeliveryItem {
    deliveryNo: string
    soNumber: string | null
    customerCode: string
    deliveryDate: string
    dispatchedAt: string | null
    vehicleNo: string | null
    customer?: { code: string; name: string } | null
    salesOrder?: {
        soNumber: string
        customerPoRef: string | null
        lines?: Array<{
            productSku: string
        }>
    } | null
    items: Array<{
        id: number
        packageNo: string | null
        ckLotNo: string | null
        kg: string | number
        packaging?: {
            packageNo: string
            clLotNo: string
            netKg: string | number
        } | null
        cracklingLot?: {
            ckLotNo: string
            productSku: string
        } | null
    }>
}

export interface WeeklyTrendPoint {
    week: string
    avgFfaPct: number | null
    avgMcPct: number | null
    avgMoisturePct: number | null
    inspectionCount: number
    passCount: number
    failCount: number
}

export interface QaSummaryData {
    kpis: {
        totalInspections: number
        passCount: number
        failCount: number
        passRatePct: number | null
        retestCount: number
        pendingQueueCount: number
        pendingPostConsolidationCount: number
        pendingCoaCount: number
        totalCoaCount: number
        avgFfaPct: number | null
        avgMcPct: number | null
        avgMoisturePct: number | null
    }
    pendingQueue: {
        finishGoods: PendingFinishGoodItem[]
        consolidations: PendingConsolidationItem[]
        cracklingLots: PendingCracklingItem[]
    }
    consolidationAverages?: ConsolidationAverageItem[]
    pendingCoaDeliveries: PendingCoaDeliveryItem[]
    activeSpecs: QaSpecRow[]
    weeklyTrends: WeeklyTrendPoint[]
}

export interface CoaCertificateRow {
    coaNo: string
    issuedAt: string
    deliveryNo: string | null
    clLotNo: string | null
    ckLotNo: string | null
    customerCode: string
    productSku: string
    ffaPct: string | number | null
    mcPct: string | number | null
    moisturePct: string | number | null
    specCode: string
    specVersion: number
    status: string
    issuedBy: number | null
    customer?: {
        code: string
        name: string
        taxId?: string | null
        contactName?: string | null
        phone?: string | null
        email?: string | null
        address?: string | null
    } | null
    product?: {
        sku: string
        name: string
        description?: string | null
    } | null
    spec?: QaSpecRow | null
    issuer?: {
        id: number
        fullName: string
        email: string
    } | null
    delivery?: PendingCoaDeliveryItem | null
}

export interface PrintableCoaData {
    coaNo: string
    issuedAt: string
    status: string
    company: {
        name: string
        subtitle: string
        address: string
        email?: string
    }
    customer: {
        code: string
        name: string
        taxId: string | null
        contactName: string | null
        phone: string | null
        email: string | null
        address: string | null
    }
    product: {
        sku: string
        name: string
        description: string | null
    }
    references: {
        deliveryNo: string | null
        soNumber: string | null
        customerPoRef: string | null
        deliveryDate: string | null
        dispatchedAt: string | null
        vehicleNo: string | null
        clLotNo: string | null
        ckLotNo: string | null
        clLotNos?: string[]
        ckLotNos?: string[]
        batchNos?: string[]
        packageNos: string[]
        totalNetKg: number | null
        mfgDate?: string | null
        bbfDate?: string | null
        testDate?: string | null
    }
    spec: {
        specCode: string
        specVersion: number
        stage: QaStageValue
        maxFfaPct: number | null
        maxMcPct: number | null
        maxMoisturePct: number | null
    }
    testRows: Array<{
        parameter: string
        method: string
        specLimit: string
        result: string
        unit: string
        status: 'PASS' | 'FAIL'
    }>
    overallResult: 'PASS' | 'FAIL'
    signOff: {
        issuedByName: string
        issuedByEmail: string | null
        inspectorTitle: string
        approvedByName?: string
        qaManagerTitle: string
        signatureUrl?: string
    }
}

export interface QaInspectionOptions {
    finishGoods: Array<{
        batchNo: string
        fgLotNo: string
        endedAt: string
        oilKg: string | number
    }>
    consolidations: Array<{
        clLotNo: string
        consolidatedAt: string
        destTankCode: string
        outputKg: string | number
    }>
    cracklingLots: Array<{
        ckLotNo: string
        collectedAt: string
        productSku: string
        remainingKg: string | number
    }>
    specs: QaSpecRow[]
}

export interface CoaFormOptions {
    deliveries: PendingCoaDeliveryItem[]
    consolidations: Array<{
        clLotNo: string
        consolidatedAt: string
        destTankCode: string
        outputKg: string | number
    }>
    packages: Array<{
        packageNo: string
        clLotNo: string
        netKg: string | number
        packagingTypeCode: string
        deliveryItem?: { deliveryNo: string } | null
    }>
    cracklingLots: Array<{
        ckLotNo: string
        collectedAt: string
        productSku: string
        remainingKg: string | number
        product?: { sku: string; name: string } | null
    }>
    customers: Array<{ code: string; name: string }>
    products: Array<{ sku: string; name: string }>
    specs: QaSpecRow[]
}

export interface AuditDialogRequest {
    title: string
    confirmLabel: string
    onConfirm: (reason: string) => Promise<void>
}

export interface SelectOption {
    value: string
    label: string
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

export function formatPct(value: string | number | null | undefined): string {
    if (value === null || value === undefined || value === '') {
        return '—'
    }
    const num = Number(value)
    if (!Number.isFinite(num)) {
        return '—'
    }
    return `${num.toFixed(2)}%`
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
    if (!value) return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return '—'
    const { year, month, day, hour, minute } = extractBangkokParts(d)
    return `${year}-${month}-${day} ${hour}:${minute}`
}

export function formatDateIsoDisplay(
    value: string | null | undefined,
): string {
    if (!value) return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return '—'
    const { year, month, day } = extractBangkokParts(d)
    return `${year}-${month}-${day}`
}

export function formatDateSlashDisplay(
    value: string | null | undefined,
): string {
    if (!value) return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return '—'
    const { year, month, day } = extractBangkokParts(d)
    return `${day}/${month}/${year}`
}

export function toDateTimeLocalValue(value?: string | Date | null): string {
    const d = value ? new Date(value) : new Date()
    const valid = Number.isNaN(d.getTime()) ? new Date() : d
    const { year, month, day, hour, minute } = extractBangkokParts(valid)
    return `${year}-${month}-${day}T${hour}:${minute}`
}

export function toIsoStringFromLocal(value: string): string {
    if (!value) return new Date().toISOString()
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

export function stageLabel(stage: QaStageValue): string {
    switch (stage) {
        case 'POST_PRODUCTION':
            return 'Post-Prod (FG)'
        case 'POST_CONSOLIDATION':
            return 'Post-CL'
        case 'CRACKLING':
            return 'Crackling (CK)'
        default:
            return stage
    }
}
