import { AuditAction, QaStage } from '@prisma/client'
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
    parsePositiveIntParam,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { round2, syncAffectedCoasForLotTx } from '@/lib/domain/coa'
import {
    assertInspectionDeletableTx,
    assertInspectionTimestampsTx,
    evaluateQaInspectionResult,
    QA_INSPECTION_INCLUDE,
    resolveInspectionSourceTx,
    resolveQaSpecTx,
} from '@/lib/domain/qa'
import {
    QaAuditReasonBodySchema,
    UpdateQaInspectionSchema,
} from '@/lib/validators/qa'

interface RouteContext {
    params: Promise<{ id: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'read')

        const { id: rawId } = await context.params
        const id = parsePositiveIntParam(rawId, 'inspection id')

        const inspection = await prisma.qaInspection.findUnique({
            where: { id },
            include: QA_INSPECTION_INCLUDE,
        })

        if (!inspection) {
            throw new NotFoundError(`QA inspection #${id} not found`)
        }

        return apiOk(inspection)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'write')

        const { id: rawId } = await context.params
        const id = parsePositiveIntParam(rawId, 'inspection id')

        const raw = await parseJsonBody(req)
        const parsed = UpdateQaInspectionSchema.parse(raw)
        const ip = getClientIp(req)
        const now = new Date()

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.qaInspection.findUnique({
                where: { id },
                include: QA_INSPECTION_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`QA inspection #${id} not found`)
            }

            const { sourceAt } = await resolveInspectionSourceTx(tx, {
                lotNo: existing.lotNo,
                stage: existing.stage,
            })

            const nextInspectedAt = parsed.inspectedAt ?? existing.inspectedAt

            await assertInspectionTimestampsTx(tx, {
                sourceAt,
                inspectedAt: nextInspectedAt,
                now,
                retestOfId: existing.retestOfId,
                childRetests: existing.retests,
            })

            const spec =
                parsed.specCode !== undefined || parsed.specVersion !== undefined
                    ? await resolveQaSpecTx(tx, {
                          stage: existing.stage,
                          specCode: parsed.specCode ?? existing.specCode,
                          specVersion:
                              parsed.specVersion ?? existing.specVersion,
                      })
                    : await resolveQaSpecTx(tx, {
                          stage: existing.stage,
                          specCode: existing.specCode,
                          specVersion: existing.specVersion,
                      })

            let nextFfaPct =
                existing.ffaPct != null ? round2(Number(existing.ffaPct)) : null
            let nextMcPct =
                existing.mcPct != null ? round2(Number(existing.mcPct)) : null
            let nextMoisturePct =
                existing.moisturePct != null
                    ? round2(Number(existing.moisturePct))
                    : null

            if (existing.stage === QaStage.CRACKLING) {
                nextFfaPct = null
                nextMcPct = null
                if (parsed.moisturePct !== undefined) {
                    if (parsed.moisturePct === null) {
                        throw new BadRequestError(
                            'moisturePct cannot be null for CRACKLING inspection',
                            'INVALID_QA_METRICS',
                        )
                    }
                    nextMoisturePct = round2(parsed.moisturePct)
                }
            } else {
                nextMoisturePct = null
                if (parsed.ffaPct !== undefined) {
                    if (parsed.ffaPct === null) {
                        throw new BadRequestError(
                            'ffaPct cannot be null for oil inspection',
                            'INVALID_QA_METRICS',
                        )
                    }
                    nextFfaPct = round2(parsed.ffaPct)
                }
                if (parsed.mcPct !== undefined) {
                    if (parsed.mcPct === null) {
                        throw new BadRequestError(
                            'mcPct cannot be null for oil inspection',
                            'INVALID_QA_METRICS',
                        )
                    }
                    nextMcPct = round2(parsed.mcPct)
                }
            }

            const nextResult = evaluateQaInspectionResult(spec, {
                stage: existing.stage,
                ffaPct: nextFfaPct,
                mcPct: nextMcPct,
                moisturePct: nextMoisturePct,
            })

            const saved = await tx.qaInspection.update({
                where: { id },
                data: {
                    inspectedAt: nextInspectedAt,
                    specCode: spec.specCode,
                    specVersion: spec.specVersion,
                    ffaPct: nextFfaPct,
                    mcPct: nextMcPct,
                    moisturePct: nextMoisturePct,
                    result: nextResult,
                },
                include: QA_INSPECTION_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'QaInspection',
                entityId: String(id),
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            await syncAffectedCoasForLotTx(tx, {
                lotNo: existing.lotNo,
                stage: existing.stage,
                userId: session.userId,
                ipAddress: ip,
                reason: `Auto-sync COA from QA inspection #${id} update: ${parsed.reason}`,
            })

            return saved
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'write')

        const { id: rawId } = await context.params
        const id = parsePositiveIntParam(rawId, 'inspection id')

        const raw = await parseOptionalJsonBody(req)
        const { reason } = QaAuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.qaInspection.findUnique({
                where: { id },
                include: QA_INSPECTION_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`QA inspection #${id} not found`)
            }

            await assertInspectionDeletableTx(tx, id)

            await tx.qaInspection.delete({ where: { id } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'QaInspection',
                entityId: String(id),
                before: existing,
                reason,
                ipAddress: ip,
            })

            await syncAffectedCoasForLotTx(tx, {
                lotNo: existing.lotNo,
                stage: existing.stage,
                userId: session.userId,
                ipAddress: ip,
                reason: `Auto-sync COA after deleting QA inspection #${id}: ${reason}`,
            })
        })

        return apiOk({ deleted: true, id })
    } catch (err) {
        return handleApiError(err)
    }
}
