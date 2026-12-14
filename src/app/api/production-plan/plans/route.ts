import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { assertPlanMasterReferencesTx } from '@/lib/domain/production-plan-refs'
import { nextDocumentNo } from '@/lib/domain/sequence'
import {
    CreatePlanSchema,
    ListPlansQuerySchema,
} from '@/lib/validators/production-plan'

export const PLAN_INCLUDE = {
    creator: {
        select: { id: true, fullName: true, email: true },
    },
    items: {
        orderBy: [{ plannedBatchDate: 'asc' }, { id: 'asc' }],
        include: {
            salesOrder: {
                select: { soNumber: true, customerCode: true, status: true },
            },
            linkedBatch: {
                select: {
                    batchNo: true,
                    batchDate: true,
                    requisitionNo: true,
                    batchType: true,
                },
            },
        },
    },
    procurementPlans: {
        orderBy: [{ expectedArrivalDate: 'asc' }, { id: 'asc' }],
        include: {
            rawMaterial: {
                select: { sku: true, name: true },
            },
            supplier: {
                select: { code: true, name: true },
            },
        },
    },
} satisfies Prisma.ProductionPlanInclude

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'read')

        const url = new URL(req.url)
        const query = ListPlansQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            status: url.searchParams.get('status') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.ProductionPlanWhereInput = {}
        if (query.status) {
            where.status = query.status
        }
        if (query.search) {
            where.OR = [
                { planNo: { contains: query.search } },
                { note: { contains: query.search } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [plans, total] = await Promise.all([
            prisma.productionPlan.findMany({
                where,
                include: PLAN_INCLUDE,
                orderBy: [{ planDate: 'desc' }, { planNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.productionPlan.count({ where }),
        ])

        return apiOk(plans, {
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
        const parsed = CreatePlanSchema.parse(raw)
        const ip = getClientIp(req)

        const createdPlan = await prisma.$transaction(async (tx) => {
            await assertPlanMasterReferencesTx(tx, {
                soNumbers: parsed.items.map((item) => item.soNumber),
                rawMaterialSkus: parsed.procurementPlans.map(
                    (proc) => proc.rawMaterialSku,
                ),
                supplierCodes: parsed.procurementPlans.map(
                    (proc) => proc.supplierCode,
                ),
            })

            const planNo = await nextDocumentNo(tx, 'PLAN', parsed.planDate)

            const created = await tx.productionPlan.create({
                data: {
                    planNo,
                    planDate: parsed.planDate,
                    targetYieldPct: parsed.targetYieldPct,
                    status: parsed.status,
                    note: parsed.note ?? null,
                    createdBy: session.userId,
                    ...(parsed.items.length > 0
                        ? {
                              items: {
                                  create: parsed.items.map((item) => ({
                                      soNumber: item.soNumber,
                                      targetDeliveryDate:
                                          item.targetDeliveryDate,
                                      plannedBatchDate: item.plannedBatchDate,
                                      neededOilKg: item.neededOilKg,
                                      plannedRmKg: item.plannedRmKg,
                                      status: item.status ?? 'PLANNED',
                                  })),
                              },
                          }
                        : {}),
                    ...(parsed.procurementPlans.length > 0
                        ? {
                              procurementPlans: {
                                  create: parsed.procurementPlans.map((proc) => ({
                                      rawMaterialSku: proc.rawMaterialSku,
                                      supplierCode: proc.supplierCode ?? null,
                                      expectedArrivalDate:
                                          proc.expectedArrivalDate,
                                      plannedKg: proc.plannedKg,
                                      status: proc.status ?? 'PLANNED',
                                      linkedReceivingNo:
                                          proc.linkedReceivingNo ?? null,
                                  })),
                              },
                          }
                        : {}),
                },
                include: PLAN_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'ProductionPlan',
                entityId: planNo,
                after: created,
                ipAddress: ip,
            })

            return created
        })

        return apiOk(createdPlan, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
