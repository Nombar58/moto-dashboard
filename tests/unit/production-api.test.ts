import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction, BatchOilSource, BatchType, Prisma } from '@prisma/client'

const { mockPrisma, state } = vi.hoisted(() => {
    const dbState = {
        users: new Map<number, any>(),
        sequences: new Map<string, number>(),
        rawMaterials: new Map<string, any>(),
        products: new Map<string, any>(),
        tanks: new Map<string, any>(),
        requisitions: new Map<string, any>(),
        requisitionIssues: new Array<any>(),
        requisitionReturns: new Array<any>(),
        batches: new Map<string, any>(),
        finishGoods: new Map<string, any>(),
        cracklingLots: new Map<string, any>(),
        cracklingSources: new Array<any>(),
        tankPutAways: new Map<string, any>(),
        consolidations: new Map<string, any>(),
        consolidationSources: new Array<any>(),
        packaging: new Map<string, any>(),
        deliveryItems: new Array<any>(),
        productionPlanItems: new Array<any>(),
        qaInspections: new Array<any>(),
        coaCertificates: new Array<any>(),
        auditLogs: new Array<any>(),
        nextCracklingSourceId: 1,
        nextConsSourceId: 1,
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

    function hydrateRequisition(reqRow: any) {
        const rawMaterial =
            dbState.rawMaterials.get(reqRow.rawMaterialSku) ?? null
        const issues = dbState.requisitionIssues
            .filter((i) => i.requisitionNo === reqRow.requisitionNo)
            .map(clone)
        const returns = dbState.requisitionReturns
            .filter((r) => r.requisitionNo === reqRow.requisitionNo)
            .map(clone)
        const batch =
            Array.from(dbState.batches.values()).find(
                (b) => b.requisitionNo === reqRow.requisitionNo,
            ) ?? null
        return {
            ...clone(reqRow),
            rawMaterial: rawMaterial ? clone(rawMaterial) : null,
            issues,
            returns,
            batch: batch ? clone(batch) : null,
        }
    }

    function hydrateBatch(batch: any) {
        const reqRow = dbState.requisitions.get(batch.requisitionNo) ?? null
        const tank = batch.tankCode
            ? dbState.tanks.get(batch.tankCode) ?? null
            : null
        const finishGood = dbState.finishGoods.get(batch.batchNo) ?? null
        const cracklingSources = dbState.cracklingSources
            .filter((s) => s.batchNo === batch.batchNo)
            .map((s) => ({
                ...clone(s),
                cracklingLot: dbState.cracklingLots.get(s.ckLotNo)
                    ? clone(dbState.cracklingLots.get(s.ckLotNo))
                    : null,
            }))
        const planItems = dbState.productionPlanItems
            .filter((p) => p.linkedBatchNo === batch.batchNo)
            .map(clone)
        return {
            ...clone(batch),
            requisition: reqRow ? hydrateRequisition(reqRow) : null,
            tank: tank ? clone(tank) : null,
            finishGood: finishGood ? clone(finishGood) : null,
            cracklingSources,
            planItems,
        }
    }

    function hydrateFinishGood(fg: any) {
        const batch = dbState.batches.get(fg.batchNo) ?? null
        return {
            ...clone(fg),
            batch: batch ? hydrateBatch(batch) : null,
        }
    }

    function hydrateCracklingLot(ck: any) {
        const product = dbState.products.get(ck.productSku) ?? null
        const sources = dbState.cracklingSources
            .filter((s) => s.ckLotNo === ck.ckLotNo)
            .map((s) => {
                const batch = dbState.batches.get(s.batchNo) ?? null
                return {
                    ...clone(s),
                    batch: batch ? hydrateBatch(batch) : null,
                }
            })
        const deliveryItems = dbState.deliveryItems
            .filter((d) => d.ckLotNo === ck.ckLotNo)
            .map(clone)
        const coaCertificates = dbState.coaCertificates
            .filter((c) => c.ckLotNo === ck.ckLotNo)
            .map(clone)
        return {
            ...clone(ck),
            product: product ? clone(product) : null,
            sources,
            deliveryItems,
            coaCertificates,
            _count: {
                deliveryItems: deliveryItems.length,
                coaCertificates: coaCertificates.length,
            },
        }
    }

    function hydrateTankPutAway(tpa: any) {
        const tank = dbState.tanks.get(tpa.tankCode) ?? null
        const cs =
            dbState.consolidationSources.find((s) => s.lotNo === tpa.lotNo) ??
            null
        return {
            ...clone(tpa),
            tank: tank ? clone(tank) : null,
            consolidationSource: cs ? clone(cs) : null,
        }
    }

    function hydrateConsolidation(cl: any) {
        const destTank = dbState.tanks.get(cl.destTankCode) ?? null
        const sources = dbState.consolidationSources
            .filter((s) => s.clLotNo === cl.clLotNo)
            .map((s) => ({
                ...clone(s),
                tank: dbState.tanks.get(s.tankCode)
                    ? clone(dbState.tanks.get(s.tankCode))
                    : null,
                tankPutAway: dbState.tankPutAways.get(s.lotNo)
                    ? clone(dbState.tankPutAways.get(s.lotNo))
                    : null,
            }))
        const packaging = Array.from(dbState.packaging.values())
            .filter((p) => p.clLotNo === cl.clLotNo)
            .map(clone)
        const coaCertificates = dbState.coaCertificates
            .filter((c) => c.clLotNo === cl.clLotNo)
            .map(clone)
        return {
            ...clone(cl),
            destTank: destTank ? clone(destTank) : null,
            sources,
            packaging,
            _count: {
                packaging: packaging.length,
                coaCertificates: coaCertificates.length,
            },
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
                    if (!dbState.sequences.has(prefixDate)) return []
                    return [{ last_seq: dbState.sequences.get(prefixDate)! }]
                }
                if (sql.includes('FROM tanks') && sql.includes('WHERE code =')) {
                    const code = String(values[0])
                    const tank = dbState.tanks.get(code)
                    if (!tank) return []
                    return [
                        {
                            code: tank.code,
                            capacity_kg: tank.capacityKg,
                            active: tank.active,
                        },
                    ]
                }
                if (
                    sql.includes('FROM crackling_lots') &&
                    sql.includes('WHERE ck_lot_no =')
                ) {
                    const ckLotNo = String(values[0])
                    const ck = dbState.cracklingLots.get(ckLotNo)
                    if (!ck) return []
                    return [
                        {
                            ck_lot_no: ck.ckLotNo,
                            collected_at: new Date(ck.collectedAt),
                            product_sku: ck.productSku,
                            remaining_kg: ck.remainingKg,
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
            findMany: vi.fn(async () => {
                return Array.from(dbState.rawMaterials.values()).map(clone)
            }),
        },
        product: {
            findUnique: vi.fn(async ({ where }: any) => {
                const p = dbState.products.get(where.sku)
                return p ? clone(p) : null
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.products.values()).map(clone)
            }),
        },
        tank: {
            findUnique: vi.fn(async ({ where }: any) => {
                const t = dbState.tanks.get(where.code)
                return t ? clone(t) : null
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.tanks.values())
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone)
            }),
        },
        requisition: {
            findUnique: vi.fn(async ({ where }: any) => {
                const r = dbState.requisitions.get(where.requisitionNo)
                return r ? hydrateRequisition(r) : null
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.requisitions.values()).map(
                    hydrateRequisition,
                )
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.requisitions.has(data.requisitionNo)) {
                    throw makePrismaError('P2002', 'Duplicate requisitionNo')
                }
                const row = {
                    requisitionNo: data.requisitionNo,
                    requestedAt: new Date(data.requestedAt),
                    neededAt: new Date(data.neededAt),
                    rawMaterialSku: data.rawMaterialSku,
                    kg: new Prisma.Decimal(data.kg),
                    note: data.note ?? null,
                    createdBy: data.createdBy ?? null,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                }
                dbState.requisitions.set(row.requisitionNo, row)
                return hydrateRequisition(row)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.requisitions.get(where.requisitionNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                dbState.requisitions.delete(where.requisitionNo)
                return clone(existing)
            }),
        },
        batch: {
            findUnique: vi.fn(async ({ where }: any) => {
                const b = where.batchNo
                    ? dbState.batches.get(where.batchNo)
                    : Array.from(dbState.batches.values()).find(
                          (x) => x.requisitionNo === where.requisitionNo,
                      )
                return b ? hydrateBatch(b) : null
            }),
            findMany: vi.fn(async ({ where, skip = 0, take }: any = {}) => {
                let rows = Array.from(dbState.batches.values()).map(hydrateBatch)
                if (where?.batchType) {
                    rows = rows.filter((r) => r.batchType === where.batchType)
                }
                if (where?.isBackdated !== undefined) {
                    rows = rows.filter(
                        (r) => r.isBackdated === where.isBackdated,
                    )
                }
                rows.sort(
                    (a, b) =>
                        new Date(b.batchDate).getTime() -
                            new Date(a.batchDate).getTime() ||
                        b.batchNo.localeCompare(a.batchNo),
                )
                return take ? rows.slice(skip, skip + take) : rows
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                let rows = Array.from(dbState.batches.values())
                if (where?.batchType) {
                    rows = rows.filter((r) => r.batchType === where.batchType)
                }
                if (where?.isBackdated !== undefined) {
                    rows = rows.filter(
                        (r) => r.isBackdated === where.isBackdated,
                    )
                }
                return rows.length
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.batches.has(data.batchNo)) {
                    throw makePrismaError('P2002', 'Duplicate batchNo')
                }
                const row = {
                    batchNo: data.batchNo,
                    batchDate: new Date(data.batchDate),
                    batchType: data.batchType ?? BatchType.NORMAL,
                    requisitionNo: data.requisitionNo,
                    hotOilTempC:
                        data.hotOilTempC !== null &&
                        data.hotOilTempC !== undefined
                            ? new Prisma.Decimal(data.hotOilTempC)
                            : null,
                    renderingTempC:
                        data.renderingTempC !== null &&
                        data.renderingTempC !== undefined
                            ? new Prisma.Decimal(data.renderingTempC)
                            : null,
                    source: data.source ?? BatchOilSource.UNKNOWN,
                    ref: data.ref ?? null,
                    tankCode: data.tankCode ?? null,
                    initialOilKg: new Prisma.Decimal(data.initialOilKg ?? 0),
                    startedAt: data.startedAt ? new Date(data.startedAt) : null,
                    endedAt: data.endedAt ? new Date(data.endedAt) : null,
                    isBackdated: data.isBackdated ?? false,
                    recordedAt: data.recordedAt
                        ? new Date(data.recordedAt)
                        : new Date(),
                    note: data.note ?? null,
                    createdBy: data.createdBy ?? null,
                }
                dbState.batches.set(row.batchNo, row)
                return hydrateBatch(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.batches.get(where.batchNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                const updated = {
                    ...existing,
                    ...(data.batchDate !== undefined
                        ? { batchDate: new Date(data.batchDate) }
                        : {}),
                    ...(data.batchType !== undefined
                        ? { batchType: data.batchType }
                        : {}),
                    ...(data.hotOilTempC !== undefined
                        ? {
                              hotOilTempC:
                                  data.hotOilTempC === null
                                      ? null
                                      : new Prisma.Decimal(data.hotOilTempC),
                          }
                        : {}),
                    ...(data.renderingTempC !== undefined
                        ? {
                              renderingTempC:
                                  data.renderingTempC === null
                                      ? null
                                      : new Prisma.Decimal(data.renderingTempC),
                          }
                        : {}),
                    ...(data.source !== undefined
                        ? { source: data.source }
                        : {}),
                    ...(data.ref !== undefined ? { ref: data.ref } : {}),
                    ...(data.tankCode !== undefined
                        ? { tankCode: data.tankCode }
                        : {}),
                    ...(data.initialOilKg !== undefined
                        ? {
                              initialOilKg: new Prisma.Decimal(
                                  data.initialOilKg,
                              ),
                          }
                        : {}),
                    ...(data.startedAt !== undefined
                        ? {
                              startedAt: data.startedAt
                                  ? new Date(data.startedAt)
                                  : null,
                          }
                        : {}),
                    ...(data.endedAt !== undefined
                        ? {
                              endedAt: data.endedAt
                                  ? new Date(data.endedAt)
                                  : null,
                          }
                        : {}),
                    ...(data.isBackdated !== undefined
                        ? { isBackdated: data.isBackdated }
                        : {}),
                    ...(data.recordedAt !== undefined
                        ? { recordedAt: new Date(data.recordedAt) }
                        : {}),
                    ...(data.note !== undefined ? { note: data.note } : {}),
                }
                dbState.batches.set(where.batchNo, updated)
                return hydrateBatch(updated)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.batches.get(where.batchNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                dbState.batches.delete(where.batchNo)
                return clone(existing)
            }),
        },
        finishGood: {
            findUnique: vi.fn(async ({ where }: any) => {
                const fg = dbState.finishGoods.get(where.batchNo)
                return fg ? hydrateFinishGood(fg) : null
            }),
            findMany: vi.fn(async ({ skip = 0, take }: any = {}) => {
                const rows = Array.from(dbState.finishGoods.values())
                    .sort((a, b) => b.batchNo.localeCompare(a.batchNo))
                    .map(hydrateFinishGood)
                return take ? rows.slice(skip, skip + take) : rows
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                if (where?.batchNo) {
                    return dbState.finishGoods.has(where.batchNo) ? 1 : 0
                }
                return dbState.finishGoods.size
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.finishGoods.has(data.batchNo)) {
                    throw makePrismaError('P2002', 'Duplicate FinishGood')
                }
                const row = {
                    batchNo: data.batchNo,
                    startedAt: new Date(data.startedAt),
                    endedAt: new Date(data.endedAt),
                    oilKg: new Prisma.Decimal(data.oilKg),
                    cracklingKg: new Prisma.Decimal(data.cracklingKg),
                }
                dbState.finishGoods.set(row.batchNo, row)
                return hydrateFinishGood(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.finishGoods.get(where.batchNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                const updated = {
                    ...existing,
                    ...(data.startedAt !== undefined
                        ? { startedAt: new Date(data.startedAt) }
                        : {}),
                    ...(data.endedAt !== undefined
                        ? { endedAt: new Date(data.endedAt) }
                        : {}),
                    ...(data.oilKg !== undefined
                        ? { oilKg: new Prisma.Decimal(data.oilKg) }
                        : {}),
                    ...(data.cracklingKg !== undefined
                        ? { cracklingKg: new Prisma.Decimal(data.cracklingKg) }
                        : {}),
                }
                dbState.finishGoods.set(where.batchNo, updated)
                return hydrateFinishGood(updated)
            }),
            upsert: vi.fn(async ({ where, create, update }: any) => {
                const existing = dbState.finishGoods.get(where.batchNo)
                if (existing) {
                    const updated = {
                        ...existing,
                        startedAt: new Date(update.startedAt),
                        endedAt: new Date(update.endedAt),
                        oilKg: new Prisma.Decimal(update.oilKg),
                        cracklingKg: new Prisma.Decimal(update.cracklingKg),
                    }
                    dbState.finishGoods.set(where.batchNo, updated)
                    return hydrateFinishGood(updated)
                }
                const created = {
                    batchNo: create.batchNo,
                    startedAt: new Date(create.startedAt),
                    endedAt: new Date(create.endedAt),
                    oilKg: new Prisma.Decimal(create.oilKg),
                    cracklingKg: new Prisma.Decimal(create.cracklingKg),
                }
                dbState.finishGoods.set(created.batchNo, created)
                return hydrateFinishGood(created)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.finishGoods.get(where.batchNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                dbState.finishGoods.delete(where.batchNo)
                return clone(existing)
            }),
        },
        cracklingLot: {
            findUnique: vi.fn(async ({ where }: any) => {
                const ck = dbState.cracklingLots.get(where.ckLotNo)
                return ck ? hydrateCracklingLot(ck) : null
            }),
            findMany: vi.fn(async ({ skip = 0, take }: any = {}) => {
                const rows = Array.from(dbState.cracklingLots.values())
                    .sort((a, b) => b.ckLotNo.localeCompare(a.ckLotNo))
                    .map(hydrateCracklingLot)
                return take ? rows.slice(skip, skip + take) : rows
            }),
            count: vi.fn(async () => dbState.cracklingLots.size),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.cracklingLots.has(data.ckLotNo)) {
                    throw makePrismaError('P2002', 'Duplicate ckLotNo')
                }
                const row = {
                    ckLotNo: data.ckLotNo,
                    collectedAt: new Date(data.collectedAt),
                    productSku: data.productSku,
                    remainingKg: new Prisma.Decimal(data.remainingKg),
                }
                dbState.cracklingLots.set(row.ckLotNo, row)
                return hydrateCracklingLot(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.cracklingLots.get(where.ckLotNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                const updated = {
                    ...existing,
                    ...(data.collectedAt !== undefined
                        ? { collectedAt: new Date(data.collectedAt) }
                        : {}),
                    ...(data.productSku !== undefined
                        ? { productSku: data.productSku }
                        : {}),
                    ...(data.remainingKg !== undefined
                        ? { remainingKg: new Prisma.Decimal(data.remainingKg) }
                        : {}),
                }
                dbState.cracklingLots.set(where.ckLotNo, updated)
                return hydrateCracklingLot(updated)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.cracklingLots.get(where.ckLotNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                dbState.cracklingLots.delete(where.ckLotNo)
                dbState.cracklingSources = dbState.cracklingSources.filter(
                    (s) => s.ckLotNo !== where.ckLotNo,
                )
                return clone(existing)
            }),
        },
        cracklingSource: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.cracklingSources
                    .filter((s) => {
                        if (where?.batchNo && s.batchNo !== where.batchNo) {
                            return false
                        }
                        if (where?.ckLotNo && s.ckLotNo !== where.ckLotNo) {
                            return false
                        }
                        return true
                    })
                    .map((s) => ({
                        ...clone(s),
                        cracklingLot: dbState.cracklingLots.get(s.ckLotNo)
                            ? clone(dbState.cracklingLots.get(s.ckLotNo))
                            : null,
                    }))
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.cracklingSources.filter((s) =>
                    where?.batchNo ? s.batchNo === where.batchNo : true,
                ).length
            }),
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    id: dbState.nextCracklingSourceId++,
                    ckLotNo: data.ckLotNo,
                    batchNo: data.batchNo,
                    kg: new Prisma.Decimal(data.kg),
                }
                dbState.cracklingSources.push(row)
                return clone(row)
            }),
            createMany: vi.fn(async ({ data }: any) => {
                for (const item of data) {
                    dbState.cracklingSources.push({
                        id: dbState.nextCracklingSourceId++,
                        ckLotNo: item.ckLotNo,
                        batchNo: item.batchNo,
                        kg: new Prisma.Decimal(item.kg),
                    })
                }
                return { count: data.length }
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                const before = dbState.cracklingSources.length
                dbState.cracklingSources = dbState.cracklingSources.filter(
                    (s) => s.ckLotNo !== where.ckLotNo,
                )
                return { count: before - dbState.cracklingSources.length }
            }),
        },
        tankPutAway: {
            findUnique: vi.fn(async ({ where }: any) => {
                const tpa = dbState.tankPutAways.get(where.lotNo)
                return tpa ? hydrateTankPutAway(tpa) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.tankPutAways.values())
                    .filter((tpa) => {
                        if (where?.tankCode && tpa.tankCode !== where.tankCode) {
                            return false
                        }
                        if (
                            where?.lotNo?.in &&
                            !where.lotNo.in.includes(tpa.lotNo)
                        ) {
                            return false
                        }
                        return true
                    })
                    .map(hydrateTankPutAway)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                const lots: string[] = where?.lotNo?.in ?? []
                return Array.from(dbState.tankPutAways.values()).filter((t) =>
                    lots.length > 0 ? lots.includes(t.lotNo) : true,
                ).length
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.tankPutAways.has(data.lotNo)) {
                    throw makePrismaError('P2002', 'Duplicate TankPutAway')
                }
                const row = {
                    lotNo: data.lotNo,
                    at: new Date(data.at),
                    tankCode: data.tankCode,
                    kg: new Prisma.Decimal(data.kg),
                }
                dbState.tankPutAways.set(row.lotNo, row)
                return hydrateTankPutAway(row)
            }),
        },
        consolidation: {
            findUnique: vi.fn(async ({ where }: any) => {
                const cl = dbState.consolidations.get(where.clLotNo)
                return cl ? hydrateConsolidation(cl) : null
            }),
            findMany: vi.fn(async ({ where, skip = 0, take }: any = {}) => {
                let rows = Array.from(dbState.consolidations.values())
                if (where?.destTankCode) {
                    rows = rows.filter(
                        (r) => r.destTankCode === where.destTankCode,
                    )
                }
                const mapped = rows
                    .sort((a, b) => b.clLotNo.localeCompare(a.clLotNo))
                    .map(hydrateConsolidation)
                return take ? mapped.slice(skip, skip + take) : mapped
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                if (where?.destTankCode) {
                    return Array.from(dbState.consolidations.values()).filter(
                        (r) => r.destTankCode === where.destTankCode,
                    ).length
                }
                return dbState.consolidations.size
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.consolidations.has(data.clLotNo)) {
                    throw makePrismaError('P2002', 'Duplicate clLotNo')
                }
                const row = {
                    clLotNo: data.clLotNo,
                    consolidatedAt: new Date(data.consolidatedAt),
                    destTankCode: data.destTankCode,
                    outputKg: new Prisma.Decimal(data.outputKg),
                    remainingKg: new Prisma.Decimal(data.remainingKg),
                }
                dbState.consolidations.set(row.clLotNo, row)
                return hydrateConsolidation(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.consolidations.get(where.clLotNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                const updated = {
                    ...existing,
                    ...(data.consolidatedAt !== undefined
                        ? { consolidatedAt: new Date(data.consolidatedAt) }
                        : {}),
                    ...(data.destTankCode !== undefined
                        ? { destTankCode: data.destTankCode }
                        : {}),
                    ...(data.outputKg !== undefined
                        ? { outputKg: new Prisma.Decimal(data.outputKg) }
                        : {}),
                    ...(data.remainingKg !== undefined
                        ? { remainingKg: new Prisma.Decimal(data.remainingKg) }
                        : {}),
                }
                dbState.consolidations.set(where.clLotNo, updated)
                return hydrateConsolidation(updated)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.consolidations.get(where.clLotNo)
                if (!existing) throw makePrismaError('P2025', 'Not found')
                dbState.consolidations.delete(where.clLotNo)
                dbState.consolidationSources =
                    dbState.consolidationSources.filter(
                        (s) => s.clLotNo !== where.clLotNo,
                    )
                return clone(existing)
            }),
        },
        consolidationSource: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.consolidationSources
                    .filter((s) =>
                        where?.tankCode ? s.tankCode === where.tankCode : true,
                    )
                    .map((s) => ({
                        ...clone(s),
                        consolidation: dbState.consolidations.get(s.clLotNo)
                            ? clone(dbState.consolidations.get(s.clLotNo))
                            : null,
                    }))
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                const lots: string[] = where?.lotNo?.in ?? []
                return dbState.consolidationSources.filter((s) =>
                    lots.length > 0 ? lots.includes(s.lotNo) : true,
                ).length
            }),
            createMany: vi.fn(async ({ data }: any) => {
                for (const item of data) {
                    const dup = dbState.consolidationSources.some(
                        (s) => s.lotNo === item.lotNo,
                    )
                    if (dup) {
                        throw makePrismaError(
                            'P2002',
                            'Duplicate ConsolidationSource lotNo',
                        )
                    }
                    dbState.consolidationSources.push({
                        id: dbState.nextConsSourceId++,
                        clLotNo: item.clLotNo,
                        lotNo: item.lotNo,
                        tankCode: item.tankCode,
                        kg: new Prisma.Decimal(item.kg),
                    })
                }
                return { count: data.length }
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                const before = dbState.consolidationSources.length
                dbState.consolidationSources =
                    dbState.consolidationSources.filter(
                        (s) => s.clLotNo !== where.clLotNo,
                    )
                return { count: before - dbState.consolidationSources.length }
            }),
        },
        packaging: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.packaging.values())
                    .filter((p) =>
                        where?.tankCode ? p.tankCode === where.tankCode : true,
                    )
                    .map(clone)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.packaging.values()).filter((p) =>
                    where?.clLotNo ? p.clLotNo === where.clLotNo : true,
                ).length
            }),
        },
        deliveryItem: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.deliveryItems.filter((d) =>
                    where?.ckLotNo ? d.ckLotNo === where.ckLotNo : true,
                ).length
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.deliveryItems
                    .filter((d) =>
                        where?.ckLotNo ? d.ckLotNo === where.ckLotNo : true,
                    )
                    .map(clone)
            }),
        },
        productionPlanItem: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.productionPlanItems.filter((p) =>
                    where?.linkedBatchNo
                        ? p.linkedBatchNo === where.linkedBatchNo
                        : true,
                ).length
            }),
        },
        qaInspection: {
            count: vi.fn(async ({ where }: any = {}) => {
                const lots: string[] = where?.lotNo?.in
                    ? where.lotNo.in
                    : where?.lotNo
                      ? [where.lotNo]
                      : []
                return dbState.qaInspections.filter((q) =>
                    lots.length > 0 ? lots.includes(q.lotNo) : true,
                ).length
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                const lots: string[] = where?.lotNo?.in
                    ? where.lotNo.in
                    : where?.lotNo
                      ? [where.lotNo]
                      : []
                return dbState.qaInspections
                    .filter((q) =>
                        lots.length > 0 ? lots.includes(q.lotNo) : true,
                    )
                    .map(clone)
            }),
        },
        coaCertificate: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.coaCertificates.filter((c) => {
                    if (where?.clLotNo && c.clLotNo !== where.clLotNo)
                        return false
                    if (where?.ckLotNo && c.ckLotNo !== where.ckLotNo)
                        return false
                    return true
                }).length
            }),
        },
        auditLog: {
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    id: dbState.auditLogs.length + 1,
                    ...clone(data),
                    createdAt: new Date(),
                }
                dbState.auditLogs.push(row)
                return row
            }),
        },
        user: {
            findUnique: vi.fn(async ({ where }: any) => {
                const u = dbState.users.get(where.id)
                return u ? clone(u) : null
            }),
        },
    }

    const prismaClient = {
        ...tx,
        $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<any>) => {
            const snapshot = {
                sequences: new Map(dbState.sequences),
                requisitions: new Map(
                    Array.from(dbState.requisitions.entries()).map(([k, v]) => [
                        k,
                        clone(v),
                    ]),
                ),
                batches: new Map(
                    Array.from(dbState.batches.entries()).map(([k, v]) => [
                        k,
                        clone(v),
                    ]),
                ),
                finishGoods: new Map(
                    Array.from(dbState.finishGoods.entries()).map(([k, v]) => [
                        k,
                        clone(v),
                    ]),
                ),
                cracklingLots: new Map(
                    Array.from(dbState.cracklingLots.entries()).map(([k, v]) => [
                        k,
                        clone(v),
                    ]),
                ),
                cracklingSources: clone(dbState.cracklingSources),
                tankPutAways: new Map(
                    Array.from(dbState.tankPutAways.entries()).map(([k, v]) => [
                        k,
                        clone(v),
                    ]),
                ),
                consolidations: new Map(
                    Array.from(dbState.consolidations.entries()).map(([k, v]) => [
                        k,
                        clone(v),
                    ]),
                ),
                consolidationSources: clone(dbState.consolidationSources),
                auditLogs: clone(dbState.auditLogs),
            }
            try {
                return await fn(tx)
            } catch (err) {
                dbState.sequences = snapshot.sequences
                dbState.requisitions = snapshot.requisitions
                dbState.batches = snapshot.batches
                dbState.finishGoods = snapshot.finishGoods
                dbState.cracklingLots = snapshot.cracklingLots
                dbState.cracklingSources = snapshot.cracklingSources
                dbState.tankPutAways = snapshot.tankPutAways
                dbState.consolidations = snapshot.consolidations
                dbState.consolidationSources = snapshot.consolidationSources
                dbState.auditLogs = snapshot.auditLogs
                throw err
            }
        }),
    }

    return { mockPrisma: prismaClient, state: dbState }
})

