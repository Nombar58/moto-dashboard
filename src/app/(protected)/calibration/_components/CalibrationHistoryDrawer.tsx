'use client'

import { useCallback, useEffect, useState } from 'react'
import {
    PiCalendarPlusDuotone,
    PiClockCounterClockwiseDuotone,
    PiTrashDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Drawer from '@/components/ui/Drawer'
import Input from '@/components/ui/Input'
import { IconActionButton, StatusPill } from '@/components/erp'
import {
    addMonthsUtc,
    formatCalibrationDateShort,
    formatDateInputValue,
    inferFrequencyMonths,
    parseDateOnlyUtc,
} from '@/lib/domain/calibration'
import {
    extractApiErrorMessage,
    formatLastCalibratedDisplay,
    formatNextDueDisplay,
    getStatusPillProps,
    type CalibrationInstrumentRow,
    type CalibrationLogRow,
} from './calibration-utils'

export interface CalibrationHistoryDrawerProps {
    open: boolean
    instrument: CalibrationInstrumentRow | null
    canWrite: boolean
    onClose: () => void
    onDataChanged: (message?: string) => void
}

function getTodayInputDate(): string {
    return formatDateInputValue(new Date())
}

function computeNextDueInput(
    calibratedAt: string,
    instrument: CalibrationInstrumentRow | null,
): string {
    if (!calibratedAt || !instrument || instrument.scheduleType !== 'DATE') {
        return ''
    }
    const months =
        instrument.frequencyMonths ??
        inferFrequencyMonths(instrument.frequencyLabel)
    if (!months || months <= 0) {
        return ''
    }
    try {
        return formatDateInputValue(
            addMonthsUtc(parseDateOnlyUtc(calibratedAt), months),
        )
    } catch {
        return ''
    }
}

export function CalibrationHistoryDrawer({
    open,
    instrument,
    canWrite,
    onClose,
    onDataChanged,
}: CalibrationHistoryDrawerProps) {
    const [logs, setLogs] = useState<CalibrationLogRow[]>([])
    const [currentInstrument, setCurrentInstrument] =
        useState<CalibrationInstrumentRow | null>(instrument)
    const [loadingLogs, setLoadingLogs] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [feedback, setFeedback] = useState<string | null>(null)

    const [calibratedAt, setCalibratedAt] = useState<string>(getTodayInputDate)
    const [nextDueAt, setNextDueAt] = useState<string>('')
    const [result, setResult] = useState<'PASS' | 'FAIL'>('PASS')
    const [certificateNo, setCertificateNo] = useState('')
    const [calibratedBy, setCalibratedBy] = useState('')
    const [note, setNote] = useState('')
    const [updateSchedule, setUpdateSchedule] = useState(true)
    const [submitting, setSubmitting] = useState(false)
    const [deletingLogId, setDeletingLogId] = useState<number | null>(null)

    const loadDetail = useCallback(async (instId: number) => {
        setLoadingLogs(true)
        setError(null)
        try {
            const res = await fetch(`/api/calibration/${instId}`)
            if (!res.ok) {
                setError(
                    await extractApiErrorMessage(
                        res,
                        'ไม่สามารถโหลดประวัติการสอบเทียบได้',
                    ),
                )
                return
            }
            const json = await res.json()
            const detail = json?.data?.instrument as
                | CalibrationInstrumentRow
                | undefined
            if (detail) {
                setCurrentInstrument(detail)
                setLogs(detail.logs ?? [])
            }
        } catch {
            setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้')
        } finally {
            setLoadingLogs(false)
        }
    }, [])

    useEffect(() => {
        if (!open || !instrument) {
            return
        }
        setCurrentInstrument(instrument)
        setFeedback(null)
        setError(null)
        const today = getTodayInputDate()
        setCalibratedAt(today)
        setNextDueAt(computeNextDueInput(today, instrument))
        setResult('PASS')
        setCertificateNo('')
        setCalibratedBy('')
        setNote('')
        setUpdateSchedule(true)
        loadDetail(instrument.id)
    }, [open, instrument, loadDetail])

    const handleCalibratedDateChange = (val: string) => {
        setCalibratedAt(val)
        const autoNext = computeNextDueInput(val, currentInstrument)
        if (autoNext) {
            setNextDueAt(autoNext)
        }
    }

    const handleRecordLog = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!currentInstrument) {
            return
        }
        setError(null)
        setFeedback(null)

        if (!calibratedAt) {
            setError('กรุณาระบุวันที่สอบเทียบ')
            return
        }
        if (nextDueAt && nextDueAt < calibratedAt) {
            setError('วันที่ครบกำหนดครั้งถัดไปต้องไม่ก่อนวันที่สอบเทียบ')
            return
        }

        setSubmitting(true)
        try {
            const res = await fetch(
                `/api/calibration/${currentInstrument.id}/logs`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        calibratedAt,
                        nextDueAt: nextDueAt || null,
                        result,
                        certificateNo: certificateNo.trim() || null,
                        calibratedBy: calibratedBy.trim() || null,
                        note: note.trim() || null,
                        updateInstrumentSchedule:
                            result === 'PASS' ? updateSchedule : false,
                    }),
                },
            )

            if (!res.ok) {
                setError(
                    await extractApiErrorMessage(
                        res,
                        'ไม่สามารถบันทึกผลการสอบเทียบได้',
                    ),
                )
                return
            }

            setCertificateNo('')
            setCalibratedBy('')
            setNote('')
            setFeedback('บันทึกผลการสอบเทียบเรียบร้อยแล้ว')
            await loadDetail(currentInstrument.id)
            onDataChanged(
                `บันทึกผลการสอบเทียบ "${currentInstrument.instrumentName}" เรียบร้อยแล้ว`,
            )
        } catch {
            setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้')
        } finally {
            setSubmitting(false)
        }
    }

    const handleDeleteLog = async (logId: number) => {
        if (!currentInstrument) {
            return
        }
        setDeletingLogId(logId)
        setError(null)
        try {
            const res = await fetch(
                `/api/calibration/${currentInstrument.id}/logs/${logId}`,
                {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        reason: 'Removed from calibration history drawer',
                    }),
                },
            )
            if (!res.ok) {
                setError(
                    await extractApiErrorMessage(
                        res,
                        'ไม่สามารถลบประวัติการสอบเทียบได้',
                    ),
                )
                return
            }
            setFeedback('ลบรายการประวัติเรียบร้อยแล้ว')
            await loadDetail(currentInstrument.id)
            onDataChanged()
        } catch {
            setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้')
        } finally {
            setDeletingLogId(null)
        }
    }

    const displayInst = currentInstrument ?? instrument
    const statusBadge = displayInst
        ? getStatusPillProps(displayInst.calibrationStatus)
        : null

    return (
        <Drawer
            isOpen={open}
            width={580}
            onClose={onClose}
            onRequestClose={onClose}
            title={
                <span className="inline-flex items-center gap-2 text-base font-bold text-gray-900 dark:text-gray-100">
                    <PiClockCounterClockwiseDuotone className="text-xl text-primary" />
                    <span>ประวัติการสอบเทียบเครื่องมือวัด</span>
                </span>
            }
        >
            {displayInst && (
                <div className="space-y-4">
                    {/* Instrument Summary Card */}
                    <div className="rounded-xl border border-gray-200 bg-gray-50/80 p-3.5 dark:border-gray-700 dark:bg-gray-800/70">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                                <div className="text-sm font-bold text-gray-900 dark:text-gray-100">
                                    {displayInst.instrumentName}
                                </div>
                                <div className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">
                                    {displayInst.location} • S/N:{' '}
                                    <span className="font-mono font-semibold text-gray-800 dark:text-gray-200">
                                        {displayInst.serialNo}
                                    </span>
                                </div>
                            </div>
                            {statusBadge && (
                                <StatusPill
                                    status={statusBadge.status}
                                    code={statusBadge.code}
                                />
                            )}
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-gray-200/80 pt-2.5 text-xs dark:border-gray-700">
                            <div>
                                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                                    ความถี่
                                </div>
                                <div className="font-semibold text-gray-900 dark:text-gray-100">
                                    {displayInst.frequencyLabel}
                                </div>
                            </div>
                            <div>
                                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                                    สอบเทียบล่าสุด
                                </div>
                                <div className="font-mono font-semibold text-gray-900 dark:text-gray-100">
                                    {formatLastCalibratedDisplay(displayInst)}
                                </div>
                            </div>
                            <div>
                                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                                    ครบกำหนดถัดไป
                                </div>
                                <div className="font-mono font-semibold text-gray-900 dark:text-gray-100">
                                    {formatNextDueDisplay(displayInst)}
                                </div>
                            </div>
                        </div>
                    </div>

                    {error && (
                        <Alert type="danger" showIcon>
                            {error}
                        </Alert>
                    )}
                    {feedback && (
                        <Alert type="success" showIcon>
                            {feedback}
                        </Alert>
                    )}

                    {/* Record New Calibration Form */}
                    {canWrite && (
                        <form
                            onSubmit={handleRecordLog}
                            className="space-y-3 rounded-xl border border-primary/25 bg-primary-subtle/25 p-3.5 dark:border-primary/40 dark:bg-primary/10"
                        >
                            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-primary">
                                <PiCalendarPlusDuotone className="text-base" />
                                <span>บันทึกสอบเทียบครั้งใหม่</span>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label
                                        htmlFor="log-calibrated-at"
                                        className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                    >
                                        วันที่สอบเทียบ{' '}
                                        <span className="text-error">*</span>
                                    </label>
                                    <Input
                                        id="log-calibrated-at"
                                        type="date"
                                        value={calibratedAt}
                                        onChange={(e) =>
                                            handleCalibratedDateChange(
                                                e.target.value,
                                            )
                                        }
                                    />
                                </div>
                                <div>
                                    <label
                                        htmlFor="log-next-due-at"
                                        className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                    >
                                        วันที่ครบกำหนดครั้งถัดไป
                                    </label>
                                    <Input
                                        id="log-next-due-at"
                                        type="date"
                                        value={nextDueAt}
                                        onChange={(e) =>
                                            setNextDueAt(e.target.value)
                                        }
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div>
                                    <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                                        ผลการสอบเทียบ
                                    </span>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setResult('PASS')}
                                            className={`cursor-pointer rounded-lg border px-2 py-1.5 text-xs font-bold transition-colors ${
                                                result === 'PASS'
                                                    ? 'border-success bg-success-subtle text-success'
                                                    : 'border-gray-200 bg-white text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                                            }`}
                                        >
                                            PASS
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setResult('FAIL')}
                                            className={`cursor-pointer rounded-lg border px-2 py-1.5 text-xs font-bold transition-colors ${
                                                result === 'FAIL'
                                                    ? 'border-error bg-error-subtle text-error'
                                                    : 'border-gray-200 bg-white text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                                            }`}
                                        >
                                            FAIL
                                        </button>
                                    </div>
                                </div>
                                <div>
                                    <label
                                        htmlFor="log-cert-no"
                                        className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                    >
                                        เลขใบรับรอง (Cert. No.)
                                    </label>
                                    <Input
                                        id="log-cert-no"
                                        placeholder="เช่น CAL-2026-001"
                                        value={certificateNo}
                                        onChange={(e) =>
                                            setCertificateNo(e.target.value)
                                        }
                                    />
                                </div>
                                <div>
                                    <label
                                        htmlFor="log-calibrated-by"
                                        className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                    >
                                        ผู้สอบเทียบ / หน่วยงาน
                                    </label>
                                    <Input
                                        id="log-calibrated-by"
                                        placeholder="Lab / Internal"
                                        value={calibratedBy}
                                        onChange={(e) =>
                                            setCalibratedBy(e.target.value)
                                        }
                                    />
                                </div>
                            </div>

                            <div>
                                <label
                                    htmlFor="log-note"
                                    className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300"
                                >
                                    หมายเหตุ
                                </label>
                                <Input
                                    id="log-note"
                                    placeholder="ผลการวัด / ค่าคลาดเคลื่อน (ถ้ามี)"
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                />
                            </div>

                            {result === 'PASS' && (
                                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700 dark:text-gray-200">
                                    <input
                                        type="checkbox"
                                        checked={updateSchedule}
                                        onChange={(e) =>
                                            setUpdateSchedule(e.target.checked)
                                        }
                                        className="h-4 w-4 rounded border-gray-300 accent-primary"
                                    />
                                    <span>
                                        อัปเดตวันที่สอบเทียบล่าสุดและวันครบกำหนดในทะเบียนอัตโนมัติ
                                    </span>
                                </label>
                            )}

                            <div className="flex justify-end">
                                <Button
                                    type="submit"
                                    variant="solid"
                                    size="sm"
                                    loading={submitting}
                                >
                                    บันทึกผลการสอบเทียบ
                                </Button>
                            </div>
                        </form>
                    )}

                    {/* History List */}
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                            <h6 className="text-xs font-bold uppercase tracking-wide text-gray-600 dark:text-gray-400">
                                ประวัติย้อนหลัง ({logs.length})
                            </h6>
                        </div>

                        {loadingLogs ? (
                            <div className="space-y-2">
                                {[1, 2].map((n) => (
                                    <div
                                        key={n}
                                        className="h-16 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800"
                                    />
                                ))}
                            </div>
                        ) : logs.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-gray-300 py-8 text-center text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
                                ยังไม่มีประวัติการสอบเทียบที่บันทึกไว้
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {logs.map((log) => (
                                    <div
                                        key={log.id}
                                        className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800/80"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <StatusPill
                                                        status={
                                                            log.result ===
                                                            'PASS'
                                                                ? 'PASS'
                                                                : 'FAIL'
                                                        }
                                                    />
                                                    <span className="font-mono text-xs font-bold text-gray-900 dark:text-gray-100">
                                                        {formatCalibrationDateShort(
                                                            log.calibratedAt,
                                                        )}
                                                    </span>
                                                    {log.nextDueAt && (
                                                        <span className="font-mono text-[11px] text-gray-500 dark:text-gray-400">
                                                            →{' '}
                                                            {formatCalibrationDateShort(
                                                                log.nextDueAt,
                                                            )}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-gray-600 dark:text-gray-400">
                                                    {log.certificateNo && (
                                                        <span>
                                                            Cert:{' '}
                                                            <strong className="font-mono text-gray-800 dark:text-gray-200">
                                                                {
                                                                    log.certificateNo
                                                                }
                                                            </strong>
                                                        </span>
                                                    )}
                                                    {log.calibratedBy && (
                                                        <span>
                                                            โดย:{' '}
                                                            {log.calibratedBy}
                                                        </span>
                                                    )}
                                                    {log.recordedBy && (
                                                        <span>
                                                            บันทึกโดย:{' '}
                                                            {
                                                                log.recordedBy
                                                                    .fullName
                                                            }
                                                        </span>
                                                    )}
                                                </div>
                                                {log.note && (
                                                    <div className="text-xs text-gray-700 dark:text-gray-300">
                                                        {log.note}
                                                    </div>
                                                )}
                                            </div>
                                            {canWrite && (
                                                <IconActionButton
                                                    icon={<PiTrashDuotone />}
                                                    label="ลบประวัติรายการนี้"
                                                    tone="danger"
                                                    disabled={
                                                        deletingLogId === log.id
                                                    }
                                                    onClick={() =>
                                                        handleDeleteLog(log.id)
                                                    }
                                                />
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </Drawer>
    )
}

export default CalibrationHistoryDrawer
