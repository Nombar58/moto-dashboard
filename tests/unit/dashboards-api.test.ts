import path from 'node:path'
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { Prisma, QaResult, QaStage, Role, UserStatus } from '@prisma/client'
import { parseAuditWorkbook, type ParsedAuditWorkbook } from '@/lib/excel/seed-parser'

const { mockPrisma, dbState } = vi.hoisted(() => {
    const state = {
        users: new Map<number, any>(),
        suppliers: new Map<string, any>(),
        customers: new Map<string, any>(),
        rawMaterials: new Map<string, any>(),
        products: new Map<string, any>(),
        tanks: new Map<string, any>(),
        coldCabinets: new Map<string, any>(),
        qaSpecs: new Array<any>(),
        productionPlans: new Map<string, any>(),
        productionPlanItems: new Array<any>(),
        rmProcurementPlans: new Array<any>(),
        receivings: new Map<string, any>(),
        receivingSuppliers: new Array<any>(),
        coldPutAways: new Array<any>(),
        requisitions: new Map<string, any>(),
        requisitionIssues: new Array<any>(),
        requisitionReturns: new Array<any>(),
        batches: new Map<string, any>(),
        finishGoods: new Map<string, any>(),
        cracklingLots: new Map<string, any>(),
        cracklingSources: new Array<any>(),
        qaInspections: new Array<any>(),
        coaCertificates: new Map<string, any>(),
        tankPutAways: new Map<string, any>(),
        consolidations: new Map<string, any>(),
        consolidationSources: new Array<any>(),
        packaging: new Map<string, any>(),
        salesOrders: new Map<string, any>(),
        salesOrderLines: new Array<any>(),
        deliveries: new Map<string, any>(),
        deliveryItems: new Array<any>(),
    }

    function clone<T>(val: T): T {
        if (val === null || typeof val !== 'object') return val
        if (val instanceof Date) return new Date(val.getTime()) as T
        if (Prisma.Decimal.isDecimal(val)) {
            return new Prisma.Decimal(val.toString()) as T
        }
        if (Array.isArray(val)) return val.map((item) => clone(item)) as T
        const out: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
            out[k] = clone(v)
        }
        return out as T
    }

    function matchesDateFilter(value: Date | null | undefined, filter: any): boolean {
        if (!filter) return true
        if (!value) return false
        const t = new Date(value).getTime()
        if (filter.gte && t < new Date(filter.gte).getTime()) return false
        if (filter.gt && t <= new Date(filter.gt).getTime()) return false
        if (filter.lte && t > new Date(filter.lte).getTime()) return false
        if (filter.lt && t >= new Date(filter.lt).getTime()) return false
        return true
    }

    function matchesStringFilter(value: string | null | undefined, filter: any): boolean {
        if (filter === undefined) return true
        if (typeof filter === 'string') return value === filter
        if (filter === null) return value === null
        if (filter.notIn && Array.isArray(filter.notIn)) {
            return value != null && !filter.notIn.includes(value)
        }
        if (filter.in && Array.isArray(filter.in)) {
            return value != null && filter.in.includes(value)
        }
        if (filter.not !== undefined) {
            return value !== filter.not
        }
        return true
    }

    function hydrateReceiving(r: any) {
        const rawMaterial = state.rawMaterials.get(r.rawMaterialSku) ?? null
        const suppliers = state.receivingSuppliers
            .filter((rs) => rs.lotNo === r.lotNo)
            .map((rs) => ({
                ...clone(rs),
                supplier: state.suppliers.get(rs.supplierCode)
                    ? clone(state.suppliers.get(rs.supplierCode))
                    : null,
            }))
        const coldPutAways = state.coldPutAways
            .filter((pa) => pa.lotNo === r.lotNo)
            .map(clone)
        return {
            ...clone(r),
            rawMaterial: rawMaterial ? clone(rawMaterial) : null,
            suppliers,
            coldPutAways,
        }
    }

    function hydrateSalesOrder(so: any) {
        const customer = state.customers.get(so.customerCode) ?? null
        const lines = state.salesOrderLines
            .filter((l) => l.soNumber === so.soNumber)
            .map((l) => ({
                ...clone(l),
                product: state.products.get(l.productSku)
                    ? clone(state.products.get(l.productSku))
                    : null,
            }))
        const deliveries = Array.from(state.deliveries.values())
            .filter((d) => d.soNumber === so.soNumber)
            .map((d) => ({
                ...clone(d),
                items: state.deliveryItems
                    .filter((it) => it.deliveryNo === d.deliveryNo)
                    .map((it) => ({
                        ...clone(it),
                        packaging: it.packageNo
                            ? clone(state.packaging.get(it.packageNo) ?? null)
                            : null,
                    })),
            }))
        return {
            ...clone(so),
            customer: customer ? clone(customer) : null,
            lines,
            deliveries,
        }
    }

    function hydrateDelivery(d: any) {
        const customer = state.customers.get(d.customerCode) ?? null
        const so = d.soNumber ? state.salesOrders.get(d.soNumber) ?? null : null
        const salesOrder = so ? hydrateSalesOrder(so) : null
        const items = state.deliveryItems
            .filter((it) => it.deliveryNo === d.deliveryNo)
            .map((it) => ({
                ...clone(it),
                packaging: it.packageNo
                    ? clone(state.packaging.get(it.packageNo) ?? null)
                    : null,
                cracklingLot: it.ckLotNo
                    ? clone(state.cracklingLots.get(it.ckLotNo) ?? null)
                    : null,
            }))
        const coaCertificates = Array.from(state.coaCertificates.values())
            .filter((c) => c.deliveryNo === d.deliveryNo)
            .map(clone)
        return {
            ...clone(d),
            customer: customer ? clone(customer) : null,
            salesOrder,
            items,
            coaCertificates,
        }
    }

    const prismaClient = {
        user: {
            findUnique: vi.fn(async ({ where }: any) => {
                if (where?.id !== undefined) {
                    const u = state.users.get(where.id)
                    return u ? clone(u) : null
                }
                if (where?.email !== undefined) {
                    const u = Array.from(state.users.values()).find(
                        (x) => x.email === where.email,
                    )
                    return u ? clone(u) : null
                }
                return null
            }),
        },
        tank: {
            findMany: vi.fn(async () =>
                Array.from(state.tanks.values())
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone),
            ),
        },
        coldCabinet: {
            findMany: vi.fn(async () =>
                Array.from(state.coldCabinets.values())
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone),
            ),
        },
        tankPutAway: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.tankPutAways.values())
                    .filter((tpa) => {
                        const cs = state.consolidationSources.find(
                            (s) => s.lotNo === tpa.lotNo,
                        )
                        if (where?.consolidationSource === null && cs) return false
                        return true
                    })
                    .map((tpa) => {
                        const cs =
                            state.consolidationSources.find(
                                (s) => s.lotNo === tpa.lotNo,
                            ) ?? null
                        return {
                            ...clone(tpa),
                            tank: clone(state.tanks.get(tpa.tankCode) ?? null),
                            consolidationSource: cs ? clone(cs) : null,
                        }
                    })
            }),
        },
        consolidation: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.consolidations.values())
                    .filter((c) => {
                        if (
                            where?.remainingKg?.gt !== undefined &&
                            !(Number(c.remainingKg) > where.remainingKg.gt)
                        ) {
                            return false
                        }
                        return true
                    })
                    .map(clone)
            }),
        },
        coldPutAway: {
            findMany: vi.fn(async () => state.coldPutAways.map(clone)),
        },
        receiving: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.receivings.values())
                    .filter((r) => {
                        if (where?.receivedAt && !matchesDateFilter(r.receivedAt, where.receivedAt)) {
                            return false
                        }
                        if (
                            where?.remainingKg?.gt !== undefined &&
                            !(Number(r.remainingKg) > where.remainingKg.gt)
                        ) {
                            return false
                        }
                        if (where?.rawMaterialSku && r.rawMaterialSku !== where.rawMaterialSku) {
                            return false
                        }
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(a.receivedAt).getTime() -
                                new Date(b.receivedAt).getTime() ||
                            a.lotNo.localeCompare(b.lotNo),
                    )
                    .map(hydrateReceiving)
            }),
        },
        receivingSupplier: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return state.receivingSuppliers
                    .filter((rs) => {
                        if (where?.receiving?.receivedAt) {
                            const rec = state.receivings.get(rs.lotNo)
                            if (!rec || !matchesDateFilter(rec.receivedAt, where.receiving.receivedAt)) {
                                return false
                            }
                        }
                        return true
                    })
                    .map((rs) => ({
                        ...clone(rs),
                        receiving: clone(state.receivings.get(rs.lotNo) ?? null),
                        supplier: clone(state.suppliers.get(rs.supplierCode) ?? null),
                    }))
            }),
        },
        requisition: {
            findMany: vi.fn(async () => {
                return Array.from(state.requisitions.values())
                    .sort(
                        (a, b) =>
                            new Date(a.neededAt).getTime() -
                                new Date(b.neededAt).getTime() ||
                            a.requisitionNo.localeCompare(b.requisitionNo),
                    )
                    .map((req) => ({
                        ...clone(req),
                        rawMaterial: clone(
                            state.rawMaterials.get(req.rawMaterialSku) ?? null,
                        ),
                        issues: state.requisitionIssues
                            .filter((i) => i.requisitionNo === req.requisitionNo)
                            .map(clone),
                        returns: state.requisitionReturns
                            .filter((r) => r.requisitionNo === req.requisitionNo)
                            .map(clone),
                        batch:
                            Array.from(state.batches.values()).find(
                                (b) => b.requisitionNo === req.requisitionNo,
                            ) ?? null,
                    }))
            }),
        },
        requisitionIssue: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return state.requisitionIssues
                    .filter((i) =>
                        where?.issuedAt
                            ? matchesDateFilter(i.issuedAt, where.issuedAt)
                            : true,
                    )
                    .map(clone)
            }),
        },
        requisitionReturn: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return state.requisitionReturns
                    .filter((r) =>
                        where?.at ? matchesDateFilter(r.at, where.at) : true,
                    )
                    .map(clone)
            }),
        },
        batch: {
            findMany: vi.fn(async () => {
                return Array.from(state.batches.values())
                    .sort(
                        (a, b) =>
                            new Date(b.batchDate).getTime() -
                                new Date(a.batchDate).getTime() ||
                            b.batchNo.localeCompare(a.batchNo),
                    )
                    .map((b) => {
                        const req = state.requisitions.get(b.requisitionNo) ?? null
                        const fg = state.finishGoods.get(b.batchNo) ?? null
                        return {
                            ...clone(b),
                            requisition: req
                                ? {
                                      ...clone(req),
                                      rawMaterial: clone(
                                          state.rawMaterials.get(req.rawMaterialSku) ??
                                              null,
                                      ),
                                      issues: state.requisitionIssues
                                          .filter(
                                              (i) => i.requisitionNo === req.requisitionNo,
                                          )
                                          .map(clone),
                                      returns: state.requisitionReturns
                                          .filter(
                                              (r) => r.requisitionNo === req.requisitionNo,
                                          )
                                          .map(clone),
                                  }
                                : null,
                            finishGood: fg ? clone(fg) : null,
                        }
                    })
            }),
        },
        finishGood: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.finishGoods.values())
                    .filter((fg) =>
                        where?.endedAt
                            ? matchesDateFilter(fg.endedAt, where.endedAt)
                            : true,
                    )
                    .map(clone)
            }),
        },
        cracklingLot: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.cracklingLots.values())
                    .filter((ck) => {
                        if (
                            where?.remainingKg?.gt !== undefined &&
                            !(Number(ck.remainingKg) > where.remainingKg.gt)
                        ) {
                            return false
                        }
                        return true
                    })
                    .map((ck) => ({
                        ...clone(ck),
                        product: clone(state.products.get(ck.productSku) ?? null),
                    }))
            }),
        },
        packaging: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.packaging.values())
                    .filter((p) => {
                        const di = state.deliveryItems.find(
                            (it) => it.packageNo === p.packageNo,
                        )
                        if (where?.deliveryItem === null && di) return false
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(a.packagedAt).getTime() -
                                new Date(b.packagedAt).getTime() ||
                            a.packageNo.localeCompare(b.packageNo),
                    )
                    .map(clone)
            }),
        },
        salesOrder: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.salesOrders.values())
                    .filter((so) =>
                        where?.status
                            ? matchesStringFilter(so.status, where.status)
                            : true,
                    )
                    .map(hydrateSalesOrder)
            }),
        },
        delivery: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.deliveries.values())
                    .filter((d) => {
                        if (
                            where?.deliveryDate &&
                            !matchesDateFilter(d.deliveryDate, where.deliveryDate)
                        ) {
                            return false
                        }
                        if (where?.coaCertificates?.none) {
                            const notStatus = where.coaCertificates.none.status?.not
                            const hasBlockingCoa = Array.from(
                                state.coaCertificates.values(),
                            ).some(
                                (c) =>
                                    c.deliveryNo === d.deliveryNo &&
                                    (notStatus ? c.status !== notStatus : true),
                            )
                            if (hasBlockingCoa) return false
                        }
                        return true
                    })
                    .map(hydrateDelivery)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(state.deliveries.values()).filter((d) => {
                    if (where?.coaCertificates?.none) {
                        const notStatus = where.coaCertificates.none.status?.not
                        const hasBlockingCoa = Array.from(
                            state.coaCertificates.values(),
                        ).some(
                            (c) =>
                                c.deliveryNo === d.deliveryNo &&
                                (notStatus ? c.status !== notStatus : true),
                        )
                        if (hasBlockingCoa) return false
                    }
                    return true
                }).length
            }),
        },
        qaInspection: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return state.qaInspections
                    .filter((q) =>
                        where?.inspectedAt
                            ? matchesDateFilter(q.inspectedAt, where.inspectedAt)
                            : true,
                    )
                    .sort(
                        (a, b) =>
                            new Date(a.inspectedAt).getTime() -
                                new Date(b.inspectedAt).getTime() || a.id - b.id,
                    )
                    .map(clone)
            }),
        },
        qaSpec: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return state.qaSpecs
                    .filter((s) =>
                        where?.active !== undefined
                            ? s.active === where.active
                            : true,
                    )
                    .sort(
                        (a, b) =>
                            a.specCode.localeCompare(b.specCode) ||
                            b.specVersion - a.specVersion,
                    )
                    .map(clone)
            }),
        },
        productionPlanItem: {
            findMany: vi.fn(async () => {
                return state.productionPlanItems.map((item) => ({
                    ...clone(item),
                    plan: clone(state.productionPlans.get(item.planNo) ?? null),
                    linkedBatch: item.linkedBatchNo
                        ? {
                              ...clone(state.batches.get(item.linkedBatchNo)),
                              finishGood: clone(
                                  state.finishGoods.get(item.linkedBatchNo) ?? null,
                              ),
                          }
                        : null,
                }))
            }),
        },
        rmProcurementPlan: {
            findMany: vi.fn(async () => {
                return state.rmProcurementPlans.map((p) => ({
                    ...clone(p),
                    rawMaterial: clone(
                        state.rawMaterials.get(p.rawMaterialSku) ?? null,
                    ),
                    supplier: p.supplierCode
                        ? clone(state.suppliers.get(p.supplierCode) ?? null)
                        : null,
                }))
            }),
        },
    }

    return { mockPrisma: prismaClient, dbState: state }
})