vi.mock('@/lib/db', () => ({ prisma: mockPrisma }))

import { signSessionJwt } from '@/lib/auth/jwt'
import { AUTH_COOKIE_NAME } from '@/lib/auth/jwt'
import {
    GET as getBatches,
    POST as createBatch,
} from '@/app/api/production/batches/route'
import {
    GET as getBatchByNo,
    PATCH as updateBatch,
    DELETE as deleteBatch,
} from '@/app/api/production/batches/[batchNo]/route'
import { POST as postBackdatedRecording } from '@/app/api/production/backdated-recording/route'
import {
    GET as getFinishGoods,
    POST as createFinishGood,
    PATCH as patchFinishGood,
    DELETE as deleteFinishGood,
} from '@/app/api/production/finish-goods/route'
import {
    GET as getCracklingLots,
    POST as createCracklingLot,
    PATCH as patchCracklingLot,
    DELETE as deleteCracklingLot,
} from '@/app/api/production/crackling-lots/route'
import {
    GET as getConsolidations,
    POST as createConsolidation,
} from '@/app/api/production/consolidations/route'
import {
    GET as getConsolidationByNo,
    PATCH as updateConsolidation,
    DELETE as deleteConsolidation,
} from '@/app/api/production/consolidations/[clLotNo]/route'

