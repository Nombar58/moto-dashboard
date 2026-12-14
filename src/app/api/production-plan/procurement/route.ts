import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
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
    CreateProcurementSchema,
    DeleteProcurementSchema,
    ListProcurementQuerySchema,
    UpdateProcurementSchema,
} from '@/lib/validators/production-plan'

const PROCUREMENT_INCLUDE = {
    plan: {
        select: { planNo: true, planDate: true, status: true },
    },
    rawMaterial: {
        select: { sku: true, name: true },
    },
    supplier: {
        select: { code: true, name: true },
    },
} satisfies Prisma.RmProcurementPlanInclude

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'read')

        const url = new URL(req.url)
        const query = ListProcurementQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            planNo: url.searchParams.get('planNo') || undefined,
            status: url.searchParams.get('status') || undefined,
            rawMaterialSku:
                url.searchParams.get('rawMaterialSku') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.RmProcurementPlanWhereInput = {}
        if (query.planNo) {
            where.planNo = query.planNo
        }
        if (query.status) {
            where.status = query.status
        }
        if (query.rawMaterialSku) {
            where.rawMaterialSku = query.rawMaterialSku
        }
        if (query.search) {
            where.OR = [
                { planNo: { contains: query.search } },
                { rawMaterialSku: { contains: query.search } },
                { supplierCode: { contains: query.search } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [rows, total] = await Promise.all([
            prisma.rmProcurementPlan.findMany({
                where,
                include: PROCUREMENT_INCLUDE,
                orderBy: [{ expectedArrivalDate: 'asc' }, { id: 'asc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.rmProcurementPlan.count({ where }),
        ])

        return apiOk(rows, {
            page: query.page,
            pageSize: query.pageSize,
            total,
        })
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateProcurementSchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            const plan = await tx.productionPlan.findUnique({
                where: { planNo: parsed.planNo },
                select: { planNo: true },
            })
            if (!plan) {
                throw new NotFoundError(
                    `Production plan ${parsed.planNo} not found`,
                )
            }

            await assertPlanMasterReferencesTx(tx, {
                rawMaterialSkus: [parsed.rawMaterialSku],
                supplierCodes: [parsed.supplierCode],
            })

            const saved = await tx.rmProcurementPlan.create({
                data: {
                    planNo: parsed.planNo,
                    rawMaterialSku: parsed.rawMaterialSku,
                    supplierCode: parsed.supplierCode ?? null,
                    expectedArrivalDate: parsed.expectedArrivalDate,
                    plannedKg: parsed.plannedKg,
                    status: parsed.status,
                    linkedReceivingNo: parsed.linkedReceivingNo ?? null,
                },
                include: PROCUREMENT_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'RmProcurementPlan',
                entityId: String(saved.id),
                after: saved,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'write')

        const raw = await parseJsonBody(req)
        const parsed = UpdateProcurementSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.rmProcurementPlan.findUnique({
                where: { id: parsed.id },
            })
            if (!existing) {
                throw new NotFoundError(
                    `RM procurement plan #${parsed.id} not found`,
                )
            }

            await assertPlanMasterReferencesTx(tx, {
                rawMaterialSkus: parsed.rawMaterialSku
                    ? [parsed.rawMaterialSku]
                    : [],
                supplierCodes:
                    parsed.supplierCode !== undefined
                        ? [parsed.supplierCode]
                        : [],
            })

            const saved = await tx.rmProcurementPlan.update({
                where: { id: parsed.id },
                data: {
                    ...(parsed.rawMaterialSku !== undefined
                        ? { rawMaterialSku: parsed.rawMaterialSku }
                        : {}),
                    ...(parsed.supplierCode !== undefined
                        ? { supplierCode: parsed.supplierCode }
                        : {}),
                    ...(parsed.expectedArrivalDate !== undefined
                        ? { expectedArrivalDate: parsed.expectedArrivalDate }
                        : {}),
                    ...(parsed.plannedKg !== undefined
                        ? { plannedKg: parsed.plannedKg }
                        : {}),
                    ...(parsed.status !== undefined
                        ? { status: parsed.status }
                        : {}),
                    ...(parsed.linkedReceivingNo !== undefined
                        ? { linkedReceivingNo: parsed.linkedReceivingNo }
                        : {}),
                },
                include: PROCUREMENT_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'RmProcurementPlan',
                entityId: String(existing.id),
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'write')

        const url = new URL(req.url)
        const queryId = url.searchParams.get('id')
        const rawBody = await parseOptionalJsonBody(req)
        const merged = {
            ...rawBody,
            ...(rawBody.id === undefined && queryId ? { id: queryId } : {}),
        }
        const parsed = DeleteProcurementSchema.parse(merged)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.rmProcurementPlan.findUnique({
                where: { id: parsed.id },
            })
            if (!existing) {
                throw new NotFoundError(
                    `RM procurement plan #${parsed.id} not found`,
                )
            }

            await tx.rmProcurementPlan.delete({
                where: { id: parsed.id },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'RmProcurementPlan',
                entityId: String(existing.id),
                before: existing,
                reason: parsed.reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, id: parsed.id })
    } catch (err) {
        return handleApiError(err)
    }
}
