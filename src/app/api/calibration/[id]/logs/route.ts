import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError, NotFoundError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parsePositiveIntParam,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    addMonthsUtc,
    computeCalibrationStatus,
    inferFrequencyMonths,
    parseDateOnlyUtc,
} from '@/lib/domain/calibration'
import { CreateCalibrationLogSchema } from '@/lib/validators/calibration'

interface RouteContext {
    params: Promise<{ id: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'read')

        const { id: rawId } = await context.params
        const instrumentId = parsePositiveIntParam(rawId, 'instrument ID')

        const exists = await prisma.calibrationInstrument.findUnique({
            where: { id: instrumentId },
            select: { id: true },
        })
        if (!exists) {
            throw new NotFoundError('Instrument not found', { id: instrumentId })
        }

        const logs = await prisma.calibrationLog.findMany({
            where: { instrumentId },
            orderBy: [{ calibratedAt: 'desc' }, { id: 'desc' }],
            include: {
                recordedBy: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                    },
                },
            },
        })

        return apiOk({ logs })
    } catch (error) {
        return handleApiError(error)
    }
}

export async function POST(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'write')

        const { id: rawId } = await context.params
        const instrumentId = parsePositiveIntParam(rawId, 'instrument ID')

        const body = CreateCalibrationLogSchema.parse(await parseJsonBody(req))
        const ipAddress = getClientIp(req)
        const now = new Date()

        const result = await prisma.$transaction(async (tx) => {
            const instrument = await tx.calibrationInstrument.findUnique({
                where: { id: instrumentId },
            })
            if (!instrument) {
                throw new NotFoundError('Instrument not found', {
                    id: instrumentId,
                })
            }

            const calibratedAt = parseDateOnlyUtc(body.calibratedAt)
            const freqMonths =
                instrument.frequencyMonths ??
                inferFrequencyMonths(instrument.frequencyLabel)

            let resolvedNextDueAt: Date | null = null
            if (body.nextDueAt) {
                resolvedNextDueAt = parseDateOnlyUtc(body.nextDueAt)
            } else if (
                instrument.scheduleType === 'DATE' &&
                freqMonths &&
                freqMonths > 0
            ) {
                resolvedNextDueAt = addMonthsUtc(calibratedAt, freqMonths)
            }

            const log = await tx.calibrationLog.create({
                data: {
                    instrumentId,
                    calibratedAt,
                    nextDueAt: resolvedNextDueAt,
                    result: body.result,
                    certificateNo: body.certificateNo ?? null,
                    calibratedBy: body.calibratedBy ?? null,
                    note: body.note ?? null,
                    recordedByUserId: session.userId,
                },
                include: {
                    recordedBy: {
                        select: {
                            id: true,
                            fullName: true,
                            email: true,
                        },
                    },
                },
            })

            let updatedInstrument = instrument
            if (body.updateInstrumentSchedule && body.result === 'PASS') {
                if (instrument.scheduleType === 'DATE') {
                    updatedInstrument = await tx.calibrationInstrument.update({
                        where: { id: instrumentId },
                        data: {
                            lastCalibratedAt: calibratedAt,
                            ...(resolvedNextDueAt
                                ? { nextDueAt: resolvedNextDueAt }
                                : {}),
                        },
                    })
                } else {
                    updatedInstrument = await tx.calibrationInstrument.update({
                        where: { id: instrumentId },
                        data: {
                            lastCalibratedAt: calibratedAt,
                        },
                    })
                }
            }

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'CalibrationLog',
                entityId: String(log.id),
                after: {
                    instrumentId,
                    serialNo: instrument.serialNo,
                    calibratedAt,
                    nextDueAt: resolvedNextDueAt,
                    result: body.result,
                    certificateNo: body.certificateNo ?? null,
                    updatedSchedule:
                        body.updateInstrumentSchedule && body.result === 'PASS',
                },
                ipAddress,
            })

            const fullInstrument =
                await tx.calibrationInstrument.findUniqueOrThrow({
                    where: { id: updatedInstrument.id },
                    include: {
                        _count: { select: { logs: true } },
                        logs: {
                            orderBy: [{ calibratedAt: 'desc' }, { id: 'desc' }],
                            take: 1,
                        },
                    },
                })

            return { log, fullInstrument }
        })

        const computed = computeCalibrationStatus(
            {
                scheduleType: result.fullInstrument.scheduleType,
                nextDueAt: result.fullInstrument.nextDueAt,
                active: result.fullInstrument.active,
            },
            now,
        )

        return apiOk(
            {
                log: result.log,
                instrument: {
                    ...result.fullInstrument,
                    calibrationStatus: computed.status,
                    daysRemaining: computed.daysRemaining,
                },
            },
            undefined,
            201,
        )
    } catch (error) {
        return handleApiError(error)
    }
}