async function makeReq(
    method: string,
    urlPath: string,
    userId: number,
    body?: unknown,
): Promise<NextRequest> {
    const user = state.users.get(userId)!
    const token = await signSessionJwt({
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        department: user.department,
        tokenVersion: user.tokenVersion,
        mustChangePassword: user.mustChangePassword,
    })
    return new NextRequest(`http://localhost:3000${urlPath}`, {
        method,
        headers: {
            'content-type': 'application/json',
            cookie: `${AUTH_COOKIE_NAME}=${token}`,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    })
}

describe('Menu 6 Production APIs', () => {
    beforeEach(() => {
        state.users.clear()
        state.sequences.clear()
        state.rawMaterials.clear()
        state.products.clear()
        state.tanks.clear()
        state.requisitions.clear()
        state.requisitionIssues = []
        state.requisitionReturns = []
        state.batches.clear()
        state.finishGoods.clear()
        state.cracklingLots.clear()
        state.cracklingSources = []
        state.tankPutAways.clear()
        state.consolidations.clear()
        state.consolidationSources = []
        state.packaging.clear()
        state.deliveryItems = []
        state.productionPlanItems = []
        state.qaInspections = []
        state.coaCertificates = []
        state.auditLogs = []
        state.nextCracklingSourceId = 1
        state.nextConsSourceId = 1

        state.users.set(1, {
            id: 1,
            email: 'prod@motofood.co.th',
            fullName: 'Production Lead',
            role: 'PRODUCTION',
            department: 'PRODUCTION',
            status: 'ACTIVE',
            mustChangePassword: false,
            tokenVersion: 1,
            deletedAt: null,
        })
        state.users.set(2, {
            id: 2,
            email: 'purchase@motofood.co.th',
            fullName: 'Purchase User',
            role: 'PURCHASE',
            department: 'PURCHASE',
            status: 'ACTIVE',
            mustChangePassword: false,
            tokenVersion: 1,
            deletedAt: null,
        })
        state.users.set(3, {
            id: 3,
            email: 'qa@motofood.co.th',
            fullName: 'QA User',
            role: 'QA',
            department: 'QA',
            status: 'ACTIVE',
            mustChangePassword: false,
            tokenVersion: 1,
            deletedAt: null,
        })

        state.rawMaterials.set('RM-BEEF-FAT', {
            sku: 'RM-BEEF-FAT',
            name: 'Beef Fat',
            category: 'FAT',
            status: 'ACTIVE',
        })
        state.products.set('CRACKLING', {
            sku: 'CRACKLING',
            name: 'Pork & Beef Crackling',
            status: 'ACTIVE',
        })
        state.tanks.set('TANK-01', {
            code: 'TANK-01',
            name: 'Tank 1',
            capacityKg: new Prisma.Decimal(2000),
            active: true,
        })
        state.tanks.set('TANK-02', {
            code: 'TANK-02',
            name: 'Tank 2',
            capacityKg: new Prisma.Decimal(1500),
            active: true,
        })
        state.tanks.set('TANK-OFF', {
            code: 'TANK-OFF',
            name: 'Inactive Tank',
            capacityKg: new Prisma.Decimal(1000),
            active: false,
        })
    })

    describe('RBAC permissions', () => {
        it('denies PURCHASE (403) and limits QA to read-only (403 on write)', async () => {
            const purchaseGet = await getBatches(
                await makeReq('GET', '/api/production/batches', 2),
            )
            expect(purchaseGet.status).toBe(403)

            const qaGet = await getBatches(
                await makeReq('GET', '/api/production/batches', 3),
            )
            expect(qaGet.status).toBe(200)

            const qaPost = await createBatch(
                await makeReq('POST', '/api/production/batches', 3, {
                    batchDate: '2026-12-10T08:00:00+07:00',
                    batchType: 'NORMAL',
                    source: 'UNKNOWN',
                    autoRequisition: {
                        rawMaterialSku: 'RM-BEEF-FAT',
                        kg: 1000,
                    },
                }),
            )
            expect(qaPost.status).toBe(403)
        })
    })

    describe('Batches & Auto-RQ', () => {
        it('atomically creates BT-YYMMDD-NN and linked RQ-YYMMDD-NN with audit logs', async () => {
            const res = await createBatch(
                await makeReq('POST', '/api/production/batches', 1, {
                    batchDate: '2026-12-10T08:00:00+07:00',
                    batchType: 'NORMAL',
                    hotOilTempC: 115,
                    renderingTempC: 125,
                    source: 'LOT',
                    tankCode: 'TANK-01',
                    initialOilKg: 100,
                    autoRequisition: {
                        rawMaterialSku: 'RM-BEEF-FAT',
                        kg: 1500,
                    },
                    note: 'Morning batch',
                }),
            )
            expect(res.status).toBe(201)
            const json = await res.json()
            expect(json.ok).toBe(true)
            expect(json.data.batchNo).toBe('BT-261210-01')
            expect(json.data.requisitionNo).toBe('RQ-261210-01')
            expect(json.data.requisition.rawMaterialSku).toBe('RM-BEEF-FAT')
            expect(Number(json.data.requisition.kg)).toBe(1500)
            expect(state.auditLogs.some((a) => a.entityType === 'Requisition')).toBe(true)
            expect(state.auditLogs.some((a) => a.entityType === 'Batch')).toBe(true)
        })

        it('links an existing unused requisition and rejects duplicate link with 409', async () => {
            state.requisitions.set('RQ-261210-09', {
                requisitionNo: 'RQ-261210-09',
                requestedAt: new Date('2026-12-10T06:00:00+07:00'),
                neededAt: new Date('2026-12-10T08:00:00+07:00'),
                rawMaterialSku: 'RM-BEEF-FAT',
                kg: new Prisma.Decimal(1000),
                note: null,
            })

            const first = await createBatch(
                await makeReq('POST', '/api/production/batches', 1, {
                    batchDate: '2026-12-10T08:00:00+07:00',
                    batchType: 'BOMB',
                    source: 'UNFILTERED_BATCH',
                    requisitionNo: 'RQ-261210-09',
                }),
            )
            expect(first.status).toBe(201)

            const second = await createBatch(
                await makeReq('POST', '/api/production/batches', 1, {
                    batchDate: '2026-12-10T09:00:00+07:00',
                    batchType: 'NORMAL',
                    source: 'UNKNOWN',
                    requisitionNo: 'RQ-261210-09',
                }),
            )
            expect(second.status).toBe(409)
            const errJson = await second.json()
            expect(errJson.error.code).toBe('REQUISITION_ALREADY_LINKED')
        })

        it('updates batch with audit reason and blocks delete when FinishGood, PlanItem, or QA exists', async () => {
            const created = await createBatch(
                await makeReq('POST', '/api/production/batches', 1, {
                    batchDate: '2026-12-10T08:00:00+07:00',
                    batchType: 'NORMAL',
                    source: 'UNKNOWN',
                    autoRequisition: {
                        rawMaterialSku: 'RM-BEEF-FAT',
                        kg: 1000,
                    },
                }),
            )
            const { data: batch } = await created.json()

            const patched = await updateBatch(
                await makeReq('PATCH', `/api/production/batches/${batch.batchNo}`, 1, {
                    hotOilTempC: 118.5,
                    reason: 'Thermometer calibration correction',
                }),
                { params: Promise.resolve({ batchNo: batch.batchNo }) },
            )
            expect(patched.status).toBe(200)
            const patchedJson = await patched.json()
            expect(Number(patchedJson.data.hotOilTempC)).toBe(118.5)

            // Block delete when ProductionPlanItem links to batch
            state.productionPlanItems.push({
                id: 1,
                planNo: 'PLAN-261210-01',
                linkedBatchNo: batch.batchNo,
            })
            const blockedByPlan = await deleteBatch(
                await makeReq('DELETE', `/api/production/batches/${batch.batchNo}`, 1, {
                    reason: 'Cleanup',
                }),
                { params: Promise.resolve({ batchNo: batch.batchNo }) },
            )
            expect(blockedByPlan.status).toBe(409)
            state.productionPlanItems = []

            // Block delete when QA inspection exists for FG-${batchNo}
            state.qaInspections.push({
                id: 1,
                lotNo: `FG-${batch.batchNo}`,
                stage: 'POST_PRODUCTION',
            })
            const blockedByQa = await deleteBatch(
                await makeReq('DELETE', `/api/production/batches/${batch.batchNo}`, 1, {
                    reason: 'Cleanup',
                }),
                { params: Promise.resolve({ batchNo: batch.batchNo }) },
            )
            expect(blockedByQa.status).toBe(409)
            state.qaInspections = []

            // Allow delete when no downstream dependencies exist and auto-delete unused linked RQ
            const deleted = await deleteBatch(
                await makeReq('DELETE', `/api/production/batches/${batch.batchNo}`, 1, {
                    reason: 'Cancelled before production',
                }),
                { params: Promise.resolve({ batchNo: batch.batchNo }) },
            )
            expect(deleted.status).toBe(200)
            const deletedJson = await deleted.json()
            expect(deletedJson.data.deletedRequisitionNo).toBe(batch.requisitionNo)
            expect(state.batches.has(batch.batchNo)).toBe(false)
            expect(state.requisitions.has(batch.requisitionNo)).toBe(false)

            // Deleting a Batch whose RQ already has an issue keeps the RQ (preserved for FIFO reversal)
            const createdWithIssue = await createBatch(
                await makeReq('POST', '/api/production/batches', 1, {
                    batchDate: '2026-12-10T08:00:00+07:00',
                    batchType: 'NORMAL',
                    source: 'UNKNOWN',
                    autoRequisition: {
                        rawMaterialSku: 'RM-BEEF-FAT',
                        kg: 1000,
                    },
                }),
            )
            expect(createdWithIssue.status).toBe(201)
            const batch2 = (await createdWithIssue.json()).data
            state.requisitionIssues.push({
                id: 50,
                requisitionNo: batch2.requisitionNo,
                round: 1,
                lotNo: 'RM-261209-01',
                cabinetCode: 'CS-001',
                kg: new Prisma.Decimal(500),
                issuedAt: new Date('2026-12-10T03:00:00Z'),
            })
            const deleted2 = await deleteBatch(
                await makeReq('DELETE', `/api/production/batches/${batch2.batchNo}`, 1, {
                    reason: 'Cancel batch only',
                }),
                { params: Promise.resolve({ batchNo: batch2.batchNo }) },
            )
            expect(deleted2.status).toBe(200)
            const deleted2Json = await deleted2.json()
            expect(deleted2Json.data.deletedRequisitionNo).toBeNull()
            expect(state.batches.has(batch2.batchNo)).toBe(false)
            expect(state.requisitions.has(batch2.requisitionNo)).toBe(true)
        })
    })

    describe('Backdated Paper Entry', () => {
        beforeEach(() => {
            state.requisitions.set('RQ-261209-01', {
                requisitionNo: 'RQ-261209-01',
                requestedAt: new Date('2026-12-09T06:00:00+07:00'),
                neededAt: new Date('2026-12-09T07:00:00+07:00'),
                rawMaterialSku: 'RM-BEEF-FAT',
                kg: new Prisma.Decimal(1200),
                note: null,
            })
            state.requisitionIssues.push({
                id: 1,
                requisitionNo: 'RQ-261209-01',
                round: 1,
                issuedAt: new Date('2026-12-09T08:00:00+07:00'),
                lotNo: 'RM-261208-01',
                cabinetCode: 'CS-001',
                kg: new Prisma.Decimal(1100),
            })
            state.requisitionReturns.push({
                id: 1,
                requisitionNo: 'RQ-261209-01',
                at: new Date('2026-12-09T08:30:00+07:00'),
                lotNo: 'RM-261208-01',
                cabinetCode: 'CS-001',
                kg: new Prisma.Decimal(100),
            })
            state.batches.set('BT-261209-01', {
                batchNo: 'BT-261209-01',
                batchDate: new Date('2026-12-09T08:00:00+07:00'),
                batchType: BatchType.NORMAL,
                requisitionNo: 'RQ-261209-01',
                source: BatchOilSource.UNKNOWN,
                ref: null,
                tankCode: 'TANK-01',
                initialOilKg: new Prisma.Decimal(0),
                startedAt: null,
                endedAt: null,
                isBackdated: false,
                recordedAt: new Date('2026-12-09T08:00:00+07:00'),
                note: null,
            })
        })

        it('rejects startedAt < max(issuedAt) and filteredAt > now()', async () => {
            const earlyStart = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T07:30:00+07:00',
                    endedAt: '2026-12-09T11:00:00+07:00',
                    filteredAt: '2026-12-09T11:30:00+07:00',
                    oilKg: 700,
                    cracklingKg: 200,
                }),
            )
            expect(earlyStart.status).toBe(400)
            expect((await earlyStart.json()).error.code).toBe(
                'INVALID_TIMESTAMP_ORDER',
            )

            const futureFilter = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T11:00:00+07:00',
                    filteredAt: new Date(
                        Date.now() + 24 * 60 * 60 * 1000,
                    ).toISOString(),
                    oilKg: 700,
                    cracklingKg: 200,
                }),
            )
            expect(futureFilter.status).toBe(400)
            expect((await futureFilter.json()).error.code).toBe(
                'INVALID_TIMESTAMP_ORDER',
            )
        })

        it('records valid historical paper entry with isBackdated=true, optional tankPutAway + CK lot, and normal yieldWarning=false', async () => {
            const res = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 700,
                    cracklingKg: 200,
                    tankPutAway: {
                        tankCode: 'TANK-01',
                    },
                    crackling: {
                        productSku: 'CRACKLING',
                    },
                }),
            )
            expect(res.status).toBe(200)
            const json = await res.json()
            expect(json.ok).toBe(true)
            expect(json.data.batch.isBackdated).toBe(true)
            expect(json.data.netRmKg).toBe(1000)
            expect(json.data.yieldPct).toBe(70)
            expect(json.data.yieldWarning).toBe(false)
            expect(json.data.finishGood.batchNo).toBe('BT-261209-01')
            expect(json.data.tankPutAway.lotNo).toBe('FG-BT-261209-01')
            expect(json.data.cracklingLot.ckLotNo).toBe('CK-261209-01')
            expect(Number(json.data.cracklingLot.remainingKg)).toBe(200)
        })

        it('returns non-blocking yieldWarning=true when yieldPct < 55% or > 85%', async () => {
            const lowRes = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 450,
                    cracklingKg: 350,
                }),
            )
            expect(lowRes.status).toBe(200)
            const lowJson = await lowRes.json()
            expect(lowJson.data.yieldPct).toBe(45)
            expect(lowJson.data.yieldWarning).toBe(true)

            const highRes = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 900,
                    cracklingKg: 50,
                }),
            )
            expect(highRes.status).toBe(200)
            const highJson = await highRes.json()
            expect(highJson.data.yieldPct).toBe(90)
            expect(highJson.data.yieldWarning).toBe(true)
        })

        it('rejects putAwayKg > oilKg, crackling over-allocation, duplicate (ckLotNo, batchNo), and backdated re-submission violating downstream invariants', async () => {
            // 1. putAwayKg > oilKg
            const badPutAway = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 600,
                    cracklingKg: 200,
                    tankPutAway: { tankCode: 'TANK-01', kg: 650 },
                }),
            )
            expect(badPutAway.status).toBe(400)
            expect((await badPutAway.json()).error.code).toBe('INVALID_QUANTITY')

            // 2. crackling.kg > cracklingKg
            const badCrackling = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 600,
                    cracklingKg: 200,
                    crackling: { productSku: 'CRACKLING', kg: 250 },
                }),
            )
            expect(badCrackling.status).toBe(409)
            expect((await badCrackling.json()).error.code).toBe(
                'INSUFFICIENT_STOCK',
            )

            // 3. Initial valid recording with tankPutAway (600) + CK-261209-01 (200)
            const firstOk = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 600,
                    cracklingKg: 200,
                    tankPutAway: { tankCode: 'TANK-01' },
                    crackling: { productSku: 'CRACKLING' },
                }),
            )
            expect(firstOk.status).toBe(200)

            // 4. Duplicate append of same batchNo onto CK-261209-01
            const dupAppend = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 600,
                    cracklingKg: 500,
                    crackling: { ckLotNo: 'CK-261209-01', kg: 100 },
                }),
            )
            expect(dupAppend.status).toBe(409)
            expect((await dupAppend.json()).error.code).toBe('DUPLICATE_SOURCE')

            // 5. Re-submission cannot reduce oilKg below TankPutAway.kg (600)
            const shrinkOil = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:00:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 500,
                    cracklingKg: 200,
                }),
            )
            expect(shrinkOil.status).toBe(400)
            expect((await shrinkOil.json()).error.code).toBe('INVALID_QUANTITY')

            // 6. Re-submission cannot push endedAt past CracklingLot.collectedAt (12:00)
            const lateEnd = await postBackdatedRecording(
                await makeReq('POST', '/api/production/backdated-recording', 1, {
                    batchNo: 'BT-261209-01',
                    startedAt: '2026-12-09T09:00:00+07:00',
                    endedAt: '2026-12-09T12:15:00+07:00',
                    filteredAt: '2026-12-09T12:30:00+07:00',
                    oilKg: 600,
                    cracklingKg: 200,
                }),
            )
            expect(lateEnd.status).toBe(400)
            expect((await lateEnd.json()).error.code).toBe(
                'INVALID_TIMESTAMP_ORDER',
            )

            // 7. PATCH /batches/[batchNo] also enforces downstream timestamps and syncs FinishGood
            const patchBadTime = await updateBatch(
                await makeReq('PATCH', '/api/production/batches/BT-261209-01', 1, {
                    endedAt: '2026-12-09T12:10:00+07:00',
                    reason: 'Late end check',
                }),
                { params: Promise.resolve({ batchNo: 'BT-261209-01' }) },
            )
            expect(patchBadTime.status).toBe(400)
            expect((await patchBadTime.json()).error.code).toBe(
                'INVALID_TIMESTAMP_ORDER',
            )

            const patchOkTime = await updateBatch(
                await makeReq('PATCH', '/api/production/batches/BT-261209-01', 1, {
                    startedAt: '2026-12-09T09:15:00+07:00',
                    reason: 'Sync batch start time',
                }),
                { params: Promise.resolve({ batchNo: 'BT-261209-01' }) },
            )
            expect(patchOkTime.status).toBe(200)
            const patchOkJson = await patchOkTime.json()
            expect(
                new Date(patchOkJson.data.finishGood.startedAt).toISOString(),
            ).toBe(new Date('2026-12-09T09:15:00+07:00').toISOString())
        })
    })

    describe('FinishGoods & CracklingLots CRUD', () => {
        beforeEach(() => {
            state.requisitions.set('RQ-261210-01', {
                requisitionNo: 'RQ-261210-01',
                requestedAt: new Date('2026-12-10T06:00:00+07:00'),
                neededAt: new Date('2026-12-10T07:00:00+07:00'),
                rawMaterialSku: 'RM-BEEF-FAT',
                kg: new Prisma.Decimal(1000),
                note: null,
            })
            state.batches.set('BT-261210-01', {
                batchNo: 'BT-261210-01',
                batchDate: new Date('2026-12-10T08:00:00+07:00'),
                batchType: BatchType.NORMAL,
                requisitionNo: 'RQ-261210-01',
                source: BatchOilSource.UNKNOWN,
                ref: null,
                tankCode: null,
                initialOilKg: new Prisma.Decimal(0),
                startedAt: new Date('2026-12-10T09:00:00+07:00'),
                endedAt: new Date('2026-12-10T12:00:00+07:00'),
                isBackdated: false,
                recordedAt: new Date(),
                note: null,
            })
        })

        it('creates/updates/deletes FinishGood and enforces CracklingLot collectedAt >= max(sourceBatches.endedAt) & delete guards', async () => {
            const fgRes = await createFinishGood(
                await makeReq('POST', '/api/production/finish-goods', 1, {
                    batchNo: 'BT-261210-01',
                    startedAt: '2026-12-10T09:00:00+07:00',
                    endedAt: '2026-12-10T12:00:00+07:00',
                    oilKg: 680,
                    cracklingKg: 210,
                }),
            )
            expect(fgRes.status).toBe(201)

            // Reject CK collectedAt before batch endedAt
            const earlyCk = await createCracklingLot(
                await makeReq('POST', '/api/production/crackling-lots', 1, {
                    collectedAt: '2026-12-10T11:00:00+07:00',
                    productSku: 'CRACKLING',
                    sources: [{ batchNo: 'BT-261210-01', kg: 210 }],
                }),
            )
            expect(earlyCk.status).toBe(400)
            expect((await earlyCk.json()).error.code).toBe(
                'INVALID_TIMESTAMP_ORDER',
            )

            // Valid CK lot creation
            const ckRes = await createCracklingLot(
                await makeReq('POST', '/api/production/crackling-lots', 1, {
                    collectedAt: '2026-12-10T12:30:00+07:00',
                    productSku: 'CRACKLING',
                    sources: [{ batchNo: 'BT-261210-01', kg: 210 }],
                }),
            )
            expect(ckRes.status).toBe(201)
            const ckData = (await ckRes.json()).data
            expect(ckData.ckLotNo).toBe('CK-261210-01')

            // Delete FinishGood blocked by CracklingSource
            const fgDeleteBlocked = await deleteFinishGood(
                await makeReq(
                    'DELETE',
                    '/api/production/finish-goods?batchNo=BT-261210-01',
                    1,
                    { reason: 'Test' },
                ),
            )
            expect(fgDeleteBlocked.status).toBe(409)

            // Delete CracklingLot blocked by DeliveryItem / QA / COA
            state.deliveryItems.push({
                id: 1,
                deliveryNo: 'DN-261210-01',
                ckLotNo: 'CK-261210-01',
                kg: new Prisma.Decimal(50),
            })
            const ckDeleteBlocked = await deleteCracklingLot(
                await makeReq(
                    'DELETE',
                    '/api/production/crackling-lots?ckLotNo=CK-261210-01',
                    1,
                    { reason: 'Test' },
                ),
            )
            expect(ckDeleteBlocked.status).toBe(409)
            state.deliveryItems = []

            // Update & delete CK lot cleanly
            const ckPatched = await patchCracklingLot(
                await makeReq('PATCH', '/api/production/crackling-lots', 1, {
                    ckLotNo: 'CK-261210-01',
                    collectedAt: '2026-12-10T13:00:00+07:00',
                    reason: 'Adjust collection time',
                }),
            )
            expect(ckPatched.status).toBe(200)

            const ckDeleted = await deleteCracklingLot(
                await makeReq(
                    'DELETE',
                    '/api/production/crackling-lots?ckLotNo=CK-261210-01',
                    1,
                    { reason: 'Re-bagging' },
                ),
            )
            expect(ckDeleted.status).toBe(200)

            const fgPatched = await patchFinishGood(
                await makeReq('PATCH', '/api/production/finish-goods', 1, {
                    batchNo: 'BT-261210-01',
                    oilKg: 690,
                    reason: 'Scale recount',
                }),
            )
            expect(fgPatched.status).toBe(200)

            const fgDeleted = await deleteFinishGood(
                await makeReq(
                    'DELETE',
                    '/api/production/finish-goods?batchNo=BT-261210-01',
                    1,
                    { reason: 'Reset FG' },
                ),
            )
            expect(fgDeleted.status).toBe(200)
        })
    })

    describe('Consolidations (CL-YYMMDD-NN)', () => {
        beforeEach(() => {
            state.tankPutAways.set('FG-BT-261209-01', {
                lotNo: 'FG-BT-261209-01',
                at: new Date('2026-12-09T13:00:00+07:00'),
                tankCode: 'TANK-01',
                kg: new Prisma.Decimal(900),
            })
            state.tankPutAways.set('FG-BT-261210-01', {
                lotNo: 'FG-BT-261210-01',
                at: new Date('2026-12-10T13:00:00+07:00'),
                tankCode: 'TANK-02',
                kg: new Prisma.Decimal(800),
            })
        })

        it('validates sum(sources.kg) === outputKg, consolidatedAt >= max(TankPutAways.at), active destTank, and tank capacity', async () => {
            // 1. Mismatched outputKg
            const mismatchRes = await createConsolidation(
                await makeReq('POST', '/api/production/consolidations', 1, {
                    consolidatedAt: '2026-12-10T14:00:00+07:00',
                    destTankCode: 'TANK-01',
                    outputKg: 1650,
                    sources: [
                        { lotNo: 'FG-BT-261209-01', kg: 900 },
                        { lotNo: 'FG-BT-261210-01', kg: 800 },
                    ],
                }),
            )
            expect(mismatchRes.status).toBe(400)

            // 2. consolidatedAt before max source TankPutAway.at
            const earlyRes = await createConsolidation(
                await makeReq('POST', '/api/production/consolidations', 1, {
                    consolidatedAt: '2026-12-10T12:00:00+07:00',
                    destTankCode: 'TANK-01',
                    outputKg: 1700,
                    sources: [
                        { lotNo: 'FG-BT-261209-01', kg: 900 },
                        { lotNo: 'FG-BT-261210-01', kg: 800 },
                    ],
                }),
            )
            expect(earlyRes.status).toBe(400)
            expect((await earlyRes.json()).error.code).toBe(
                'INVALID_TIMESTAMP_ORDER',
            )

            // 3. Inactive destination tank
            const inactiveRes = await createConsolidation(
                await makeReq('POST', '/api/production/consolidations', 1, {
                    consolidatedAt: '2026-12-10T14:00:00+07:00',
                    destTankCode: 'TANK-OFF',
                    outputKg: 1700,
                    sources: [
                        { lotNo: 'FG-BT-261209-01', kg: 900 },
                        { lotNo: 'FG-BT-261210-01', kg: 800 },
                    ],
                }),
            )
            expect(inactiveRes.status).toBe(400)
            expect((await inactiveRes.json()).error.code).toBe('TANK_INACTIVE')

            // 4. Exceeds destTank capacity (TANK-02 capacity is 1500, total is 1700)
            const overCapRes = await createConsolidation(
                await makeReq('POST', '/api/production/consolidations', 1, {
                    consolidatedAt: '2026-12-10T14:00:00+07:00',
                    destTankCode: 'TANK-02',
                    outputKg: 1700,
                    sources: [
                        { lotNo: 'FG-BT-261209-01', kg: 900 },
                        { lotNo: 'FG-BT-261210-01', kg: 800 },
                    ],
                }),
            )
            expect(overCapRes.status).toBe(409)
            expect((await overCapRes.json()).error.code).toBe(
                'TANK_CAPACITY_EXCEEDED',
            )

            // 5. Valid consolidation into TANK-01 (capacity 2000; TANK-01 has 900 out and 1700 in -> 1700 <= 2000)
            const okRes = await createConsolidation(
                await makeReq('POST', '/api/production/consolidations', 1, {
                    consolidatedAt: '2026-12-10T14:00:00+07:00',
                    destTankCode: 'TANK-01',
                    outputKg: 1700,
                    sources: [
                        { lotNo: 'FG-BT-261209-01', kg: 900 },
                        { lotNo: 'FG-BT-261210-01', kg: 800 },
                    ],
                }),
            )
            expect(okRes.status).toBe(201)
            const clData = (await okRes.json()).data
            expect(clData.clLotNo).toBe('CL-261210-01')
            expect(Number(clData.remainingKg)).toBe(1700)
            expect(clData.sources).toHaveLength(2)

            // 6. GET single + PATCH + DELETE guard against Packaging
            const getRes = await getConsolidationByNo(
                await makeReq(
                    'GET',
                    `/api/production/consolidations/${clData.clLotNo}`,
                    1,
                ),
                { params: Promise.resolve({ clLotNo: clData.clLotNo }) },
            )
            expect(getRes.status).toBe(200)

            state.packaging.set('PK-CL-261210-01-001', {
                packageNo: 'PK-CL-261210-01-001',
                clLotNo: clData.clLotNo,
                tankCode: 'TANK-01',
                packagedAt: new Date('2026-12-10T15:00:00+07:00'),
                netKg: new Prisma.Decimal(200),
            })

            const delBlocked = await deleteConsolidation(
                await makeReq(
                    'DELETE',
                    `/api/production/consolidations/${clData.clLotNo}`,
                    1,
                    { reason: 'Test' },
                ),
                { params: Promise.resolve({ clLotNo: clData.clLotNo }) },
            )
            expect(delBlocked.status).toBe(409)
            state.packaging.clear()

            const patchRes = await updateConsolidation(
                await makeReq(
                    'PATCH',
                    `/api/production/consolidations/${clData.clLotNo}`,
                    1,
                    {
                        consolidatedAt: '2026-12-10T14:15:00+07:00',
                        reason: 'Time adjustment',
                    },
                ),
                { params: Promise.resolve({ clLotNo: clData.clLotNo }) },
            )
            expect(patchRes.status).toBe(200)

            const delOk = await deleteConsolidation(
                await makeReq(
                    'DELETE',
                    `/api/production/consolidations/${clData.clLotNo}`,
                    1,
                    { reason: 'Re-blend needed' },
                ),
                { params: Promise.resolve({ clLotNo: clData.clLotNo }) },
            )
            expect(delOk.status).toBe(200)
            expect(state.consolidations.has(clData.clLotNo)).toBe(false)
        })
    })
})
