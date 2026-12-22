import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Role } from '@prisma/client'

const { mockRequireActiveSession, mockWriteAuditLog, mockTx } = vi.hoisted(
    () => {
        const tx = {
            calibrationInstrument: {
                findMany: vi.fn(),
                findUnique: vi.fn(),
                findUniqueOrThrow: vi.fn(),
                aggregate: vi.fn(),
                create: vi.fn(),
                update: vi.fn(),
                delete: vi.fn(),
            },
            calibrationLog: {
                findMany: vi.fn(),
                findFirst: vi.fn(),
                create: vi.fn(),
                delete: vi.fn(),
            },
        }
        return {
            mockRequireActiveSession: vi.fn(),
            mockWriteAuditLog: vi.fn(),
            mockTx: tx,
        }
    },
)

vi.mock('@/lib/auth/session', () => ({
    requireActiveSession: mockRequireActiveSession,
}))

vi.mock('@/lib/domain/audit', () => ({
    writeAuditLog: mockWriteAuditLog,
}))

vi.mock('@/lib/db', () => ({
    prisma: {
        ...mockTx,
        $transaction: vi.fn(async (fn: (tx: typeof mockTx) => unknown) =>
            fn(mockTx),
        ),
    },
}))

import {
    addMonthsUtc,
    computeCalibrationStatus,
    formatCalibrationDateShort,
    inferFrequencyMonths,
    parseDateOnlyUtc,
} from '@/lib/domain/calibration'
import {
    GET as listInstruments,
    POST as createInstrument,
} from '@/app/api/calibration/route'
import {
    PATCH as updateInstrument,
    DELETE as deleteInstrument,
} from '@/app/api/calibration/[id]/route'
import { POST as createCalibrationLog } from '@/app/api/calibration/[id]/logs/route'

function makeSession(role: Role) {
    return {
        userId: 7,
        email: `${role.toLowerCase()}@moto-food.com`,
        fullName: `${role} User`,
        role,
        department: role === 'SUPER_ADMIN' ? 'ALL' : role,
        mustChangePassword: false,
        tokenVersion: 1,
    }
}

describe('Calibration Domain Helpers', () => {
    it('infers frequency months from Thai and English labels', () => {
        expect(inferFrequencyMonths('1 ปี')).toBe(12)
        expect(inferFrequencyMonths('2 ปี')).toBe(24)
        expect(inferFrequencyMonths('6 เดือน')).toBe(6)
        expect(inferFrequencyMonths('3 เดือน')).toBe(3)
        expect(inferFrequencyMonths('ทุกเดือน')).toBe(1)
        expect(inferFrequencyMonths('monthly')).toBe(1)
        expect(inferFrequencyMonths('yearly')).toBe(12)
        expect(inferFrequencyMonths('ตามใช้งาน')).toBeNull()
    })

    it('adds months in UTC with end-of-month clamping (including leap years)', () => {
        const jan31NonLeap = parseDateOnlyUtc('2026-01-31')
        expect(
            addMonthsUtc(jan31NonLeap, 1).toISOString().slice(0, 10),
        ).toBe('2026-02-28')

        const jan31Leap = parseDateOnlyUtc('2024-01-31')
        expect(addMonthsUtc(jan31Leap, 1).toISOString().slice(0, 10)).toBe(
            '2024-02-29',
        )

        const jun30 = parseDateOnlyUtc('2026-06-30')
        expect(addMonthsUtc(jun30, 12).toISOString().slice(0, 10)).toBe(
            '2027-06-30',
        )
    })

    it('formats FM-MNT-004 dates as D-Mon-YYYY', () => {
        expect(formatCalibrationDateShort('2026-04-01T00:00:00.000Z')).toBe(
            '1-Apr-2026',
        )
        expect(formatCalibrationDateShort('2027-06-30T00:00:00.000Z')).toBe(
            '30-Jun-2027',
        )
        expect(formatCalibrationDateShort(null)).toBe('—')
    })

    it('computes calibration status accurately relative to today', () => {
        const now = new Date('2026-12-22T12:00:00.000Z')

        expect(
            computeCalibrationStatus(
                { scheduleType: 'DATE', nextDueAt: '2026-12-20', active: true },
                now,
            ),
        ).toEqual({ status: 'OVERDUE', daysRemaining: -2 })

        expect(
            computeCalibrationStatus(
                { scheduleType: 'DATE', nextDueAt: '2027-01-10', active: true },
                now,
            ),
        ).toEqual({ status: 'DUE_SOON', daysRemaining: 19 })

        expect(
            computeCalibrationStatus(
                { scheduleType: 'DATE', nextDueAt: '2027-04-01', active: true },
                now,
            ),
        ).toEqual({ status: 'OK', daysRemaining: 100 })

        expect(
            computeCalibrationStatus(
                { scheduleType: 'TEXT', nextDueAt: null, active: true },
                now,
            ),
        ).toEqual({ status: 'SCHEDULE', daysRemaining: null })

        expect(
            computeCalibrationStatus(
                { scheduleType: 'DATE', nextDueAt: '2026-12-01', active: false },
                now,
            ),
        ).toEqual({ status: 'INACTIVE', daysRemaining: null })
    })
})

