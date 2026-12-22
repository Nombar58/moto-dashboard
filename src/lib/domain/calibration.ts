export const CALIBRATION_DUE_SOON_DAYS = 30

export const FREQUENCY_PRESETS = [
    { label: '1 ปี', months: 12 },
    { label: '6 เดือน', months: 6 },
    { label: '3 เดือน', months: 3 },
    { label: 'ทุกเดือน', months: 1 },
] as const

export type CalibrationScheduleKind = 'DATE' | 'TEXT'

export type CalibrationStatusKind =
    | 'INACTIVE'
    | 'SCHEDULE'
    | 'OVERDUE'
    | 'DUE_SOON'
    | 'OK'

export interface CalibrationStatusResult {
    status: CalibrationStatusKind
    daysRemaining: number | null
}

const SHORT_MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
] as const

const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * Extracts a calibration interval in months from Thai or English frequency labels.
 * Examples: "1 ปี" -> 12, "2 years" -> 24, "6 เดือน" -> 6, "ทุกเดือน" -> 1.
 */
export function inferFrequencyMonths(label: string): number | null {
    const trimmed = label.trim().toLowerCase()
    if (!trimmed) {
        return null
    }

    if (trimmed === 'ทุกเดือน' || trimmed === 'monthly' || trimmed === 'ทุก 1 เดือน') {
        return 1
    }
    if (trimmed === 'ทุกปี' || trimmed === 'yearly' || trimmed === 'annual') {
        return 12
    }
    if (trimmed === 'quarterly' || trimmed === 'ทุกไตรมาส') {
        return 3
    }

    const yearMatch = trimmed.match(/(\d+)\s*(?:ปี|years?|yrs?)/)
    if (yearMatch) {
        const years = Number(yearMatch[1])
        return years > 0 ? years * 12 : null
    }

    const monthMatch = trimmed.match(/(\d+)\s*(?:เดือน|months?|mos?)/)
    if (monthMatch) {
        const months = Number(monthMatch[1])
        return months > 0 ? months : null
    }

    return null
}

/**
 * Parses a YYYY-MM-DD or ISO date string into UTC midnight.
 */
export function parseDateOnlyUtc(value: string | Date): Date {
    if (value instanceof Date) {
        return new Date(
            Date.UTC(
                value.getUTCFullYear(),
                value.getUTCMonth(),
                value.getUTCDate(),
            ),
        )
    }

    const trimmed = value.trim()
    const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (dateOnlyMatch) {
        const year = Number(dateOnlyMatch[1])
        const month = Number(dateOnlyMatch[2]) - 1
        const day = Number(dateOnlyMatch[3])
        const parsed = new Date(Date.UTC(year, month, day))
        if (
            !Number.isNaN(parsed.getTime()) &&
            parsed.getUTCFullYear() === year &&
            parsed.getUTCMonth() === month &&
            parsed.getUTCDate() === day
        ) {
            return parsed
        }
    }

    const fallback = new Date(trimmed)
    if (Number.isNaN(fallback.getTime())) {
        throw new Error(`Invalid calibration date: ${value}`)
    }
    return new Date(
        Date.UTC(
            fallback.getUTCFullYear(),
            fallback.getUTCMonth(),
            fallback.getUTCDate(),
        ),
    )
}

/**
 * Adds calendar months in UTC, clamping end-of-month overflow cleanly
 * (e.g., 2024-01-31 + 1 month -> 2024-02-29, 2026-01-31 + 1 month -> 2026-02-28).
 */
export function addMonthsUtc(date: Date, months: number): Date {
    const startYear = date.getUTCFullYear()
    const startMonth = date.getUTCMonth()
    const startDay = date.getUTCDate()

    const totalMonths = startYear * 12 + startMonth + months
    const targetYear = Math.floor(totalMonths / 12)
    const targetMonth = ((totalMonths % 12) + 12) % 12

    const daysInTargetMonth = new Date(
        Date.UTC(targetYear, targetMonth + 1, 0),
    ).getUTCDate()
    const clampedDay = Math.min(startDay, daysInTargetMonth)

    return new Date(Date.UTC(targetYear, targetMonth, clampedDay))
}

/**
 * Formats a date in FM-MNT-004 style: D-Mon-YYYY (e.g., 1-Apr-2026, 30-Jun-2027).
 */
export function formatCalibrationDateShort(
    value: Date | string | null | undefined,
): string {
    if (!value) {
        return '—'
    }
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) {
        return '—'
    }
    const day = date.getUTCDate()
    const month = SHORT_MONTHS[date.getUTCMonth()]
    const year = date.getUTCFullYear()
    return `${day}-${month}-${year}`
}

/**
 * Formats a date as YYYY-MM-DD (UTC) for HTML <input type="date">.
 */
export function formatDateInputValue(
    value: Date | string | null | undefined,
): string {
    if (!value) {
        return ''
    }
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) {
        return ''
    }
    const year = String(date.getUTCFullYear())
    const month = String(date.getUTCMonth() + 1).padStart(2, '0')
    const day = String(date.getUTCDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

/**
 * Computes calibration status and UTC days remaining relative to `now`.
 */
export function computeCalibrationStatus(
    instrument: {
        scheduleType: CalibrationScheduleKind
        nextDueAt: Date | string | null | undefined
        active?: boolean
    },
    now: Date = new Date(),
): CalibrationStatusResult {
    if (instrument.active === false) {
        return { status: 'INACTIVE', daysRemaining: null }
    }

    if (instrument.scheduleType === 'TEXT' || !instrument.nextDueAt) {
        return { status: 'SCHEDULE', daysRemaining: null }
    }

    const dueUtc = parseDateOnlyUtc(instrument.nextDueAt)
    const todayUtc = parseDateOnlyUtc(now)
    const daysRemaining = Math.round(
        (dueUtc.getTime() - todayUtc.getTime()) / MS_PER_DAY,
    )

    if (daysRemaining < 0) {
        return { status: 'OVERDUE', daysRemaining }
    }
    if (daysRemaining <= CALIBRATION_DUE_SOON_DAYS) {
        return { status: 'DUE_SOON', daysRemaining }
    }
    return { status: 'OK', daysRemaining }
}
