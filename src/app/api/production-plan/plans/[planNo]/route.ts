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
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { assertPlanMasterReferencesTx } from '@/lib/domain/production-plan-refs'
import {
    DeletePlanSchema,
    UpdatePlanSchema,
} from '@/lib/validators/production-plan'
import { PLAN_INCLUDE } from '../route'

interface RouteContext {
    params: Promise<{ planNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'read')

        const { planNo } = await context.params
        const plan = await prisma.productionPlan.findUnique({
            where: { planNo },
            include: PLAN_INCLUDE,
        })

        if (!plan) {
            throw new NotFoundError(`Production plan ${planNo} not found`)
        }

        return apiOk(plan)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'write')

        const { planNo } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdatePlanSchema.parse(raw)
        const ip = getClientIp(req)

        const updatedPlan = await prisma.$transaction(async (tx) => {
            const existing = await tx.productionPlan.findUnique({
                where: { planNo },
                include: PLAN_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Production plan ${planNo} not found`)
            }

            if (parsed.items !== undefined) {
                await assertPlanMasterReferencesTx(tx, {
                    soNumbers: parsed.items.map((item) => item.soNumber),
                })

                const existingById = new Map(
                    existing.items.map((item) => [item.id, item]),
                )
                const incomingIds = new Set(
                    parsed.items
                        .map((item) => item.id)
                        .filter((id): id is number => typeof id === 'number'),
                )

                const removedConverted = existing.items.filter(
                    (item) =>
                        item.linkedBatchNo !== null &&
                        !incomingIds.has(item.id),
                )
                if (removedConverted.length > 0) {
                    throw new ConflictError(
                        'Cannot remove plan items already converted to production batches',
                        'ALREADY_CONVERTED',
                        {
                            itemIds: removedConverted.map((item) => item.id),
                        },
                    )
                }

                const toDeleteIds = existing.items
                    .filter(
                        (item) =>
                            item.linkedBatchNo === null &&
                            !incomingIds.has(item.id),
                    )
                    .map((item) => item.id)

                if (toDeleteIds.length > 0) {
                    await tx.productionPlanItem.deleteMany({
                        where: { planNo, id: { in: toDeleteIds } },
                    })
                }

                for (const item of parsed.items) {
                    if (item.id !== undefined) {
                        const prev = existingById.get(item.id)
                        if (!prev) {
                            throw new NotFoundError(
                                `Plan item #${item.id} not found on ${planNo}`,
                            )
                        }
                        if (prev.linkedBatchNo !== null) {
                            continue
                        }
                        await tx.productionPlanItem.update({
                            where: { id: item.id },
                            data: {
                                soNumber: item.soNumber,
                                targetDeliveryDate: item.targetDeliveryDate,
                                plannedBatchDate: item.plannedBatchDate,
                                neededOilKg: item.neededOilKg,
                                plannedRmKg: item.plannedRmKg,
                                ...(item.status !== undefined
                                    ? { status: item.status }
                                    : {}),
                            },
                        })
                    } else {
                        await tx.productionPlanItem.create({
                            data: {
                                planNo,
                                soNumber: item.soNumber,
                                targetDeliveryDate: item.targetDeliveryDate,
                                plannedBatchDate: item.plannedBatchDate,
                                neededOilKg: item.neededOilKg,
                                plannedRmKg: item.plannedRmKg,
                                status: item.status ?? 'PLANNED',
                            },
                        })
                    }
                }
            }

            const saved = await tx.productionPlan.update({
                where: { planNo },
                data: {
                    ...(parsed.planDate !== undefined
                        ? { planDate: parsed.planDate }
                        : {}),
                    ...(parsed.targetYieldPct !== undefined
                        ? { targetYieldPct: parsed.targetYieldPct }
                        : {}),
                    ...(parsed.status !== undefined
                        ? { status: parsed.status }
                        : {}),
                    ...(parsed.note !== undefined ? { note: parsed.note } : {}),
                },
                include: PLAN_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'ProductionPlan',
                entityId: planNo,
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(updatedPlan)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'write')

        const { planNo } = await context.params
        const raw = await parseOptionalJsonBody(req)
        const { reason } = DeletePlanSchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.productionPlan.findUnique({
                where: { planNo },
                include: PLAN_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Production plan ${planNo} not found`)
            }

            const convertedItems = existing.items.filter(
                (item) => item.linkedBatchNo !== null,
            )
            if (convertedItems.length > 0) {
                throw new ConflictError(
                    'Cannot delete production plan with items already converted to batches',
                    'PLAN_HAS_CONVERTED_ITEMS',
                    {
                        batches: convertedItems.map(
                            (item) => item.linkedBatchNo,
                        ),
                    },
                )
            }

            await tx.productionPlan.delete({
                where: { planNo },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'ProductionPlan',
                entityId: planNo,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, planNo })
    } catch (err) {
        return handleApiError(err)
    }
}
