import { AuditAction, BatchOilSource } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ConflictError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseOptionalJsonBody,
    parsePositiveIntParam,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { DEFAULT_RAW_MATERIAL_SKU } from '@/lib/domain/mrp'
import { nextDocumentNo } from '@/lib/domain/sequence'
import { ConvertBatchSchema } from '@/lib/validators/production-plan'

interface RouteContext {
    params: Promise<{ id: string }>
}

interface LockedPlanItemRow {
    id: number
    plan_no: string
    so_number: string
    target_delivery_date: Date | string
    planned_batch_date: Date | string
    needed_oil_kg: number | string | { toString(): string }
    planned_rm_kg: number | string | { toString(): string }
    linked_batch_no: string | null
    status: string
}

export async function POST(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'write')

        const { id: rawId } = await context.params
        const itemId = parsePositiveIntParam(rawId, 'plan item ID')

        const rawBody = await parseOptionalJsonBody(req)
        const parsed = ConvertBatchSchema.parse(rawBody)
        const ip = getClientIp(req)

        const result = await prisma.$transaction(async (tx) => {
            const lockedRows = await tx.$queryRaw<LockedPlanItemRow[]>`
                SELECT id, plan_no, so_number, target_delivery_date, planned_batch_date,
                       needed_oil_kg, planned_rm_kg, linked_batch_no, status
                FROM production_plan_items
                WHERE id = ${itemId}
                FOR UPDATE
            `

            if (lockedRows.length === 0) {
                throw new NotFoundError(
                    `Production plan item #${itemId} not found`,
                )
            }

            const locked = lockedRows[0]
            if (locked.linked_batch_no !== null) {
                throw new ConflictError(
                    `Plan item #${itemId} has already been converted to batch ${locked.linked_batch_no}`,
                    'ALREADY_CONVERTED',
                    {
                        itemId,
                        linkedBatchNo: locked.linked_batch_no,
                    },
                )
            }

            if (locked.status === 'CANCELLED') {
                throw new ConflictError(
                    `Cancelled plan item #${itemId} cannot be converted to a batch`,
                    'INVALID_STATUS',
                    { itemId, status: locked.status },
                )
            }

            let rawMaterialSku = parsed.rawMaterialSku
            if (!rawMaterialSku) {
                const relatedProcurement = await tx.rmProcurementPlan.findFirst({
                    where: { planNo: locked.plan_no },
                    orderBy: { id: 'asc' },
                    select: { rawMaterialSku: true },
                })
                rawMaterialSku =
                    relatedProcurement?.rawMaterialSku ??
                    DEFAULT_RAW_MATERIAL_SKU
            }

            const rawMaterial = await tx.rawMaterial.findUnique({
                where: { sku: rawMaterialSku },
                select: { sku: true },
            })
            if (!rawMaterial) {
                throw new BadRequestError(
                    `Raw material SKU ${rawMaterialSku} not found`,
                    'RAW_MATERIAL_NOT_FOUND',
                    { rawMaterialSku },
                )
            }

            if (parsed.tankCode) {
                const tank = await tx.tank.findUnique({
                    where: { code: parsed.tankCode },
                    select: { code: true },
                })
                if (!tank) {
                    throw new BadRequestError(
                        `Tank ${parsed.tankCode} not found`,
                        'TANK_NOT_FOUND',
                        { tankCode: parsed.tankCode },
                    )
                }
            }

            const batchDate =
                parsed.batchDate ?? new Date(locked.planned_batch_date)

            const requisitionNo = await nextDocumentNo(tx, 'RQ', batchDate)
            const batchNo = await nextDocumentNo(tx, 'BT', batchDate)

            const requisition = await tx.requisition.create({
                data: {
                    requisitionNo,
                    requestedAt: new Date(),
                    neededAt: batchDate,
                    rawMaterialSku,
                    kg: Number(locked.planned_rm_kg),
                    note:
                        parsed.note ??
                        `Auto-created from ${locked.plan_no} (${locked.so_number})`,
                    createdBy: session.userId,
                },
            })

            const batch = await tx.batch.create({
                data: {
                    batchNo,
                    batchDate,
                    batchType: parsed.batchType,
                    requisitionNo,
                    source: BatchOilSource.UNKNOWN,
                    ref: locked.plan_no,
                    tankCode: parsed.tankCode ?? null,
                    initialOilKg: 0,
                    isBackdated: false,
                    note:
                        parsed.note ??
                        `Converted from ${locked.plan_no} item #${itemId} (${locked.so_number})`,
                    createdBy: session.userId,
                },
            })

            const beforeItem = {
                id: locked.id,
                planNo: locked.plan_no,
                soNumber: locked.so_number,
                linkedBatchNo: locked.linked_batch_no,
                status: locked.status,
            }

            const updatedItem = await tx.productionPlanItem.update({
                where: { id: itemId },
                data: {
                    linkedBatchNo: batchNo,
                    status: 'CONVERTED',
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Requisition',
                entityId: requisitionNo,
                after: requisition,
                reason: parsed.reason,
                ipAddress: ip,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Batch',
                entityId: batchNo,
                after: batch,
                reason: parsed.reason,
                ipAddress: ip,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'ProductionPlanItem',
                entityId: String(itemId),
                before: beforeItem,
                after: updatedItem,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return {
                item: updatedItem,
                requisition,
                batch,
            }
        })

        return apiOk(result, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
