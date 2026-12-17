import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction, Prisma } from '@prisma/client'

const { mockPrisma, state } = vi.hoisted(() => {
    const dbState = {
        users: new Map<number, any>(),
        sequences: new Map<string, number>(),
        salesOrders: new Map<string, any>(),
        rawMaterials: new Map<string, any>(),
        suppliers: new Map<string, any>(),
        tanks: new Map<string, any>(),
        packaging: new Array<any>(),
        consolidations: new Array<any>(),
        tankPutAways: new Array<any>(),
        receivings: new Array<any>(),
        plans: new Map<string, any>(),
        planItems: new Map<number, any>(),
        procurements: new Map<number, any>(),
        requisitions: new Map<string, any>(),
        batches: new Map<string, any>(),
        auditLogs: new Array<any>(),
        nextItemId: 1,
        nextProcId: 1,
    }

    function clone<T>(val: T): T {
        if (val === null || typeof val !== 'object') {
            return val
        }
        if (val instanceof Date) {
            return new Date(val.getTime()) as T
        }
        if (Prisma.Decimal.isDecimal(val)) {
            return new Prisma.Decimal(val.toString()) as T
        }
        if (Array.isArray(val)) {
            return val.map((item) => clone(item)) as T
        }
        const out: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
            out[k] = clone(v)
        }
        return out as T
    }

    function hydratePlan(plan: any) {
        const items = Array.from(dbState.planItems.values())
            .filter((item) => item.planNo === plan.planNo)
            .map((item) => ({
                ...clone(item),
                salesOrder: dbState.salesOrders.get(item.soNumber)
                    ? {
                          soNumber: item.soNumber,
                          customerCode: dbState.salesOrders.get(item.soNumber).customerCode,
                          status: dbState.salesOrders.get(item.soNumber).status,
                      }
                    : null,
                linkedBatch: item.linkedBatchNo
                    ? clone(dbState.batches.get(item.linkedBatchNo) ?? null)
                    : null,
            }))
        const procurementPlans = Array.from(dbState.procurements.values())
            .filter((proc) => proc.planNo === plan.planNo)
            .map((proc) => ({
                ...clone(proc),
                rawMaterial: dbState.rawMaterials.get(proc.rawMaterialSku) ?? null,
                supplier: proc.supplierCode
                    ? (dbState.suppliers.get(proc.supplierCode) ?? null)
                    : null,
            }))
        const creatorUser = plan.createdBy ? dbState.users.get(plan.createdBy) : null
        return {
            ...clone(plan),
            creator: creatorUser
                ? {
                      id: creatorUser.id,
                      fullName: creatorUser.fullName,
                      email: creatorUser.email,
                  }
                : null,
            items,
            procurementPlans,
        }
    }

    const tx = {
        $executeRaw: vi.fn(
            async (strings: TemplateStringsArray, ...values: unknown[]) => {
                const sql = strings.join('?')
                if (sql.includes('INSERT') && sql.includes('document_sequences')) {
                    const prefixDate = String(values[0])
                    if (!dbState.sequences.has(prefixDate)) {
                        dbState.sequences.set(prefixDate, 0)
                    }
                    return 1
                }
                return 0
            },
        ),
        $queryRaw: vi.fn(
            async (strings: TemplateStringsArray, ...values: unknown[]) => {
                const sql = strings.join('?').replace(/\s+/g, ' ').trim()
                if (sql.includes('SELECT last_seq FROM document_sequences')) {
                    const prefixDate = String(values[0])
                    if (!dbState.sequences.has(prefixDate)) {
                        return []
                    }
                    return [{ last_seq: dbState.sequences.get(prefixDate)! }]
                }
                if (sql.includes('FROM production_plan_items')) {
                    const id = Number(values[0])
                    const item = dbState.planItems.get(id)
                    if (!item) {
                        return []
                    }
                    return [
                        {
                            id: item.id,
                            plan_no: item.planNo,
                            so_number: item.soNumber,
                            target_delivery_date: item.targetDeliveryDate,
                            planned_batch_date: item.plannedBatchDate,
                            needed_oil_kg: item.neededOilKg,
                            planned_rm_kg: item.plannedRmKg,
                            linked_batch_no: item.linkedBatchNo,
                            status: item.status,
                        },
                    ]
                }
                return []
            },
        ),
        documentSequence: {
            update: vi.fn(
                async ({
                    where,
                    data,
                }: {
                    where: { prefixDate: string }
                    data: { lastSeq: number }
                }) => {
                    dbState.sequences.set(where.prefixDate, data.lastSeq)
                    return { prefixDate: where.prefixDate, lastSeq: data.lastSeq }
                },
            ),
        },
        salesOrder: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                const list = Array.from(dbState.salesOrders.values())
                if (where?.soNumber?.in) {
                    return list.filter((so) => where.soNumber.in.includes(so.soNumber))
                }
                return list
            }),
        },
        rawMaterial: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                const list = Array.from(dbState.rawMaterials.values())
                if (where?.sku?.in) {
                    return list.filter((rm) => where.sku.in.includes(rm.sku))
                }
                return list
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                return dbState.rawMaterials.get(where.sku) ?? null
            }),
        },
        supplier: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                const list = Array.from(dbState.suppliers.values())
                if (where?.code?.in) {
                    return list.filter((sup) => where.code.in.includes(sup.code))
                }
                return list
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                return dbState.suppliers.get(where.code) ?? null
            }),
        },
        tank: {
            findUnique: vi.fn(async ({ where }: any) => {
                return dbState.tanks.get(where.code) ?? null
            }),
        },
        productionPlan: {
            findUnique: vi.fn(async ({ where }: any) => {
                const plan = dbState.plans.get(where.planNo)
                return plan ? hydratePlan(plan) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.plans.has(data.planNo)) {
                    const err = new Error('Unique constraint') as Error & {
                        name: string
                        code: string
                    }
                    err.name = 'PrismaClientKnownRequestError'
                    err.code = 'P2002'
                    throw err
                }
                const now = new Date()
                const plan = {
                    planNo: data.planNo,
                    planDate: new Date(data.planDate),
                    targetYieldPct: new Prisma.Decimal(data.targetYieldPct),
                    status: data.status ?? 'DRAFT',
                    note: data.note ?? null,
                    createdBy: data.createdBy ?? null,
                    createdAt: now,
                    updatedAt: now,
                }
                dbState.plans.set(plan.planNo, plan)

                const itemsToCreate = data.items?.create ?? []
                for (const itemInput of itemsToCreate) {
                    const id = dbState.nextItemId++
                    dbState.planItems.set(id, {
                        id,
                        planNo: plan.planNo,
                        soNumber: itemInput.soNumber,
                        targetDeliveryDate: new Date(itemInput.targetDeliveryDate),
                        plannedBatchDate: new Date(itemInput.plannedBatchDate),
                        neededOilKg: new Prisma.Decimal(itemInput.neededOilKg),
                        plannedRmKg: new Prisma.Decimal(itemInput.plannedRmKg),
                        linkedBatchNo: null,
                        status: itemInput.status ?? 'PLANNED',
                    })
                }

                const procsToCreate = data.procurementPlans?.create ?? []
                for (const procInput of procsToCreate) {
                    const id = dbState.nextProcId++
                    dbState.procurements.set(id, {
                        id,
                        planNo: plan.planNo,
                        rawMaterialSku: procInput.rawMaterialSku,
                        supplierCode: procInput.supplierCode ?? null,
                        expectedArrivalDate: new Date(procInput.expectedArrivalDate),
                        plannedKg: new Prisma.Decimal(procInput.plannedKg),
                        status: procInput.status ?? 'PLANNED',
                        linkedReceivingNo: procInput.linkedReceivingNo ?? null,
                    })
                }

                return hydratePlan(plan)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const plan = dbState.plans.get(where.planNo)
                if (!plan) {
                    const err = new Error('Not found') as Error & {
                        name: string
                        code: string
                    }
                    err.name = 'PrismaClientKnownRequestError'
                    err.code = 'P2025'
                    throw err
                }
                if (data.planDate !== undefined) plan.planDate = new Date(data.planDate)
                if (data.targetYieldPct !== undefined)
                    plan.targetYieldPct = new Prisma.Decimal(data.targetYieldPct)
                if (data.status !== undefined) plan.status = data.status
                if (data.note !== undefined) plan.note = data.note
                plan.updatedAt = new Date()
                return hydratePlan(plan)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const plan = dbState.plans.get(where.planNo)
                if (!plan) {
                    const err = new Error('Not found') as Error & {
                        name: string
                        code: string
                    }
                    err.name = 'PrismaClientKnownRequestError'
                    err.code = 'P2025'
                    throw err
                }
                const snapshot = hydratePlan(plan)
                dbState.plans.delete(where.planNo)
                for (const [id, item] of dbState.planItems.entries()) {
                    if (item.planNo === where.planNo) dbState.planItems.delete(id)
                }
                for (const [id, proc] of dbState.procurements.entries()) {
                    if (proc.planNo === where.planNo) dbState.procurements.delete(id)
                }
                return snapshot
            }),
        },
        productionPlanItem: {
            findUnique: vi.fn(async ({ where }: any) => {
                const item = dbState.planItems.get(where.id)
                return item ? clone(item) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.planItems.values())
                    .filter((item) => !where?.planNo || item.planNo === where.planNo)
                    .map((item) => clone(item))
            }),
            create: vi.fn(async ({ data }: any) => {
                const id = dbState.nextItemId++
                const created = {
                    id,
                    planNo: data.planNo,
                    soNumber: data.soNumber,
                    targetDeliveryDate: new Date(data.targetDeliveryDate),
                    plannedBatchDate: new Date(data.plannedBatchDate),
                    neededOilKg: new Prisma.Decimal(data.neededOilKg),
                    plannedRmKg: new Prisma.Decimal(data.plannedRmKg),
                    linkedBatchNo: data.linkedBatchNo ?? null,
                    status: data.status ?? 'PLANNED',
                }
                dbState.planItems.set(id, created)
                return clone(created)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const item = dbState.planItems.get(where.id)
                if (!item) {
                    const err = new Error('Not found') as Error & {
                        name: string
                        code: string
                    }
                    err.name = 'PrismaClientKnownRequestError'
                    err.code = 'P2025'
                    throw err
                }
                Object.assign(item, {
                    ...(data.soNumber !== undefined ? { soNumber: data.soNumber } : {}),
                    ...(data.targetDeliveryDate !== undefined
                        ? { targetDeliveryDate: new Date(data.targetDeliveryDate) }
                        : {}),
                    ...(data.plannedBatchDate !== undefined
                        ? { plannedBatchDate: new Date(data.plannedBatchDate) }
                        : {}),
                    ...(data.neededOilKg !== undefined
                        ? { neededOilKg: new Prisma.Decimal(data.neededOilKg) }
                        : {}),
                    ...(data.plannedRmKg !== undefined
                        ? { plannedRmKg: new Prisma.Decimal(data.plannedRmKg) }
                        : {}),
                    ...(data.linkedBatchNo !== undefined
                        ? { linkedBatchNo: data.linkedBatchNo }
                        : {}),
                    ...(data.status !== undefined ? { status: data.status } : {}),
                })
                return clone(item)
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                let count = 0
                for (const [id, item] of dbState.planItems.entries()) {
                    const matchPlan = !where?.planNo || item.planNo === where.planNo
                    const matchIdIn = !where?.id?.in || where.id.in.includes(id)
                    if (matchPlan && matchIdIn) {
                        dbState.planItems.delete(id)
                        count++
                    }
                }
                return { count }
            }),
        },
        rmProcurementPlan: {
            findFirst: vi.fn(async ({ where }: any) => {
                const match = Array.from(dbState.procurements.values()).find(
                    (p) => !where?.planNo || p.planNo === where.planNo,
                )
                return match ? clone(match) : null
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                const proc = dbState.procurements.get(where.id)
                return proc ? clone(proc) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                const id = dbState.nextProcId++
                const proc = {
                    id,
                    planNo: data.planNo,
                    rawMaterialSku: data.rawMaterialSku,
                    supplierCode: data.supplierCode ?? null,
                    expectedArrivalDate: new Date(data.expectedArrivalDate),
                    plannedKg: new Prisma.Decimal(data.plannedKg),
                    status: data.status ?? 'PLANNED',
                    linkedReceivingNo: data.linkedReceivingNo ?? null,
                }
                dbState.procurements.set(id, proc)
                return {
                    ...clone(proc),
                    rawMaterial: dbState.rawMaterials.get(proc.rawMaterialSku) ?? null,
                    supplier: proc.supplierCode
                        ? (dbState.suppliers.get(proc.supplierCode) ?? null)
                        : null,
                }
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const proc = dbState.procurements.get(where.id)
                if (!proc) {
                    const err = new Error('Not found') as Error & {
                        name: string
                        code: string
                    }
                    err.name = 'PrismaClientKnownRequestError'
                    err.code = 'P2025'
                    throw err
                }
                Object.assign(proc, {
                    ...(data.rawMaterialSku !== undefined
                        ? { rawMaterialSku: data.rawMaterialSku }
                        : {}),
                    ...(data.supplierCode !== undefined
                        ? { supplierCode: data.supplierCode }
                        : {}),
                    ...(data.expectedArrivalDate !== undefined
                        ? { expectedArrivalDate: new Date(data.expectedArrivalDate) }
                        : {}),
                    ...(data.plannedKg !== undefined
                        ? { plannedKg: new Prisma.Decimal(data.plannedKg) }
                        : {}),
                    ...(data.status !== undefined ? { status: data.status } : {}),
                    ...(data.linkedReceivingNo !== undefined
                        ? { linkedReceivingNo: data.linkedReceivingNo }
                        : {}),
                })
                return {
                    ...clone(proc),
                    rawMaterial: dbState.rawMaterials.get(proc.rawMaterialSku) ?? null,
                    supplier: proc.supplierCode
                        ? (dbState.suppliers.get(proc.supplierCode) ?? null)
                        : null,
                }
            }),
            delete: vi.fn(async ({ where }: any) => {
                const proc = dbState.procurements.get(where.id)
                if (!proc) {
                    const err = new Error('Not found') as Error & {
                        name: string
                        code: string
                    }
                    err.name = 'PrismaClientKnownRequestError'
                    err.code = 'P2025'
                    throw err
                }
                const snap = clone(proc)
                dbState.procurements.delete(where.id)
                return snap
            }),
        },
        receiving: {
            create: vi.fn(async ({ data }: any) => {
                const now = new Date()
                const supplierCreates = data.suppliers?.create ?? []
                const receivingRecord = {
                    lotNo: data.lotNo,
                    receivingNo: data.receivingNo,
                    receivedAt: new Date(data.receivedAt),
                    rawMaterialSku: data.rawMaterialSku,
                    vehicleNo: data.vehicleNo ?? null,
                    grossKg: new Prisma.Decimal(data.grossKg),
                    tareKg: new Prisma.Decimal(data.tareKg ?? 0),
                    netKg: new Prisma.Decimal(data.netKg),
                    remainingKg: new Prisma.Decimal(data.remainingKg),
                    note: data.note ?? null,
                    createdBy: data.createdBy ?? null,
                    createdAt: now,
                    updatedAt: now,
                    rawMaterial: dbState.rawMaterials.get(data.rawMaterialSku) ?? null,
                    suppliers: supplierCreates.map((s: any, idx: number) => ({
                        id: idx + 1,
                        lotNo: data.lotNo,
                        supplierCode: s.supplierCode,
                        billedKg: new Prisma.Decimal(s.billedKg),
                        unitPrice: new Prisma.Decimal(s.unitPrice ?? 0),
                        supplier: dbState.suppliers.get(s.supplierCode) ?? null,
                    })),
                    coldPutAways: [],
                    _count: {
                        requisitionIssues: 0,
                        requisitionReturns: 0,
                    },
                }
                dbState.receivings.push(receivingRecord)
                return clone(receivingRecord)
            }),
        },
        requisition: {
            create: vi.fn(async ({ data }: any) => {
                const now = new Date()
                const reqRecord = {
                    requisitionNo: data.requisitionNo,
                    requestedAt: new Date(data.requestedAt),
                    neededAt: new Date(data.neededAt),
                    rawMaterialSku: data.rawMaterialSku,
                    kg: new Prisma.Decimal(data.kg),
                    note: data.note ?? null,
                    createdBy: data.createdBy ?? null,
                    createdAt: now,
                    updatedAt: now,
                }
                dbState.requisitions.set(reqRecord.requisitionNo, reqRecord)
                return clone(reqRecord)
            }),
        },
        batch: {
            create: vi.fn(async ({ data }: any) => {
                const batchRecord = {
                    batchNo: data.batchNo,
                    batchDate: new Date(data.batchDate),
                    batchType: data.batchType ?? 'NORMAL',
                    requisitionNo: data.requisitionNo,
                    hotOilTempC: null,
                    renderingTempC: null,
                    source: data.source,
                    ref: data.ref ?? null,
                    tankCode: data.tankCode ?? null,
                    initialOilKg: new Prisma.Decimal(data.initialOilKg ?? 0),
                    startedAt: null,
                    endedAt: null,
                    isBackdated: data.isBackdated ?? false,
                    recordedAt: new Date(),
                    note: data.note ?? null,
                    createdBy: data.createdBy ?? null,
                }
                dbState.batches.set(batchRecord.batchNo, batchRecord)
                return clone(batchRecord)
            }),
        },
        auditLog: {
            create: vi.fn(async ({ data }: any) => {
                const entry = {
                    id: dbState.auditLogs.length + 1,
                    ...data,
                    createdAt: new Date(),
                }
                dbState.auditLogs.push(entry)
                return entry
            }),
        },
    }

    const prismaClient = {
        user: {
            findUnique: vi.fn(async ({ where }: any) => {
                return dbState.users.get(where.id) ?? null
            }),
        },
        salesOrder: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.salesOrders.values())
                    .filter((so) => {
                        if (where?.status?.notIn) {
                            return !where.status.notIn.includes(so.status)
                        }
                        return true
                    })
                    .map((so) => clone(so))
            }),
        },
        packaging: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.packaging
                    .filter((pkg) => {
                        if (where?.deliveryItem === null) {
                            return !pkg.hasDeliveryItem
                        }
                        return true
                    })
                    .map((pkg) => clone(pkg))
            }),
        },
        consolidation: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.consolidations
                    .filter((c) => {
                        if (where?.remainingKg?.gt !== undefined) {
                            return Number(c.remainingKg) > where.remainingKg.gt
                        }
                        return true
                    })
                    .map((c) => clone(c))
            }),
        },
        tankPutAway: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.tankPutAways
                    .filter((t) => {
                        if (where?.consolidationSource === null) {
                            return !t.hasConsolidationSource
                        }
                        return true
                    })
                    .map((t) => clone(t))
            }),
        },
        receiving: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.receivings
                    .filter((r) => {
                        if (
                            where?.remainingKg?.gt !== undefined &&
                            !(Number(r.remainingKg) > where.remainingKg.gt)
                        ) {
                            return false
                        }
                        if (
                            where?.rawMaterialSku &&
                            r.rawMaterialSku !== where.rawMaterialSku
                        ) {
                            return false
                        }
                        return true
                    })
                    .map((r) => clone(r))
            }),
        },
        rawMaterial: {
            findMany: vi.fn(async () => Array.from(dbState.rawMaterials.values())),
        },
        supplier: {
            findMany: vi.fn(async () => Array.from(dbState.suppliers.values())),
        },
        productionPlan: {
            findMany: vi.fn(async ({ where, skip = 0, take = 20 }: any = {}) => {
                const filtered = Array.from(dbState.plans.values())
                    .filter((plan) => {
                        if (where?.status && plan.status !== where.status) {
                            return false
                        }
                        if (where?.OR) {
                            const needle = String(
                                where.OR[0]?.planNo?.contains ?? '',
                            ).toLowerCase()
                            return (
                                plan.planNo.toLowerCase().includes(needle) ||
                                (plan.note ?? '').toLowerCase().includes(needle)
                            )
                        }
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(b.planDate).getTime() -
                                new Date(a.planDate).getTime() ||
                            (b.planNo > a.planNo ? 1 : -1),
                    )
                return filtered.slice(skip, skip + take).map(hydratePlan)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.plans.values()).filter((plan) => {
                    if (where?.status && plan.status !== where.status) return false
                    if (where?.OR) {
                        const needle = String(
                            where.OR[0]?.planNo?.contains ?? '',
                        ).toLowerCase()
                        return (
                            plan.planNo.toLowerCase().includes(needle) ||
                            (plan.note ?? '').toLowerCase().includes(needle)
                        )
                    }
                    return true
                }).length
            }),
            findUnique: tx.productionPlan.findUnique,
        },
        rmProcurementPlan: {
            findMany: vi.fn(async ({ where, skip = 0, take = 20 }: any = {}) => {
                const filtered = Array.from(dbState.procurements.values())
                    .filter((proc) => {
                        if (where?.planNo && proc.planNo !== where.planNo) return false
                        if (where?.status && proc.status !== where.status) return false
                        if (
                            where?.rawMaterialSku &&
                            proc.rawMaterialSku !== where.rawMaterialSku
                        )
                            return false
                        return true
                    })
                    .sort((a, b) => a.id - b.id)
                    .map((proc) => ({
                        ...clone(proc),
                        plan: dbState.plans.get(proc.planNo)
                            ? {
                                  planNo: proc.planNo,
                                  planDate: dbState.plans.get(proc.planNo).planDate,
                                  status: dbState.plans.get(proc.planNo).status,
                              }
                            : null,
                        rawMaterial: dbState.rawMaterials.get(proc.rawMaterialSku) ?? null,
                        supplier: proc.supplierCode
                            ? (dbState.suppliers.get(proc.supplierCode) ?? null)
                            : null,
                    }))
                return filtered.slice(skip, skip + take)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.procurements.values()).filter((proc) => {
                    if (where?.planNo && proc.planNo !== where.planNo) return false
                    if (where?.status && proc.status !== where.status) return false
                    if (
                        where?.rawMaterialSku &&
                        proc.rawMaterialSku !== where.rawMaterialSku
                    )
                        return false
                    return true
                }).length
            }),
        },
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
            cb(tx),
        ),
    }

    return { mockPrisma: prismaClient, state: dbState }
})