describe('Calibration API Routes & RBAC', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('GET /api/calibration returns enriched rows and status summary', async () => {
        mockRequireActiveSession.mockResolvedValue(makeSession('STORE'))
        mockTx.calibrationInstrument.findMany.mockResolvedValue([
            {
                id: 1,
                sortOrder: 1,
                instrumentName: 'Thermometer',
                location: 'ผลิต',
                serialNo: 'GA-003',
                frequencyLabel: '1 ปี',
                frequencyMonths: 12,
                scheduleType: 'DATE',
                lastCalibratedAt: new Date('2026-06-30T00:00:00.000Z'),
                nextDueAt: new Date('2099-06-30T00:00:00.000Z'),
                lastCalibratedText: null,
                nextDueText: null,
                note: null,
                active: true,
                _count: { logs: 1 },
                logs: [],
            },
            {
                id: 2,
                sortOrder: 2,
                instrumentName: 'นาฬิกาจับเวลา',
                location: 'จุดกรองไขมัน',
                serialNo: 'TM-002',
                frequencyLabel: 'ทุกเดือน',
                frequencyMonths: 1,
                scheduleType: 'TEXT',
                lastCalibratedAt: null,
                nextDueAt: null,
                lastCalibratedText: 'สัปดาห์แรกของเดือน',
                nextDueText: 'สัปดาห์แรกของเดือน',
                note: null,
                active: true,
                _count: { logs: 0 },
                logs: [],
            },
        ])

        const res = await listInstruments(
            new Request('http://localhost/api/calibration'),
        )
        expect(res.status).toBe(200)
        const json = await res.json()
        expect(json.ok).toBe(true)
        expect(json.data.summary.total).toBe(2)
        expect(json.data.summary.ok).toBe(1)
        expect(json.data.summary.routine).toBe(1)
        expect(json.data.instruments[0].calibrationStatus).toBe('OK')
        expect(json.data.instruments[1].calibrationStatus).toBe('SCHEDULE')
    })

    it('denies POST /api/calibration for STORE (403) and allows PRODUCTION', async () => {
        mockRequireActiveSession.mockResolvedValueOnce(makeSession('STORE'))
        const deniedRes = await createInstrument(
            new Request('http://localhost/api/calibration', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    instrumentName: 'Scale',
                    location: 'Store',
                    serialNo: 'SC-999',
                    frequencyLabel: '1 ปี',
                    scheduleType: 'DATE',
                }),
            }),
        )
        expect(deniedRes.status).toBe(403)

        mockRequireActiveSession.mockResolvedValueOnce(
            makeSession('PRODUCTION'),
        )
        mockTx.calibrationInstrument.findUnique.mockResolvedValueOnce(null)
        mockTx.calibrationInstrument.aggregate.mockResolvedValueOnce({
            _max: { sortOrder: 8 },
        })
        mockTx.calibrationInstrument.create.mockResolvedValueOnce({
            id: 9,
            sortOrder: 9,
            instrumentName: 'Scale',
            location: 'Store',
            serialNo: 'SC-999',
            frequencyLabel: '1 ปี',
            frequencyMonths: 12,
            scheduleType: 'DATE',
            lastCalibratedAt: new Date('2026-05-01T00:00:00.000Z'),
            nextDueAt: new Date('2027-05-01T00:00:00.000Z'),
            lastCalibratedText: null,
            nextDueText: null,
            note: null,
            active: true,
        })
        mockTx.calibrationLog.create.mockResolvedValueOnce({ id: 101 })
        mockTx.calibrationInstrument.findUniqueOrThrow.mockResolvedValueOnce({
            id: 9,
            sortOrder: 9,
            instrumentName: 'Scale',
            location: 'Store',
            serialNo: 'SC-999',
            frequencyLabel: '1 ปี',
            frequencyMonths: 12,
            scheduleType: 'DATE',
            lastCalibratedAt: new Date('2026-05-01T00:00:00.000Z'),
            nextDueAt: new Date('2027-05-01T00:00:00.000Z'),
            lastCalibratedText: null,
            nextDueText: null,
            note: null,
            active: true,
            _count: { logs: 1 },
            logs: [],
        })

        const okRes = await createInstrument(
            new Request('http://localhost/api/calibration', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    instrumentName: 'Scale',
                    location: 'Store',
                    serialNo: 'SC-999',
                    frequencyLabel: '1 ปี',
                    scheduleType: 'DATE',
                    lastCalibratedAt: '2026-05-01',
                }),
            }),
        )
        expect(okRes.status).toBe(201)
        const okJson = await okRes.json()
        expect(okJson.data.instrument.sortOrder).toBe(9)
        // Verify auto-computed nextDueAt (+12 months)
        const createArg = mockTx.calibrationInstrument.create.mock.calls[0][0]
        expect(createArg.data.nextDueAt.toISOString().slice(0, 10)).toBe(
            '2027-05-01',
        )
        expect(mockTx.calibrationLog.create).toHaveBeenCalledTimes(1)
        expect(mockWriteAuditLog).toHaveBeenCalledTimes(1)
    })

    it('POST /api/calibration returns 409 on duplicate serialNo', async () => {
        mockRequireActiveSession.mockResolvedValue(makeSession('QA'))
        mockTx.calibrationInstrument.findUnique.mockResolvedValue({ id: 4 })

        const res = await createInstrument(
            new Request('http://localhost/api/calibration', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    instrumentName: 'Thermometer',
                    location: 'ผลิต',
                    serialNo: 'GA-003',
                    frequencyLabel: '1 ปี',
                    scheduleType: 'DATE',
                }),
            }),
        )
        expect(res.status).toBe(409)
        const json = await res.json()
        expect(json.error.code).toBe('DUPLICATE_SERIAL_NO')
    })

    it('PATCH and DELETE /api/calibration/[id] update/remove instrument with audit log', async () => {
        mockRequireActiveSession.mockResolvedValue(makeSession('QA'))
        mockTx.calibrationInstrument.findUnique.mockResolvedValue({
            id: 4,
            sortOrder: 4,
            instrumentName: 'Thermometer',
            location: 'ผลิต',
            serialNo: 'GA-003',
            frequencyLabel: '1 ปี',
            frequencyMonths: 12,
            scheduleType: 'DATE',
            lastCalibratedAt: new Date('2026-06-30T00:00:00.000Z'),
            nextDueAt: new Date('2027-06-30T00:00:00.000Z'),
            lastCalibratedText: null,
            nextDueText: null,
            note: null,
            active: true,
            _count: { logs: 1 },
        })
        mockTx.calibrationInstrument.update.mockResolvedValue({
            id: 4,
            sortOrder: 4,
            instrumentName: 'Digital Thermometer',
            location: 'ผลิต',
            serialNo: 'GA-003',
            frequencyLabel: '1 ปี',
            frequencyMonths: 12,
            scheduleType: 'DATE',
            lastCalibratedAt: new Date('2026-06-30T00:00:00.000Z'),
            nextDueAt: new Date('2027-06-30T00:00:00.000Z'),
            lastCalibratedText: null,
            nextDueText: null,
            note: null,
            active: true,
            _count: { logs: 1 },
            logs: [],
        })

        const patchRes = await updateInstrument(
            new Request('http://localhost/api/calibration/4', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    instrumentName: 'Digital Thermometer',
                    reason: 'Updated name',
                }),
            }),
            { params: Promise.resolve({ id: '4' }) },
        )
        expect(patchRes.status).toBe(200)
        expect(mockWriteAuditLog).toHaveBeenCalledWith(
            mockTx,
            expect.objectContaining({
                action: 'UPDATE',
                entityType: 'CalibrationInstrument',
                reason: 'Updated name',
            }),
        )

        mockTx.calibrationInstrument.delete.mockResolvedValue({ id: 4 })
        const delRes = await deleteInstrument(
            new Request('http://localhost/api/calibration/4', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: 'Retired' }),
            }),
            { params: Promise.resolve({ id: '4' }) },
        )
        expect(delRes.status).toBe(200)
        expect(mockWriteAuditLog).toHaveBeenCalledWith(
            mockTx,
            expect.objectContaining({
                action: 'DELETE',
                entityType: 'CalibrationInstrument',
                reason: 'Retired',
            }),
        )
    })

    it('POST /api/calibration/[id]/logs updates instrument schedule on PASS', async () => {
        mockRequireActiveSession.mockResolvedValue(makeSession('QA'))
        mockTx.calibrationInstrument.findUnique.mockResolvedValue({
            id: 4,
            serialNo: 'GA-003',
            frequencyLabel: '1 ปี',
            frequencyMonths: 12,
            scheduleType: 'DATE',
            active: true,
        })
        mockTx.calibrationLog.create.mockResolvedValue({
            id: 55,
            instrumentId: 4,
            calibratedAt: new Date('2027-06-25T00:00:00.000Z'),
            nextDueAt: new Date('2028-06-25T00:00:00.000Z'),
            result: 'PASS',
        })
        mockTx.calibrationInstrument.update.mockResolvedValue({
            id: 4,
        })
        mockTx.calibrationInstrument.findUniqueOrThrow.mockResolvedValue({
            id: 4,
            sortOrder: 4,
            instrumentName: 'Thermometer',
            location: 'ผลิต',
            serialNo: 'GA-003',
            frequencyLabel: '1 ปี',
            frequencyMonths: 12,
            scheduleType: 'DATE',
            lastCalibratedAt: new Date('2027-06-25T00:00:00.000Z'),
            nextDueAt: new Date('2028-06-25T00:00:00.000Z'),
            lastCalibratedText: null,
            nextDueText: null,
            note: null,
            active: true,
            _count: { logs: 2 },
            logs: [],
        })

        const res = await createCalibrationLog(
            new Request('http://localhost/api/calibration/4/logs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    calibratedAt: '2027-06-25',
                    result: 'PASS',
                    certificateNo: 'CERT-2027-01',
                    updateInstrumentSchedule: true,
                }),
            }),
            { params: Promise.resolve({ id: '4' }) },
        )

        expect(res.status).toBe(201)
        const updateArg = mockTx.calibrationInstrument.update.mock.calls[0][0]
        expect(updateArg.data.lastCalibratedAt.toISOString().slice(0, 10)).toBe(
            '2027-06-25',
        )
        expect(updateArg.data.nextDueAt.toISOString().slice(0, 10)).toBe(
            '2028-06-25',
        )
    })
})
