import {
    formatCalibrationDateShort,
    type CalibrationScheduleKind,
    type CalibrationStatusKind,
} from '@/lib/domain/calibration'

export interface CalibrationLogRow {
    id: number
    instrumentId: number
    calibratedAt: string
    nextDueAt: string | null
    result: 'PASS' | 'FAIL'
    certificateNo: string | null
    calibratedBy: string | null
    note: string | null
    recordedByUserId: number | null
    createdAt: string
    recordedBy?: {
        id: number
        fullName: string
        email: string
    } | null
}

export interface CalibrationInstrumentRow {
    id: number
    sortOrder: number
    instrumentName: string
    location: string
    serialNo: string
    frequencyLabel: string
    frequencyMonths: number | null
    scheduleType: CalibrationScheduleKind
    lastCalibratedAt: string | null
    nextDueAt: string | null
    lastCalibratedText: string | null
    nextDueText: string | null
    note: string | null
    active: boolean
    createdAt: string
    updatedAt: string
    calibrationStatus: CalibrationStatusKind
    daysRemaining: number | null
    _count?: {
        logs: number
    }
    logs?: CalibrationLogRow[]
}

export interface CalibrationSummary {
    total: number
    active: number
    ok: number
    dueSoon: number
    overdue: number
    routine: number
    inactive: number
}

export const CALIBRATION_LOCATION_SUGGESTIONS = [
    'จุดรับวัตถุดิบ',
    'ห้องแลป QC',
    'ผลิต',
    'หม้อเจียวสุญญากาศ',
    'Hot Oil Boiler',
    'จุดเจียวสุญญากาศ',
    'จุดกรองไขมัน',
    'ห้องเย็น / Store',
] as const

export const ROUTINE_SCHEDULE_TEXT_PRESETS = [
    'สัปดาห์แรกของเดือน',
    'ทุกต้นเดือน',
    'ทุกสัปดาห์',
    'ทุกวันก่อนเริ่มงาน',
] as const

export function formatLastCalibratedDisplay(
    item: Pick<
        CalibrationInstrumentRow,
        'scheduleType' | 'lastCalibratedAt' | 'lastCalibratedText'
    >,
): string {
    if (item.scheduleType === 'TEXT') {
        return item.lastCalibratedText?.trim() || '—'
    }
    return formatCalibrationDateShort(item.lastCalibratedAt)
}

export function formatNextDueDisplay(
    item: Pick<
        CalibrationInstrumentRow,
        'scheduleType' | 'nextDueAt' | 'nextDueText'
    >,
): string {
    if (item.scheduleType === 'TEXT') {
        return item.nextDueText?.trim() || '—'
    }
    return formatCalibrationDateShort(item.nextDueAt)
}

export function formatDaysRemainingLabel(
    daysRemaining: number | null,
    status: CalibrationStatusKind,
): string | null {
    if (daysRemaining === null || status === 'INACTIVE' || status === 'SCHEDULE') {
        return null
    }
    if (daysRemaining < 0) {
        return `เกินกำหนด ${Math.abs(daysRemaining)} วัน`
    }
    if (daysRemaining === 0) {
        return 'ครบกำหนดวันนี้'
    }
    return `อีก ${daysRemaining} วัน`
}

export function getStatusPillProps(status: CalibrationStatusKind): {
    status: 'PASS' | 'PENDING' | 'OVERDUE' | 'FIFO' | 'INACTIVE'
    code: string
} {
    switch (status) {
        case 'OVERDUE':
            return { status: 'OVERDUE', code: 'OVERDUE' }
        case 'DUE_SOON':
            return { status: 'PENDING', code: 'DUE ≤30D' }
        case 'SCHEDULE':
            return { status: 'FIFO', code: 'ROUTINE' }
        case 'INACTIVE':
            return { status: 'INACTIVE', code: 'INACTIVE' }
        case 'OK':
        default:
            return { status: 'PASS', code: 'OK' }
    }
}

export async function extractApiErrorMessage(
    res: Response,
    fallback = 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์',
): Promise<string> {
    try {
        const json = await res.json()
        if (json?.error?.message) {
            return String(json.error.message)
        }
        if (json?.message) {
            return String(json.message)
        }
    } catch {
        // ignore JSON parse failure
    }
    return fallback
}
