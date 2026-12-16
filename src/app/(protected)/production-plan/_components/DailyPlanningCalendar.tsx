'use client'

import { useMemo, useState } from 'react'
import classNames from 'classnames'
import {
    PiCalculatorDuotone,
    PiCalendarBlankDuotone,
    PiCaretLeftDuotone,
    PiCaretRightDuotone,
    PiFactoryDuotone,
    PiFloppyDiskDuotone,
    PiStarDuotone,
    PiTruckDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import Button from '@/components/ui/Button'
import Card from '@/components/ui/Card'
import Input from '@/components/ui/Input'

export type CalendarPeriodMode = 'week' | 'month'

export interface CalendarPlanItemSummary {
    plannedBatchDate: string
    neededOilKg: string | number
    plannedRmKg: string | number
    status: string
}

export interface CalendarProcurementSummary {
    expectedArrivalDate: string
    plannedKg: string | number
    status: string
}

export interface CalendarSalesOrderSummary {
    soNumber: string
    customerCode: string
    customerName?: string
    targetDeliveryDate: string
    openOilKg: number
}

export interface CalendarDailyTarget {
    dateIso: string
    fgKg: number
    rmKg: number
}

export interface DailyPlanningCalendarProps {
    canWrite: boolean
    yieldPct: number
    onYieldPctChange: (nextYieldPct: number) => void
    initialRmStockKg: number
    initialReadyOilKg: number
    planItems: CalendarPlanItemSummary[]
    procurements: CalendarProcurementSummary[]
    salesOrders: CalendarSalesOrderSummary[]
    onSaveCalendarPlan: (
        targets: CalendarDailyTarget[],
        yieldPct: number,
        periodLabel: string,
    ) => void
}

const THAI_SHORT_MONTHS = [
    'ม.ค.',
    'ก.พ.',
    'มี.ค.',
    'เม.ย.',
    'พ.ค.',
    'มิ.ย.',
    'ก.ค.',
    'ส.ค.',
    'ก.ย.',
    'ต.ค.',
    'พ.ย.',
    'ธ.ค.',
]

const THAI_FULL_MONTHS = [
    'มกราคม',
    'กุมภาพันธ์',
    'มีนาคม',
    'เมษายน',
    'พฤษภาคม',
    'มิถุนายน',
    'กรกฎาคม',
    'สิงหาคม',
    'กันยายน',
    'ตุลาคม',
    'พฤศจิกายน',
    'ธันวาคม',
]

const WEEKDAY_LABELS = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
const YIELD_PRESETS = [70, 73, 75]

const BANGKOK_YMD_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
})

function getBangkokTodayIso(): string {
    return BANGKOK_YMD_FORMATTER.format(new Date())
}

function parseYmdUtc(ymd: string): Date {
    const [y, m, d] = ymd.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d))
}

function toYmdUtc(date: Date): string {
    return date.toISOString().slice(0, 10)
}

function addDaysYmd(ymd: string, deltaDays: number): string {
    const d = parseYmdUtc(ymd)
    d.setUTCDate(d.getUTCDate() + deltaDays)
    return toYmdUtc(d)
}

function addMonthsYmd(ymd: string, deltaMonths: number): string {
    const d = parseYmdUtc(ymd)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + deltaMonths)
    return toYmdUtc(d)
}

function getMondayOfWeekYmd(ymd: string): string {
    const d = parseYmdUtc(ymd)
    const dow = d.getUTCDay()
    const diff = dow === 0 ? -6 : 1 - dow
    d.setUTCDate(d.getUTCDate() + diff)
    return toYmdUtc(d)
}

function formatWholeKg(value: number): string {
    if (!Number.isFinite(value)) return '0'
    return Math.round(value).toLocaleString('en-US')
}