vi.mock('@/lib/db', () => ({
    prisma: mockPrisma,
}))

import { AUTH_COOKIE_NAME, signSessionJwt } from '@/lib/auth/jwt'
import {
    getExecutiveDashboardData,
    getDepartmentDashboardData,
} from '@/lib/domain/dashboards'
import { GET as getExecutiveHandler } from '@/app/api/dashboards/executive/route'
import { GET as getDepartmentHandler } from '@/app/api/dashboards/department/[dept]/route'

const REAL_WORKBOOK_PATH = path.resolve(
    process.cwd(),
    '../Mockup_Audit_FIFO.xlsx',
)

let parsedWorkbook: ParsedAuditWorkbook

function clearAllData() {
    dbState.users.clear()
    dbState.suppliers.clear()
    dbState.customers.clear()
    dbState.rawMaterials.clear()
    dbState.products.clear()
    dbState.tanks.clear()
    dbState.coldCabinets.clear()
    dbState.qaSpecs.length = 0
    dbState.productionPlans.clear()
    dbState.productionPlanItems.length = 0
    dbState.rmProcurementPlans.length = 0
    dbState.receivings.clear()
    dbState.receivingSuppliers.length = 0
    dbState.coldPutAways.length = 0
    dbState.requisitions.clear()
    dbState.requisitionIssues.length = 0
    dbState.requisitionReturns.length = 0
    dbState.batches.clear()
    dbState.finishGoods.clear()
    dbState.cracklingLots.clear()
    dbState.cracklingSources.length = 0
    dbState.qaInspections.length = 0
    dbState.coaCertificates.clear()
    dbState.tankPutAways.clear()
    dbState.consolidations.clear()
    dbState.consolidationSources.length = 0
    dbState.packaging.clear()
    dbState.salesOrders.clear()
    dbState.salesOrderLines.length = 0
    dbState.deliveries.clear()
    dbState.deliveryItems.length = 0
}

