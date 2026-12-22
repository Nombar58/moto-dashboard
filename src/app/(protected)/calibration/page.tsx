'use client'

import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiArrowsClockwiseDuotone,
    PiCheckCircleDuotone,
    PiClockCounterClockwiseDuotone,
    PiClockDuotone,
    PiPencilSimpleDuotone,
    PiPlusDuotone,
    PiPrinterDuotone,
    PiRulerDuotone,
    PiTrashDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import {
    AuditReasonDialog,
    ErpDataTable,
    IconActionButton,
    KpiMetricCard,
    StatusPill,
    type ErpQuickFilter,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'
import { InstrumentFormDrawer } from './_components/InstrumentFormDrawer'
import { CalibrationHistoryDrawer } from './_components/CalibrationHistoryDrawer'
import { CalibrationPrintModal } from './_components/CalibrationPrintModal'
import {
    extractApiErrorMessage,
    formatDaysRemainingLabel,
    formatLastCalibratedDisplay,
    formatNextDueDisplay,
    getStatusPillProps,
    type CalibrationInstrumentRow,
    type CalibrationSummary,
} from './_components/calibration-utils'

const EMPTY_SUMMARY: CalibrationSummary = {
    total: 0,
    active: 0,
    ok: 0,
    dueSoon: 0,
    overdue: 0,
    routine: 0,
    inactive: 0,
}

const WRITE_ROLES = new Set(['SUPER_ADMIN', 'QA', 'PRODUCTION'])

export default function CalibrationPage() {
    const { session } = useContext(SessionContext)
    const canWrite = Boolean(session?.role && WRITE_ROLES.has(session.role))

    const [instruments, setInstruments] = useState<CalibrationInstrumentRow[]>(
        [],
    )
    const [summary, setSummary] = useState<CalibrationSummary>(EMPTY_SUMMARY)
    const [loading, setLoading] = useState(true)
    const [pageError, setPageError] = useState<string | null>(null)
    const [actionMessage, setActionMessage] = useState<string | null>(null)

    const [formDrawerOpen, setFormDrawerOpen] = useState(false)
    const [formMode, setFormMode] = useState<'create' | 'edit'>('create')
    const [editingInstrument, setEditingInstrument] =
        useState<CalibrationInstrumentRow | null>(null)

    const [historyOpen, setHistoryOpen] = useState(false)
    const [historyInstrument, setHistoryInstrument] =
        useState<CalibrationInstrumentRow | null>(null)

    const [printOpen, setPrintOpen] = useState(false)

    const [deleteTarget, setDeleteTarget] =
        useState<CalibrationInstrumentRow | null>(null)
    const [deleting, setDeleting] = useState(false)

    const loadInstruments = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
            const res = await fetch('/api/calibration')
            if (!res.ok) {
                setPageError(
                    await extractApiErrorMessage(
                        res,
                        'ไม่สามารถโหลดทะเบียนเครื่องมือวัดได้',
                    ),
                )
                return
            }
            const json = await res.json()
            setInstruments(json?.data?.instruments ?? [])
            setSummary(json?.data?.summary ?? EMPTY_SUMMARY)
        } catch {
            setPageError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        loadInstruments()
    }, [loadInstruments])

    const nextSortOrder = useMemo(() => {
        if (instruments.length === 0) {
            return 1
        }
        return (
            Math.max(...instruments.map((item) => item.sortOrder || 0)) + 1
        )
    }, [instruments])

    const handleOpenCreate = () => {
        setFormMode('create')
        setEditingInstrument(null)
        setFormDrawerOpen(true)
    }

    const handleOpenEdit = useCallback((row: CalibrationInstrumentRow) => {
        setFormMode('edit')
        setEditingInstrument(row)
        setFormDrawerOpen(true)
    }, [])

    const handleOpenHistory = useCallback((row: CalibrationInstrumentRow) => {
        setHistoryInstrument(row)
        setHistoryOpen(true)
    }, [])

    const handleSaved = useCallback(
        (message: string) => {
            setActionMessage(message)
            loadInstruments()
        },
        [loadInstruments],
    )

    const handleConfirmDelete = async (reason: string) => {
        if (!deleteTarget) {
            return
        }
        setDeleting(true)
        setPageError(null)
        try {
            const res = await fetch(`/api/calibration/${deleteTarget.id}`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason }),
            })
            if (!res.ok) {
                setPageError(
                    await extractApiErrorMessage(
                        res,
                        'ไม่สามารถลบเครื่องมือวัดได้',
                    ),
                )
                return
            }
            setActionMessage(
                `ลบเครื่องมือวัด "${deleteTarget.instrumentName}" (${deleteTarget.serialNo}) เรียบร้อยแล้ว`,
            )
            setDeleteTarget(null)
            await loadInstruments()
        } catch {
            setPageError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้')
        } finally {
            setDeleting(false)
        }
    }

    const quickFilters = useMemo<ErpQuickFilter<CalibrationInstrumentRow>[]>(
        () => [
            {
                id: 'overdue',
                label: `เกินกำหนด (${summary.overdue})`,
                predicate: (row) => row.calibrationStatus === 'OVERDUE',
            },
            {
                id: 'dueSoon',
                label: `ใกล้ครบกำหนด (${summary.dueSoon})`,
                predicate: (row) => row.calibrationStatus === 'DUE_SOON',
            },
            {
                id: 'ok',
                label: `ปกติ (${summary.ok})`,
                predicate: (row) => row.calibrationStatus === 'OK',
            },
            {
                id: 'routine',
                label: `ประจำรอบ (${summary.routine})`,
                predicate: (row) => row.calibrationStatus === 'SCHEDULE',
            },
        ],
        [summary],
    )

    const columns = useMemo<ColumnDef<CalibrationInstrumentRow>[]>(
        () => [
            {
                id: 'sortOrder',
                header: 'ลำดับ',
                accessorKey: 'sortOrder',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-gray-600 dark:text-gray-400">
                        {row.original.sortOrder}
                    </span>
                ),
            },
            {
                id: 'instrumentName',
                header: 'เครื่องมือวัด',
                accessorKey: 'instrumentName',
                cell: ({ row }) => (
                    <div className="min-w-0">
                        <div className="font-semibold text-gray-900 dark:text-gray-100">
                            {row.original.instrumentName}
                        </div>
                        {row.original.note && (
                            <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">
                                {row.original.note}
                            </div>
                        )}
                    </div>
                ),
            },
            {
                id: 'location',
                header: 'ตำแหน่งใช้งาน',
                accessorKey: 'location',
                cell: ({ row }) => (
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                        {row.original.location}
                    </span>
                ),
            },
            {
                id: 'serialNo',
                header: 'หมายเลขเครื่อง (Serial No.)',
                accessorKey: 'serialNo',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold text-gray-800 dark:text-gray-200">
                        {row.original.serialNo}
                    </span>
                ),
            },
            {
                id: 'frequencyLabel',
                header: 'ความถี่สอบเทียบ',
                accessorKey: 'frequencyLabel',
                cell: ({ row }) => (
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                        {row.original.frequencyLabel}
                    </span>
                ),
            },
            {
                id: 'lastCalibrated',
                header: 'วันที่สอบเทียบล่าสุด',
                accessorFn: (row) => formatLastCalibratedDisplay(row),
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-800 dark:text-gray-200">
                        {formatLastCalibratedDisplay(row.original)}
                    </span>
                ),
            },
            {
                id: 'nextDue',
                header: 'วันที่ครบกำหนดครั้งถัดไป',
                accessorFn: (row) => formatNextDueDisplay(row),
                cell: ({ row }) => {
                    const subLabel = formatDaysRemainingLabel(
                        row.original.daysRemaining,
                        row.original.calibrationStatus,
                    )
                    const isAlert =
                        row.original.calibrationStatus === 'OVERDUE'
                    const isWarn =
                        row.original.calibrationStatus === 'DUE_SOON'
                    return (
                        <div>
                            <div className="font-mono text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                                {formatNextDueDisplay(row.original)}
                            </div>
                            {subLabel && (
                                <div
                                    className={`text-[11px] font-medium ${
                                        isAlert
                                            ? 'text-error'
                                            : isWarn
                                              ? 'text-warning'
                                              : 'text-gray-500 dark:text-gray-400'
                                    }`}
                                >
                                    {subLabel}
                                </div>
                            )}
                        </div>
                    )
                },
            },
            {
                id: 'status',
                header: 'สถานะ',
                accessorKey: 'calibrationStatus',
                cell: ({ row }) => {
                    const pill = getStatusPillProps(
                        row.original.calibrationStatus,
                    )
                    return <StatusPill status={pill.status} code={pill.code} />
                },
            },
            {
                id: 'actions',
                header: 'จัดการ',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="flex items-center gap-1">
                        <IconActionButton
                            icon={<PiClockCounterClockwiseDuotone />}
                            label={`ประวัติ / บันทึกสอบเทียบ (${row.original._count?.logs ?? 0})`}
                            tone="primary"
                            onClick={() => handleOpenHistory(row.original)}
                        />
                        {canWrite && (
                            <>
                                <IconActionButton
                                    icon={<PiPencilSimpleDuotone />}
                                    label="แก้ไขข้อมูล"
                                    tone="neutral"
                                    onClick={() => handleOpenEdit(row.original)}
                                />
                                <IconActionButton
                                    icon={<PiTrashDuotone />}
                                    label="ลบเครื่องมือวัด"
                                    tone="danger"
                                    onClick={() =>
                                        setDeleteTarget(row.original)
                                    }
                                />
                            </>
                        )}
                    </div>
                ),
            },
        ],
        [canWrite, handleOpenEdit, handleOpenHistory],
    )

    return (
        <>
            <div className={printOpen ? 'no-print space-y-5' : 'space-y-5'}>
            {/* Page Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary ring-1 ring-inset ring-primary/15">
                        <PiRulerDuotone />
                    </div>
                    <div className="min-w-0">
                        <h3 className="truncate text-lg font-bold tracking-tight text-gray-900 sm:text-xl dark:text-gray-100">
                            ทะเบียนสอบเทียบเครื่องมือวัด
                        </h3>
                        <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                            FM-MNT-004 • Instrument Register &amp; Calibration
                            Record
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <IconActionButton
                        icon={<PiArrowsClockwiseDuotone />}
                        label="รีเฟรชข้อมูล"
                        tone="neutral"
                        disabled={loading}
                        onClick={loadInstruments}
                    />
                    <Button
                        type="button"
                        size="sm"
                        variant="default"
                        icon={<PiPrinterDuotone className="text-lg" />}
                        onClick={() => setPrintOpen(true)}
                    >
                        พิมพ์ FM-MNT-004
                    </Button>
                    {canWrite && (
                        <Button
                            type="button"
                            size="sm"
                            variant="solid"
                            icon={<PiPlusDuotone className="text-lg" />}
                            onClick={handleOpenCreate}
                        >
                            เพิ่มเครื่องมือ
                        </Button>
                    )}
                </div>
            </div>

            {/* Alerts */}
            {(summary.overdue > 0 || summary.dueSoon > 0) && (
                <Alert
                    type={summary.overdue > 0 ? 'danger' : 'warning'}
                    showIcon
                >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
                        {summary.overdue > 0 && (
                            <span>
                                มีเครื่องมือวัด{' '}
                                <strong>{summary.overdue} รายการ</strong>{' '}
                                เกินกำหนดสอบเทียบแล้ว
                            </span>
                        )}
                        {summary.dueSoon > 0 && (
                            <span>
                                มีเครื่องมือวัด{' '}
                                <strong>{summary.dueSoon} รายการ</strong>{' '}
                                ใกล้ครบกำหนดภายใน 30 วัน
                            </span>
                        )}
                    </div>
                </Alert>
            )}

            {pageError && (
                <Alert
                    type="danger"
                    showIcon
                    closable
                    onClose={() => setPageError(null)}
                >
                    {pageError}
                </Alert>
            )}

            {actionMessage && (
                <Alert
                    type="success"
                    showIcon
                    closable
                    onClose={() => setActionMessage(null)}
                >
                    {actionMessage}
                </Alert>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiMetricCard
                    icon={<PiRulerDuotone />}
                    label="ทั้งหมด (TOTAL)"
                    value={summary.active}
                    unit={
                        summary.inactive > 0
                            ? `ใช้งาน (+${summary.inactive} ปิด)`
                            : 'รายการ'
                    }
                    tone="primary"
                />
                <KpiMetricCard
                    icon={<PiCheckCircleDuotone />}
                    label="ปกติ (VALID / OK)"
                    value={summary.ok + summary.routine}
                    unit={
                        summary.routine > 0
                            ? `รวมประจำรอบ ${summary.routine}`
                            : 'รายการ'
                    }
                    tone="success"
                />
                <KpiMetricCard
                    icon={<PiClockDuotone />}
                    label="ใกล้ครบกำหนด (≤30D)"
                    value={summary.dueSoon}
                    unit="รายการ"
                    tone="warning"
                />
                <KpiMetricCard
                    icon={<PiWarningCircleDuotone />}
                    label="เกินกำหนด (OVERDUE)"
                    value={summary.overdue}
                    unit="รายการ"
                    tone="danger"
                />
            </div>

            {/* Register Table */}
            <ErpDataTable
                data={instruments}
                columns={columns}
                loading={loading}
                searchPlaceholder="ค้นหาชื่อเครื่องมือ, ตำแหน่ง, Serial No...."
                quickFilters={quickFilters}
                emptyLabel="ไม่พบข้อมูลเครื่องมือวัดในทะเบียน"
            />

            {/* Add / Edit Drawer */}
            <InstrumentFormDrawer
                open={formDrawerOpen}
                mode={formMode}
                instrument={editingInstrument}
                nextSortOrder={nextSortOrder}
                onClose={() => setFormDrawerOpen(false)}
                onSaved={handleSaved}
            />

            {/* Calibration History & Record Drawer */}
            <CalibrationHistoryDrawer
                open={historyOpen}
                instrument={historyInstrument}
                canWrite={canWrite}
                onClose={() => setHistoryOpen(false)}
                onDataChanged={(msg) => {
                    if (msg) {
                        setActionMessage(msg)
                    }
                    loadInstruments()
                }}
            />

            {/* Delete Audit Dialog */}
            <AuditReasonDialog
                open={Boolean(deleteTarget)}
                title={
                    deleteTarget
                        ? `ลบเครื่องมือวัด: ${deleteTarget.instrumentName} (${deleteTarget.serialNo})`
                        : 'ลบเครื่องมือวัด'
                }
                placeholder="ระบุเหตุผลการลบข้อมูล (เช่น ปลดระวาง / ซ้ำซ้อน)..."
                confirmLabel="ยืนยันลบข้อมูล"
                cancelLabel="ยกเลิก"
                submitting={deleting}
                onCancel={() => setDeleteTarget(null)}
                onConfirm={handleConfirmDelete}
            />
        </div>

        {/* FM-MNT-004 Print Modal (sibling outside no-print wrapper) */}
        {printOpen && (
            <CalibrationPrintModal
                instruments={instruments}
                onClose={() => setPrintOpen(false)}
            />
        )}
        </>
    )
}
