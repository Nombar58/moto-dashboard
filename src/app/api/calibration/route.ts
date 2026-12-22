import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    ConflictError,
    handleApiError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    addMonthsUtc,
    computeCalibrationStatus,
    inferFrequencyMonths,
    parseDateOnlyUtc,
} from '@/lib/domain/calibration'
import { CreateCalibrationInstrumentSchema } from '@/lib/validators/calibration'

function serializeInstrument<
    T extends {
        scheduleType: 'DATE' | 'TEXT'
        nextDueAt: Date | null
        active: boolean
    },
>(instrument: T, now: Date) {
    const computed = computeCalibrationStatus(
        {
            scheduleType: instrument.scheduleType,
            nextDueAt: instrument.nextDueAt,
            active: instrument.active,
        },
        now,
    )
    return {
        ...instrument,
        calibrationStatus: computed.status,
        daysRemaining: computed.daysRemaining,
    }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'read')

        const instruments = await prisma.calibrationInstrument.findMany({
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            include: {
                _count: { select: { logs: true } },
                logs: {
                    orderBy: [{ calibratedAt: 'desc' }, { id: 'desc' }],
                    take: 1,
                },
            },
        })

        const now = new Date()
        const enriched = instruments.map((inst) => serializeInstrument(inst, now))

        const summary = enriched.reduce(
            (acc, item) => {
                acc.total += 1
                if (item.active) {
                    acc.active += 1
                }
                switch (item.calibrationStatus) {
                    case 'OK':
                        acc.ok += 1
                        break
                    case 'DUE_SOON':
                        acc.dueSoon += 1
                        break
                    case 'OVERDUE':
                        acc.overdue += 1
                        break
                    case 'SCHEDULE':
                        acc.routine += 1
                        break
                    case 'INACTIVE':
                        acc.inactive += 1
                        break
                }
                return acc
            },
            {
                total: 0,
                active: 0,
                ok: 0,
                dueSoon: 0,
                overdue: 0,
                routine: 0,
                inactive: 0,
            },
        )

        return apiOk({ instruments: enriched, summary })
    } catch (error) {
        return handleApiError(error)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'write')

        const body = CreateCalibrationInstrumentSchema.parse(
            await parseJsonBody(req),
        )
        const ipAddress = getClientIp(req)
        const now = new Date()

        const created = await prisma.$transaction(async (tx) => {
            const existing = await tx.calibrationInstrument.findUnique({
                where: { serialNo: body.serialNo },
                select: { id: true },
            })
            if (existing) {
                throw new ConflictError(
                    `หมายเลขเครื่อง (Serial No.) "${body.serialNo}" มีอยู่ในทะเบียนแล้ว`,
                    'DUPLICATE_SERIAL_NO',
                    { serialNo: body.serialNo },
                )
            }

            let sortOrder = body.sortOrder
            if (sortOrder === undefined) {
                const maxSort = await tx.calibrationInstrument.aggregate({
                    _max: { sortOrder: true },
                })
                sortOrder = (maxSort._max.sortOrder ?? 0) + 1
            }

            const frequencyMonths =
                body.frequencyMonths !== undefined
                    ? body.frequencyMonths
                    : inferFrequencyMonths(body.frequencyLabel)

            const lastCalibratedAt = body.lastCalibratedAt
                ? parseDateOnlyUtc(body.lastCalibratedAt)
                : null

            let nextDueAt = body.nextDueAt
                ? parseDateOnlyUtc(body.nextDueAt)
                : null

            if (
                body.scheduleType === 'DATE' &&
                lastCalibratedAt &&
                !nextDueAt &&
                frequencyMonths &&
                frequencyMonths > 0
            ) {
                nextDueAt = addMonthsUtc(lastCalibratedAt, frequencyMonths)
            }

            const instrument = await tx.calibrationInstrument.create({
                data: {
                    sortOrder,
                    instrumentName: body.instrumentName,
                    location: body.location,
                    serialNo: body.serialNo,
                    frequencyLabel: body.frequencyLabel,
                    frequencyMonths,
                    scheduleType: body.scheduleType,
                    lastCalibratedAt:
                        body.scheduleType === 'DATE' ? lastCalibratedAt : null,
                    nextDueAt: body.scheduleType === 'DATE' ? nextDueAt : null,
                    lastCalibratedText:
                        body.scheduleType === 'TEXT'
                            ? (body.lastCalibratedText ?? null)
                            : null,
                    nextDueText:
                        body.scheduleType === 'TEXT'
                            ? (body.nextDueText ?? null)
                            : null,
                    note: body.note ?? null,
                    active: body.active,
                },
            })

            if (body.scheduleType === 'DATE' && lastCalibratedAt) {
                await tx.calibrationLog.create({
                    data: {
                        instrumentId: instrument.id,
                        calibratedAt: lastCalibratedAt,
                        nextDueAt,
                        result: 'PASS',
                        note: 'Initial registration',
                        recordedByUserId: session.userId,
                    },
                })
            }

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'CalibrationInstrument',
                entityId: String(instrument.id),
                after: {
                    id: instrument.id,
                    sortOrder: instrument.sortOrder,
                    instrumentName: instrument.instrumentName,
                    location: instrument.location,
                    serialNo: instrument.serialNo,
                    frequencyLabel: instrument.frequencyLabel,
                    scheduleType: instrument.scheduleType,
                },
                ipAddress,
            })

            return tx.calibrationInstrument.findUniqueOrThrow({
                where: { id: instrument.id },
                include: {
                    _count: { select: { logs: true } },
                    logs: {
                        orderBy: [{ calibratedAt: 'desc' }, { id: 'desc' }],
                        take: 1,
                    },
                },
            })
        })

        return apiOk(
            { instrument: serializeInstrument(created, now) },
            undefined,
            201,
        )
    } catch (error) {
        return handleApiError(error)
    }
}