function seedUsers() {
    const roles: Array<{ id: number; role: Role; department: string }> = [
        { id: 1, role: Role.SUPER_ADMIN, department: 'IT' },
        { id: 2, role: Role.EXECUTIVE, department: 'EXECUTIVE' },
        { id: 3, role: Role.PLANNER, department: 'PLANNING' },
        { id: 4, role: Role.PURCHASE, department: 'PURCHASE' },
        { id: 5, role: Role.STORE, department: 'STORE' },
        { id: 6, role: Role.PRODUCTION, department: 'PRODUCTION' },
        { id: 7, role: Role.QA, department: 'QA' },
    ]
    for (const u of roles) {
        dbState.users.set(u.id, {
            id: u.id,
            email: `${u.role.toLowerCase()}@motofood.local`,
            fullName: u.role,
            role: u.role,
            department: u.department,
            status: UserStatus.ACTIVE,
            mustChangePassword: false,
            tokenVersion: 1,
            deletedAt: null,
        })
    }
}

function loadWorkbookIntoDb(data: ParsedAuditWorkbook) {
    for (const s of data.suppliers) dbState.suppliers.set(s.code, { ...s })
    for (const c of data.customers) dbState.customers.set(c.code, { ...c })
    for (const rm of data.rawMaterials) dbState.rawMaterials.set(rm.sku, { ...rm })
    for (const p of data.products) dbState.products.set(p.sku, { ...p })
    for (const t of data.tanks) {
        dbState.tanks.set(t.code, {
            ...t,
            capacityKg: new Prisma.Decimal(t.capacityKg),
        })
    }
    for (const cab of data.coldCabinets) {
        dbState.coldCabinets.set(cab.code, {
            ...cab,
            minTempC: new Prisma.Decimal(cab.minTempC),
            maxTempC: new Prisma.Decimal(cab.maxTempC),
        })
    }
    for (const rec of data.receivings) {
        dbState.receivings.set(rec.lotNo, {
            ...rec,
            grossKg: new Prisma.Decimal(rec.grossKg),
            tareKg: new Prisma.Decimal(rec.tareKg),
            netKg: new Prisma.Decimal(rec.netKg),
            remainingKg: new Prisma.Decimal(rec.remainingKg),
        })
    }
    for (const rs of data.receivingSuppliers) {
        dbState.receivingSuppliers.push({
            ...rs,
            billedKg: new Prisma.Decimal(rs.billedKg),
            unitPrice: new Prisma.Decimal(rs.unitPrice),
        })
    }
    for (const pa of data.coldPutAways) {
        dbState.coldPutAways.push({
            ...pa,
            kg: new Prisma.Decimal(pa.kg),
        })
    }
    for (const req of data.requisitions) {
        dbState.requisitions.set(req.requisitionNo, {
            ...req,
            kg: new Prisma.Decimal(req.kg),
        })
    }
    for (const iss of data.requisitionIssues) {
        dbState.requisitionIssues.push({
            ...iss,
            kg: new Prisma.Decimal(iss.kg),
        })
    }
    for (const ret of data.requisitionReturns) {
        dbState.requisitionReturns.push({
            ...ret,
            kg: new Prisma.Decimal(ret.kg),
        })
    }
    for (const b of data.batches) {
        dbState.batches.set(b.batchNo, {
            ...b,
            initialOilKg: new Prisma.Decimal(b.initialOilKg),
            isBackdated: false,
            recordedAt: b.batchDate,
        })
    }
    for (const fg of data.finishGoods) {
        dbState.finishGoods.set(fg.batchNo, {
            ...fg,
            oilKg: new Prisma.Decimal(fg.oilKg),
            cracklingKg: new Prisma.Decimal(fg.cracklingKg),
        })
    }
    for (const ck of data.cracklingLots) {
        dbState.cracklingLots.set(ck.ckLotNo, {
            ...ck,
            remainingKg: new Prisma.Decimal(ck.remainingKg),
        })
    }
    for (const cs of data.cracklingSources) {
        dbState.cracklingSources.push({
            ...cs,
            kg: new Prisma.Decimal(cs.kg),
        })
    }
    dbState.qaSpecs.push(
        {
            id: 1,
            specCode: 'FG-OIL',
            specVersion: 1,
            stage: QaStage.POST_PRODUCTION,
            maxFfaPct: new Prisma.Decimal(0.5),
            maxMcPct: new Prisma.Decimal(0.2),
            maxMoisturePct: null,
            active: true,
        },
        {
            id: 2,
            specCode: 'CK-MOIST',
            specVersion: 1,
            stage: QaStage.CRACKLING,
            maxFfaPct: null,
            maxMcPct: null,
            maxMoisturePct: new Prisma.Decimal(10),
            active: true,
        },
    )
    data.qaInspections.forEach((q, idx) => {
        dbState.qaInspections.push({
            id: idx + 1,
            lotNo: q.lotNo,
            stage: q.stage,
            inspectedAt: q.inspectedAt,
            specCode: q.specCode,
            specVersion: q.specVersion,
            ffaPct: q.ffaPct !== null ? new Prisma.Decimal(q.ffaPct) : null,
            mcPct: q.mcPct !== null ? new Prisma.Decimal(q.mcPct) : null,
            moisturePct:
                q.moisturePct !== null ? new Prisma.Decimal(q.moisturePct) : null,
            result: q.result,
            retestOfId: q.retestOfIndex !== null ? q.retestOfIndex + 1 : null,
        })
    })
    for (const tpa of data.tankPutAways) {
        dbState.tankPutAways.set(tpa.lotNo, {
            ...tpa,
            kg: new Prisma.Decimal(tpa.kg),
        })
    }
    for (const cl of data.consolidations) {
        dbState.consolidations.set(cl.clLotNo, {
            ...cl,
            outputKg: new Prisma.Decimal(cl.outputKg),
            remainingKg: new Prisma.Decimal(cl.remainingKg),
        })
    }
    for (const src of data.consolidationSources) {
        dbState.consolidationSources.push({
            ...src,
            kg: new Prisma.Decimal(src.kg),
        })
    }
    for (const pkg of data.packaging) {
        dbState.packaging.set(pkg.packageNo, {
            ...pkg,
            grossKg: new Prisma.Decimal(pkg.grossKg),
            tareKg: new Prisma.Decimal(pkg.tareKg),
            netKg: new Prisma.Decimal(pkg.netKg),
        })
    }
    for (const so of data.salesOrders) {
        dbState.salesOrders.set(so.soNumber, { ...so })
    }
    data.salesOrderLines.forEach((line, idx) => {
        dbState.salesOrderLines.push({
            id: idx + 1,
            ...line,
            kg: new Prisma.Decimal(line.kg),
            unitPrice: new Prisma.Decimal(line.unitPrice),
        })
    })
    for (const del of data.deliveries) {
        dbState.deliveries.set(del.deliveryNo, { ...del })
    }
    data.deliveryItems.forEach((item, idx) => {
        dbState.deliveryItems.push({
            id: idx + 1,
            ...item,
            kg: new Prisma.Decimal(item.kg),
        })
    })
}

