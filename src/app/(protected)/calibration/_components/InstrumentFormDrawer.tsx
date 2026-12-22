'use client'

import { useEffect, useMemo, useState } from 'react'
import { PiRulerDuotone } from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Input from '@/components/ui/Input'
import { CrudSlideDrawer } from '@/components/erp'
import {
    FREQUENCY_PRESETS,
    addMonthsUtc,
    formatDateInputValue,
    inferFrequencyMonths,
    parseDateOnlyUtc,
    type CalibrationScheduleKind,
} from '@/lib/domain/calibration'
import {
    CALIBRATION_LOCATION_SUGGESTIONS,
    ROUTINE_SCHEDULE_TEXT_PRESETS,
    extractApiErrorMessage,
    type CalibrationInstrumentRow,
} from './calibration-utils'

export interface InstrumentFormDrawerProps {
    open: boolean
    mode: 'create' | 'edit'
    instrument: CalibrationInstrumentRow | null
    nextSortOrder: number
    onClose: () => void
    onSaved: (message: string) => void
}

interface FormState {
    sortOrder: string
    instrumentName: string
    location: string
    serialNo: string
    frequencyLabel: string
    frequencyMonths: string
    scheduleType: CalibrationScheduleKind
    lastCalibratedAt: string
    nextDueAt: string
    lastCalibratedText: string
    nextDueText: string
    note: string
    active: boolean
    reason: string
}

function buildInitialState(
    mode: 'create' | 'edit',
    instrument: CalibrationInstrumentRow | null,
    nextSortOrder: number,
): FormState {
    if (mode === 'edit' && instrument) {
        return {
            sortOrder: String(instrument.sortOrder),
            instrumentName: instrument.instrumentName,
            location: instrument.location,
            serialNo: instrument.serialNo,
            frequencyLabel: instrument.frequencyLabel,
            frequencyMonths:
                instrument.frequencyMonths !== null
                    ? String(instrument.frequencyMonths)
                    : '',
            scheduleType: instrument.scheduleType,
            lastCalibratedAt: formatDateInputValue(instrument.lastCalibratedAt),
            nextDueAt: formatDateInputValue(instrument.nextDueAt),
            lastCalibratedText: instrument.lastCalibratedText ?? '',
            nextDueText: instrument.nextDueText ?? '',
            note: instrument.note ?? '',
            active: instrument.active,
            reason: '',
        }
    }

    return {
        sortOrder: String(nextSortOrder),
        instrumentName: '',
        location: '',
        serialNo: '',
        frequencyLabel: '1 ปี',
        frequencyMonths: '12',
        scheduleType: 'DATE',
        lastCalibratedAt: '',
        nextDueAt: '',
        lastCalibratedText: 'สัปดาห์แรกของเดือน',
        nextDueText: 'สัปดาห์แรกของเดือน',
        note: '',
        active: true,
        reason: '',
    }
}

