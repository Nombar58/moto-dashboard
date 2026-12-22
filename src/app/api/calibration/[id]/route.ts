import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    ConflictError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parseOptionalJsonBody,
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
import {
    CalibrationAuditReasonSchema,
    UpdateCalibrationInstrumentSchema,
} from '@/lib/validators/calibration'

interface RouteContext {
    params: Promise<{ id: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'read')

        const { id: rawId } = await context.params
        const id = parsePositiveIntParam(rawId, 'instrument ID')

        const instrument = await prisma.calibrationInstrument.findUnique({
            where: { id },
            include: {
                _count: { select: { logs: true } },
                logs: {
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
                },
            },
        })

        if (!instrument) {
            throw new NotFoundError('Instrument not found', { id })
        }

        const computed = computeCalibrationStatus({
            scheduleType: instrument.scheduleType,
            nextDueAt: instrument.nextDueAt,
            active: instrument.active,
        })

        return apiOk({
            instrument: {
                ...instrument,
                calibrationStatus: computed.status,
                daysRemaining: computed.daysRemaining,
            },
        })
    } catch (error) {
        return handleApiError(error)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'write')

        const { id: rawId } = await context.params
        const id = parsePositiveIntParam(rawId, 'instrument ID')

        const body = UpdateCalibrationInstrumentSchema.parse(
            await parseJsonBody(req),
        )
        const ipAddress = getClientIp(req)
        const now = new Date()

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.calibrationInstrument.findUnique({
                where: { id },
            })
            if (!existing) {
                throw new NotFoundError('Instrument not found', { id })
            }

            if (body.serialNo && body.serialNo !== existing.serialNo) {
                const duplicate = await tx.calibrationInstrument.findUnique({
                    where: { serialNo: body.serialNo },
                    select: { id: true },
                })
                if (duplicate) {
                    throw new ConflictError(
                        `หมายเลขเครื่อง (Serial No.) "${body.serialNo}" มีอยู่ในทะเบียนแล้ว`,
                        'DUPLICATE_SERIAL_NO',
                        { serialNo: body.serialNo },
                    )
                }
            }

            const nextScheduleType =
                body.scheduleType ?? existing.scheduleType

            const nextFrequencyLabel =
                body.frequencyLabel ?? existing.frequencyLabel

            const nextFrequencyMonths =
                body.frequencyMonths !== undefined
                    ? body.frequencyMonths
                    : body.frequencyLabel !== undefined
                      ? inferFrequencyMonths(nextFrequencyLabel)
                      : existing.frequencyMonths

            const lastCalibratedAt =
                body.lastCalibratedAt !== undefined
                    ? body.lastCalibratedAt
                        ? parseDateOnlyUtc(body.lastCalibratedAt)
                        : null
                    : existing.lastCalibratedAt

            let nextDueAt =
                body.nextDueAt !== undefined
                    ? body.nextDueAt
                        ? parseDateOnlyUtc(body.nextDueAt)
                        : null
                    : existing.nextDueAt

            if (
                nextScheduleType === 'DATE' &&
                lastCalibratedAt &&
                !nextDueAt &&
                nextFrequencyMonths &&
                nextFrequencyMonths > 0
            ) {
                nextDueAt = addMonthsUtc(lastCalibratedAt, nextFrequencyMonths)
            }

            if (
                nextScheduleType === 'DATE' &&
                lastCalibratedAt &&
                nextDueAt &&
                nextDueAt.getTime() < lastCalibratedAt.getTime()
            ) {
                throw new ConflictError(
                    'วันที่ครบกำหนดครั้งถัดไปต้องไม่ก่อนวันที่สอบเทียบล่าสุด',
                    'INVALID_DUE_DATE',
                )
            }

            const saved = await tx.calibrationInstrument.update({
                where: { id },
                data: {
                    ...(body.sortOrder !== undefined
                        ? { sortOrder: body.sortOrder }
                        : {}),
                    ...(body.instrumentName !== undefined
                        ? { instrumentName: body.instrumentName }
                        : {}),
                    ...(body.location !== undefined
                        ? { location: body.location }
                        : {}),
                    ...(body.serialNo !== undefined
                        ? { serialNo: body.serialNo }
                        : {}),
                    ...(body.frequencyLabel !== undefined
                        ? { frequencyLabel: nextFrequencyLabel }
                        : {}),
                    frequencyMonths: nextFrequencyMonths,
                    scheduleType: nextScheduleType,
                    lastCalibratedAt:
                        nextScheduleType === 'DATE' ? lastCalibratedAt : null,
                    nextDueAt: nextScheduleType === 'DATE' ? nextDueAt : null,
                    lastCalibratedText:
                        nextScheduleType === 'TEXT'
                            ? body.lastCalibratedText !== undefined
                                ? body.lastCalibratedText
                                : existing.lastCalibratedText
                            : null,
                    nextDueText:
                        nextScheduleType === 'TEXT'
                            ? body.nextDueText !== undefined
                                ? body.nextDueText
                                : existing.nextDueText
                            : null,
                    ...(body.note !== undefined ? { note: body.note } : {}),
                    ...(body.active !== undefined
                        ? { active: body.active }
                        : {}),
                },
                include: {
                    _count: { select: { logs: true } },
                    logs: {
                        orderBy: [{ calibratedAt: 'desc' }, { id: 'desc' }],
                        take: 1,
                    },
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'CalibrationInstrument',
                entityId: String(id),
                before: {
                    sortOrder: existing.sortOrder,
                    instrumentName: existing.instrumentName,
                    location: existing.location,
                    serialNo: existing.serialNo,
                    frequencyLabel: existing.frequencyLabel,
                    scheduleType: existing.scheduleType,
                    lastCalibratedAt: existing.lastCalibratedAt,
                    nextDueAt: existing.nextDueAt,
                    lastCalibratedText: existing.lastCalibratedText,
                    nextDueText: existing.nextDueText,
                    active: existing.active,
                },
                after: {
                    sortOrder: saved.sortOrder,
                    instrumentName: saved.instrumentName,
                    location: saved.location,
                    serialNo: saved.serialNo,
                    frequencyLabel: saved.frequencyLabel,
                    scheduleType: saved.scheduleType,
                    lastCalibratedAt: saved.lastCalibratedAt,
                    nextDueAt: saved.nextDueAt,
                    lastCalibratedText: saved.lastCalibratedText,
                    nextDueText: saved.nextDueText,
                    active: saved.active,
                },
                reason: body.reason || undefined,
                ipAddress,
            })

            return saved
        })

        const computed = computeCalibrationStatus(
            {
                scheduleType: updated.scheduleType,
                nextDueAt: updated.nextDueAt,
                active: updated.active,
            },
            now,
        )

        return apiOk({
            instrument: {
                ...updated,
                calibrationStatus: computed.status,
                daysRemaining: computed.daysRemaining,
            },
        })
    } catch (error) {
        return handleApiError(error)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'calibration', 'write')

        const { id: rawId } = await context.params
        const id = parsePositiveIntParam(rawId, 'instrument ID')

        const rawBody = await parseOptionalJsonBody(req)
        const body = CalibrationAuditReasonSchema.parse(rawBody ?? {})
        const ipAddress = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.calibrationInstrument.findUnique({
                where: { id },
                include: { _count: { select: { logs: true } } },
            })
            if (!existing) {
                throw new NotFoundError('Instrument not found', { id })
            }

            await tx.calibrationInstrument.delete({ where: { id } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'CalibrationInstrument',
                entityId: String(id),
                before: {
                    sortOrder: existing.sortOrder,
                    instrumentName: existing.instrumentName,
                    location: existing.location,
                    serialNo: existing.serialNo,
                    logCount: existing._count.logs,
                },
                reason: body.reason || undefined,
                ipAddress,
            })
        })

        return apiOk({ deletedId: id })
    } catch (error) {
        return handleApiError(error)
    }
}