vi.mock('@/lib/db', () => ({
    prisma: mockPrisma,
}))

import { AUTH_COOKIE_NAME, signSessionJwt } from '@/lib/auth/jwt'
import { POST as simulateMrpPost, GET as simulateMrpGet } from '@/app/api/production-plan/mrp-simulate/route'
import { GET as plansGet, POST as plansPost } from '@/app/api/production-plan/plans/route'
import {
    GET as planGet,
    PATCH as planPatch,
    DELETE as planDelete,
} from '@/app/api/production-plan/plans/[planNo]/route'
import {
    GET as procurementGet,
    POST as procurementPost,
    PATCH as procurementPatch,
    DELETE as procurementDelete,
} from '@/app/api/production-plan/procurement/route'
import { POST as convertBatchPost } from '@/app/api/production-plan/items/[id]/convert-batch/route'

function makeNextRequest(
    url: string,
    init?: {
        method?: string
        body?: unknown
        token?: string
    },
): NextRequest {
    const headers = new Headers()
    if (init?.token) {
        headers.set('cookie', `${AUTH_COOKIE_NAME}=${init.token}`)
    }
    if (init?.body !== undefined) {
        headers.set('content-type', 'application/json')
    }
    return new NextRequest(url, {
        method: init?.method ?? 'GET',
        headers,
        body:
            init?.body === undefined
                ? undefined
                : typeof init.body === 'string'
                  ? init.body
                  : JSON.stringify(init.body),
    })
}