export function InstrumentFormDrawer({
    open,
    mode,
    instrument,
    nextSortOrder,
    onClose,
    onSaved,
}: InstrumentFormDrawerProps) {
    const [form, setForm] = useState<FormState>(() =>
        buildInitialState(mode, instrument, nextSortOrder),
    )
    const [initialSnapshot, setInitialSnapshot] = useState<string>('')
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!open) {
            return
        }
        const init = buildInitialState(mode, instrument, nextSortOrder)
        setForm(init)
        setInitialSnapshot(JSON.stringify(init))
        setError(null)
    }, [open, mode, instrument, nextSortOrder])

    const isDirty = useMemo(
        () => Boolean(open && initialSnapshot && JSON.stringify(form) !== initialSnapshot),
        [open, form, initialSnapshot],
    )

    const updateField = <K extends keyof FormState>(
        key: K,
        value: FormState[K],
    ) => {
        setForm((prev) => ({ ...prev, [key]: value }))
    }

    const recomputeNextDue = (lastDate: string, monthsStr: string): string => {
        const months = Number(monthsStr)
        if (!lastDate || !Number.isInteger(months) || months <= 0) {
            return ''
        }
        try {
            return formatDateInputValue(
                addMonthsUtc(parseDateOnlyUtc(lastDate), months),
            )
        } catch {
            return ''
        }
    }

    const handleFrequencyPreset = (label: string, months: number) => {
        setForm((prev) => {
            const nextDue =
                prev.scheduleType === 'DATE' && prev.lastCalibratedAt
                    ? recomputeNextDue(prev.lastCalibratedAt, String(months))
                    : prev.nextDueAt
            return {
                ...prev,
                frequencyLabel: label,
                frequencyMonths: String(months),
                nextDueAt: nextDue || prev.nextDueAt,
            }
        })
    }

    const handleFrequencyLabelChange = (label: string) => {
        const inferred = inferFrequencyMonths(label)
        setForm((prev) => {
            const nextMonthsStr =
                inferred !== null ? String(inferred) : prev.frequencyMonths
            const nextDue =
                prev.scheduleType === 'DATE' &&
                prev.lastCalibratedAt &&
                inferred !== null
                    ? recomputeNextDue(prev.lastCalibratedAt, nextMonthsStr)
                    : prev.nextDueAt
            return {
                ...prev,
                frequencyLabel: label,
                frequencyMonths: nextMonthsStr,
                nextDueAt: nextDue || prev.nextDueAt,
            }
        })
    }

    const handleLastDateChange = (lastDate: string) => {
        setForm((prev) => {
            const computedNext =
                prev.scheduleType === 'DATE' && lastDate
                    ? recomputeNextDue(lastDate, prev.frequencyMonths)
                    : ''
            return {
                ...prev,
                lastCalibratedAt: lastDate,
                nextDueAt: computedNext || prev.nextDueAt,
            }
        })
    }

    const handleSubmit = async () => {
        setError(null)
        if (!form.instrumentName.trim()) {
            setError('กรุณาระบุชื่อเครื่องมือวัด')
            return
        }
        if (!form.location.trim()) {
            setError('กรุณาระบุตำแหน่งใช้งาน')
            return
        }
        if (!form.serialNo.trim()) {
            setError('กรุณาระบุหมายเลขเครื่อง (Serial No.)')
            return
        }
        if (!form.frequencyLabel.trim()) {
            setError('กรุณาระบุความถี่สอบเทียบ')
            return
        }

        const parsedSortOrder = Number(form.sortOrder)
        const parsedMonths = form.frequencyMonths.trim()
            ? Number(form.frequencyMonths)
            : null

        if (
            form.sortOrder.trim() &&
            (!Number.isInteger(parsedSortOrder) || parsedSortOrder <= 0)
        ) {
            setError('ลำดับต้องเป็นตัวเลขจำนวนเต็มบวก')
            return
        }

        if (
            parsedMonths !== null &&
            (!Number.isInteger(parsedMonths) || parsedMonths <= 0)
        ) {
            setError('รอบเดือน (frequency months) ต้องเป็นจำนวนเต็มบวก')
            return
        }

        if (
            form.scheduleType === 'DATE' &&
            form.lastCalibratedAt &&
            form.nextDueAt &&
            form.nextDueAt < form.lastCalibratedAt
        ) {
            setError('วันที่ครบกำหนดครั้งถัดไปต้องไม่ก่อนวันที่สอบเทียบล่าสุด')
            return
        }

        const payload = {
            ...(form.sortOrder.trim() ? { sortOrder: parsedSortOrder } : {}),
            instrumentName: form.instrumentName.trim(),
            location: form.location.trim(),
            serialNo: form.serialNo.trim(),
            frequencyLabel: form.frequencyLabel.trim(),
            frequencyMonths: parsedMonths,
            scheduleType: form.scheduleType,
            lastCalibratedAt:
                form.scheduleType === 'DATE'
                    ? form.lastCalibratedAt || null
                    : null,
            nextDueAt:
                form.scheduleType === 'DATE' ? form.nextDueAt || null : null,
            lastCalibratedText:
                form.scheduleType === 'TEXT'
                    ? form.lastCalibratedText.trim() || null
                    : null,
            nextDueText:
                form.scheduleType === 'TEXT'
                    ? form.nextDueText.trim() || null
                    : null,
            note: form.note.trim() || null,
            active: form.active,
            ...(mode === 'edit' && form.reason.trim()
                ? { reason: form.reason.trim() }
                : {}),
        }

        setSubmitting(true)
        try {
            const url =
                mode === 'edit' && instrument
                    ? `/api/calibration/${instrument.id}`
                    : '/api/calibration'
            const method = mode === 'edit' ? 'PATCH' : 'POST'

            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })

            if (!res.ok) {
                setError(
                    await extractApiErrorMessage(
                        res,
                        'ไม่สามารถบันทึกข้อมูลเครื่องมือวัดได้',
                    ),
                )
                return
            }

            onSaved(
                mode === 'edit'
                    ? `อัปเดตข้อมูล "${payload.instrumentName}" (${payload.serialNo}) เรียบร้อยแล้ว`
                    : `เพิ่มเครื่องมือวัด "${payload.instrumentName}" (${payload.serialNo}) เรียบร้อยแล้ว`,
            )
            onClose()
        } catch {
            setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง')
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <CrudSlideDrawer
            open={open}
            title={
                mode === 'edit'
                    ? 'แก้ไขทะเบียนเครื่องมือวัด'
                    : 'เพิ่มเครื่องมือวัดใหม่'
            }
            icon={<PiRulerDuotone />}
            onClose={onClose}
            onSubmit={handleSubmit}
            submitting={submitting}
            isDirty={isDirty}
            submitLabel={mode === 'edit' ? 'บันทึกการแก้ไข' : 'บันทึกเครื่องมือวัด'}
            cancelLabel="ยกเลิก"
            width={560}
        >
            <div className="space-y-4">
                {error && (
                    <Alert type="danger" showIcon>
                        {error}
                    </Alert>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div className="sm:col-span-1">
                        <label
                            htmlFor="cal-sort-order"
                            className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                        >
                            ลำดับ
                        </label>
                        <Input
                            id="cal-sort-order"
                            type="number"
                            min={1}
                            value={form.sortOrder}
                            onChange={(e) =>
                                updateField('sortOrder', e.target.value)
                            }
                        />
                    </div>

                    <div className="sm:col-span-3">
                        <label
                            htmlFor="cal-instrument-name"
                            className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                        >
                            เครื่องมือวัด <span className="text-error">*</span>
                        </label>
                        <Input
                            id="cal-instrument-name"
                            placeholder="เช่น เครื่องชั่ง 1.5 ตัน, Thermometer"
                            value={form.instrumentName}
                            onChange={(e) =>
                                updateField('instrumentName', e.target.value)
                            }
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                        <label
                            htmlFor="cal-location"
                            className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                        >
                            ตำแหน่งใช้งาน <span className="text-error">*</span>
                        </label>
                        <Input
                            id="cal-location"
                            list="cal-location-suggestions"
                            placeholder="เช่น ห้องแลป QC, ผลิต"
                            value={form.location}
                            onChange={(e) =>
                                updateField('location', e.target.value)
                            }
                        />
                        <datalist id="cal-location-suggestions">
                            {CALIBRATION_LOCATION_SUGGESTIONS.map((loc) => (
                                <option key={loc} value={loc} />
                            ))}
                        </datalist>
                    </div>

                    <div>
                        <label
                            htmlFor="cal-serial-no"
                            className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                        >
                            หมายเลขเครื่อง (Serial No.){' '}
                            <span className="text-error">*</span>
                        </label>
                        <Input
                            id="cal-serial-no"
                            placeholder="เช่น GA-003, TM-001"
                            value={form.serialNo}
                            onChange={(e) =>
                                updateField('serialNo', e.target.value)
                            }
                        />
                    </div>
                </div>

                {/* Frequency */}
                <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-700 dark:bg-gray-800/60">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                            <label
                                htmlFor="cal-frequency-label"
                                className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                            >
                                ความถี่สอบเทียบ{' '}
                                <span className="text-error">*</span>
                            </label>
                            <Input
                                id="cal-frequency-label"
                                placeholder="เช่น 1 ปี, 6 เดือน, ทุกเดือน"
                                value={form.frequencyLabel}
                                onChange={(e) =>
                                    handleFrequencyLabelChange(e.target.value)
                                }
                            />
                        </div>
                        <div>
                            <label
                                htmlFor="cal-frequency-months"
                                className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                            >
                                รอบ (เดือน)
                            </label>
                            <Input
                                id="cal-frequency-months"
                                type="number"
                                min={1}
                                max={120}
                                placeholder="12"
                                value={form.frequencyMonths}
                                onChange={(e) => {
                                    const monthsVal = e.target.value
                                    setForm((prev) => ({
                                        ...prev,
                                        frequencyMonths: monthsVal,
                                        nextDueAt:
                                            prev.scheduleType === 'DATE' &&
                                            prev.lastCalibratedAt &&
                                            monthsVal
                                                ? recomputeNextDue(
                                                      prev.lastCalibratedAt,
                                                      monthsVal,
                                                  ) || prev.nextDueAt
                                                : prev.nextDueAt,
                                    }))
                                }}
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                        {FREQUENCY_PRESETS.map((preset) => {
                            const active = form.frequencyLabel === preset.label
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() =>
                                        handleFrequencyPreset(
                                            preset.label,
                                            preset.months,
                                        )
                                    }
                                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                        active
                                            ? 'border-primary bg-primary text-white'
                                            : 'border-gray-300 bg-white text-gray-700 hover:border-primary hover:text-primary dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200'
                                    }`}
                                >
                                    {preset.label}
                                </button>
                            )
                        })}
                    </div>
                </div>

                {/* Schedule Type Toggle */}
                <div className="space-y-3 rounded-xl border border-gray-200 p-3 dark:border-gray-700">
                    <div>
                        <span className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                            รูปแบบกำหนดรอบสอบเทียบ
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() =>
                                    updateField('scheduleType', 'DATE')
                                }
                                className={`cursor-pointer rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                                    form.scheduleType === 'DATE'
                                        ? 'border-primary bg-primary-subtle text-primary'
                                        : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                                }`}
                            >
                                ระบุวันที่ (Date)
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    updateField('scheduleType', 'TEXT')
                                }
                                className={`cursor-pointer rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                                    form.scheduleType === 'TEXT'
                                        ? 'border-primary bg-primary-subtle text-primary'
                                        : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                                }`}
                            >
                                ระบุข้อความรอบ (Text)
                            </button>
                        </div>
                    </div>

                    {form.scheduleType === 'DATE' ? (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label
                                    htmlFor="cal-last-date"
                                    className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                >
                                    วันที่สอบเทียบล่าสุด
                                </label>
                                <Input
                                    id="cal-last-date"
                                    type="date"
                                    value={form.lastCalibratedAt}
                                    onChange={(e) =>
                                        handleLastDateChange(e.target.value)
                                    }
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor="cal-next-due-date"
                                    className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                >
                                    วันที่ครบกำหนดครั้งถัดไป
                                </label>
                                <Input
                                    id="cal-next-due-date"
                                    type="date"
                                    value={form.nextDueAt}
                                    onChange={(e) =>
                                        updateField('nextDueAt', e.target.value)
                                    }
                                />
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label
                                        htmlFor="cal-last-text"
                                        className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                    >
                                        วันที่สอบเทียบล่าสุด (ข้อความ)
                                    </label>
                                    <Input
                                        id="cal-last-text"
                                        placeholder="เช่น สัปดาห์แรกของเดือน"
                                        value={form.lastCalibratedText}
                                        onChange={(e) =>
                                            updateField(
                                                'lastCalibratedText',
                                                e.target.value,
                                            )
                                        }
                                    />
                                </div>
                                <div>
                                    <label
                                        htmlFor="cal-next-text"
                                        className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                    >
                                        วันที่ครบกำหนดครั้งถัดไป (ข้อความ)
                                    </label>
                                    <Input
                                        id="cal-next-text"
                                        placeholder="เช่น สัปดาห์แรกของเดือน"
                                        value={form.nextDueText}
                                        onChange={(e) =>
                                            updateField(
                                                'nextDueText',
                                                e.target.value,
                                            )
                                        }
                                    />
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {ROUTINE_SCHEDULE_TEXT_PRESETS.map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() =>
                                            setForm((prev) => ({
                                                ...prev,
                                                lastCalibratedText: preset,
                                                nextDueText: preset,
                                            }))
                                        }
                                        className="cursor-pointer rounded-full border border-gray-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-gray-700 hover:border-primary hover:text-primary dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200"
                                    >
                                        {preset}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <div>
                    <label
                        htmlFor="cal-note"
                        className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                    >
                        หมายเหตุ
                    </label>
                    <Input
                        id="cal-note"
                        textArea
                        rows={2}
                        placeholder="รายละเอียดเพิ่มเติม / รุ่น / ช่วงการวัด (ถ้ามี)"
                        value={form.note}
                        onChange={(e) => updateField('note', e.target.value)}
                    />
                </div>

                {mode === 'edit' && (
                    <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-700 dark:bg-gray-800/60">
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-200">
                            <input
                                type="checkbox"
                                checked={form.active}
                                onChange={(e) =>
                                    updateField('active', e.target.checked)
                                }
                                className="h-4 w-4 rounded border-gray-300 accent-primary"
                            />
                            <span>
                                สถานะใช้งานปกติ (Active — แสดงในแบบฟอร์ม FM-MNT-004)
                            </span>
                        </label>

                        <div>
                            <label
                                htmlFor="cal-edit-reason"
                                className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                            >
                                เหตุผลการแก้ไข (Audit Log)
                            </label>
                            <Input
                                id="cal-edit-reason"
                                placeholder="เช่น เปลี่ยนตำแหน่งใช้งาน, อัปเดต Serial No."
                                value={form.reason}
                                onChange={(e) =>
                                    updateField('reason', e.target.value)
                                }
                            />
                        </div>
                    </div>
                )}
            </div>
        </CrudSlideDrawer>
    )
}

export default InstrumentFormDrawer