async function makeReq(url: string, userId: number | null): Promise<NextRequest> {
    const headers = new Headers()
    if (userId !== null) {
        const user = dbState.users.get(userId)!
        const token = await signSessionJwt({
            userId: user.id,
            email: user.email,
            fullName: user.fullName,
            role: user.role,
            department: user.department,
            mustChangePassword: user.mustChangePassword,
            tokenVersion: user.tokenVersion,
        })
        headers.set('cookie', `${AUTH_COOKIE_NAME}=${token}`)
    }
    return new NextRequest(url, { method: 'GET', headers })
}

describe('Executive & Department Dashboards Service and APIs', () => {
    beforeAll(async () => {
        parsedWorkbook = await parseAuditWorkbook(REAL_WORKBOOK_PATH)
    })

    beforeEach(() => {
        clearAllData()
        seedUsers()
    })

    describe('Empty date range & null/zero safety', () => {
        it('returns null yieldPct / qaPassRatePct (never NaN) and 0 totals on an empty range', async () => {
            const dto = await getExecutiveDashboardData(mockPrisma as any, {
                preset: 'custom',
                from: new Date('2025-01-01T00:00:00+07:00'),
                to: new Date('2025-01-31T23:59:59+07:00'),
            })

            expect(dto.kpis.oilProducedKg).toBe(0)
            expect(dto.kpis.rmIssuedKg).toBe(0)
            expect(dto.kpis.yieldPct).toBeNull()
            expect(Number.isNaN(dto.kpis.yieldPct)).toBe(false)
            expect(dto.kpis.deliveredKg).toBe(0)
            expect(dto.kpis.estimatedRevenueThb).toBe(0)
            expect(dto.kpis.rmPurchasedValueThb).toBe(0)
            expect(dto.kpis.grossSpreadThb).toBe(0)
            expect(dto.kpis.rmColdStockKg).toBe(0)
            expect(dto.kpis.oilTankStockKg).toBe(0)
            expect(dto.kpis.readyPackagingKg).toBe(0)
            expect(dto.kpis.cracklingStockKg).toBe(0)
            expect(dto.kpis.qaPassRatePct).toBeNull()
            expect(Number.isNaN(dto.kpis.qaPassRatePct)).toBe(false)
            expect(dto.kpis.pendingCoaCount).toBe(0)
            expect(dto.kpis.overdueSoCount).toBe(0)
            expect(dto.monthlyFlow).toEqual([])
            expect(dto.weeklyYieldAndFfa).toEqual([])
            expect(dto.topCustomers).toEqual([])
            expect(dto.topSuppliers).toEqual([])
        })

        it('anchors today/week/month/quarter date presets to Asia/Bangkok (UTC+7)', async () => {
            loadWorkbookIntoDb(parsedWorkbook)
            // 2026-06-09T17:00:00.000Z === 2026-06-10T00:00:00+07:00 (Bangkok June 10)
            const now = new Date('2026-06-09T17:30:00.000Z')
            const todayDto = await getExecutiveDashboardData(mockPrisma as any, {
                preset: 'today',
                now,
            })
            expect(todayDto.range.from).toBe('2026-06-09T17:00:00.000Z')
            expect(todayDto.range.to).toBe('2026-06-10T16:59:59.999Z')

            const monthDto = await getExecutiveDashboardData(mockPrisma as any, {
                preset: 'month',
                now,
            })
            expect(monthDto.range.from).toBe('2026-05-31T17:00:00.000Z')
            expect(monthDto.range.to).toBe('2026-06-30T16:59:59.999Z')

            const quarterDto = await getExecutiveDashboardData(mockPrisma as any, {
                preset: 'quarter',
                now,
            })
            expect(quarterDto.range.from).toBe('2026-03-31T17:00:00.000Z')
            expect(quarterDto.range.to).toBe('2026-06-30T16:59:59.999Z')
        })
    })

    describe('Seeded workbook baseline calculations', () => {
        it('computes ~69.79% yield, TANK-01..04 capacities, CS-001..003 stock, Top 5 Customers & Suppliers, QA & COA', async () => {
            loadWorkbookIntoDb(parsedWorkbook)

            const dto = await getExecutiveDashboardData(mockPrisma as any, {
                preset: 'custom',
                from: new Date('2026-01-01T00:00:00+07:00'),
                to: new Date('2026-12-31T23:59:59+07:00'),
                now: new Date('2026-12-10T12:00:00+07:00'),
            })

            expect(dto.kpis.oilProducedKg).toBe(134084)
            expect(dto.kpis.rmIssuedKg).toBe(192130)
            expect(dto.kpis.yieldPct).toBeCloseTo(69.79, 2)
            expect(dto.kpis.deliveredKg).toBe(133401)
            expect(dto.kpis.rmPurchasedValueThb).toBe(3304971)
            expect(dto.kpis.estimatedRevenueThb).toBeGreaterThan(0)
            expect(dto.kpis.grossSpreadThb).toBeCloseTo(
                dto.kpis.estimatedRevenueThb - dto.kpis.rmPurchasedValueThb,
                2,
            )

            // Current stock snapshots
            expect(dto.kpis.rmColdStockKg).toBe(1356)
            expect(dto.kpis.oilTankStockKg).toBe(683)
            expect(dto.kpis.readyPackagingKg).toBe(0)
            expect(dto.kpis.cracklingStockKg).toBeCloseTo(28369.965, 3)

            // QA & COA
            expect(dto.kpis.qaPassRatePct).toBeCloseTo(31.86, 2)
            expect(dto.kpis.pendingCoaCount).toBe(20)

            // TANK-01..04 capacities (6000, 6000, 10000, 10000)
            expect(dto.tankCapacities).toHaveLength(4)
            expect(
                dto.tankCapacities.map((t) => ({
                    code: t.code,
                    capacityKg: t.capacityKg,
                    currentKg: t.currentKg,
                })),
            ).toEqual([
                { code: 'TANK-01', capacityKg: 6000, currentKg: 0 },
                { code: 'TANK-02', capacityKg: 6000, currentKg: 0 },
                { code: 'TANK-03', capacityKg: 10000, currentKg: 683 },
                { code: 'TANK-04', capacityKg: 10000, currentKg: 0 },
            ])

            // Cold cabinets CS-001..003
            expect(dto.coldCabinets).toHaveLength(3)
            const totalCabKg = dto.coldCabinets.reduce(
                (s, c) => s + c.currentKg,
                0,
            )
            expect(totalCabKg).toBeCloseTo(1356, 3)

            // Top 5 customers & suppliers
            expect(dto.topCustomers.length).toBeGreaterThan(0)
            expect(dto.topCustomers.length).toBeLessThanOrEqual(5)
            for (let i = 1; i < dto.topCustomers.length; i++) {
                expect(dto.topCustomers[i - 1].deliveredKg).toBeGreaterThanOrEqual(
                    dto.topCustomers[i].deliveredKg,
                )
            }

            expect(dto.topSuppliers).toHaveLength(5)
            for (let i = 1; i < dto.topSuppliers.length; i++) {
                expect(dto.topSuppliers[i - 1].billedKg).toBeGreaterThanOrEqual(
                    dto.topSuppliers[i].billedKg,
                )
            }

            // Monthly & Weekly series
            expect(dto.monthlyFlow.length).toBeGreaterThan(0)
            expect(dto.weeklyYieldAndFfa.length).toBeGreaterThan(0)
        })

        it('sums unconsolidated TankPutAways + Consolidation.remainingKg per tank', async () => {
            loadWorkbookIntoDb(parsedWorkbook)
            // Add an unconsolidated TankPutAway into TANK-01 (1250 kg)
            dbState.tankPutAways.set('FG-BT-TEST-01', {
                lotNo: 'FG-BT-TEST-01',
                at: new Date('2026-12-11T08:00:00+07:00'),
                tankCode: 'TANK-01',
                kg: new Prisma.Decimal(1250),
            })

            const dto = await getExecutiveDashboardData(mockPrisma as any, {
                preset: 'custom',
                from: new Date('2026-01-01T00:00:00+07:00'),
                to: new Date('2026-12-31T23:59:59+07:00'),
            })
            const tank1 = dto.tankCapacities.find((t) => t.code === 'TANK-01')!
            expect(tank1.unconsolidatedKg).toBe(1250)
            expect(tank1.currentKg).toBe(1250)
            expect(dto.kpis.oilTankStockKg).toBe(1933) // 1250 + 683
        })
    })

    describe('Department Dashboards (5 departments)', () => {
        beforeEach(() => {
            loadWorkbookIntoDb(parsedWorkbook)
        })

        it('returns purchase dashboard with SO backlog, supplier/province prices, and alerts', async () => {
            // Add an overdue SO and a due-soon SO
            dbState.salesOrders.set('SO-261201-99', {
                soNumber: 'SO-261201-99',
                customerCode: Array.from(dbState.customers.keys())[0],
                orderDate: new Date('2026-12-01T09:00:00+07:00'),
                targetDeliveryDate: new Date('2026-12-05T09:00:00+07:00'),
                customerPoRef: 'PO-LATE',
                status: 'OPEN',
            })
            dbState.salesOrderLines.push({
                id: 999,
                soNumber: 'SO-261201-99',
                productSku: 'TALLOW',
                kg: new Prisma.Decimal(5000),
                unitPrice: new Prisma.Decimal(38.5),
            })

            const dto = await getDepartmentDashboardData(mockPrisma as any, 'purchase', {
                now: new Date('2026-12-10T10:00:00+07:00'),
            })
            expect(dto.department).toBe('purchase')
            if (dto.department !== 'purchase') throw new Error('Wrong dept')
            expect(dto.kpis.openBacklogKg).toBeGreaterThanOrEqual(5000)
            expect(dto.kpis.overdueSoCount).toBeGreaterThanOrEqual(1)
            expect(dto.soAlerts.some((s) => s.soNumber === 'SO-261201-99')).toBe(true)
            expect(dto.rmPriceBySupplier.length).toBeGreaterThan(0)
            expect(dto.rmPriceByProvince.length).toBeGreaterThan(0)
        })

        it('returns planning dashboard with Plan vs Actual, 7/14/30d RM shortage gaps, and procurement allocation', async () => {
            const soNo = 'SO-261212-01'
            dbState.salesOrders.set(soNo, {
                soNumber: soNo,
                customerCode: Array.from(dbState.customers.keys())[0],
                orderDate: new Date('2026-12-10T09:00:00+07:00'),
                targetDeliveryDate: new Date('2026-12-15T09:00:00+07:00'), // +5 days -> in 7d horizon
                customerPoRef: 'PO-PLAN-1',
                status: 'OPEN',
            })
            dbState.salesOrderLines.push({
                id: 1001,
                soNumber: soNo,
                productSku: 'TALLOW',
                kg: new Prisma.Decimal(10000),
                unitPrice: new Prisma.Decimal(40),
            })
            dbState.productionPlans.set('PLAN-261210-01', {
                planNo: 'PLAN-261210-01',
                planDate: new Date('2026-12-10T09:00:00+07:00'),
                targetYieldPct: new Prisma.Decimal(69.8),
                status: 'CONFIRMED',
            })
            dbState.productionPlanItems.push({
                id: 1,
                planNo: 'PLAN-261210-01',
                soNumber: soNo,
                targetDeliveryDate: new Date('2026-12-15T09:00:00+07:00'),
                plannedBatchDate: new Date('2026-12-14T09:00:00+07:00'),
                neededOilKg: new Prisma.Decimal(9000),
                plannedRmKg: new Prisma.Decimal(12894),
                linkedBatchNo: null,
                status: 'PLANNED',
            })
            dbState.rmProcurementPlans.push({
                id: 1,
                planNo: 'PLAN-261210-01',
                rawMaterialSku: Array.from(dbState.rawMaterials.keys())[0],
                supplierCode: Array.from(dbState.suppliers.keys())[0],
                expectedArrivalDate: new Date('2026-12-12T09:00:00+07:00'),
                plannedKg: new Prisma.Decimal(12000),
                status: 'PLANNED',
                linkedReceivingNo: null,
            })

            const dto = await getDepartmentDashboardData(mockPrisma as any, 'planning', {
                now: new Date('2026-12-10T10:00:00+07:00'),
            })
            expect(dto.department).toBe('planning')
            if (dto.department !== 'planning') throw new Error('Wrong dept')
            expect(dto.kpis.totalPlannedOilKg).toBe(9000)
            expect(dto.kpis.totalActualOilKg).toBe(134084)
            expect(dto.shortageHorizons.map((h) => h.horizonDays)).toEqual([7, 14, 30])
            expect(dto.kpis.rmShortage7dKg).toBeGreaterThan(0)
            expect(dto.kpis.rmShortage30dKg).toBeGreaterThanOrEqual(dto.kpis.rmShortage7dKg)
            expect(dto.kpis.procurementPlannedKg).toBe(12000)

            const totalSeriesActualRmKg = dto.planVsActualSeries.reduce(
                (sum, pt) => sum + pt.actualRmKg,
                0,
            )
            expect(totalSeriesActualRmKg).toBe(192130)
            expect(
                dto.planVsActualSeries.some((pt) => pt.actualRmKg > 0),
            ).toBe(true)

            // Verify RequisitionReturns are subtracted from actualRmKg in the matching period
            dbState.requisitionReturns.push({
                id: 9001,
                requisitionNo: 'RQ-260610-01',
                at: new Date('2026-06-10T10:00:00+07:00'),
                lotNo: 'RM-260610-01',
                cabinetCode: 'CS-001',
                kg: new Prisma.Decimal(130),
            })
            const afterReturnDto = await getDepartmentDashboardData(
                mockPrisma as any,
                'planning',
                { now: new Date('2026-12-10T10:00:00+07:00') },
            )
            if (afterReturnDto.department !== 'planning')
                throw new Error('Wrong dept')
            const afterTotalActualRmKg =
                afterReturnDto.planVsActualSeries.reduce(
                    (sum, pt) => sum + pt.actualRmKg,
                    0,
                )
            expect(afterTotalActualRmKg).toBe(192000)
        })

        it('returns store dashboard with CS-001..003, pending RQ, and strict Head-of-FIFO queue', async () => {
            // Add an unissued requisition
            dbState.requisitions.set('RQ-261210-99', {
                requisitionNo: 'RQ-261210-99',
                requestedAt: new Date('2026-12-10T08:00:00+07:00'),
                neededAt: new Date('2026-12-10T14:00:00+07:00'),
                rawMaterialSku: Array.from(dbState.rawMaterials.keys())[0],
                kg: new Prisma.Decimal(1000),
                note: 'Pending RQ',
            })

            const dto = await getDepartmentDashboardData(mockPrisma as any, 'store')
            expect(dto.department).toBe('store')
            if (dto.department !== 'store') throw new Error('Wrong dept')
            expect(dto.coldCabinets).toHaveLength(3)
            expect(
                dto.pendingRequisitions.some((r) => r.requisitionNo === 'RQ-261210-99'),
            ).toBe(true)
            expect(dto.headOfFifoQueue.length).toBeGreaterThan(0)
            expect(dto.headOfFifoQueue[0].isHeadOfFifo).toBe(true)
            for (let i = 1; i < dto.headOfFifoQueue.length; i++) {
                expect(
                    new Date(dto.headOfFifoQueue[i - 1].receivedAt).getTime(),
                ).toBeLessThanOrEqual(
                    new Date(dto.headOfFifoQueue[i].receivedAt).getTime(),
                )
            }
            expect(dto.tanks).toHaveLength(4)
        })

        it('returns production dashboard with open vs recorded batches, backdated entries, and tanks waiting consolidation', async () => {
            // Add an open backdated batch and an unconsolidated tankPutAway
            dbState.requisitions.set('RQ-261210-88', {
                requisitionNo: 'RQ-261210-88',
                requestedAt: new Date('2026-12-08T08:00:00+07:00'),
                neededAt: new Date('2026-12-08T09:00:00+07:00'),
                rawMaterialSku: Array.from(dbState.rawMaterials.keys())[0],
                kg: new Prisma.Decimal(2500),
                note: null,
            })
            dbState.batches.set('BT-261208-99', {
                batchNo: 'BT-261208-99',
                batchDate: new Date('2026-12-08T09:00:00+07:00'),
                batchType: 'NORMAL',
                requisitionNo: 'RQ-261210-88',
                source: 'HISTORICAL',
                tankCode: 'TANK-02',
                initialOilKg: new Prisma.Decimal(0),
                isBackdated: true,
                recordedAt: new Date('2026-12-10T09:00:00+07:00'),
            })
            dbState.tankPutAways.set('FG-BT-WAIT-01', {
                lotNo: 'FG-BT-WAIT-01',
                at: new Date('2026-12-10T11:00:00+07:00'),
                tankCode: 'TANK-02',
                kg: new Prisma.Decimal(900),
            })

            const dto = await getDepartmentDashboardData(mockPrisma as any, 'production')
            expect(dto.department).toBe('production')
            if (dto.department !== 'production') throw new Error('Wrong dept')
            expect(dto.kpis.openBatchCount).toBe(1)
            expect(dto.kpis.recordedBatchCount).toBe(78)
            expect(dto.kpis.backdatedBatchCount).toBe(1)
            expect(dto.recentBackdatedEntries[0].batchNo).toBe('BT-261208-99')
            expect(dto.kpis.unconsolidatedFgCount).toBe(1)
            expect(dto.kpis.unconsolidatedFgKg).toBe(900)
            expect(dto.tanksWaitingConsolidation[0].tankCode).toBe('TANK-02')
        })

        it('returns qa dashboard with pending FG/CK queue, metrics vs specs, and pending COA deliveries', async () => {
            const dto = await getDepartmentDashboardData(mockPrisma as any, 'qa')
            expect(dto.department).toBe('qa')
            if (dto.department !== 'qa') throw new Error('Wrong dept')
            expect(dto.kpis.totalInspections).toBe(113)
            expect(dto.kpis.pendingCoaCount).toBe(20)
            expect(dto.pendingCoaDeliveries).toHaveLength(20)
            expect(dto.metricsVsSpecs.length).toBeGreaterThanOrEqual(2)
        })
    })

    describe('API Route RBAC & Query Validation', () => {
        beforeEach(() => {
            loadWorkbookIntoDb(parsedWorkbook)
        })

        it('enforces authentication (401) and executive dashboard RBAC (allows SUPER_ADMIN/EXECUTIVE/PLANNER, denies STORE/PURCHASE/PRODUCTION/QA with 403)', async () => {
            const unauth = await getExecutiveHandler(
                await makeReq('http://localhost/api/dashboards/executive', null),
            )
            expect(unauth.status).toBe(401)

            for (const uid of [1, 2, 3]) {
                const okRes = await getExecutiveHandler(
                    await makeReq(
                        'http://localhost/api/dashboards/executive?preset=custom&from=2026-01-01&to=2026-12-31',
                        uid,
                    ),
                )
                expect(okRes.status).toBe(200)
                const body = await okRes.json()
                expect(body.ok).toBe(true)
                expect(body.data.kpis.yieldPct).toBeCloseTo(69.79, 2)
            }

            for (const uid of [4, 5, 6, 7]) {
                const denied = await getExecutiveHandler(
                    await makeReq('http://localhost/api/dashboards/executive', uid),
                )
                expect(denied.status).toBe(403)
                const body = await denied.json()
                expect(body.ok).toBe(false)
                expect(body.error.code).toBe('FORBIDDEN')
            }

            const badRange = await getExecutiveHandler(
                await makeReq(
                    'http://localhost/api/dashboards/executive?preset=custom&from=2026-12-31&to=2026-01-01',
                    2,
                ),
            )
            expect(badRange.status).toBe(400)
        })

        it('enforces horizontal department RBAC on /api/dashboards/department/[dept]', async () => {
            const unauth = await getDepartmentHandler(
                await makeReq('http://localhost/api/dashboards/department/purchase', null),
                { params: Promise.resolve({ dept: 'purchase' }) },
            )
            expect(unauth.status).toBe(401)

            // EXECUTIVE & SUPER_ADMIN can view all 5 departments
            for (const dept of ['purchase', 'planning', 'store', 'production', 'qa']) {
                const execRes = await getDepartmentHandler(
                    await makeReq(`http://localhost/api/dashboards/department/${dept}`, 2),
                    { params: Promise.resolve({ dept }) },
                )
                expect(execRes.status).toBe(200)
                const adminRes = await getDepartmentHandler(
                    await makeReq(`http://localhost/api/dashboards/department/${dept}`, 1),
                    { params: Promise.resolve({ dept }) },
                )
                expect(adminRes.status).toBe(200)
            }

            // PURCHASE allowed on purchase, denied on qa/store
            const purchaseOwn = await getDepartmentHandler(
                await makeReq('http://localhost/api/dashboards/department/purchase', 4),
                { params: Promise.resolve({ dept: 'purchase' }) },
            )
            expect(purchaseOwn.status).toBe(200)

            const qaOnPurchase = await getDepartmentHandler(
                await makeReq('http://localhost/api/dashboards/department/purchase', 7),
                { params: Promise.resolve({ dept: 'purchase' }) },
            )
            expect(qaOnPurchase.status).toBe(403)

            // STORE allowed on store, denied on production
            const storeOwn = await getDepartmentHandler(
                await makeReq('http://localhost/api/dashboards/department/store', 5),
                { params: Promise.resolve({ dept: 'store' }) },
            )
            expect(storeOwn.status).toBe(200)

            const storeOnProd = await getDepartmentHandler(
                await makeReq('http://localhost/api/dashboards/department/production', 5),
                { params: Promise.resolve({ dept: 'production' }) },
            )
            expect(storeOnProd.status).toBe(403)

            // Unknown department returns 400
            const unknownDept = await getDepartmentHandler(
                await makeReq('http://localhost/api/dashboards/department/unknown', 2),
                { params: Promise.resolve({ dept: 'unknown' }) },
            )
            expect(unknownDept.status).toBe(400)
        })
    })
})
