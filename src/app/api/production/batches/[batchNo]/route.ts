import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parseOptionalJsonBody,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { assertTimestampChain, round3 } from '@/lib/domain/fifo'
import {
    assertActiveTankTx,
    assertBatchDeletableTx,
    assertFinishGoodDownstreamConsistencyTx,
    BATCH_INCLUDE,
    computeBatchYieldMetrics,
    getMaxIssuedAt,
} from '@/lib/domain/production'
import {
    ProductionAuditReasonBodySchema,
    UpdateBatchSchema,
} from '@/lib/validators/production'

interface RouteContext {
    params: Promise<{ batchNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'read')

        const { batchNo } = await context.params
        const batch = await prisma.batch.findUnique({
            where: { batchNo },
            include: BATCH_INCLUDE,
        })

        if (!batch) {
            throw new NotFoundError(`Batch ${batchNo} not found`)
        }

        const metrics = computeBatchYieldMetrics({
            issues: batch.requisition?.issues ?? [],
            returns: batch.requisition?.returns ?? [],
            oilKg: batch.finishGood ? Number(batch.finishGood.oilKg) : null,
        })

        return apiOk({
            ...batch,
            ...metrics,
        })
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const { batchNo } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdateBatchSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.batch.findUnique({
                where: { batchNo },
                include: BATCH_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Batch ${batchNo} not found`)
            }

            if (parsed.tankCode && parsed.tankCode !== existing.tankCode) {
                await assertActiveTankTx(
                    tx,
                    parsed.tankCode,
                    'be assigned to a batch',
                )
            }

            const nextStartedAt =
                parsed.startedAt !== undefined
                    ? parsed.startedAt
                    : existing.startedAt
            const nextEndedAt =
                parsed.endedAt !== undefined
                    ? parsed.endedAt
                    : existing.endedAt

            if (nextStartedAt && nextEndedAt) {
                assertTimestampChain([
                    {
                        label: 'endedAt >= startedAt',
                        before: nextStartedAt,
                        after: nextEndedAt,
                    },
                ])
            }

            const maxIssuedAt = getMaxIssuedAt(
                existing.requisition?.issues ?? [],
            )
            if (nextStartedAt && maxIssuedAt) {
                assertTimestampChain([
                    {
                        label: 'startedAt >= max(requisitionIssues.issuedAt)',
                        before: maxIssuedAt,
                        after: nextStartedAt,
                    },
                ])
            }

            if (
                existing.finishGood &&
                (parsed.startedAt !== undefined ||
                    parsed.endedAt !== undefined)
            ) {
                const fgStartedAt =
                    nextStartedAt ?? existing.finishGood.startedAt
                const fgEndedAt = nextEndedAt ?? existing.finishGood.endedAt

                await assertFinishGoodDownstreamConsistencyTx(tx, {
                    batchNo,
                    startedAt: fgStartedAt,
                    endedAt: fgEndedAt,
                    oilKg: Number(existing.finishGood.oilKg),
                    cracklingKg: Number(existing.finishGood.cracklingKg),
                })

                const updatedFg = await tx.finishGood.update({
                    where: { batchNo },
                    data: {
                        startedAt: fgStartedAt,
                        endedAt: fgEndedAt,
                    },
                })

                await writeAuditLog(tx, {
                    userId: session.userId,
                    action: AuditAction.UPDATE,
                    entityType: 'FinishGood',
                    entityId: batchNo,
                    before: existing.finishGood,
                    after: updatedFg,
                    reason: parsed.reason,
                    ipAddress: ip,
                })
            }

            const saved = await tx.batch.update({
                where: { batchNo },
                data: {
                    ...(parsed.batchDate !== undefined
                        ? { batchDate: parsed.batchDate }
                        : {}),
                    ...(parsed.batchType !== undefined
                        ? { batchType: parsed.batchType }
                        : {}),
                    ...(parsed.hotOilTempC !== undefined
                        ? { hotOilTempC: parsed.hotOilTempC }
                        : {}),
                    ...(parsed.renderingTempC !== undefined
                        ? { renderingTempC: parsed.renderingTempC }
                        : {}),
                    ...(parsed.source !== undefined
                        ? { source: parsed.source }
                        : {}),
                    ...(parsed.ref !== undefined ? { ref: parsed.ref } : {}),
                    ...(parsed.tankCode !== undefined
                        ? { tankCode: parsed.tankCode }
                        : {}),
                    ...(parsed.initialOilKg !== undefined
                        ? { initialOilKg: round3(parsed.initialOilKg) }
                        : {}),
                    ...(parsed.startedAt !== undefined
                        ? { startedAt: parsed.startedAt }
                        : {}),
                    ...(parsed.endedAt !== undefined
                        ? { endedAt: parsed.endedAt }
                        : {}),
                    ...(parsed.note !== undefined ? { note: parsed.note } : {}),
                },
                include: BATCH_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Batch',
                entityId: batchNo,
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            const metrics = computeBatchYieldMetrics({
                issues: saved.requisition?.issues ?? [],
                returns: saved.requisition?.returns ?? [],
                oilKg: saved.finishGood ? Number(saved.finishGood.oilKg) : null,
            })

            return {
                ...saved,
                ...metrics,
            }
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const { batchNo } = await context.params
        if (!batchNo || !batchNo.trim()) {
            throw new BadRequestError('Batch number is required', 'INVALID_ID')
        }

        const raw = await parseOptionalJsonBody(req)
        const { reason } = ProductionAuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        let deletedRequisitionNo: string | null = null

        await prisma.$transaction(async (tx) => {
            const existing = await tx.batch.findUnique({
                where: { batchNo },
                include: BATCH_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Batch ${batchNo} not found`)
            }

            await assertBatchDeletableTx(tx, batchNo)

            await tx.batch.delete({ where: { batchNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Batch',
                entityId: batchNo,
                before: existing,
                reason,
                ipAddress: ip,
            })

            const reqRow = existing.requisition
            const hasMovements =
                (reqRow?.issues?.length ?? 0) > 0 ||
                (reqRow?.returns?.length ?? 0) > 0
            if (reqRow && !hasMovements) {
                await tx.requisition.delete({
                    where: { requisitionNo: existing.requisitionNo },
                })
                await writeAuditLog(tx, {
                    userId: session.userId,
                    action: AuditAction.DELETE,
                    entityType: 'Requisition',
                    entityId: existing.requisitionNo,
                    before: reqRow,
                    reason: `Auto-deleted with batch ${batchNo}: ${reason}`,
                    ipAddress: ip,
                })
                deletedRequisitionNo = existing.requisitionNo
            }
        })

        return apiOk({ deleted: true, batchNo, deletedRequisitionNo })
    } catch (err) {
        return handleApiError(err)
    }
}
