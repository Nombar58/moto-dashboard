import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction, Prisma } from '@prisma/client'

const { mockPrisma, state } = vi.hoisted(() => {
    const dbState = {
        users: new Map<number, any>(),
        sequences: new Map<string, number>(),
        rawMaterials: new Map<string, any>(),
        suppliers: new Map<string, any>(),
        coldCabinets: new Map<string, any>(),
        receivings: new Map<string, any>(),
        receivingSuppliers: new Array<any>(),
        coldPutAways: new Array<any>(),
        requisitions: new Map<string, any>(),
        requisitionIssues: new Array<any>(),
        requisitionReturns: new Array<any>(),
        batches: new Array<any>(),
        auditLogs: new Array<any>(),
        nextRecSupplierId: 1,
        nextPutAwayId: 1,
        nextIssueId: 1,
        nextReturnId: 1,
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

    function makePrismaError(code: string, message: string) {
        const err = new Error(message) as Error & { name: string; code: string }
        err.name = 'PrismaClientKnownRequestError'
        err.code = code
        return err
    }

    function hydrateReceiving(rec: any) {
        const rawMaterial = dbState.rawMaterials.get(rec.rawMaterialSku) ?? null
        const suppliers = dbState.receivingSuppliers
            .filter((rs) => rs.lotNo === rec.lotNo)
            .sort((a, b) => a.id - b.id)
            .map((rs) => ({
                ...clone(rs),
                supplier: dbState.suppliers.get(rs.supplierCode)
                    ? {
                          code: rs.supplierCode,
                          name: dbState.suppliers.get(rs.supplierCode).name,
                      }
                    : null,
            }))
        const coldPutAways = dbState.coldPutAways
            .filter((pa) => pa.lotNo === rec.lotNo)
            .sort(
                (a, b) =>
                    new Date(a.at).getTime() - new Date(b.at).getTime() ||
                    a.id - b.id,
            )
            .map((pa) => ({
                ...clone(pa),
                cabinet: dbState.coldCabinets.get(pa.cabinetCode)
                    ? {
                          code: pa.cabinetCode,
                          name: dbState.coldCabinets.get(pa.cabinetCode).name,
                          room: dbState.coldCabinets.get(pa.cabinetCode).room,
                      }
                    : null,
            }))
        const requisitionIssuesCount = dbState.requisitionIssues.filter(
            (i) => i.lotNo === rec.lotNo,
        ).length
        const requisitionReturnsCount = dbState.requisitionReturns.filter(
            (r) => r.lotNo === rec.lotNo,
        ).length

        return {
            ...clone(rec),
            rawMaterial: rawMaterial ? clone(rawMaterial) : null,
            suppliers,
            coldPutAways,
            _count: {
                requisitionIssues: requisitionIssuesCount,
                requisitionReturns: requisitionReturnsCount,
            },
        }
    }

    function hydrateRequisition(req: any) {
        const rawMaterial = dbState.rawMaterials.get(req.rawMaterialSku) ?? null
        const issues = dbState.requisitionIssues
            .filter((i) => i.requisitionNo === req.requisitionNo)
            .sort((a, b) => a.round - b.round)
            .map((i) => {
                const rec = dbState.receivings.get(i.lotNo)
                const cab = dbState.coldCabinets.get(i.cabinetCode)
                return {
                    ...clone(i),
                    cabinet: cab ? clone(cab) : null,
                    receiving: rec
                        ? {
                              lotNo: rec.lotNo,
                              receivingNo: rec.receivingNo,
                              receivedAt: new Date(rec.receivedAt),
                          }
                        : null,
                }
            })
        const returns = dbState.requisitionReturns
            .filter((r) => r.requisitionNo === req.requisitionNo)
            .sort(
                (a, b) =>
                    new Date(a.at).getTime() - new Date(b.at).getTime() ||
                    a.id - b.id,
            )
            .map((r) => ({
                ...clone(r),
                cabinet: dbState.coldCabinets.get(r.cabinetCode)
                    ? clone(dbState.coldCabinets.get(r.cabinetCode))
                    : null,
            }))
        const batch =
            dbState.batches.find((b) => b.requisitionNo === req.requisitionNo) ??
            null
        return {
            ...clone(req),
            rawMaterial: rawMaterial ? clone(rawMaterial) : null,
            issues,
            returns,
            batch: batch ? clone(batch) : null,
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
                if (
                    sql.includes('FROM receivings') &&
                    sql.includes('WHERE raw_material_sku =')
                ) {
                    const sku = String(values[0])
                    return Array.from(dbState.receivings.values())
                        .filter(
                            (r) =>
                                r.rawMaterialSku === sku &&
                                Number(r.remainingKg) > 0,
                        )
                        .sort(
                            (a, b) =>
                                new Date(a.receivedAt).getTime() -
                                    new Date(b.receivedAt).getTime() ||
                                a.lotNo.localeCompare(b.lotNo),
                        )
                        .map((r) => ({
                            lot_no: r.lotNo,
                            received_at: new Date(r.receivedAt),
                            remaining_kg: r.remainingKg,
                        }))
                }
                if (sql.includes('FROM receivings') && sql.includes('WHERE lot_no =')) {
                    const lotNo = String(values[0])
                    const r = dbState.receivings.get(lotNo)
                    if (!r) return []
                    return [
                        {
                            lot_no: r.lotNo,
                            receiving_no: r.receivingNo,
                            received_at: new Date(r.receivedAt),
                            raw_material_sku: r.rawMaterialSku,
                            gross_kg: r.grossKg,
                            tare_kg: r.tareKg,
                            net_kg: r.netKg,
                            remaining_kg: r.remainingKg,
                        },
                    ]
                }
                return []
            },
        ),
        documentSequence: {
            update: vi.fn(async ({ where, data }: any) => {
                dbState.sequences.set(where.prefixDate, data.lastSeq)
                return { prefixDate: where.prefixDate, lastSeq: data.lastSeq }
            }),
        },
        rawMaterial: {
            findUnique: vi.fn(async ({ where }: any) => {
                const rm = dbState.rawMaterials.get(where.sku)
                return rm ? clone(rm) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.rawMaterials.values())
                    .filter((rm) =>
                        where?.status ? rm.status === where.status : true,
                    )
                    .sort((a, b) => a.sku.localeCompare(b.sku))
                    .map(clone)
            }),
        },
        supplier: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.suppliers.values())
                    .filter((s) => {
                        if (where?.code?.in) {
                            return where.code.in.includes(s.code)
                        }
                        if (where?.status) {
                            return s.status === where.status
                        }
                        return true
                    })
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone)
            }),
        },
        coldCabinet: {
            findUnique: vi.fn(async ({ where }: any) => {
                const cab = dbState.coldCabinets.get(where.code)
                return cab ? clone(cab) : null
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.coldCabinets.values())
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone)
            }),
        },
        receiving: {
            findUnique: vi.fn(async ({ where }: any) => {
                const r = dbState.receivings.get(where.lotNo)
                return r ? hydrateReceiving(r) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.receivings.values())
                    .filter((r) => {
                        if (
                            where?.rawMaterialSku &&
                            r.rawMaterialSku !== where.rawMaterialSku
                        ) {
                            return false
                        }
                        if (
                            where?.remainingKg?.gt !== undefined &&
                            !(Number(r.remainingKg) > Number(where.remainingKg.gt))
                        ) {
                            return false
                        }
                        return true
                    })
                    .map(hydrateReceiving)
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.receivings.has(data.lotNo)) {
                    throw makePrismaError('P2002', 'Duplicate lotNo')
                }
                const rec = {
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
                    createdAt: new Date(),
                    updatedAt: new Date(),
                }
                dbState.receivings.set(rec.lotNo, rec)
                for (const s of data.suppliers?.create ?? []) {
                    const id = dbState.nextRecSupplierId++
                    dbState.receivingSuppliers.push({
                        id,
                        lotNo: rec.lotNo,
                        supplierCode: s.supplierCode,
                        billedKg: new Prisma.Decimal(s.billedKg),
                        unitPrice: new Prisma.Decimal(s.unitPrice),
                    })
                }
                return hydrateReceiving(rec)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const rec = dbState.receivings.get(where.lotNo)
                if (!rec) {
                    throw makePrismaError('P2025', 'Receiving not found')
                }
                if (data.receivedAt !== undefined) {
                    rec.receivedAt = new Date(data.receivedAt)
                }
                if (data.rawMaterialSku !== undefined) {
                    rec.rawMaterialSku = data.rawMaterialSku
                }
                if (data.vehicleNo !== undefined) {
                    rec.vehicleNo = data.vehicleNo
                }
                if (data.grossKg !== undefined) {
                    rec.grossKg = new Prisma.Decimal(data.grossKg)
                }
                if (data.tareKg !== undefined) {
                    rec.tareKg = new Prisma.Decimal(data.tareKg)
                }
                if (data.netKg !== undefined) {
                    rec.netKg = new Prisma.Decimal(data.netKg)
                }
                if (data.remainingKg !== undefined) {
                    rec.remainingKg = new Prisma.Decimal(data.remainingKg)
                }
                if (data.note !== undefined) {
                    rec.note = data.note
                }
                rec.updatedAt = new Date()
                return hydrateReceiving(rec)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const rec = dbState.receivings.get(where.lotNo)
                if (!rec) {
                    throw makePrismaError('P2025', 'Receiving not found')
                }
                dbState.receivings.delete(where.lotNo)
                return clone(rec)
            }),
        },
        receivingSupplier: {
            deleteMany: vi.fn(async ({ where }: any) => {
                const before = dbState.receivingSuppliers.length
                dbState.receivingSuppliers = dbState.receivingSuppliers.filter(
                    (rs) => (where?.lotNo ? rs.lotNo !== where.lotNo : false),
                )
                return { count: before - dbState.receivingSuppliers.length }
            }),
            createMany: vi.fn(async ({ data }: any) => {
                for (const row of data ?? []) {
                    dbState.receivingSuppliers.push({
                        id: dbState.nextRecSupplierId++,
                        lotNo: row.lotNo,
                        supplierCode: row.supplierCode,
                        billedKg: new Prisma.Decimal(row.billedKg),
                        unitPrice: new Prisma.Decimal(row.unitPrice),
                    })
                }
                return { count: (data ?? []).length }
            }),
        },
        coldPutAway: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.coldPutAways
                    .filter((pa) => {
                        if (where?.lotNo?.in) {
                            return where.lotNo.in.includes(pa.lotNo)
                        }
                        if (where?.lotNo && typeof where.lotNo === 'string') {
                            return pa.lotNo === where.lotNo
                        }
                        if (where?.cabinetCode) {
                            return pa.cabinetCode === where.cabinetCode
                        }
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(a.at).getTime() - new Date(b.at).getTime() ||
                            a.id - b.id,
                    )
                    .map((pa) => ({
                        ...clone(pa),
                        receiving: dbState.receivings.get(pa.lotNo)
                            ? hydrateReceiving(dbState.receivings.get(pa.lotNo))
                            : null,
                        cabinet: dbState.coldCabinets.get(pa.cabinetCode)
                            ? clone(dbState.coldCabinets.get(pa.cabinetCode))
                            : null,
                    }))
            }),
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    id: dbState.nextPutAwayId++,
                    at: new Date(data.at),
                    lotNo: data.lotNo,
                    cabinetCode: data.cabinetCode,
                    kg: new Prisma.Decimal(data.kg),
                }
                dbState.coldPutAways.push(row)
                return {
                    ...clone(row),
                    cabinet: dbState.coldCabinets.get(row.cabinetCode)
                        ? clone(dbState.coldCabinets.get(row.cabinetCode))
                        : null,
                }
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                const before = dbState.coldPutAways.length
                dbState.coldPutAways = dbState.coldPutAways.filter((pa) =>
                    where?.lotNo ? pa.lotNo !== where.lotNo : false,
                )
                return { count: before - dbState.coldPutAways.length }
            }),
        },
        requisition: {
            findUnique: vi.fn(async ({ where }: any) => {
                const req = dbState.requisitions.get(where.requisitionNo)
                return req ? hydrateRequisition(req) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.requisitions.values())
                    .filter((r) =>
                        where?.requisitionNo
                            ? r.requisitionNo === where.requisitionNo
                            : true,
                    )
                    .map(hydrateRequisition)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.requisitions.get(where.requisitionNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                const updated = {
                    ...existing,
                    ...data,
                    updatedAt: new Date(),
                }
                dbState.requisitions.set(where.requisitionNo, updated)
                return hydrateRequisition(updated)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.requisitions.get(where.requisitionNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                dbState.requisitions.delete(where.requisitionNo)
                return clone(existing)
            }),
        },
        requisitionIssue: {
            findUnique: vi.fn(async ({ where }: any) => {
                const found = dbState.requisitionIssues.find(
                    (i) => i.id === where.id,
                )
                if (!found) return null
                const req = dbState.requisitions.get(found.requisitionNo)
                return {
                    ...clone(found),
                    requisition: req ? hydrateRequisition(req) : null,
                }
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.requisitionIssues
                    .filter((i) => {
                        if (
                            where?.requisitionNo &&
                            i.requisitionNo !== where.requisitionNo
                        ) {
                            return false
                        }
                        if (where?.lotNo && i.lotNo !== where.lotNo) {
                            return false
                        }
                        return true
                    })
                    .map((i) => {
                        const req = dbState.requisitions.get(i.requisitionNo)
                        const rec = dbState.receivings.get(i.lotNo)
                        const cab = dbState.coldCabinets.get(i.cabinetCode)
                        return {
                            ...clone(i),
                            requisition: req ? hydrateRequisition(req) : null,
                            receiving: rec
                                ? {
                                      lotNo: rec.lotNo,
                                      receivingNo: rec.receivingNo,
                                      receivedAt: new Date(rec.receivedAt),
                                  }
                                : null,
                            cabinet: cab ? clone(cab) : null,
                        }
                    })
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.requisitionIssues.filter((i) =>
                    where?.lotNo ? i.lotNo === where.lotNo : true,
                ).length
            }),
            create: vi.fn(async ({ data }: any) => {
                const dup = dbState.requisitionIssues.find(
                    (i) =>
                        i.requisitionNo === data.requisitionNo &&
                        i.round === data.round,
                )
                if (dup) {
                    throw makePrismaError('P2002', 'Duplicate requisition round')
                }
                const row = {
                    id: dbState.nextIssueId++,
                    requisitionNo: data.requisitionNo,
                    round: data.round,
                    issuedAt: new Date(data.issuedAt),
                    lotNo: data.lotNo,
                    cabinetCode: data.cabinetCode,
                    kg: new Prisma.Decimal(data.kg),
                }
                dbState.requisitionIssues.push(row)
                return clone(row)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const idx = dbState.requisitionIssues.findIndex(
                    (i) => i.id === where.id,
                )
                if (idx === -1) {
                    throw makePrismaError('P2025', 'Issue not found')
                }
                const [removed] = dbState.requisitionIssues.splice(idx, 1)
                return clone(removed)
            }),
        },
        requisitionReturn: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.requisitionReturns
                    .filter((r) => {
                        if (
                            where?.requisitionNo &&
                            r.requisitionNo !== where.requisitionNo
                        ) {
                            return false
                        }
                        if (where?.lotNo && r.lotNo !== where.lotNo) {
                            return false
                        }
                        return true
                    })
                    .map((r) => {
                        const req = dbState.requisitions.get(r.requisitionNo)
                        const rec = dbState.receivings.get(r.lotNo)
                        const cab = dbState.coldCabinets.get(r.cabinetCode)
                        return {
                            ...clone(r),
                            requisition: req ? hydrateRequisition(req) : null,
                            receiving: rec
                                ? {
                                      lotNo: rec.lotNo,
                                      receivingNo: rec.receivingNo,
                                      receivedAt: new Date(rec.receivedAt),
                                  }
                                : null,
                            cabinet: cab ? clone(cab) : null,
                        }
                    })
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.requisitionReturns.filter((r) =>
                    where?.lotNo ? r.lotNo === where.lotNo : true,
                ).length
            }),
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    id: dbState.nextReturnId++,
                    requisitionNo: data.requisitionNo,
                    at: new Date(data.at),
                    lotNo: data.lotNo,
                    cabinetCode: data.cabinetCode,
                    kg: new Prisma.Decimal(data.kg),
                }
                dbState.requisitionReturns.push(row)
                return {
                    ...clone(row),
                    cabinet: dbState.coldCabinets.get(row.cabinetCode)
                        ? clone(dbState.coldCabinets.get(row.cabinetCode))
                        : null,
                }
            }),
        },
        auditLog: {
            create: vi.fn(async ({ data }: any) => {
                const entry = {
                    id: dbState.auditLogs.length + 1,
                    ...clone(data),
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
                const u = dbState.users.get(where.id)
                return u ? clone(u) : null
            }),
        },
        rawMaterial: tx.rawMaterial,
        supplier: tx.supplier,
        coldCabinet: tx.coldCabinet,
        receiving: {
            ...tx.receiving,
            count: vi.fn(async ({ where }: any = {}) => {
                return (await tx.receiving.findMany({ where })).length
            }),
        },
        coldPutAway: tx.coldPutAway,
        requisition: tx.requisition,
        requisitionIssue: tx.requisitionIssue,
        requisitionReturn: tx.requisitionReturn,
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
import {
    GET as receivingsGet,
    POST as receivingsPost,
} from '@/app/api/store/receivings/route'
import {
    GET as receivingGet,
    PATCH as receivingPatch,
    DELETE as receivingDelete,
} from '@/app/api/store/receivings/[lotNo]/route'
import {
    GET as coldPutAwaysGet,
    POST as coldPutAwaysPost,
} from '@/app/api/store/cold-put-aways/route'
import {
    GET as requisitionIssuesGet,
    POST as requisitionIssuesPost,
    DELETE as requisitionIssuesDelete,
} from '@/app/api/store/requisition-issues/route'
import { POST as autoFifoPost } from '@/app/api/store/requisition-issues/auto-fifo/route'
import {
    GET as requisitionReturnsGet,
    POST as requisitionReturnsPost,
} from '@/app/api/store/requisition-returns/route'
import {
    PATCH as requisitionPatch,
    DELETE as requisitionDelete,
} from '@/app/api/store/requisitions/[requisitionNo]/route'

function makeNextRequest(
    url: string,
    init?: { method?: string; body?: unknown; token?: string },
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
    state.rawMaterials.clear()
    state.suppliers.clear()
    state.coldCabinets.clear()
    state.receivings.clear()
    state.receivingSuppliers.length = 0
    state.coldPutAways.length = 0
    state.requisitions.clear()
    state.requisitionIssues.length = 0
    state.requisitionReturns.length = 0
    state.batches.length = 0
    state.auditLogs.length = 0
    state.nextRecSupplierId = 1
    state.nextPutAwayId = 1
    state.nextIssueId = 1
    state.nextReturnId = 1

    state.users.set(1, {
        id: 1,
        email: 'store@motofood.co.th',
        fullName: 'Store Keeper',
        role: 'STORE',
        department: 'STORE',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        deletedAt: null,
    })
    state.users.set(2, {
        id: 2,
        email: 'exec@motofood.co.th',
        fullName: 'Executive Reader',
        role: 'EXECUTIVE',
        department: 'EXECUTIVE',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        deletedAt: null,
    })

    state.rawMaterials.set('RM-FAT-01', {
        sku: 'RM-FAT-01',
        name: 'Beef Fat Trim',
        category: 'FAT',
        status: 'ACTIVE',
    })

    state.suppliers.set('TH-MYC', {
        code: 'TH-MYC',
        name: 'MYC Slaughterhouse',
        status: 'ACTIVE',
    })
    state.suppliers.set('TH-CVB', {
        code: 'TH-CVB',
        name: 'CVB Slaughterhouse',
        status: 'ACTIVE',
    })

    state.coldCabinets.set('CS-001', {
        code: 'CS-001',
        name: 'Cold Room 1',
        room: 'Zone A',
        minTempC: new Prisma.Decimal(-18),
        maxTempC: new Prisma.Decimal(-15),
        status: 'ACTIVE',
    })
    state.coldCabinets.set('CS-002', {
        code: 'CS-002',
        name: 'Cold Room 2',
        room: 'Zone A',
        minTempC: new Prisma.Decimal(-18),
        maxTempC: new Prisma.Decimal(-15),
        status: 'ACTIVE',
    })
    state.coldCabinets.set('CS-003', {
        code: 'CS-003',
        name: 'Cold Room 3',
        room: 'Zone B',
        minTempC: new Prisma.Decimal(-20),
        maxTempC: new Prisma.Decimal(-16),
        status: 'INACTIVE',
    })
}

describe('Store RM Receiving, Cold Storage & Strict FIFO API', () => {
    let storeToken: string
    let execToken: string

    beforeEach(async () => {
        seedBaseState()
        storeToken = await signUserToken(1, 'STORE', 'STORE')
        execToken = await signUserToken(2, 'EXECUTIVE', 'EXECUTIVE')
    })

    it('enforces auth & RBAC (401 unauthenticated, 403 read-only role on write)', async () => {
        const unauthRes = await receivingsGet(
            makeNextRequest('http://localhost/api/store/receivings'),
        )
        expect(unauthRes.status).toBe(401)

        const execReadRes = await receivingsGet(
            makeNextRequest('http://localhost/api/store/receivings', {
                token: execToken,
            }),
        )
        expect(execReadRes.status).toBe(200)

        const execWriteRes = await receivingsPost(
            makeNextRequest('http://localhost/api/store/receivings', {
                method: 'POST',
                token: execToken,
                body: {
                    receivedAt: '2026-12-14T08:00:00+07:00',
                    rawMaterialSku: 'RM-FAT-01',
                    grossKg: 1050,
                    tareKg: 50,
                    suppliers: [
                        { supplierCode: 'TH-MYC', billedKg: 1000, unitPrice: 12 },
                    ],
                },
            }),
        )
        expect(execWriteRes.status).toBe(403)
    })

    it('rejects multi-supplier receiving when sum(billedKg) !== netKg', async () => {
        const res = await receivingsPost(
            makeNextRequest('http://localhost/api/store/receivings', {
                method: 'POST',
                token: storeToken,
                body: {
                    receivedAt: '2026-12-14T08:00:00+07:00',
                    rawMaterialSku: 'RM-FAT-01',
                    vehicleNo: '70-1234',
                    grossKg: 5200,
                    tareKg: 200,
                    suppliers: [
                        { supplierCode: 'TH-MYC', billedKg: 3000, unitPrice: 12.5 },
                        { supplierCode: 'TH-CVB', billedKg: 1900, unitPrice: 12.0 },
                    ],
                },
            }),
        )
        const json = await res.json()
        expect(res.status).toBe(400)
        expect(json.ok).toBe(false)
        expect(json.error.code).toBe('SUPPLIER_WEIGHT_MISMATCH')
    })

    it('creates multi-supplier receiving with RCV-YYMMDD-NNN & RM-YYMMDD-NN, remainingKg=netKg, and CREATE audit log', async () => {
        const res = await receivingsPost(
            makeNextRequest('http://localhost/api/store/receivings', {
                method: 'POST',
                token: storeToken,
                body: {
                    receivedAt: '2026-12-14T08:30:00+07:00',
                    rawMaterialSku: 'RM-FAT-01',
                    vehicleNo: '70-8899',
                    grossKg: 5200,
                    tareKg: 200,
                    note: 'Morning delivery',
                    suppliers: [
                        { supplierCode: 'TH-MYC', billedKg: 3100, unitPrice: 12.5 },
                        { supplierCode: 'TH-CVB', billedKg: 1900, unitPrice: 12.0 },
                    ],
                },
            }),
        )
        const json = await res.json()
        expect(res.status).toBe(201)
        expect(json.ok).toBe(true)
        expect(json.data.receivingNo).toBe('RCV-261214-001')
        expect(json.data.lotNo).toBe('RM-261214-01')
        expect(Number(json.data.netKg)).toBe(5000)
        expect(Number(json.data.remainingKg)).toBe(5000)
        expect(json.data.suppliers).toHaveLength(2)

        expect(state.auditLogs).toHaveLength(1)
        expect(state.auditLogs[0].action).toBe(AuditAction.CREATE)
        expect(state.auditLogs[0].entityType).toBe('Receiving')
        expect(state.auditLogs[0].entityId).toBe('RM-261214-01')
    })

    it('locks receiving on PATCH, recalculates remainingKg, rejects newNetKg < netIssuedKg, and logs UPDATE', async () => {
        state.receivings.set('RM-261214-01', {
            lotNo: 'RM-261214-01',
            receivingNo: 'RCV-261214-001',
            receivedAt: new Date('2026-12-14T01:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(2200),
            tareKg: new Prisma.Decimal(200),
            netKg: new Prisma.Decimal(2000),
            remainingKg: new Prisma.Decimal(500),
        })
        state.receivingSuppliers.push({
            id: 1,
            lotNo: 'RM-261214-01',
            supplierCode: 'TH-MYC',
            billedKg: new Prisma.Decimal(2000),
            unitPrice: new Prisma.Decimal(12),
        })
        state.requisitions.set('RQ-261214-01', {
            requisitionNo: 'RQ-261214-01',
            requestedAt: new Date('2026-12-14T02:00:00Z'),
            neededAt: new Date('2026-12-14T05:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(1500),
        })
        state.requisitionIssues.push({
            id: 1,
            requisitionNo: 'RQ-261214-01',
            round: 1,
            issuedAt: new Date('2026-12-14T03:00:00Z'),
            lotNo: 'RM-261214-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(1500),
        })

        // Trying to lower netKg below 1500 issued must fail
        const badRes = await receivingPatch(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                method: 'PATCH',
                token: storeToken,
                body: {
                    grossKg: 1400,
                    tareKg: 200,
                    suppliers: [
                        { supplierCode: 'TH-MYC', billedKg: 1200, unitPrice: 12 },
                    ],
                    reason: 'Scale recount',
                },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        expect(badRes.status).toBe(409)

        // Updating netKg to 2500 recalculates remainingKg = 2500 - 1500 = 1000
        const okRes = await receivingPatch(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                method: 'PATCH',
                token: storeToken,
                body: {
                    grossKg: 2700,
                    tareKg: 200,
                    suppliers: [
                        { supplierCode: 'TH-MYC', billedKg: 2500, unitPrice: 12 },
                    ],
                    reason: 'Scale ticket correction',
                },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        const okJson = await okRes.json()
        expect(okRes.status).toBe(200)
        expect(Number(okJson.data.netKg)).toBe(2500)
        expect(Number(okJson.data.remainingKg)).toBe(1000)
        expect(state.auditLogs.at(-1)?.action).toBe(AuditAction.UPDATE)
        expect(state.auditLogs.at(-1)?.reason).toBe('Scale ticket correction')
    })

    it('blocks deleting an issued receiving with 409 DOWNSTREAM_DEPENDENCY_EXISTS and allows deleting unissued receiving', async () => {
        state.receivings.set('RM-261214-01', {
            lotNo: 'RM-261214-01',
            receivingNo: 'RCV-261214-001',
            receivedAt: new Date('2026-12-14T01:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(1000),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(1000),
            remainingKg: new Prisma.Decimal(500),
        })
        state.requisitionIssues.push({
            id: 1,
            requisitionNo: 'RQ-261214-01',
            round: 1,
            issuedAt: new Date('2026-12-14T03:00:00Z'),
            lotNo: 'RM-261214-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(500),
        })

        const blockedRes = await receivingDelete(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                method: 'DELETE',
                token: storeToken,
                body: { reason: 'Wrong entry' },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        const blockedJson = await blockedRes.json()
        expect(blockedRes.status).toBe(409)
        expect(blockedJson.error.code).toBe('DOWNSTREAM_DEPENDENCY_EXISTS')

        // Clean receiving without issues/returns deletes cleanly
        state.receivings.set('RM-261214-02', {
            lotNo: 'RM-261214-02',
            receivingNo: 'RCV-261214-002',
            receivedAt: new Date('2026-12-14T02:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(1000),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(1000),
            remainingKg: new Prisma.Decimal(1000),
        })
        state.receivingSuppliers.push({
            id: 2,
            lotNo: 'RM-261214-02',
            supplierCode: 'TH-MYC',
            billedKg: new Prisma.Decimal(1000),
            unitPrice: new Prisma.Decimal(12),
        })
        state.coldPutAways.push({
            id: 10,
            at: new Date('2026-12-14T02:15:00Z'),
            lotNo: 'RM-261214-02',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(1000),
        })

        const okRes = await receivingDelete(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-02', {
                method: 'DELETE',
                token: storeToken,
                body: { reason: 'Duplicate receiving entry' },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-02' }) },
        )
        expect(okRes.status).toBe(200)
        expect(state.receivings.has('RM-261214-02')).toBe(false)
        expect(state.auditLogs.at(-1)?.action).toBe(AuditAction.DELETE)
    })

    it('manages Cold Put-Away (CS-001..003), validates timestamp/active cabinet/netKg cap, and identifies Head-of-FIFO', async () => {
        state.receivings.set('RM-261213-01', {
            lotNo: 'RM-261213-01',
            receivingNo: 'RCV-261213-001',
            receivedAt: new Date('2026-12-13T08:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(1800),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(1800),
            remainingKg: new Prisma.Decimal(1800),
        })
        state.receivings.set('RM-261214-01', {
            lotNo: 'RM-261214-01',
            receivingNo: 'RCV-261214-001',
            receivedAt: new Date('2026-12-14T08:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(2000),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(2000),
            remainingKg: new Prisma.Decimal(2000),
        })

        // Timestamp before receivedAt -> 400 INVALID_TIMESTAMP_ORDER
        const earlyRes = await coldPutAwaysPost(
            makeNextRequest('http://localhost/api/store/cold-put-aways', {
                method: 'POST',
                token: storeToken,
                body: {
                    at: '2026-12-13T07:00:00Z',
                    lotNo: 'RM-261213-01',
                    cabinetCode: 'CS-001',
                    kg: 1800,
                },
            }),
        )
        expect(earlyRes.status).toBe(400)
        expect((await earlyRes.json()).error.code).toBe('INVALID_TIMESTAMP_ORDER')

        // Inactive cabinet CS-003 -> 400 CABINET_INACTIVE
        const inactiveRes = await coldPutAwaysPost(
            makeNextRequest('http://localhost/api/store/cold-put-aways', {
                method: 'POST',
                token: storeToken,
                body: {
                    at: '2026-12-13T08:30:00Z',
                    lotNo: 'RM-261213-01',
                    cabinetCode: 'CS-003',
                    kg: 1800,
                },
            }),
        )
        expect(inactiveRes.status).toBe(400)
        expect((await inactiveRes.json()).error.code).toBe('CABINET_INACTIVE')

        // Valid put-away
        const okRes = await coldPutAwaysPost(
            makeNextRequest('http://localhost/api/store/cold-put-aways', {
                method: 'POST',
                token: storeToken,
                body: {
                    at: '2026-12-13T08:30:00Z',
                    lotNo: 'RM-261213-01',
                    cabinetCode: 'CS-001',
                    kg: 1800,
                },
            }),
        )
        expect(okRes.status).toBe(201)

        // Exceeding receiving.netKg -> 409 PUT_AWAY_EXCEEDS_NET_KG
        const overRes = await coldPutAwaysPost(
            makeNextRequest('http://localhost/api/store/cold-put-aways', {
                method: 'POST',
                token: storeToken,
                body: {
                    at: '2026-12-13T09:00:00Z',
                    lotNo: 'RM-261213-01',
                    cabinetCode: 'CS-002',
                    kg: 100,
                },
            }),
        )
        expect(overRes.status).toBe(409)
        expect((await overRes.json()).error.code).toBe('PUT_AWAY_EXCEEDS_NET_KG')

        // GET returns cabinets + age-ordered lots with Head-of-FIFO highlighted
        const listRes = await coldPutAwaysGet(
            makeNextRequest('http://localhost/api/store/cold-put-aways', {
                token: storeToken,
            }),
        )
        const listJson = await listRes.json()
        expect(listRes.status).toBe(200)
        expect(listJson.data.cabinets.map((c: any) => c.code)).toEqual([
            'CS-001',
            'CS-002',
            'CS-003',
        ])
        expect(listJson.data.cabinets[0].storedKg).toBe(1800)
        expect(listJson.data.lots[0].lotNo).toBe('RM-261213-01')
        expect(listJson.data.lots[0].isHeadOfFifo).toBe(true)
        expect(listJson.data.lots[1].lotNo).toBe('RM-261214-01')
        expect(listJson.data.lots[1].isHeadOfFifo).toBe(false)
    })

    it('enforces strict FIFO allocation on issue, rejects skipping older lot with 409 FIFO_VIOLATION, and supports multi-lot auto-FIFO + reversal', async () => {
        state.receivings.set('RM-261212-01', {
            lotNo: 'RM-261212-01',
            receivingNo: 'RCV-261212-001',
            receivedAt: new Date('2026-12-12T08:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(1800),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(1800),
            remainingKg: new Prisma.Decimal(1800),
        })
        state.receivings.set('RM-261213-01', {
            lotNo: 'RM-261213-01',
            receivingNo: 'RCV-261213-001',
            receivedAt: new Date('2026-12-13T08:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(2500),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(2500),
            remainingKg: new Prisma.Decimal(2500),
        })
        state.coldPutAways.push(
            {
                id: 1,
                at: new Date('2026-12-12T08:30:00Z'),
                lotNo: 'RM-261212-01',
                cabinetCode: 'CS-001',
                kg: new Prisma.Decimal(1800),
            },
            {
                id: 2,
                at: new Date('2026-12-13T08:30:00Z'),
                lotNo: 'RM-261213-01',
                cabinetCode: 'CS-002',
                kg: new Prisma.Decimal(2500),
            },
        )
        state.requisitions.set('RQ-261214-01', {
            requisitionNo: 'RQ-261214-01',
            requestedAt: new Date('2026-12-14T06:00:00Z'),
            neededAt: new Date('2026-12-14T09:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(3000),
        })

        // Skipping older lot RM-261212-01 -> 409 FIFO_VIOLATION
        const skipRes = await requisitionIssuesPost(
            makeNextRequest('http://localhost/api/store/requisition-issues', {
                method: 'POST',
                token: storeToken,
                body: {
                    requisitionNo: 'RQ-261214-01',
                    issuedAt: '2026-12-14T07:00:00Z',
                    kg: 1000,
                    selectedLotNo: 'RM-261213-01',
                },
            }),
        )
        expect(skipRes.status).toBe(409)
        expect((await skipRes.json()).error.code).toBe('FIFO_VIOLATION')

        // Auto-FIFO 3000 kg -> 1800 from RM-261212-01 (CS-001, round 1) + 1200 from RM-261213-01 (CS-002, round 2)
        const fifoRes = await autoFifoPost(
            makeNextRequest(
                'http://localhost/api/store/requisition-issues/auto-fifo',
                {
                    method: 'POST',
                    token: storeToken,
                    body: {
                        requisitionNo: 'RQ-261214-01',
                        issuedAt: '2026-12-14T07:00:00Z',
                    },
                },
            ),
        )
        const fifoJson = await fifoRes.json()
        expect(fifoRes.status).toBe(201)
        expect(fifoJson.data.allocations).toHaveLength(2)
        expect(fifoJson.data.allocations[0]).toMatchObject({
            lotNo: 'RM-261212-01',
            cabinetCode: 'CS-001',
            takeKg: 1800,
            round: 1,
            remainingAfterKg: 0,
        })
        expect(fifoJson.data.allocations[1]).toMatchObject({
            lotNo: 'RM-261213-01',
            cabinetCode: 'CS-002',
            takeKg: 1200,
            round: 2,
            remainingAfterKg: 1300,
        })
        expect(Number(state.receivings.get('RM-261212-01').remainingKg)).toBe(0)
        expect(Number(state.receivings.get('RM-261213-01').remainingKg)).toBe(1300)

        // Reversal of round 2 restores 1200 kg back to RM-261213-01
        const issue2Id = fifoJson.data.allocations[1].issueId
        const delRes = await requisitionIssuesDelete(
            makeNextRequest(
                `http://localhost/api/store/requisition-issues?id=${issue2Id}`,
                {
                    method: 'DELETE',
                    token: storeToken,
                    body: { reason: 'Reverse round 2 for re-weighing' },
                },
            ),
        )
        expect(delRes.status).toBe(200)
        expect(Number(state.receivings.get('RM-261213-01').remainingKg)).toBe(2500)
    })

    it('verifies returnAt >= issuedAt and returnKg <= netIssued, and restores remainingKg on return', async () => {
        state.receivings.set('RM-261213-01', {
            lotNo: 'RM-261213-01',
            receivingNo: 'RCV-261213-001',
            receivedAt: new Date('2026-12-13T08:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(2000),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(2000),
            remainingKg: new Prisma.Decimal(500),
        })
        state.requisitions.set('RQ-261214-01', {
            requisitionNo: 'RQ-261214-01',
            requestedAt: new Date('2026-12-14T06:00:00Z'),
            neededAt: new Date('2026-12-14T09:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(1500),
        })
        state.requisitionIssues.push({
            id: 1,
            requisitionNo: 'RQ-261214-01',
            round: 1,
            issuedAt: new Date('2026-12-14T07:00:00Z'),
            lotNo: 'RM-261213-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(1500),
        })

        // returnAt < issuedAt -> 400 INVALID_TIMESTAMP_ORDER
        const earlyReturn = await requisitionReturnsPost(
            makeNextRequest('http://localhost/api/store/requisition-returns', {
                method: 'POST',
                token: storeToken,
                body: {
                    requisitionNo: 'RQ-261214-01',
                    at: '2026-12-14T06:30:00Z',
                    lotNo: 'RM-261213-01',
                    cabinetCode: 'CS-001',
                    kg: 200,
                },
            }),
        )
        expect(earlyReturn.status).toBe(400)
        expect((await earlyReturn.json()).error.code).toBe(
            'INVALID_TIMESTAMP_ORDER',
        )

        // returnKg > netIssued -> 409 RETURN_EXCEEDS_ISSUED
        const excessReturn = await requisitionReturnsPost(
            makeNextRequest('http://localhost/api/store/requisition-returns', {
                method: 'POST',
                token: storeToken,
                body: {
                    requisitionNo: 'RQ-261214-01',
                    at: '2026-12-14T10:00:00Z',
                    lotNo: 'RM-261213-01',
                    cabinetCode: 'CS-001',
                    kg: 1600,
                },
            }),
        )
        expect(excessReturn.status).toBe(409)
        expect((await excessReturn.json()).error.code).toBe(
            'RETURN_EXCEEDS_ISSUED',
        )

        // Valid return restores remainingKg: 500 + 300 = 800
        const okReturn = await requisitionReturnsPost(
            makeNextRequest('http://localhost/api/store/requisition-returns', {
                method: 'POST',
                token: storeToken,
                body: {
                    requisitionNo: 'RQ-261214-01',
                    at: '2026-12-14T10:00:00Z',
                    lotNo: 'RM-261213-01',
                    cabinetCode: 'CS-001',
                    kg: 300,
                },
            }),
        )
        const okJson = await okReturn.json()
        expect(okReturn.status).toBe(201)
        expect(okJson.data.remainingAfterKg).toBe(800)
        expect(Number(state.receivings.get('RM-261213-01').remainingKg)).toBe(800)

        const listReturns = await requisitionReturnsGet(
            makeNextRequest('http://localhost/api/store/requisition-returns', {
                token: storeToken,
            }),
        )
        expect(listReturns.status).toBe(200)
        expect((await listReturns.json()).data).toHaveLength(1)

        const listIssues = await requisitionIssuesGet(
            makeNextRequest('http://localhost/api/store/requisition-issues', {
                token: storeToken,
            }),
        )
        expect(listIssues.status).toBe(200)
        expect((await listIssues.json()).data.issues).toHaveLength(1)
    })

    it('rejects non-positive netKg, missing audit reason on PATCH/DELETE, and issue reversal when a Batch depends on the requisition', async () => {
        // grossKg <= tareKg -> 400 INVALID_QUANTITY
        const badWeight = await receivingsPost(
            makeNextRequest('http://localhost/api/store/receivings', {
                method: 'POST',
                token: storeToken,
                body: {
                    receivedAt: '2026-12-14T08:00:00Z',
                    rawMaterialSku: 'RM-FAT-01',
                    grossKg: 200,
                    tareKg: 200,
                    suppliers: [
                        { supplierCode: 'TH-MYC', billedKg: 0.001, unitPrice: 12 },
                    ],
                },
            }),
        )
        expect(badWeight.status).toBe(400)
        expect((await badWeight.json()).error.code).toBe('INVALID_QUANTITY')

        state.receivings.set('RM-261214-01', {
            lotNo: 'RM-261214-01',
            receivingNo: 'RCV-261214-001',
            receivedAt: new Date('2026-12-14T01:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(1000),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(1000),
            remainingKg: new Prisma.Decimal(200),
        })
        state.requisitions.set('RQ-261214-01', {
            requisitionNo: 'RQ-261214-01',
            requestedAt: new Date('2026-12-14T02:00:00Z'),
            neededAt: new Date('2026-12-14T05:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(800),
        })
        state.requisitionIssues.push({
            id: 1,
            requisitionNo: 'RQ-261214-01',
            round: 1,
            issuedAt: new Date('2026-12-14T03:00:00Z'),
            lotNo: 'RM-261214-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(800),
        })
        state.batches.push({
            batchNo: 'BT-261214-01',
            requisitionNo: 'RQ-261214-01',
        })

        const getSingle = await receivingGet(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                token: storeToken,
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        expect(getSingle.status).toBe(200)

        const missingPatchReason = await receivingPatch(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                method: 'PATCH',
                token: storeToken,
                body: { note: 'Updated note', reason: '   ' },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        expect(missingPatchReason.status).toBe(400)

        const missingDeleteReason = await receivingDelete(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                method: 'DELETE',
                token: storeToken,
                body: { reason: '' },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        expect(missingDeleteReason.status).toBe(400)

        const blockedIssueReverse = await requisitionIssuesDelete(
            makeNextRequest('http://localhost/api/store/requisition-issues?id=1', {
                method: 'DELETE',
                token: storeToken,
                body: { reason: 'Try reverse after batch' },
            }),
        )
        expect(blockedIssueReverse.status).toBe(409)
        expect((await blockedIssueReverse.json()).error.code).toBe(
            'DOWNSTREAM_DEPENDENCY_EXISTS',
        )
    })

    it('rejects changing rawMaterialSku or moving receivedAt past issuedAt on PATCH, and preserves historical cabinetCodes for depleted lots', async () => {
        state.rawMaterials.set('RM-FAT-02', {
            sku: 'RM-FAT-02',
            name: 'Beef Kidney Fat',
            category: 'FAT',
            status: 'ACTIVE',
        })
        state.receivings.set('RM-261214-01', {
            lotNo: 'RM-261214-01',
            receivingNo: 'RCV-261214-001',
            receivedAt: new Date('2026-12-14T01:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(1000),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(1000),
            remainingKg: new Prisma.Decimal(0),
        })
        state.receivingSuppliers.push({
            id: 1,
            lotNo: 'RM-261214-01',
            supplierCode: 'TH-MYC',
            billedKg: new Prisma.Decimal(1000),
            unitPrice: new Prisma.Decimal(12),
        })
        state.coldPutAways.push({
            id: 1,
            at: new Date('2026-12-14T01:15:00Z'),
            lotNo: 'RM-261214-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(1000),
        })
        state.requisitions.set('RQ-261214-01', {
            requisitionNo: 'RQ-261214-01',
            requestedAt: new Date('2026-12-14T02:00:00Z'),
            neededAt: new Date('2026-12-14T05:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(1000),
        })
        state.requisitionIssues.push({
            id: 1,
            requisitionNo: 'RQ-261214-01',
            round: 1,
            issuedAt: new Date('2026-12-14T03:00:00Z'),
            lotNo: 'RM-261214-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(1000),
        })

        // Changing rawMaterialSku after issue -> 409 DOWNSTREAM_DEPENDENCY_EXISTS
        const skuChangeRes = await receivingPatch(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                method: 'PATCH',
                token: storeToken,
                body: {
                    rawMaterialSku: 'RM-FAT-02',
                    reason: 'Attempt SKU change after issue',
                },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        expect(skuChangeRes.status).toBe(409)
        expect((await skuChangeRes.json()).error.code).toBe(
            'DOWNSTREAM_DEPENDENCY_EXISTS',
        )

        // Moving receivedAt past issuedAt without coldPutAways -> 400 INVALID_TIMESTAMP_ORDER
        state.coldPutAways.length = 0
        const lateReceivedAtRes = await receivingPatch(
            makeNextRequest('http://localhost/api/store/receivings/RM-261214-01', {
                method: 'PATCH',
                token: storeToken,
                body: {
                    receivedAt: '2026-12-14T04:00:00Z',
                    reason: 'Attempt backdate past issue',
                },
            }),
            { params: Promise.resolve({ lotNo: 'RM-261214-01' }) },
        )
        expect(lateReceivedAtRes.status).toBe(400)
        expect((await lateReceivedAtRes.json()).error.code).toBe(
            'INVALID_TIMESTAMP_ORDER',
        )

        // Restore coldPutAway and check depleted lot retains CS-001 cabinetCode
        state.coldPutAways.push({
            id: 1,
            at: new Date('2026-12-14T01:15:00Z'),
            lotNo: 'RM-261214-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(1000),
        })
        const coldRes = await coldPutAwaysGet(
            makeNextRequest('http://localhost/api/store/cold-put-aways', {
                token: storeToken,
            }),
        )
        const coldJson = await coldRes.json()
        expect(coldRes.status).toBe(200)
        expect(coldJson.data.lots[0].cabinetCodes).toEqual(['CS-001'])
    })

    it('deletes an unused Requisition with AuditLog and blocks 409 when Batch or Issues/Returns exist', async () => {
        state.requisitions.set('RQ-261214-09', {
            requisitionNo: 'RQ-261214-09',
            requestedAt: new Date('2026-12-14T02:00:00Z'),
            neededAt: new Date('2026-12-14T05:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(500),
        })

        // Block when Batch is linked
        state.batches.push({
            batchNo: 'BT-261214-09',
            requisitionNo: 'RQ-261214-09',
            startedAt: null,
        })
        const blockedByBatch = await requisitionDelete(
            makeNextRequest('http://localhost/api/store/requisitions/RQ-261214-09', {
                method: 'DELETE',
                token: storeToken,
                body: { reason: 'Try delete with batch' },
            }),
            { params: Promise.resolve({ requisitionNo: 'RQ-261214-09' }) },
        )
        expect(blockedByBatch.status).toBe(409)
        expect((await blockedByBatch.json()).error.code).toBe(
            'DOWNSTREAM_DEPENDENCY_EXISTS',
        )

        // Remove Batch link, add RequisitionIssue -> still blocked 409
        state.batches.length = 0
        state.requisitionIssues.push({
            id: 99,
            requisitionNo: 'RQ-261214-09',
            round: 1,
            issuedAt: new Date('2026-12-14T03:00:00Z'),
            lotNo: 'RM-261214-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(100),
        })
        const blockedByIssue = await requisitionDelete(
            makeNextRequest('http://localhost/api/store/requisitions/RQ-261214-09', {
                method: 'DELETE',
                token: storeToken,
                body: { reason: 'Try delete with issue' },
            }),
            { params: Promise.resolve({ requisitionNo: 'RQ-261214-09' }) },
        )
        expect(blockedByIssue.status).toBe(409)
        expect((await blockedByIssue.json()).error.code).toBe(
            'DOWNSTREAM_DEPENDENCY_EXISTS',
        )

        // Remove issue -> delete succeeds & writes DELETE AuditLog
        state.requisitionIssues.length = 0
        const okRes = await requisitionDelete(
            makeNextRequest('http://localhost/api/store/requisitions/RQ-261214-09', {
                method: 'DELETE',
                token: storeToken,
                body: { reason: 'Cancelled unused requisition' },
            }),
            { params: Promise.resolve({ requisitionNo: 'RQ-261214-09' }) },
        )
        expect(okRes.status).toBe(200)
        expect(state.requisitions.has('RQ-261214-09')).toBe(false)
        expect(
            state.auditLogs.some(
                (a) =>
                    a.action === AuditAction.DELETE &&
                    a.entityType === 'Requisition' &&
                    a.entityId === 'RQ-261214-09',
            ),
        ).toBe(true)
    })

    it('reconciles cold cabinet storedKg and activeLotCount against receiving.remainingKg on cross-cabinet historical issues', async () => {
        // Exhausted lot: put away 500 in CS-002, historically issued 500 from CS-001 -> must show 0 kg / 0 lots
        state.receivings.set('RM-260418-01', {
            lotNo: 'RM-260418-01',
            receivingNo: 'RCV-260418-001',
            receivedAt: new Date('2026-04-18T00:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(500),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(500),
            remainingKg: new Prisma.Decimal(0),
            suppliers: [],
        })
        state.coldPutAways.push({
            id: 1,
            at: new Date('2026-04-18T01:00:00Z'),
            lotNo: 'RM-260418-01',
            cabinetCode: 'CS-002',
            kg: new Prisma.Decimal(500),
        })
        state.requisitionIssues.push({
            id: 1,
            requisitionNo: 'RQ-260418-01',
            round: 1,
            issuedAt: new Date('2026-04-18T02:00:00Z'),
            lotNo: 'RM-260418-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(500),
        })

        // Active lot: put away 500 in CS-002, historically issued 200 from CS-001, remainingKg = 300 -> must cap CS-002 to 300 kg / 1 lot
        state.receivings.set('RM-261208-05', {
            lotNo: 'RM-261208-05',
            receivingNo: 'RCV-261208-005',
            receivedAt: new Date('2026-12-08T00:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(500),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(500),
            remainingKg: new Prisma.Decimal(300),
            suppliers: [],
        })
        state.coldPutAways.push({
            id: 2,
            at: new Date('2026-12-08T01:00:00Z'),
            lotNo: 'RM-261208-05',
            cabinetCode: 'CS-002',
            kg: new Prisma.Decimal(500),
        })
        state.requisitionIssues.push({
            id: 2,
            requisitionNo: 'RQ-261208-01',
            round: 1,
            issuedAt: new Date('2026-12-08T02:00:00Z'),
            lotNo: 'RM-261208-05',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(200),
        })

        const res = await coldPutAwaysGet(
            makeNextRequest('http://localhost/api/store/cold-put-aways', {
                token: storeToken,
            }),
        )
        const json = await res.json()
        expect(res.status).toBe(200)

        const cs001 = json.data.cabinets.find((c: any) => c.code === 'CS-001')
        const cs002 = json.data.cabinets.find((c: any) => c.code === 'CS-002')
        expect(cs001.storedKg).toBe(0)
        expect(cs001.activeLotCount).toBe(0)
        expect(cs002.storedKg).toBe(300)
        expect(cs002.activeLotCount).toBe(1)
        expect(cs002.headOfFifoLotNo).toBe('RM-261208-05')
    })

    it('supports manual closing of partially-issued requisitions and auto-closes when production starts batch', async () => {
        state.receivings.set('RM-261217-01', {
            lotNo: 'RM-261217-01',
            receivingNo: 'RCV-261217-001',
            receivedAt: new Date('2026-12-17T01:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            grossKg: new Prisma.Decimal(3000),
            tareKg: new Prisma.Decimal(0),
            netKg: new Prisma.Decimal(3000),
            remainingKg: new Prisma.Decimal(540),
            suppliers: [],
        })
        state.coldPutAways.push({
            id: 1,
            at: new Date('2026-12-17T02:00:00Z'),
            lotNo: 'RM-261217-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(3000),
        })

        // Case 1: Manual close on partially-issued RQ-261217-01 (2,460 / 2,500 kg)
        state.requisitions.set('RQ-261217-01', {
            requisitionNo: 'RQ-261217-01',
            requestedAt: new Date('2026-12-17T03:00:00Z'),
            neededAt: new Date('2026-12-17T05:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(2500),
            note: null,
        })

        // Reject manual close before any issue is recorded
        const noIssueClose = await requisitionPatch(
            makeNextRequest('http://localhost/api/store/requisitions/RQ-261217-01', {
                method: 'PATCH',
                token: storeToken,
                body: { action: 'close', reason: 'Close before issue' },
            }),
            { params: Promise.resolve({ requisitionNo: 'RQ-261217-01' }) },
        )
        expect(noIssueClose.status).toBe(400)
        expect((await noIssueClose.json()).error.code).toBe(
            'NO_ISSUES_RECORDED',
        )

        state.requisitionIssues.push({
            id: 1,
            requisitionNo: 'RQ-261217-01',
            round: 1,
            issuedAt: new Date('2026-12-17T03:30:00Z'),
            lotNo: 'RM-261217-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(2460),
        })

        const closeRes = await requisitionPatch(
            makeNextRequest('http://localhost/api/store/requisitions/RQ-261217-01', {
                method: 'PATCH',
                token: storeToken,
                body: {
                    action: 'close',
                    reason: 'Production proceeded with 2,460 kg',
                },
            }),
            { params: Promise.resolve({ requisitionNo: 'RQ-261217-01' }) },
        )
        expect(closeRes.status).toBe(200)
        const closeJson = await closeRes.json()
        expect(closeJson.data.status).toBe('CLOSED_PARTIAL')
        expect(closeJson.data.isClosedPartial).toBe(true)
        expect(closeJson.data.isClosed).toBe(true)
        expect(closeJson.data.pendingKg).toBe(0)
        expect(closeJson.data.shortfallKg).toBe(40)
        expect(
            state.auditLogs.some(
                (a) =>
                    a.action === AuditAction.UPDATE &&
                    a.entityType === 'Requisition' &&
                    a.entityId === 'RQ-261217-01',
            ),
        ).toBe(true)

        // Subsequent auto-FIFO issue on closed RQ returns 409 REQUISITION_ALREADY_CLOSED
        const issueClosedRes = await autoFifoPost(
            makeNextRequest('http://localhost/api/store/requisition-issues/auto-fifo', {
                method: 'POST',
                token: storeToken,
                body: {
                    requisitionNo: 'RQ-261217-01',
                    issuedAt: '2026-12-17T04:00:00Z',
                    kg: 40,
                },
            }),
        )
        expect(issueClosedRes.status).toBe(409)
        expect((await issueClosedRes.json()).error.code).toBe(
            'REQUISITION_ALREADY_CLOSED',
        )

        // Case 2: Auto-close when production starts batch on partial RQ-261217-02
        state.requisitions.set('RQ-261217-02', {
            requisitionNo: 'RQ-261217-02',
            requestedAt: new Date('2026-12-17T03:00:00Z'),
            neededAt: new Date('2026-12-17T05:00:00Z'),
            rawMaterialSku: 'RM-FAT-01',
            kg: new Prisma.Decimal(2500),
            note: null,
        })
        state.requisitionIssues.push({
            id: 2,
            requisitionNo: 'RQ-261217-02',
            round: 1,
            issuedAt: new Date('2026-12-17T03:30:00Z'),
            lotNo: 'RM-261217-01',
            cabinetCode: 'CS-001',
            kg: new Prisma.Decimal(2400),
        })
        state.batches.push({
            batchNo: 'BT-261217-02',
            requisitionNo: 'RQ-261217-02',
            startedAt: new Date('2026-12-17T04:00:00Z'),
            endedAt: null,
        })

        const listRes = await requisitionIssuesGet(
            makeNextRequest('http://localhost/api/store/requisition-issues', {
                token: storeToken,
            }),
        )
        const listJson = await listRes.json()
        expect(listRes.status).toBe(200)
        const rq2 = listJson.data.requisitions.find(
            (r: any) => r.requisitionNo === 'RQ-261217-02',
        )
        expect(rq2.status).toBe('CLOSED_PARTIAL')
        expect(rq2.isProductionStarted).toBe(true)
        expect(rq2.pendingKg).toBe(0)
        expect(rq2.shortfallKg).toBe(100)
    })
})