function formatPeriodLabel(
    mode: CalendarPeriodMode,
    anchorYmd: string,
): string {
    if (mode === 'week') {
        const start = parseYmdUtc(getMondayOfWeekYmd(anchorYmd))
        const end = parseYmdUtc(addDaysYmd(toYmdUtc(start), 6))
        const startDay = start.getUTCDate()
        const endDay = end.getUTCDate()
        const startMonth = THAI_SHORT_MONTHS[start.getUTCMonth()]
        const endMonth = THAI_SHORT_MONTHS[end.getUTCMonth()]
        const endYear = end.getUTCFullYear()
        if (start.getUTCMonth() === end.getUTCMonth()) {
            return `${startDay} – ${endDay} ${endMonth} ${endYear}`
        }
        return `${startDay} ${startMonth} – ${endDay} ${endMonth} ${endYear}`
    }

    const d = parseYmdUtc(anchorYmd)
    return `${THAI_FULL_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

interface CalendarCell {
    dateIso: string
    dayNum: number
    monthLabel: string
    isCurrentMonth: boolean
    isToday: boolean
    fgKg: number
    rmNeededKg: number
    incomingKg: number
    pendingIncomingKg: number
    rmBeforeKg: number
    rmAfterKg: number
    soDueKg: number
    soList: CalendarSalesOrderSummary[]
    fgRemainingKg: number
}

export function DailyPlanningCalendar({
    canWrite,
    yieldPct,
    onYieldPctChange,
    initialRmStockKg,
    initialReadyOilKg,
    planItems,
    procurements,
    salesOrders,
    onSaveCalendarPlan,
}: DailyPlanningCalendarProps) {
    const todayIso = useMemo(() => getBangkokTodayIso(), [])
    const [periodMode, setPeriodMode] = useState<CalendarPeriodMode>('week')
    const [anchorYmd, setAnchorYmd] = useState<string>(todayIso)
    const [dailyFgOverrides, setDailyFgOverrides] = useState<
        Record<string, string>
    >({})

    const safeYieldPct =
        Number.isFinite(yieldPct) && yieldPct > 0 ? yieldPct : 73

    const periodDays = useMemo(() => {
        if (periodMode === 'week') {
            const monday = getMondayOfWeekYmd(anchorYmd)
            return Array.from({ length: 7 }, (_, i) => {
                const iso = addDaysYmd(monday, i)
                const d = parseYmdUtc(iso)
                return {
                    dateIso: iso,
                    dayNum: d.getUTCDate(),
                    monthLabel: THAI_SHORT_MONTHS[d.getUTCMonth()],
                    isCurrentMonth: true,
                }
            })
        }

        const anchorDate = parseYmdUtc(anchorYmd)
        const targetYear = anchorDate.getUTCFullYear()
        const targetMonth = anchorDate.getUTCMonth()
        const firstOfMonth = new Date(Date.UTC(targetYear, targetMonth, 1))
        const lastOfMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0))

        const gridStartIso = getMondayOfWeekYmd(toYmdUtc(firstOfMonth))
        const lastDow = lastOfMonth.getUTCDay()
        const padAfter = lastDow === 0 ? 0 : 7 - lastDow
        const gridEndIso = addDaysYmd(toYmdUtc(lastOfMonth), padAfter)

        const days: Array<{
            dateIso: string
            dayNum: number
            monthLabel: string
            isCurrentMonth: boolean
        }> = []

        let cursor = gridStartIso
        while (cursor <= gridEndIso && days.length < 42) {
            const d = parseYmdUtc(cursor)
            days.push({
                dateIso: cursor,
                dayNum: d.getUTCDate(),
                monthLabel: THAI_SHORT_MONTHS[d.getUTCMonth()],
                isCurrentMonth:
                    d.getUTCFullYear() === targetYear &&
                    d.getUTCMonth() === targetMonth,
            })
            cursor = addDaysYmd(cursor, 1)
        }
        return days
    }, [anchorYmd, periodMode])

    const savedFgByDay = useMemo(() => {
        const map = new Map<string, number>()
        for (const item of planItems) {
            if (item.status === 'CANCELLED') continue
            const dayIso = item.plannedBatchDate.slice(0, 10)
            map.set(dayIso, (map.get(dayIso) ?? 0) + Number(item.neededOilKg))
        }
        return map
    }, [planItems])

    const incomingByDay = useMemo(() => {
        const map = new Map<string, { totalKg: number; pendingKg: number }>()
        for (const proc of procurements) {
            if (proc.status === 'CANCELLED') continue
            const dayIso = proc.expectedArrivalDate.slice(0, 10)
            const kg = Number(proc.plannedKg)
            const prev = map.get(dayIso) ?? { totalKg: 0, pendingKg: 0 }
            prev.totalKg += kg
            if (proc.status === 'PLANNED') {
                prev.pendingKg += kg
            }
            map.set(dayIso, prev)
        }
        return map
    }, [procurements])

    const soDueByDay = useMemo(() => {
        const map = new Map<
            string,
            { totalKg: number; orders: CalendarSalesOrderSummary[] }
        >()
        for (const so of salesOrders) {
            if (so.openOilKg <= 0) continue
            const dayIso = so.targetDeliveryDate.slice(0, 10)
            const prev = map.get(dayIso) ?? { totalKg: 0, orders: [] }
            prev.totalKg += so.openOilKg
            prev.orders.push(so)
            map.set(dayIso, prev)
        }
        return map
    }, [salesOrders])

    const { cells, totals } = useMemo(() => {
        let runningRmKg = initialRmStockKg
        let runningFgKg = initialReadyOilKg
        let totalFgKg = 0
        let totalRmNeededKg = 0
        let totalIncomingKg = 0
        let maxShortageKg = 0

        const computedCells: CalendarCell[] = []

        for (const day of periodDays) {
            const overrideStr = dailyFgOverrides[day.dateIso]
            const baseSavedFg = savedFgByDay.get(day.dateIso) ?? 0
            const rawFg =
                overrideStr !== undefined ? Number(overrideStr) : baseSavedFg
            const fgKg =
                day.isCurrentMonth && Number.isFinite(rawFg) && rawFg > 0
                    ? rawFg
                    : 0

            const rmNeededKg =
                fgKg > 0 ? Math.round(fgKg / (safeYieldPct / 100)) : 0
            const incomingInfo = incomingByDay.get(day.dateIso) ?? {
                totalKg: 0,
                pendingKg: 0,
            }
            const soInfo = soDueByDay.get(day.dateIso) ?? {
                totalKg: 0,
                orders: [],
            }

            const rmBeforeKg = day.isCurrentMonth
                ? runningRmKg + incomingInfo.totalKg
                : runningRmKg
            const rmAfterKg = day.isCurrentMonth
                ? rmBeforeKg - rmNeededKg
                : runningRmKg

            if (day.isCurrentMonth) {
                runningRmKg = rmAfterKg
                runningFgKg = runningFgKg + fgKg - soInfo.totalKg
                totalFgKg += fgKg
                totalRmNeededKg += rmNeededKg
                totalIncomingKg += incomingInfo.totalKg
                if (rmAfterKg < 0 && Math.abs(rmAfterKg) > maxShortageKg) {
                    maxShortageKg = Math.abs(rmAfterKg)
                }
            }

            computedCells.push({
                dateIso: day.dateIso,
                dayNum: day.dayNum,
                monthLabel: day.monthLabel,
                isCurrentMonth: day.isCurrentMonth,
                isToday: day.dateIso === todayIso,
                fgKg,
                rmNeededKg,
                incomingKg: incomingInfo.totalKg,
                pendingIncomingKg: incomingInfo.pendingKg,
                rmBeforeKg,
                rmAfterKg,
                soDueKg: soInfo.totalKg,
                soList: soInfo.orders,
                fgRemainingKg: runningFgKg,
            })
        }

        return {
            cells: computedCells,
            totals: {
                totalFgKg,
                totalRmNeededKg,
                totalIncomingKg,
                maxShortageKg,
            },
        }
    }, [
        dailyFgOverrides,
        incomingByDay,
        initialReadyOilKg,
        initialRmStockKg,
        periodDays,
        safeYieldPct,
        savedFgByDay,
        soDueByDay,
        todayIso,
    ])

    const periodLabel = useMemo(
        () => formatPeriodLabel(periodMode, anchorYmd),
        [periodMode, anchorYmd],
    )

    const nonZeroTargets = useMemo<CalendarDailyTarget[]>(
        () =>
            cells
                .filter((c) => c.isCurrentMonth && c.fgKg > 0)
                .map((c) => ({
                    dateIso: c.dateIso,
                    fgKg: c.fgKg,
                    rmKg: c.rmNeededKg,
                })),
        [cells],
    )

    const stepPeriod = (dir: -1 | 1) => {
        if (periodMode === 'week') {
            setAnchorYmd((prev) => addDaysYmd(prev, dir * 7))
        } else {
            setAnchorYmd((prev) => addMonthsYmd(prev, dir))
        }
    }

    return (
        <div
            className="w-full min-w-0 space-y-4"
            data-testid="daily-planning-calendar"
        >
            {/* Yield Configuration & Period Filter Toolbar */}
            <Card className="border border-gray-200 dark:border-gray-700">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <label
                            htmlFor="calendar-yield-input"
                            className="flex items-center gap-2"
                        >
                            <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                                ตั้งค่า Yield (%) :
                            </span>
                            <div className="relative w-24">
                                <Input
                                    id="calendar-yield-input"
                                    size="sm"
                                    type="number"
                                    step="0.1"
                                    min="1"
                                    max="100"
                                    className="pr-6 font-mono font-semibold tabular-nums text-primary"
                                    value={String(yieldPct)}
                                    onChange={(e) => {
                                        const val = Number(e.target.value)
                                        if (Number.isFinite(val)) {
                                            onYieldPctChange(val)
                                        }
                                    }}
                                />
                                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-gray-500">
                                    %
                                </span>
                            </div>
                        </label>

                        <div
                            className="flex flex-wrap items-center gap-1.5"
                            role="group"
                            aria-label="Quick Yield Presets"
                        >
                            {YIELD_PRESETS.map((preset) => {
                                const active =
                                    Math.abs(safeYieldPct - preset) < 0.05
                                return (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => onYieldPctChange(preset)}
                                        className={classNames(
                                            'min-h-9 cursor-pointer touch-manipulation rounded border px-2.5 py-1 font-mono text-xs font-semibold transition-colors',
                                            active
                                                ? 'border-primary bg-primary-subtle text-primary'
                                                : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300',
                                        )}
                                    >
                                        {preset}%
                                    </button>
                                )
                            })}
                        </div>

                        <span className="text-xs text-gray-500">
                            สูตรคำนวณ: วัตถุดิบที่ต้องใช้ = FG ÷ (Yield ÷ 100)
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* Period Mode Filter: สัปดาห์นี้ / เดือนนี้ */}
                        <div
                            role="group"
                            aria-label="ตัวกรองช่วงเวลาแผนผลิต"
                            className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-900"
                        >
                            <button
                                type="button"
                                aria-pressed={periodMode === 'week'}
                                onClick={() => setPeriodMode('week')}
                                className={classNames(
                                    'min-h-9 cursor-pointer touch-manipulation rounded-md px-3 py-1 text-xs font-semibold transition-colors',
                                    periodMode === 'week'
                                        ? 'bg-primary text-white shadow-xs'
                                        : 'text-gray-600 hover:text-gray-900 dark:text-gray-300',
                                )}
                            >
                                สัปดาห์นี้
                            </button>
                            <button
                                type="button"
                                aria-pressed={periodMode === 'month'}
                                onClick={() => setPeriodMode('month')}
                                className={classNames(
                                    'min-h-9 cursor-pointer touch-manipulation rounded-md px-3 py-1 text-xs font-semibold transition-colors',
                                    periodMode === 'month'
                                        ? 'bg-primary text-white shadow-xs'
                                        : 'text-gray-600 hover:text-gray-900 dark:text-gray-300',
                                )}
                            >
                                เดือนนี้
                            </button>
                        </div>

                        {/* Date Stepper */}
                        <div className="inline-flex max-w-full items-center rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                            <button
                                type="button"
                                aria-label="ช่วงก่อนหน้า"
                                onClick={() => stepPeriod(-1)}
                                className="inline-flex min-h-9 min-w-9 cursor-pointer touch-manipulation items-center justify-center border-r border-gray-200 px-2.5 py-1.5 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-700"
                            >
                                <PiCaretLeftDuotone aria-hidden="true" />
                            </button>
                            <span className="inline-flex max-w-[170px] items-center gap-1.5 truncate px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-gray-800 dark:text-gray-100 sm:max-w-none sm:px-3">
                                <PiCalendarBlankDuotone
                                    aria-hidden="true"
                                    className="shrink-0 text-primary"
                                />
                                <span className="truncate">{periodLabel}</span>
                            </span>
                            <button
                                type="button"
                                aria-label="ช่วงถัดไป"
                                onClick={() => stepPeriod(1)}
                                className="inline-flex min-h-9 min-w-9 cursor-pointer touch-manipulation items-center justify-center border-l border-gray-200 px-2.5 py-1.5 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-700"
                            >
                                <PiCaretRightDuotone aria-hidden="true" />
                            </button>
                        </div>

                        {anchorYmd !== todayIso && (
                            <Button
                                size="xs"
                                variant="default"
                                onClick={() => setAnchorYmd(todayIso)}
                            >
                                วันนี้
                            </Button>
                        )}

                        {canWrite && (
                            <Button
                                size="sm"
                                variant="solid"
                                disabled={nonZeroTargets.length === 0}
                                icon={
                                    <PiFloppyDiskDuotone aria-hidden="true" />
                                }
                                onClick={() =>
                                    onSaveCalendarPlan(
                                        nonZeroTargets,
                                        safeYieldPct,
                                        periodLabel,
                                    )
                                }
                            >
                                บันทึกแผนผลิต
                            </Button>
                        )}
                    </div>
                </div>
            </Card>

            {/* 4-Column Period Summary Cards */}
            <section
                aria-label="สรุปยอดรวมแผนผลิต"
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
            >
                <div className="flex items-start justify-between rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                    <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            รวมเป้าผลิต Beef Tallow FG (
                            {periodMode === 'week' ? 'สัปดาห์' : 'เดือน'})
                        </p>
                        <p
                            data-testid="calendar-summary-fg"
                            className="mt-1 font-mono text-xl font-bold tabular-nums text-gray-900 dark:text-gray-100"
                        >
                            {formatWholeKg(totals.totalFgKg)} kg
                        </p>
                    </div>
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-lg text-primary"
                    >
                        <PiFactoryDuotone />
                    </span>
                </div>

                <div className="flex items-start justify-between rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                    <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            วัตถุดิบรวมที่ต้องใช้ (Raw Material)
                        </p>
                        <p
                            data-testid="calendar-summary-rm"
                            className="mt-1 font-mono text-xl font-bold tabular-nums text-primary"
                        >
                            {formatWholeKg(totals.totalRmNeededKg)} kg
                        </p>
                    </div>
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-lg text-primary"
                    >
                        <PiCalculatorDuotone />
                    </span>
                </div>

                <div className="flex items-start justify-between rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                    <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            รวมแผนรับวัตถุดิบ (Incoming Plan)
                        </p>
                        <p
                            data-testid="calendar-summary-incoming"
                            className="mt-1 font-mono text-xl font-bold tabular-nums text-success"
                        >
                            {formatWholeKg(totals.totalIncomingKg)} kg
                        </p>
                    </div>
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-success-subtle text-lg text-success"
                    >
                        <PiTruckDuotone />
                    </span>
                </div>

                <div
                    className={classNames(
                        'flex items-start justify-between rounded-xl border p-4',
                        totals.maxShortageKg > 0
                            ? 'border-error/40 bg-error-subtle'
                            : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800',
                    )}
                >
                    <div>
                        <p
                            className={classNames(
                                'text-xs font-semibold',
                                totals.maxShortageKg > 0
                                    ? 'text-error'
                                    : 'text-gray-500 dark:text-gray-400',
                            )}
                        >
                            ขาดสะสมสูงสุด (Max Shortage)
                        </p>
                        <p
                            data-testid="calendar-summary-shortage"
                            className={classNames(
                                'mt-1 font-mono text-xl font-bold tabular-nums',
                                totals.maxShortageKg > 0
                                    ? 'text-error'
                                    : 'text-success',
                            )}
                        >
                            {formatWholeKg(totals.maxShortageKg)} kg
                        </p>
                    </div>
                    <span
                        aria-hidden="true"
                        className={classNames(
                            'inline-flex h-9 w-9 items-center justify-center rounded-lg text-lg',
                            totals.maxShortageKg > 0
                                ? 'bg-error/15 text-error'
                                : 'bg-success-subtle text-success',
                        )}
                    >
                        <PiWarningCircleDuotone />
                    </span>
                </div>
            </section>

            {/* Day-of-Week Header + Daily Planning Grid */}
            <div className="space-y-2">
                <div className="hidden grid-cols-7 gap-2 px-1 lg:grid">
                    {WEEKDAY_LABELS.map((dayName) => (
                        <div
                            key={dayName}
                            className="text-center text-xs font-semibold text-gray-500 dark:text-gray-400"
                        >
                            {dayName}
                        </div>
                    ))}
                </div>

                <section
                    aria-label="ตารางวางแผนวัตถุดิบรายวัน"
                    className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-7"
                >
                    {cells.map((cell) => {
                        if (!cell.isCurrentMonth) {
                            return (
                                <article
                                    key={cell.dateIso}
                                    data-testid={`calendar-day-${cell.dateIso}`}
                                    className="hidden min-h-[140px] rounded-xl border border-dashed border-gray-200 bg-gray-50/60 p-2.5 text-gray-400 lg:flex lg:flex-col dark:border-gray-700/60 dark:bg-gray-900/30"
                                >
                                    <span className="font-mono text-sm font-semibold tabular-nums">
                                        {cell.dayNum} {cell.monthLabel}
                                    </span>
                                </article>
                            )
                        }

                        const isShortage = cell.rmAfterKg < 0
                        const hasPendingConfirm =
                            !isShortage && cell.pendingIncomingKg > 0

                        const inputValue =
                            dailyFgOverrides[cell.dateIso] ??
                            (cell.fgKg > 0 ? String(cell.fgKg) : '0')

                        const soTooltip = cell.soList
                            .map(
                                (so) =>
                                    `${so.soNumber} (${so.customerName ?? so.customerCode}): ${formatWholeKg(so.openOilKg)} kg`,
                            )
                            .join(' | ')

                        return (
                            <article
                                key={cell.dateIso}
                                data-testid={`calendar-day-${cell.dateIso}`}
                                className={classNames(
                                    'flex flex-col justify-between gap-2.5 rounded-xl p-3 transition-colors',
                                    isShortage
                                        ? 'border-2 border-error bg-error-subtle/40 dark:bg-error-subtle/20'
                                        : hasPendingConfirm
                                          ? 'border-2 border-warning bg-warning-subtle/40 dark:bg-warning-subtle/20'
                                          : 'border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800',
                                    cell.isToday && 'ring-2 ring-primary/30',
                                )}
                            >
                                <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-1">
                                        <div>
                                            <div className="flex items-baseline gap-1">
                                                <span
                                                    className={classNames(
                                                        'font-mono text-lg font-bold tabular-nums',
                                                        isShortage
                                                            ? 'text-error'
                                                            : cell.isToday
                                                              ? 'text-primary'
                                                              : 'text-gray-900 dark:text-gray-100',
                                                    )}
                                                >
                                                    {cell.dayNum}
                                                </span>
                                                <span className="text-[11px] font-medium text-gray-500">
                                                    {cell.monthLabel}
                                                </span>
                                            </div>
                                            <span className="text-[11px] text-gray-500">
                                                Beef Tallow FG (kg)
                                            </span>
                                        </div>

                                        {cell.soList.length > 0 && (
                                            <span
                                                title={soTooltip}
                                                className="inline-flex items-center gap-1 rounded bg-warning-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-warning"
                                            >
                                                <PiStarDuotone aria-hidden="true" />
                                                ลูกค้า ({cell.soList.length})
                                            </span>
                                        )}
                                    </div>

                                    <Input
                                        size="sm"
                                        type="number"
                                        min="0"
                                        step="100"
                                        disabled={!canWrite}
                                        aria-label={`Beef Tallow FG ${cell.dateIso}`}
                                        className={classNames(
                                            'font-mono font-semibold tabular-nums',
                                            isShortage && 'border-error',
                                        )}
                                        value={inputValue}
                                        onChange={(e) =>
                                            setDailyFgOverrides((prev) => ({
                                                ...prev,
                                                [cell.dateIso]: e.target.value,
                                            }))
                                        }
                                    />

                                    <div className="space-y-0.5 text-xs">
                                        <div className="font-mono tabular-nums text-gray-600 dark:text-gray-300">
                                            วัตถุดิบ{' '}
                                            {formatWholeKg(cell.rmNeededKg)} kg
                                        </div>
                                        <div className="font-mono font-semibold tabular-nums text-success">
                                            แผนรับ{' '}
                                            {formatWholeKg(cell.incomingKg)} kg
                                        </div>
                                    </div>

                                    {isShortage && (
                                        <div className="rounded bg-error-subtle px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-error">
                                            ขาดสะสม{' '}
                                            {formatWholeKg(
                                                Math.abs(cell.rmAfterKg),
                                            )}{' '}
                                            kg
                                        </div>
                                    )}

                                    {hasPendingConfirm && (
                                        <div className="rounded bg-warning-subtle px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-warning">
                                            รอยืนยันรับ{' '}
                                            {formatWholeKg(
                                                cell.pendingIncomingKg,
                                            )}{' '}
                                            kg
                                        </div>
                                    )}

                                    <p
                                        className={classNames(
                                            'font-mono text-[11px] tabular-nums',
                                            isShortage
                                                ? 'font-semibold text-error'
                                                : 'text-gray-500 dark:text-gray-400',
                                        )}
                                    >
                                        ก่อนผลิต{' '}
                                        {formatWholeKg(cell.rmBeforeKg)} kg •
                                        หลังผลิต {formatWholeKg(cell.rmAfterKg)}{' '}
                                        kg
                                    </p>
                                </div>

                                <div className="space-y-0.5 rounded-lg border border-gray-200 bg-white/90 p-2 font-mono text-[11px] tabular-nums dark:border-gray-700 dark:bg-gray-900/70">
                                    <div
                                        className={classNames(
                                            cell.soDueKg > 0
                                                ? 'font-semibold text-gray-900 dark:text-gray-100'
                                                : 'text-gray-500',
                                        )}
                                    >
                                        Order ค้างส่ง{' '}
                                        {formatWholeKg(cell.soDueKg)} kg
                                    </div>
                                    <div
                                        className={classNames(
                                            cell.fgRemainingKg < 0
                                                ? 'font-semibold text-error'
                                                : 'text-gray-700 dark:text-gray-300',
                                        )}
                                    >
                                        FG เหลือ{' '}
                                        {formatWholeKg(cell.fgRemainingKg)} kg
                                    </div>
                                </div>
                            </article>
                        )
                    })}
                </section>
            </div>
        </div>
    )
}