async function signUserToken(userId: number, role: string, department: string) {
    return signSessionJwt({
        userId,
        email: `${role.toLowerCase()}@motofood.co.th`,
        fullName: `${role} User`,
        role: role as any,
        department,
        mustChangePassword: false,
        tokenVersion: 1,
    })
}

function seedBaseState() {
    state.users.clear()
    state.sequences.clear()
    state.salesOrders.clear()
    state.rawMaterials.clear()
    state.suppliers.clear()
    state.tanks.clear()
    state.packaging.length = 0
    state.consolidations.length = 0
    state.tankPutAways.length = 0
    state.receivings.length = 0
    state.plans.clear()
    state.planItems.clear()
    state.procurements.clear()
    state.requisitions.clear()
    state.batches.clear()
    state.auditLogs.length = 0
    state.nextItemId = 1
    state.nextProcId = 1

    const users = [
        { id: 1, role: 'SUPER_ADMIN', department: 'ALL' },
        { id: 2, role: 'PLANNER', department: 'PLANNING' },
        { id: 3, role: 'PURCHASE', department: 'PURCHASE' },
        { id: 4, role: 'QA', department: 'QA' },
        { id: 5, role: 'EXECUTIVE', department: 'EXECUTIVE' },
    ]
    for (const u of users) {
        state.users.set(u.id, {
            ...u,
            email: `${u.role.toLowerCase()}@motofood.co.th`,
            fullName: `${u.role} User`,
            status: 'ACTIVE',
            mustChangePassword: false,
            tokenVersion: 1,
            deletedAt: null,
        })
    }

    state.rawMaterials.set('RM-BEEF-FAT', {
        sku: 'RM-BEEF-FAT',
        name: 'Beef Fat',
        category: 'FAT',
        status: 'ACTIVE',
    })
    state.suppliers.set('TH-MYC', {
        code: 'TH-MYC',
        name: 'MYC Slaughterhouse',
        status: 'ACTIVE',
    })
    state.tanks.set('TANK-01', {
        code: 'TANK-01',
        name: 'Tank 01',
        capacityKg: new Prisma.Decimal(15000),
        active: true,
    })

    state.salesOrders.set('SO-261201-01', {
        soNumber: 'SO-261201-01',
        customerCode: 'CUS-001',
        orderDate: new Date('2026-12-01T00:00:00.000Z'),
        targetDeliveryDate: new Date('2026-12-20T00:00:00.000Z'),
        customerPoRef: 'PO-001',
        status: 'OPEN',
        lines: [
            {
                id: 1,
                soNumber: 'SO-261201-01',
                productSku: 'TALLOW',
                kg: new Prisma.Decimal(5000),
                unitPrice: new Prisma.Decimal(35),
            },
            {
                id: 2,
                soNumber: 'SO-261201-01',
                productSku: 'CRACKLING',
                kg: new Prisma.Decimal(500),
                unitPrice: new Prisma.Decimal(15),
            },
        ],
        deliveries: [
            {
                deliveryNo: 'DN-261205-01',
                items: [
                    {
                        id: 1,
                        packageNo: 'PKG-001',
                        ckLotNo: null,
                        kg: new Prisma.Decimal(1000),
                    },
                    {
                        id: 2,
                        packageNo: null,
                        ckLotNo: 'CK-261205-01',
                        kg: new Prisma.Decimal(200),
                    },
                ],
            },
        ],
    })

    state.packaging.push({
        packageNo: 'PKG-OPEN-01',
        netKg: new Prisma.Decimal(500),
        hasDeliveryItem: false,
    })
    state.packaging.push({
        packageNo: 'PKG-SHIPPED-01',
        netKg: new Prisma.Decimal(900),
        hasDeliveryItem: true,
    })
    state.consolidations.push({
        clLotNo: 'CL-261201-01',
        remainingKg: new Prisma.Decimal(300),
    })
    state.tankPutAways.push({
        lotNo: 'FG-BT-261201-01',
        kg: new Prisma.Decimal(200),
        hasConsolidationSource: false,
    })
    state.tankPutAways.push({
        lotNo: 'FG-BT-261201-02',
        kg: new Prisma.Decimal(800),
        hasConsolidationSource: true,
    })
    state.receivings.push({
        lotNo: 'RM-261201-01',
        rawMaterialSku: 'RM-BEEF-FAT',
        remainingKg: new Prisma.Decimal(1500),
    })
}

describe('Menu 3 Production Plan APIs', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
        seedBaseState()
    })

    afterEach(() => {
        process.env.JWT_SECRET = originalSecret
    })

    describe('RBAC enforcement', () => {
        it('rejects unauthenticated requests with 401 and QA with 403', async () => {
            const unauth = await plansGet(
                makeNextRequest('http://localhost/api/production-plan/plans'),
            )
            expect(unauth.status).toBe(401)

            const qaToken = await signUserToken(4, 'QA', 'QA')
            const qaRead = await plansGet(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    token: qaToken,
                }),
            )
            expect(qaRead.status).toBe(403)

            const qaSim = await simulateMrpGet(
                makeNextRequest(
                    'http://localhost/api/production-plan/mrp-simulate',
                    { token: qaToken },
                ),
            )
            expect(qaSim.status).toBe(403)
        })

        it('allows PURCHASE to read plans/procurement/mrp-simulate but returns 403 on all writes', async () => {
            const purchaseToken = await signUserToken(3, 'PURCHASE', 'PURCHASE')

            const readPlans = await plansGet(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    token: purchaseToken,
                }),
            )
            expect(readPlans.status).toBe(200)

            const readProc = await procurementGet(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    { token: purchaseToken },
                ),
            )
            expect(readProc.status).toBe(200)

            const writePlan = await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        planDate: '2026-12-14T00:00:00.000Z',
                        targetYieldPct: 69.8,
                    },
                }),
            )
            expect(writePlan.status).toBe(403)

            const writeSim = await simulateMrpPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/mrp-simulate',
                    {
                        method: 'POST',
                        token: purchaseToken,
                        body: {},
                    },
                ),
            )
            expect(writeSim.status).toBe(403)

            const writeProc = await procurementPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'POST',
                        token: purchaseToken,
                        body: {
                            planNo: 'PLAN-261214-01',
                            rawMaterialSku: 'RM-BEEF-FAT',
                            expectedArrivalDate: '2026-12-16T00:00:00.000Z',
                            plannedKg: 1000,
                        },
                    },
                ),
            )
            expect(writeProc.status).toBe(403)

            const writeConvert = await convertBatchPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/items/1/convert-batch',
                    {
                        method: 'POST',
                        token: purchaseToken,
                        body: {},
                    },
                ),
                { params: Promise.resolve({ id: '1' }) },
            )
            expect(writeConvert.status).toBe(403)
        })
    })

    describe('POST /api/production-plan/mrp-simulate', () => {
        it('computes open SO backlog, ready oil, RM stock, and runs simulateBackwardMrp', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')

            const res = await simulateMrpPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/mrp-simulate',
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {
                            targetYieldRate: 0.75,
                            batchSizeRmKg: 2500,
                            leadTimeDays: 2,
                            productionLeadDays: 1,
                        },
                    },
                ),
            )

            expect(res.status).toBe(200)
            const json = await res.json()
            expect(json.ok).toBe(true)
            // Open SO oil: 5000 TALLOW - 1000 packaged delivery = 4000 kg (crackling excluded from oil)
            expect(json.data.summary.openSoKg).toBe(4000)
            // Ready oil: 500 unshipped Pkg + 300 Consolidation + 200 unconsolidated TankPutAway = 1000 kg
            expect(json.data.summary.readyOilKg).toBe(1000)
            expect(json.data.summary.currentRmStockKg).toBe(1500)
            // Net oil = 4000 - 1000 = 3000 kg; Required RM at 0.75 = 4000 kg; Shortage = 4000 - 1500 = 2500 kg
            expect(json.data.simulation.netOilToProduceKg).toBe(3000)
            expect(json.data.simulation.requiredRmKg).toBe(4000)
            expect(json.data.simulation.estimatedBatches).toBe(2)
            expect(json.data.simulation.rmNetShortageKg).toBe(2500)
            expect(json.data.simulation.planItems).toHaveLength(1)
            expect(json.data.simulation.procurementSuggestions).toHaveLength(1)
        })

        it('returns 400 VALIDATION_ERROR on invalid simulation parameters', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')
            const res = await simulateMrpPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/mrp-simulate',
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: { targetYieldRate: 1.5 },
                    },
                ),
            )
            expect(res.status).toBe(400)
            const json = await res.json()
            expect(json.ok).toBe(false)
            expect(json.error.code).toBe('VALIDATION_ERROR')
        })
    })

    describe('Plans & Procurement CRUD', () => {
        it('allows PLANNER and SUPER_ADMIN to create, list, update (with audit reason), and delete plans', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')
            const adminToken = await signUserToken(1, 'SUPER_ADMIN', 'ALL')

            // Create plan as PLANNER
            const createRes = await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: plannerToken,
                    body: {
                        planDate: '2026-12-14T03:00:00.000Z',
                        targetYieldPct: 69.8,
                        status: 'DRAFT',
                        note: 'Weekly tallow plan',
                        items: [
                            {
                                soNumber: 'SO-261201-01',
                                targetDeliveryDate: '2026-12-20T00:00:00.000Z',
                                plannedBatchDate: '2026-12-19T00:00:00.000Z',
                                neededOilKg: 3000,
                                plannedRmKg: 4297.994,
                            },
                        ],
                        procurementPlans: [
                            {
                                rawMaterialSku: 'RM-BEEF-FAT',
                                supplierCode: 'TH-MYC',
                                expectedArrivalDate: '2026-12-17T00:00:00.000Z',
                                plannedKg: 2797.994,
                            },
                        ],
                    },
                }),
            )
            expect(createRes.status).toBe(201)
            const createdJson = await createRes.json()
            expect(createdJson.ok).toBe(true)
            expect(createdJson.data.planNo).toBe('PLAN-261214-01')
            expect(createdJson.data.items).toHaveLength(1)
            expect(createdJson.data.procurementPlans).toHaveLength(1)

            // List plans
            const listRes = await plansGet(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    token: adminToken,
                }),
            )
            expect(listRes.status).toBe(200)
            const listJson = await listRes.json()
            expect(listJson.data).toHaveLength(1)

            // PATCH without reason -> 400
            const missingReasonPatch = await planPatch(
                makeNextRequest(
                    'http://localhost/api/production-plan/plans/PLAN-261214-01',
                    {
                        method: 'PATCH',
                        token: adminToken,
                        body: { status: 'CONFIRMED' },
                    },
                ),
                { params: Promise.resolve({ planNo: 'PLAN-261214-01' }) },
            )
            expect(missingReasonPatch.status).toBe(400)

            // PATCH with reason -> 200 + audit log
            const patchRes = await planPatch(
                makeNextRequest(
                    'http://localhost/api/production-plan/plans/PLAN-261214-01',
                    {
                        method: 'PATCH',
                        token: adminToken,
                        body: {
                            status: 'CONFIRMED',
                            note: 'Approved by admin',
                            reason: 'Confirmed weekly schedule',
                        },
                    },
                ),
                { params: Promise.resolve({ planNo: 'PLAN-261214-01' }) },
            )
            expect(patchRes.status).toBe(200)
            const patchJson = await patchRes.json()
            expect(patchJson.data.status).toBe('CONFIRMED')

            // Get single plan
            const getRes = await planGet(
                makeNextRequest(
                    'http://localhost/api/production-plan/plans/PLAN-261214-01',
                    { token: plannerToken },
                ),
                { params: Promise.resolve({ planNo: 'PLAN-261214-01' }) },
            )
            expect(getRes.status).toBe(200)

            // DELETE without reason -> 400
            const badDelete = await planDelete(
                makeNextRequest(
                    'http://localhost/api/production-plan/plans/PLAN-261214-01',
                    {
                        method: 'DELETE',
                        token: plannerToken,
                        body: {},
                    },
                ),
                { params: Promise.resolve({ planNo: 'PLAN-261214-01' }) },
            )
            expect(badDelete.status).toBe(400)

            // DELETE with reason -> 200
            const delRes = await planDelete(
                makeNextRequest(
                    'http://localhost/api/production-plan/plans/PLAN-261214-01',
                    {
                        method: 'DELETE',
                        token: plannerToken,
                        body: { reason: 'Superseded by updated customer order' },
                    },
                ),
                { params: Promise.resolve({ planNo: 'PLAN-261214-01' }) },
            )
            expect(delRes.status).toBe(200)

            const auditActions = state.auditLogs.map((a) => `${a.entityType}:${a.action}`)
            expect(auditActions).toContain('ProductionPlan:CREATE')
            expect(auditActions).toContain('ProductionPlan:UPDATE')
            expect(auditActions).toContain('ProductionPlan:DELETE')
        })

        it('supports full CRUD on /api/production-plan/procurement with audit logging', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')
            const adminToken = await signUserToken(1, 'SUPER_ADMIN', 'ALL')

            await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: plannerToken,
                    body: {
                        planDate: '2026-12-14T03:00:00.000Z',
                        targetYieldPct: 69.8,
                    },
                }),
            )

            const createProc = await procurementPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {
                            planNo: 'PLAN-261214-01',
                            rawMaterialSku: 'RM-BEEF-FAT',
                            supplierCode: 'TH-MYC',
                            expectedArrivalDate: '2026-12-17T00:00:00.000Z',
                            plannedKg: 2500,
                        },
                    },
                ),
            )
            expect(createProc.status).toBe(201)
            const createdProcJson = await createProc.json()
            const procId = createdProcJson.data.id

            const listProc = await procurementGet(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement?planNo=PLAN-261214-01',
                    { token: adminToken },
                ),
            )
            expect(listProc.status).toBe(200)
            const listProcJson = await listProc.json()
            expect(listProcJson.data).toHaveLength(1)

            const patchProc = await procurementPatch(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'PATCH',
                        token: adminToken,
                        body: {
                            id: procId,
                            plannedKg: 3000,
                            status: 'ORDERED',
                            reason: 'Confirmed truck load with TH-MYC',
                        },
                    },
                ),
            )
            expect(patchProc.status).toBe(200)
            const patchedProcJson = await patchProc.json()
            expect(Number(patchedProcJson.data.plannedKg)).toBe(3000)
            expect(patchedProcJson.data.status).toBe('ORDERED')

            const delProc = await procurementDelete(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'DELETE',
                        token: plannerToken,
                        body: {
                            id: procId,
                            reason: 'Removed duplicate procurement line',
                        },
                    },
                ),
            )
            expect(delProc.status).toBe(200)
        })

        it('auto-creates a Store Receiving (RCV + RM lot) when PATCH sets status to RECEIVED and prevents duplicates on re-PATCH', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')

            await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: plannerToken,
                    body: {
                        planDate: '2026-12-17T03:00:00.000Z',
                        targetYieldPct: 69.8,
                    },
                }),
            )

            const createProc = await procurementPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {
                            planNo: 'PLAN-261217-01',
                            rawMaterialSku: 'RM-BEEF-FAT',
                            supplierCode: 'TH-MYC',
                            expectedArrivalDate: '2026-12-19T00:00:00.000Z',
                            plannedKg: 2500,
                            status: 'ORDERED',
                        },
                    },
                ),
            )
            expect(createProc.status).toBe(201)
            const initialReceivingsCount = state.receivings.length
            const procId = (await createProc.json()).data.id
            expect(state.receivings).toHaveLength(initialReceivingsCount)

            const patchReceived = await procurementPatch(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'PATCH',
                        token: plannerToken,
                        body: {
                            id: procId,
                            status: 'RECEIVED',
                            receivedAt: '2026-12-17T04:00:00.000Z',
                            vehicleNo: '82-1234',
                            grossKg: 2600,
                            tareKg: 100,
                            unitPrice: 28.5,
                            reason: 'Truck arrived at factory',
                        },
                    },
                ),
            )
            expect(patchReceived.status).toBe(200)
            const patchJson = await patchReceived.json()
            expect(patchJson.data.status).toBe('RECEIVED')
            expect(patchJson.data.linkedReceivingNo).toMatch(/^RCV-261217-/)
            expect(patchJson.data.createdReceiving).toBeDefined()
            expect(patchJson.data.createdReceiving.receivingNo).toBe(
                patchJson.data.linkedReceivingNo,
            )
            expect(patchJson.data.createdReceiving.lotNo).toMatch(
                /^RM-261217-/,
            )
            expect(Number(patchJson.data.createdReceiving.netKg)).toBe(2500)
            expect(Number(patchJson.data.createdReceiving.remainingKg)).toBe(
                2500,
            )
            expect(patchJson.data.createdReceiving.suppliers).toHaveLength(1)
            expect(
                patchJson.data.createdReceiving.suppliers[0].supplierCode,
            ).toBe('TH-MYC')
            expect(
                Number(patchJson.data.createdReceiving.suppliers[0].billedKg),
            ).toBe(2500)
            expect(
                Number(patchJson.data.createdReceiving.suppliers[0].unitPrice),
            ).toBe(28.5)

            expect(state.receivings).toHaveLength(initialReceivingsCount + 1)
            expect(
                state.auditLogs.some(
                    (log) =>
                        log.entityType === 'Receiving' &&
                        log.action === AuditAction.CREATE &&
                        log.entityId === patchJson.data.createdReceiving.lotNo,
                ),
            ).toBe(true)

            // Re-PATCH on an already-linked RECEIVED row must NOT create a duplicate Receiving
            const rePatch = await procurementPatch(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'PATCH',
                        token: plannerToken,
                        body: {
                            id: procId,
                            plannedKg: 2550,
                            status: 'RECEIVED',
                            reason: 'Adjusted planned kg note after receipt',
                        },
                    },
                ),
            )
            expect(rePatch.status).toBe(200)
            const rePatchJson = await rePatch.json()
            expect(rePatchJson.data.createdReceiving).toBeUndefined()
            expect(rePatchJson.data.linkedReceivingNo).toBe(
                patchJson.data.linkedReceivingNo,
            )
            expect(state.receivings).toHaveLength(initialReceivingsCount + 1)
        })

        it('auto-creates Store Receiving when POST creates procurement directly with status RECEIVED, and rejects invalid net weights', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')

            await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: plannerToken,
                    body: {
                        planDate: '2026-12-17T03:00:00.000Z',
                        targetYieldPct: 69.8,
                    },
                }),
            )

            const initialReceivingsCount = state.receivings.length
            const invalidPost = await procurementPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {
                            planNo: 'PLAN-261217-01',
                            rawMaterialSku: 'RM-BEEF-FAT',
                            supplierCode: 'TH-MYC',
                            expectedArrivalDate: '2026-12-17T00:00:00.000Z',
                            plannedKg: 1000,
                            status: 'RECEIVED',
                            grossKg: 100,
                            tareKg: 100,
                        },
                    },
                ),
            )
            expect(invalidPost.status).toBe(400)
            const invalidJson = await invalidPost.json()
            expect(invalidJson.error?.code).toBe('INVALID_QUANTITY')
            expect(state.receivings).toHaveLength(initialReceivingsCount)

            const directPost = await procurementPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/procurement',
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {
                            planNo: 'PLAN-261217-01',
                            rawMaterialSku: 'RM-BEEF-FAT',
                            supplierCode: 'TH-MYC',
                            expectedArrivalDate: '2026-12-18T00:00:00.000Z',
                            plannedKg: 1800,
                            status: 'RECEIVED',
                            receivedAt: '2026-12-17T05:00:00.000Z',
                        },
                    },
                ),
            )
            expect(directPost.status).toBe(201)
            const directJson = await directPost.json()
            expect(directJson.data.linkedReceivingNo).toMatch(/^RCV-261217-/)
            expect(directJson.data.createdReceiving).toBeDefined()
            expect(Number(directJson.data.createdReceiving.netKg)).toBe(1800)
            expect(state.receivings).toHaveLength(initialReceivingsCount + 1)
        })
    })

    describe('POST /api/production-plan/items/[id]/convert-batch', () => {
        it('atomically creates RQ-* and BT-*, links linkedBatchNo, writes audit logs, and returns 409 ALREADY_CONVERTED on second convert', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')

            const createRes = await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: plannerToken,
                    body: {
                        planDate: '2026-12-14T03:00:00.000Z',
                        targetYieldPct: 69.8,
                        items: [
                            {
                                soNumber: 'SO-261201-01',
                                targetDeliveryDate: '2026-12-20T00:00:00.000Z',
                                plannedBatchDate: '2026-12-19T03:00:00.000Z',
                                neededOilKg: 1750,
                                plannedRmKg: 2500,
                            },
                        ],
                    },
                }),
            )
            const createdPlan = await createRes.json()
            const itemId = createdPlan.data.items[0].id

            const convertRes = await convertBatchPost(
                makeNextRequest(
                    `http://localhost/api/production-plan/items/${itemId}/convert-batch`,
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {
                            rawMaterialSku: 'RM-BEEF-FAT',
                            tankCode: 'TANK-01',
                        },
                    },
                ),
                { params: Promise.resolve({ id: String(itemId) }) },
            )

            expect(convertRes.status).toBe(201)
            const convertJson = await convertRes.json()
            expect(convertJson.ok).toBe(true)
            expect(convertJson.data.requisition.requisitionNo).toBe('RQ-261219-01')
            expect(convertJson.data.batch.batchNo).toBe('BT-261219-01')
            expect(convertJson.data.batch.requisitionNo).toBe('RQ-261219-01')
            expect(convertJson.data.item.linkedBatchNo).toBe('BT-261219-01')
            expect(convertJson.data.item.status).toBe('CONVERTED')

            // Verify audit logs created for Requisition, Batch, and ProductionPlanItem
            const convertedAudits = state.auditLogs.filter(
                (a) =>
                    (a.entityType === 'Requisition' &&
                        a.action === AuditAction.CREATE) ||
                    (a.entityType === 'Batch' && a.action === AuditAction.CREATE) ||
                    (a.entityType === 'ProductionPlanItem' &&
                        a.action === AuditAction.UPDATE),
            )
            expect(convertedAudits).toHaveLength(3)

            // Second convert on same item -> 409 ALREADY_CONVERTED
            const secondConvertRes = await convertBatchPost(
                makeNextRequest(
                    `http://localhost/api/production-plan/items/${itemId}/convert-batch`,
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {},
                    },
                ),
                { params: Promise.resolve({ id: String(itemId) }) },
            )
            expect(secondConvertRes.status).toBe(409)
            const secondJson = await secondConvertRes.json()
            expect(secondJson.ok).toBe(false)
            expect(secondJson.error.code).toBe('ALREADY_CONVERTED')
        })

        it('returns 404 when plan item does not exist', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')
            const res = await convertBatchPost(
                makeNextRequest(
                    'http://localhost/api/production-plan/items/9999/convert-batch',
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {},
                    },
                ),
                { params: Promise.resolve({ id: '9999' }) },
            )
            expect(res.status).toBe(404)
        })

        it('blocks deleting a plan that has converted items (409 PLAN_HAS_CONVERTED_ITEMS) and validates missing SO references', async () => {
            const plannerToken = await signUserToken(2, 'PLANNER', 'PLANNING')

            const badPlanRes = await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: plannerToken,
                    body: {
                        planDate: '2026-12-14T03:00:00.000Z',
                        targetYieldPct: 69.8,
                        items: [
                            {
                                soNumber: 'SO-MISSING-99',
                                targetDeliveryDate: '2026-12-20T00:00:00.000Z',
                                plannedBatchDate: '2026-12-19T00:00:00.000Z',
                                neededOilKg: 1000,
                                plannedRmKg: 1500,
                            },
                        ],
                    },
                }),
            )
            expect(badPlanRes.status).toBe(400)
            const badJson = await badPlanRes.json()
            expect(badJson.error.code).toBe('SALES_ORDER_NOT_FOUND')

            const createRes = await plansPost(
                makeNextRequest('http://localhost/api/production-plan/plans', {
                    method: 'POST',
                    token: plannerToken,
                    body: {
                        planDate: '2026-12-14T03:00:00.000Z',
                        targetYieldPct: 69.8,
                        items: [
                            {
                                soNumber: 'SO-261201-01',
                                targetDeliveryDate: '2026-12-20T00:00:00.000Z',
                                plannedBatchDate: '2026-12-19T03:00:00.000Z',
                                neededOilKg: 1750,
                                plannedRmKg: 2500,
                            },
                        ],
                    },
                }),
            )
            const created = await createRes.json()
            const itemId = created.data.items[0].id
            const planNo = created.data.planNo

            const conv = await convertBatchPost(
                makeNextRequest(
                    `http://localhost/api/production-plan/items/${itemId}/convert-batch`,
                    {
                        method: 'POST',
                        token: plannerToken,
                        body: {},
                    },
                ),
                { params: Promise.resolve({ id: String(itemId) }) },
            )
            expect(conv.status).toBe(201)

            const delBlocked = await planDelete(
                makeNextRequest(
                    `http://localhost/api/production-plan/plans/${planNo}`,
                    {
                        method: 'DELETE',
                        token: plannerToken,
                        body: { reason: 'Try delete converted plan' },
                    },
                ),
                { params: Promise.resolve({ planNo }) },
            )
            expect(delBlocked.status).toBe(409)
            const delBlockedJson = await delBlocked.json()
            expect(delBlockedJson.error.code).toBe('PLAN_HAS_CONVERTED_ITEMS')
        })
    })
})
