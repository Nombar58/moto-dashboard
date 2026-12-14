import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction, PackagingTypeCode, Prisma } from '@prisma/client'

const { mockPrisma, state } = vi.hoisted(() => {
    const dbState = {
        users: new Map<number, any>(),
        sequences: new Map<string, number>(),
        tanks: new Map<string, any>(),
        packagingTypes: new Map<string, any>(),
        customers: new Map<string, any>(),
        products: new Map<string, any>(),
        salesOrders: new Map<string, any>(),
        salesOrderLines: new Array<any>(),
        finishGoods: new Map<string, any>(),
        batches: new Map<string, any>(),
        tankPutAways: new Map<string, any>(),
        consolidations: new Map<string, any>(),
        consolidationSources: new Array<any>(),
        packaging: new Map<string, any>(),
        cracklingLots: new Map<string, any>(),
        deliveries: new Map<string, any>(),
        deliveryItems: new Array<any>(),
        coaCertificates: new Array<any>(),
        auditLogs: new Array<any>(),
        nextConsSourceId: 1,
        nextDeliveryItemId: 1,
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

    function hydrateTankPutAway(tpa: any) {
        const tank = dbState.tanks.get(tpa.tankCode) ?? null
        const cs =
            dbState.consolidationSources.find((s) => s.lotNo === tpa.lotNo) ??
            null
        const consolidationSource = cs
            ? {
                  ...clone(cs),
                  consolidation: dbState.consolidations.get(cs.clLotNo)
                      ? clone(dbState.consolidations.get(cs.clLotNo))
                      : null,
              }
            : null
        return {
            ...clone(tpa),
            tank: tank ? clone(tank) : null,
            consolidationSource,
        }
    }

    function hydrateConsolidation(cl: any) {
        const destTank = dbState.tanks.get(cl.destTankCode) ?? null
        const sources = dbState.consolidationSources
            .filter((s) => s.clLotNo === cl.clLotNo)
            .map(clone)
        return {
            ...clone(cl),
            destTank: destTank ? clone(destTank) : null,
            sources,
        }
    }

    function hydratePackaging(pkg: any) {
        const consolidation = dbState.consolidations.get(pkg.clLotNo) ?? null
        const tank = dbState.tanks.get(pkg.tankCode) ?? null
        const packagingType =
            dbState.packagingTypes.get(pkg.packagingTypeCode) ?? null
        const di =
            dbState.deliveryItems.find((i) => i.packageNo === pkg.packageNo) ??
            null
        const delivery = di ? dbState.deliveries.get(di.deliveryNo) ?? null : null
        return {
            ...clone(pkg),
            consolidation: consolidation ? clone(consolidation) : null,
            tank: tank ? clone(tank) : null,
            packagingType: packagingType ? clone(packagingType) : null,
            deliveryItem: di
                ? {
                      ...clone(di),
                      delivery: delivery ? clone(delivery) : null,
                  }
                : null,
        }
    }

    function hydrateDelivery(del: any) {
        const customer = dbState.customers.get(del.customerCode) ?? null
        const so = del.soNumber ? dbState.salesOrders.get(del.soNumber) ?? null : null
        const soLines = so
            ? dbState.salesOrderLines
                  .filter((l) => l.soNumber === so.soNumber)
                  .map((l) => ({
                      ...clone(l),
                      product: dbState.products.get(l.productSku)
                          ? clone(dbState.products.get(l.productSku))
                          : null,
                  }))
            : []
        const items = dbState.deliveryItems
            .filter((i) => i.deliveryNo === del.deliveryNo)
            .sort((a, b) => a.id - b.id)
            .map((i) => {
                const pkg = i.packageNo
                    ? dbState.packaging.get(i.packageNo) ?? null
                    : null
                const ck = i.ckLotNo
                    ? dbState.cracklingLots.get(i.ckLotNo) ?? null
                    : null
                return {
                    ...clone(i),
                    packaging: pkg ? hydratePackaging(pkg) : null,
                    cracklingLot: ck
                        ? {
                              ...clone(ck),
                              product: dbState.products.get(ck.productSku)
                                  ? clone(dbState.products.get(ck.productSku))
                                  : null,
                          }
                        : null,
                }
            })
        const coaCertificates = dbState.coaCertificates
            .filter((c) => c.deliveryNo === del.deliveryNo)
            .map(clone)
        return {
            ...clone(del),
            customer: customer ? clone(customer) : null,
            salesOrder: so
                ? {
                      ...clone(so),
                      lines: soLines,
                  }
                : null,
            items,
            coaCertificates,
            _count: {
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
                    if (!dbState.sequences.has(prefixDate)) {
                        return []
                    }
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
                    sql.includes('FROM consolidations') &&
                    sql.includes('WHERE remaining_kg > 0')
                ) {
                    return Array.from(dbState.consolidations.values())
                        .filter((c) => Number(c.remainingKg) > 0)
                        .sort(
                            (a, b) =>
                                new Date(a.consolidatedAt).getTime() -
                                    new Date(b.consolidatedAt).getTime() ||
                                a.clLotNo.localeCompare(b.clLotNo),
                        )
                        .map((c) => ({
                            cl_lot_no: c.clLotNo,
                            consolidated_at: new Date(c.consolidatedAt),
                            dest_tank_code: c.destTankCode,
                            remaining_kg: c.remainingKg,
                        }))
                }
                if (
                    sql.includes('FROM consolidations') &&
                    sql.includes('WHERE cl_lot_no =')
                ) {
                    const clLotNo = String(values[0])
                    const c = dbState.consolidations.get(clLotNo)
                    if (!c) return []
                    return [
                        {
                            cl_lot_no: c.clLotNo,
                            consolidated_at: new Date(c.consolidatedAt),
                            dest_tank_code: c.destTankCode,
                            output_kg: c.outputKg,
                            remaining_kg: c.remainingKg,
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
                if (
                    sql.includes('FROM packaging') &&
                    sql.includes('WHERE package_no =')
                ) {
                    const packageNo = String(values[0])
                    const p = dbState.packaging.get(packageNo)
                    if (!p) return []
                    return [
                        {
                            package_no: p.packageNo,
                            packaged_at: new Date(p.packagedAt),
                            cl_lot_no: p.clLotNo,
                            tank_code: p.tankCode,
                            net_kg: p.netKg,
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
        packagingType: {
            findUnique: vi.fn(async ({ where }: any) => {
                const pt = dbState.packagingTypes.get(where.code)
                return pt ? clone(pt) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.packagingTypes.values())
                    .filter((pt) =>
                        where?.active !== undefined
                            ? pt.active === where.active
                            : true,
                    )
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone)
            }),
        },
        finishGood: {
            findUnique: vi.fn(async ({ where }: any) => {
                const fg = dbState.finishGoods.get(where.batchNo)
                if (!fg) return null
                const batch = dbState.batches.get(fg.batchNo) ?? null
                return {
                    ...clone(fg),
                    batch: batch ? clone(batch) : null,
                }
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.finishGoods.values())
                    .sort((a, b) => a.batchNo.localeCompare(b.batchNo))
                    .map((fg) => ({
                        ...clone(fg),
                        batch: dbState.batches.get(fg.batchNo)
                            ? clone(dbState.batches.get(fg.batchNo))
                            : null,
                    }))
            }),
        },
        tankPutAway: {
            findUnique: vi.fn(async ({ where }: any) => {
                const tpa = dbState.tankPutAways.get(where.lotNo)
                return tpa ? hydrateTankPutAway(tpa) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.tankPutAways.values())
                    .filter((tpa) =>
                        where?.tankCode ? tpa.tankCode === where.tankCode : true,
                    )
                    .sort(
                        (a, b) =>
                            new Date(b.at).getTime() - new Date(a.at).getTime() ||
                            b.lotNo.localeCompare(a.lotNo),
                    )
                    .map(hydrateTankPutAway)
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.tankPutAways.has(data.lotNo)) {
                    throw makePrismaError('P2002', 'Duplicate TankPutAway lotNo')
                }
                const saved = {
                    lotNo: data.lotNo,
                    at: new Date(data.at),
                    tankCode: data.tankCode,
                    kg: new Prisma.Decimal(data.kg),
                }
                dbState.tankPutAways.set(saved.lotNo, saved)
                return hydrateTankPutAway(saved)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.tankPutAways.get(where.lotNo)
                if (!existing) {
                    throw makePrismaError('P2025', 'TankPutAway not found')
                }
                if (data.at !== undefined) existing.at = new Date(data.at)
                if (data.tankCode !== undefined)
                    existing.tankCode = data.tankCode
                if (data.kg !== undefined)
                    existing.kg = new Prisma.Decimal(data.kg)
                return hydrateTankPutAway(existing)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.tankPutAways.get(where.lotNo)
                if (!existing) {
                    throw makePrismaError('P2025', 'TankPutAway not found')
                }
                dbState.tankPutAways.delete(where.lotNo)
                return hydrateTankPutAway(existing)
            }),
        },
        consolidation: {
            findUnique: vi.fn(async ({ where }: any) => {
                const cl = dbState.consolidations.get(where.clLotNo)
                return cl ? hydrateConsolidation(cl) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.consolidations.values())
                    .filter((cl) =>
                        where?.destTankCode
                            ? cl.destTankCode === where.destTankCode
                            : true,
                    )
                    .sort(
                        (a, b) =>
                            new Date(a.consolidatedAt).getTime() -
                                new Date(b.consolidatedAt).getTime() ||
                            a.clLotNo.localeCompare(b.clLotNo),
                    )
                    .map(hydrateConsolidation)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const cl = dbState.consolidations.get(where.clLotNo)
                if (!cl) {
                    throw makePrismaError('P2025', 'Consolidation not found')
                }
                if (data.remainingKg !== undefined) {
                    cl.remainingKg = new Prisma.Decimal(data.remainingKg)
                }
                return hydrateConsolidation(cl)
            }),
        },
        consolidationSource: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.consolidationSources
                    .filter((cs) =>
                        where?.tankCode ? cs.tankCode === where.tankCode : true,
                    )
                    .map((cs) => ({
                        ...clone(cs),
                        consolidation: dbState.consolidations.get(cs.clLotNo)
                            ? clone(dbState.consolidations.get(cs.clLotNo))
                            : null,
                    }))
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.consolidationSources.filter((cs) => {
                    if (where?.lotNo) {
                        return cs.lotNo === where.lotNo
                    }
                    return true
                }).length
            }),
        },
        packaging: {
            findUnique: vi.fn(async ({ where }: any) => {
                const pkg = dbState.packaging.get(where.packageNo)
                return pkg ? hydratePackaging(pkg) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.packaging.values())
                    .filter((pkg) => {
                        if (where?.clLotNo && pkg.clLotNo !== where.clLotNo) {
                            return false
                        }
                        if (where?.tankCode && pkg.tankCode !== where.tankCode) {
                            return false
                        }
                        if (
                            where?.packageNo?.in &&
                            !where.packageNo.in.includes(pkg.packageNo)
                        ) {
                            return false
                        }
                        if (where?.deliveryItem === null) {
                            const hasDi = dbState.deliveryItems.some(
                                (di) => di.packageNo === pkg.packageNo,
                            )
                            if (hasDi) return false
                        }
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(b.packagedAt).getTime() -
                                new Date(a.packagedAt).getTime() ||
                            b.packageNo.localeCompare(a.packageNo),
                    )
                    .map(hydratePackaging)
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.packaging.has(data.packageNo)) {
                    throw makePrismaError('P2002', 'Duplicate packageNo')
                }
                const saved = {
                    packageNo: data.packageNo,
                    packagedAt: new Date(data.packagedAt),
                    clLotNo: data.clLotNo,
                    tankCode: data.tankCode,
                    packagingTypeCode: data.packagingTypeCode,
                    containerNo: data.containerNo ?? null,
                    grossKg: new Prisma.Decimal(data.grossKg),
                    tareKg: new Prisma.Decimal(data.tareKg ?? 0),
                    netKg: new Prisma.Decimal(data.netKg),
                }
                dbState.packaging.set(saved.packageNo, saved)
                return hydratePackaging(saved)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.packaging.get(where.packageNo)
                if (!existing) {
                    throw makePrismaError('P2025', 'Packaging not found')
                }
                if (data.packagedAt !== undefined)
                    existing.packagedAt = new Date(data.packagedAt)
                if (data.packagingTypeCode !== undefined)
                    existing.packagingTypeCode = data.packagingTypeCode
                if (data.containerNo !== undefined)
                    existing.containerNo = data.containerNo
                if (data.grossKg !== undefined)
                    existing.grossKg = new Prisma.Decimal(data.grossKg)
                if (data.tareKg !== undefined)
                    existing.tareKg = new Prisma.Decimal(data.tareKg)
                if (data.netKg !== undefined)
                    existing.netKg = new Prisma.Decimal(data.netKg)
                return hydratePackaging(existing)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.packaging.get(where.packageNo)
                if (!existing) {
                    throw makePrismaError('P2025', 'Packaging not found')
                }
                dbState.packaging.delete(where.packageNo)
                return hydratePackaging(existing)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.packaging.values()).filter((p) =>
                    where?.clLotNo ? p.clLotNo === where.clLotNo : true,
                ).length
            }),
        },
        customer: {
            findUnique: vi.fn(async ({ where }: any) => {
                const c = dbState.customers.get(where.code)
                return c ? clone(c) : null
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.customers.values())
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone)
            }),
        },
        salesOrder: {
            findUnique: vi.fn(async ({ where }: any) => {
                const so = dbState.salesOrders.get(where.soNumber)
                return so ? clone(so) : null
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.salesOrders.values())
                    .sort((a, b) => b.soNumber.localeCompare(a.soNumber))
                    .map((so) => ({
                        ...clone(so),
                        customer: dbState.customers.get(so.customerCode)
                            ? clone(dbState.customers.get(so.customerCode))
                            : null,
                        lines: dbState.salesOrderLines
                            .filter((l) => l.soNumber === so.soNumber)
                            .map(clone),
                    }))
            }),
        },
        cracklingLot: {
            findUnique: vi.fn(async ({ where }: any) => {
                const ck = dbState.cracklingLots.get(where.ckLotNo)
                return ck ? clone(ck) : null
            }),
            findMany: vi.fn(async () => {
                return Array.from(dbState.cracklingLots.values())
                    .sort(
                        (a, b) =>
                            new Date(a.collectedAt).getTime() -
                            new Date(b.collectedAt).getTime(),
                    )
                    .map((ck) => ({
                        ...clone(ck),
                        product: dbState.products.get(ck.productSku)
                            ? clone(dbState.products.get(ck.productSku))
                            : null,
                    }))
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const ck = dbState.cracklingLots.get(where.ckLotNo)
                if (!ck) {
                    throw makePrismaError('P2025', 'CracklingLot not found')
                }
                if (data.remainingKg !== undefined) {
                    ck.remainingKg = new Prisma.Decimal(data.remainingKg)
                }
                return clone(ck)
            }),
        },
        delivery: {
            findUnique: vi.fn(async ({ where }: any) => {
                const d = dbState.deliveries.get(where.deliveryNo)
                return d ? hydrateDelivery(d) : null
            }),
            findMany: vi.fn(async ({ where, skip = 0, take }: any = {}) => {
                const filtered = Array.from(dbState.deliveries.values())
                    .filter((d) => {
                        if (
                            where?.customerCode &&
                            d.customerCode !== where.customerCode
                        ) {
                            return false
                        }
                        if (where?.soNumber && d.soNumber !== where.soNumber) {
                            return false
                        }
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(b.deliveryDate).getTime() -
                                new Date(a.deliveryDate).getTime() ||
                            b.deliveryNo.localeCompare(a.deliveryNo),
                    )
                const sliced =
                    take !== undefined
                        ? filtered.slice(skip, skip + take)
                        : filtered
                return sliced.map(hydrateDelivery)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.deliveries.values()).filter((d) => {
                    if (
                        where?.customerCode &&
                        d.customerCode !== where.customerCode
                    ) {
                        return false
                    }
                    if (where?.soNumber && d.soNumber !== where.soNumber) {
                        return false
                    }
                    return true
                }).length
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.deliveries.has(data.deliveryNo)) {
                    throw makePrismaError('P2002', 'Duplicate deliveryNo')
                }
                const del = {
                    deliveryNo: data.deliveryNo,
                    soNumber: data.soNumber ?? null,
                    customerCode: data.customerCode,
                    deliveryDate: new Date(data.deliveryDate),
                    dispatchedAt: data.dispatchedAt
                        ? new Date(data.dispatchedAt)
                        : null,
                    vehicleNo: data.vehicleNo ?? null,
                }
                dbState.deliveries.set(del.deliveryNo, del)
                for (const item of data.items?.create ?? []) {
                    if (
                        item.packageNo &&
                        dbState.deliveryItems.some(
                            (x) => x.packageNo === item.packageNo,
                        )
                    ) {
                        throw makePrismaError('P2002', 'Duplicate packageNo')
                    }
                    dbState.deliveryItems.push({
                        id: dbState.nextDeliveryItemId++,
                        deliveryNo: del.deliveryNo,
                        packageNo: item.packageNo ?? null,
                        ckLotNo: item.ckLotNo ?? null,
                        kg: new Prisma.Decimal(item.kg),
                    })
                }
                return hydrateDelivery(del)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const del = dbState.deliveries.get(where.deliveryNo)
                if (!del) {
                    throw makePrismaError('P2025', 'Delivery not found')
                }
                if (data.soNumber !== undefined) del.soNumber = data.soNumber
                if (data.customerCode !== undefined)
                    del.customerCode = data.customerCode
                if (data.deliveryDate !== undefined)
                    del.deliveryDate = new Date(data.deliveryDate)
                if (data.dispatchedAt !== undefined)
                    del.dispatchedAt = data.dispatchedAt
                        ? new Date(data.dispatchedAt)
                        : null
                if (data.vehicleNo !== undefined) del.vehicleNo = data.vehicleNo
                return hydrateDelivery(del)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const del = dbState.deliveries.get(where.deliveryNo)
                if (!del) {
                    throw makePrismaError('P2025', 'Delivery not found')
                }
                dbState.deliveries.delete(where.deliveryNo)
                dbState.deliveryItems = dbState.deliveryItems.filter(
                    (i) => i.deliveryNo !== where.deliveryNo,
                )
                return clone(del)
            }),
        },
        deliveryItem: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.deliveryItems.filter((i) =>
                    where?.packageNo ? i.packageNo === where.packageNo : true,
                ).length
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                const before = dbState.deliveryItems.length
                dbState.deliveryItems = dbState.deliveryItems.filter((i) =>
                    where?.deliveryNo ? i.deliveryNo !== where.deliveryNo : false,
                )
                return { count: before - dbState.deliveryItems.length }
            }),
            createMany: vi.fn(async ({ data }: any) => {
                for (const item of data) {
                    dbState.deliveryItems.push({
                        id: dbState.nextDeliveryItemId++,
                        deliveryNo: item.deliveryNo,
                        packageNo: item.packageNo ?? null,
                        ckLotNo: item.ckLotNo ?? null,
                        kg: new Prisma.Decimal(item.kg),
                    })
                }
                return { count: data.length }
            }),
        },
        user: {
            findUnique: vi.fn(async ({ where }: any) => {
                const u = dbState.users.get(where.id)
                return u ? clone(u) : null
            }),
        },
        auditLog: {
            create: vi.fn(async ({ data }: any) => {
                dbState.auditLogs.push({
                    id: dbState.auditLogs.length + 1,
                    ...clone(data),
                    createdAt: new Date(),
                })
                return dbState.auditLogs[dbState.auditLogs.length - 1]
            }),
        },
    }

    const prismaClient = {
        ...tx,
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<any>) => {
            // Snapshot state on error rollback to mirror MySQL transaction rollback
            const snapshot = {
                sequences: new Map(dbState.sequences),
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
                packaging: new Map(
                    Array.from(dbState.packaging.entries()).map(([k, v]) => [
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
                deliveries: new Map(
                    Array.from(dbState.deliveries.entries()).map(([k, v]) => [
                        k,
                        clone(v),
                    ]),
                ),
                deliveryItems: clone(dbState.deliveryItems),
                auditLogs: clone(dbState.auditLogs),
            }
            try {
                return await cb(tx)
            } catch (err) {
                dbState.sequences = snapshot.sequences
                dbState.tankPutAways = snapshot.tankPutAways
                dbState.consolidations = snapshot.consolidations
                dbState.packaging = snapshot.packaging
                dbState.cracklingLots = snapshot.cracklingLots
                dbState.deliveries = snapshot.deliveries
                dbState.deliveryItems = snapshot.deliveryItems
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
    GET as getTankPutAways,
    POST as postTankPutAway,
    PATCH as patchTankPutAway,
    DELETE as deleteTankPutAway,
} from '@/app/api/store/tank-put-aways/route'
import {
    GET as getPackaging,
    POST as postPackaging,
    PATCH as patchPackaging,
    DELETE as deletePackaging,
} from '@/app/api/store/packaging/route'
import {
    GET as getDeliveries,
    POST as postDelivery,
} from '@/app/api/store/deliveries/route'
import {
    GET as getDeliveryByNo,
    PATCH as patchDeliveryByNo,
    DELETE as deleteDeliveryByNo,
} from '@/app/api/store/deliveries/[deliveryNo]/route'

async function makeAuthedReq(
    url: string,
    userId: number,
    init?: { method?: string; body?: string; headers?: HeadersInit },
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
    const headers = new Headers(init?.headers)
    headers.set('cookie', `${AUTH_COOKIE_NAME}=${token}`)
    if (init?.body && !headers.has('content-type')) {
        headers.set('content-type', 'application/json')
    }
    return new NextRequest(url, {
        method: init?.method ?? 'GET',
        body: init?.body,
        headers,
    })
}

function seedBaseline() {
    state.users.clear()
    state.sequences.clear()
    state.tanks.clear()
    state.packagingTypes.clear()
    state.customers.clear()
    state.products.clear()
    state.salesOrders.clear()
    state.salesOrderLines = []
    state.finishGoods.clear()
    state.batches.clear()
    state.tankPutAways.clear()
    state.consolidations.clear()
    state.consolidationSources = []
    state.packaging.clear()
    state.cracklingLots.clear()
    state.deliveries.clear()
    state.deliveryItems = []
    state.coaCertificates = []
    state.auditLogs = []
    state.nextConsSourceId = 1
    state.nextDeliveryItemId = 1

    state.users.set(1, {
        id: 1,
        email: 'store@motofood.test',
        fullName: 'Store Officer',
        role: 'STORE',
        department: 'store',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        deletedAt: null,
    })
    state.users.set(2, {
        id: 2,
        email: 'planner@motofood.test',
        fullName: 'Planner ReadOnly',
        role: 'PLANNER',
        department: 'planning',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        deletedAt: null,
    })

    state.tanks.set('TANK-01', {
        code: 'TANK-01',
        name: 'Filtered Tank 01',
        capacityKg: new Prisma.Decimal(6000),
        active: true,
    })
    state.tanks.set('TANK-02', {
        code: 'TANK-02',
        name: 'Filtered Tank 02',
        capacityKg: new Prisma.Decimal(10000),
        active: true,
    })
    state.tanks.set('TANK-99', {
        code: 'TANK-99',
        name: 'Decommissioned Tank',
        capacityKg: new Prisma.Decimal(5000),
        active: false,
    })

    state.packagingTypes.set(PackagingTypeCode.DRUM, {
        code: PackagingTypeCode.DRUM,
        name: 'Steel Drum 200L',
        unit: 'DRUM',
        active: true,
    })
    state.packagingTypes.set(PackagingTypeCode.IBC, {
        code: PackagingTypeCode.IBC,
        name: 'IBC Tank 1000L',
        unit: 'IBC',
        active: true,
    })
    state.packagingTypes.set(PackagingTypeCode.TANK_CAR, {
        code: PackagingTypeCode.TANK_CAR,
        name: 'Bulk Tanker',
        unit: 'TANK_CAR',
        active: true,
    })

    state.customers.set('CUS-01', {
        code: 'CUS-01',
        name: 'Bangkok Oleochemical Co., Ltd.',
        taxId: '0105555000111',
        contactName: 'Somchai',
        phone: '02-111-2222',
        email: 'buy@bkkoleo.test',
        address: '123 Rama 3, Bangkok',
        status: 'ACTIVE',
    })
    state.customers.set('CUS-02', {
        code: 'CUS-02',
        name: 'Siam Feed Mill Co., Ltd.',
        taxId: '0105555000222',
        contactName: 'Narin',
        phone: '02-333-4444',
        email: 'buy@siamfeed.test',
        address: '456 Samut Prakan',
        status: 'ACTIVE',
    })

    state.products.set('TALLOW', {
        sku: 'TALLOW',
        name: 'Refined Beef Tallow',
        description: 'Filtered tallow',
        status: 'ACTIVE',
    })
    state.products.set('CRACKLING', {
        sku: 'CRACKLING',
        name: 'Beef Crackling',
        description: 'Rendered crackling',
        status: 'ACTIVE',
    })

    state.salesOrders.set('SO-260701-01', {
        soNumber: 'SO-260701-01',
        customerCode: 'CUS-01',
        orderDate: new Date('2026-07-01T02:00:00Z'),
        targetDeliveryDate: new Date('2026-07-05T02:00:00Z'),
        customerPoRef: 'PO-BKK-88',
        status: 'OPEN',
    })
    state.salesOrderLines.push({
        id: 1,
        soNumber: 'SO-260701-01',
        productSku: 'TALLOW',
        kg: new Prisma.Decimal(2000),
        unitPrice: new Prisma.Decimal(38.5),
    })

    state.batches.set('BT-260701-01', {
        batchNo: 'BT-260701-01',
        batchDate: new Date('2026-07-01T00:00:00Z'),
        startedAt: new Date('2026-07-01T01:00:00Z'),
        endedAt: new Date('2026-07-01T05:00:00Z'),
    })
    state.finishGoods.set('BT-260701-01', {
        batchNo: 'BT-260701-01',
        startedAt: new Date('2026-07-01T01:00:00Z'),
        endedAt: new Date('2026-07-01T05:00:00Z'),
        oilKg: new Prisma.Decimal(3500),
        cracklingKg: new Prisma.Decimal(500),
    })

    state.batches.set('BT-260701-02', {
        batchNo: 'BT-260701-02',
        batchDate: new Date('2026-07-01T00:00:00Z'),
        startedAt: new Date('2026-07-01T06:00:00Z'),
        endedAt: new Date('2026-07-01T09:00:00Z'),
    })
    state.finishGoods.set('BT-260701-02', {
        batchNo: 'BT-260701-02',
        startedAt: new Date('2026-07-01T06:00:00Z'),
        endedAt: new Date('2026-07-01T09:00:00Z'),
        oilKg: new Prisma.Decimal(3000),
        cracklingKg: new Prisma.Decimal(400),
    })
}

describe('Store FG Tank Put-Away, Strict Oil FIFO Packaging & Deliveries API', () => {
    beforeEach(() => {
        seedBaseline()
    })

    it('enforces auth & RBAC (401 unauthenticated, 403 read-only role on write)', async () => {
        const unauthRes = await getTankPutAways(
            new NextRequest('http://localhost/api/store/tank-put-aways'),
        )
        expect(unauthRes.status).toBe(401)

        const readRes = await getTankPutAways(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways',
                2,
            ),
        )
        expect(readRes.status).toBe(200)

        const writeForbidden = await postTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways',
                2,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        lotNo: 'FG-BT-260701-01',
                        at: '2026-07-01T06:00:00Z',
                        tankCode: 'TANK-01',
                        kg: 3500,
                    }),
                },
            ),
        )
        expect(writeForbidden.status).toBe(403)
    })

    it('creates FG tank put-away, rejects exceeding TANK-01 (6,000 kg) with 409 TANK_CAPACITY_EXCEEDED, and validates timestamp/active tank', async () => {
        // Reject timestamp before FinishGood.endedAt
        const badTimeRes = await postTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways',
                1,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        lotNo: 'FG-BT-260701-01',
                        at: '2026-07-01T04:00:00Z',
                        tankCode: 'TANK-01',
                        kg: 3500,
                    }),
                },
            ),
        )
        expect(badTimeRes.status).toBe(400)
        const badTimeJson = await badTimeRes.json()
        expect(badTimeJson.error.code).toBe('INVALID_TIMESTAMP_ORDER')

        // Reject inactive tank
        const inactiveRes = await postTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways',
                1,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        lotNo: 'FG-BT-260701-01',
                        at: '2026-07-01T06:00:00Z',
                        tankCode: 'TANK-99',
                        kg: 3500,
                    }),
                },
            ),
        )
        expect(inactiveRes.status).toBe(400)
        const inactiveJson = await inactiveRes.json()
        expect(inactiveJson.error.code).toBe('TANK_INACTIVE')

        // Put away 3,500 kg into TANK-01 (cap 6,000 kg) -> 201
        const okRes = await postTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways',
                1,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        lotNo: 'FG-BT-260701-01',
                        at: '2026-07-01T06:00:00Z',
                        tankCode: 'TANK-01',
                        kg: 3500,
                    }),
                },
            ),
        )
        expect(okRes.status).toBe(201)
        const okJson = await okRes.json()
        expect(okJson.ok).toBe(true)
        expect(okJson.data.lotNo).toBe('FG-BT-260701-01')

        // Put away another 3,000 kg into TANK-01 (3,500 + 3,000 = 6,500 > 6,000) -> 409 TANK_CAPACITY_EXCEEDED
        const overflowRes = await postTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways',
                1,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        lotNo: 'FG-BT-260701-02',
                        at: '2026-07-01T10:00:00Z',
                        tankCode: 'TANK-01',
                        kg: 3000,
                    }),
                },
            ),
        )
        expect(overflowRes.status).toBe(409)
        const overflowJson = await overflowRes.json()
        expect(overflowJson.error.code).toBe('TANK_CAPACITY_EXCEEDED')
        // Verify transaction rolled back and did not persist FG-BT-260701-02
        expect(state.tankPutAways.has('FG-BT-260701-02')).toBe(false)
        expect(
            state.auditLogs.some(
                (l) =>
                    l.entityType === 'TankPutAway' &&
                    l.entityId === 'FG-BT-260701-01' &&
                    l.action === AuditAction.CREATE,
            ),
        ).toBe(true)
    })

    it('blocks deleting TankPutAway referenced by ConsolidationSource and allows deleting un-consolidated put-away', async () => {
        state.tankPutAways.set('FG-BT-260701-01', {
            lotNo: 'FG-BT-260701-01',
            at: new Date('2026-07-01T06:00:00Z'),
            tankCode: 'TANK-01',
            kg: new Prisma.Decimal(3500),
        })
        state.tankPutAways.set('FG-BT-260701-02', {
            lotNo: 'FG-BT-260701-02',
            at: new Date('2026-07-01T10:00:00Z'),
            tankCode: 'TANK-02',
            kg: new Prisma.Decimal(3000),
        })
        state.consolidations.set('CL-260701-01', {
            clLotNo: 'CL-260701-01',
            consolidatedAt: new Date('2026-07-01T12:00:00Z'),
            destTankCode: 'TANK-01',
            outputKg: new Prisma.Decimal(3500),
            remainingKg: new Prisma.Decimal(3500),
        })
        state.consolidationSources.push({
            id: 1,
            clLotNo: 'CL-260701-01',
            lotNo: 'FG-BT-260701-01',
            tankCode: 'TANK-01',
            kg: new Prisma.Decimal(3500),
        })

        // Blocked by ConsolidationSource
        const blockedRes = await deleteTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways?lotNo=FG-BT-260701-01',
                1,
                {
                    method: 'DELETE',
                    body: JSON.stringify({ reason: 'Mistake entry' }),
                },
            ),
        )
        expect(blockedRes.status).toBe(409)
        const blockedJson = await blockedRes.json()
        expect(blockedJson.error.code).toBe('DOWNSTREAM_DEPENDENCY_EXISTS')

        // Allowed for un-consolidated put-away
        const patchRes = await patchTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways',
                1,
                {
                    method: 'PATCH',
                    body: JSON.stringify({
                        lotNo: 'FG-BT-260701-02',
                        kg: 2800,
                        reason: 'Re-weighed tank put-away',
                    }),
                },
            ),
        )
        expect(patchRes.status).toBe(200)
        expect(Number((await patchRes.json()).data.kg)).toBe(2800)

        const deleteRes = await deleteTankPutAway(
            await makeAuthedReq(
                'http://localhost/api/store/tank-put-aways?lotNo=FG-BT-260701-02',
                1,
                {
                    method: 'DELETE',
                    body: JSON.stringify({ reason: 'Cancel put-away' }),
                },
            ),
        )
        expect(deleteRes.status).toBe(200)
        expect(state.tankPutAways.has('FG-BT-260701-02')).toBe(false)
    })

    it('enforces Strict Oil FIFO (CL oldest first), generates unique PK-<clLotNo>-NNN, and restores remainingKg on DELETE', async () => {
        // Seed two consolidated oil lots: CL-260701-01 (older) and CL-260702-01 (newer)
        state.tankPutAways.set('FG-BT-260701-01', {
            lotNo: 'FG-BT-260701-01',
            at: new Date('2026-07-01T06:00:00Z'),
            tankCode: 'TANK-01',
            kg: new Prisma.Decimal(2000),
        })
        state.consolidations.set('CL-260701-01', {
            clLotNo: 'CL-260701-01',
            consolidatedAt: new Date('2026-07-01T08:00:00Z'),
            destTankCode: 'TANK-01',
            outputKg: new Prisma.Decimal(2000),
            remainingKg: new Prisma.Decimal(2000),
        })
        state.consolidationSources.push({
            id: 1,
            clLotNo: 'CL-260701-01',
            lotNo: 'FG-BT-260701-01',
            tankCode: 'TANK-01',
            kg: new Prisma.Decimal(2000),
        })

        state.tankPutAways.set('FG-BT-260701-02', {
            lotNo: 'FG-BT-260701-02',
            at: new Date('2026-07-02T06:00:00Z'),
            tankCode: 'TANK-02',
            kg: new Prisma.Decimal(3000),
        })
        state.consolidations.set('CL-260702-01', {
            clLotNo: 'CL-260702-01',
            consolidatedAt: new Date('2026-07-02T08:00:00Z'),
            destTankCode: 'TANK-02',
            outputKg: new Prisma.Decimal(3000),
            remainingKg: new Prisma.Decimal(3000),
        })
        state.consolidationSources.push({
            id: 2,
            clLotNo: 'CL-260702-01',
            lotNo: 'FG-BT-260701-02',
            tankCode: 'TANK-02',
            kg: new Prisma.Decimal(3000),
        })

        // Attempt to skip older CL-260701-01 -> 409 FIFO_VIOLATION
        const skipRes = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-02T10:00:00Z',
                    clLotNo: 'CL-260702-01',
                    packagingTypeCode: 'IBC',
                    grossKg: 1050,
                    tareKg: 50,
                }),
            }),
        )
        expect(skipRes.status).toBe(409)
        const skipJson = await skipRes.json()
        expect(skipJson.error.code).toBe('FIFO_VIOLATION')

        // Package 1st IBC from oldest CL (omitting clLotNo auto-picks oldest)
        const pkg1Res = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-01T10:00:00Z',
                    packagingTypeCode: 'IBC',
                    containerNo: 'IBC-A01',
                    grossKg: 1050,
                    tareKg: 50,
                }),
            }),
        )
        expect(pkg1Res.status).toBe(201)
        const pkg1Json = await pkg1Res.json()
        expect(pkg1Json.data.packageNo).toBe('PK-CL-260701-01-001')
        expect(pkg1Json.data.clLotNo).toBe('CL-260701-01')
        expect(Number(pkg1Json.data.netKg)).toBe(1000)
        expect(
            Number(state.consolidations.get('CL-260701-01').remainingKg),
        ).toBe(1000)

        // Package 2nd DRUM from same oldest CL
        const pkg2Res = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-01T11:00:00Z',
                    clLotNo: 'CL-260701-01',
                    packagingTypeCode: 'DRUM',
                    grossKg: 215,
                    tareKg: 15,
                }),
            }),
        )
        expect(pkg2Res.status).toBe(201)
        const pkg2Json = await pkg2Res.json()
        expect(pkg2Json.data.packageNo).toBe('PK-CL-260701-01-002')
        expect(
            Number(state.consolidations.get('CL-260701-01').remainingKg),
        ).toBe(800)

        // Delete pkg1 -> restores 1000 kg back to CL-260701-01 (800 + 1000 = 1800)
        const del1Res = await deletePackaging(
            await makeAuthedReq(
                'http://localhost/api/store/packaging?packageNo=PK-CL-260701-01-001',
                1,
                {
                    method: 'DELETE',
                    body: JSON.stringify({ reason: 'Damaged seal before dispatch' }),
                },
            ),
        )
        expect(del1Res.status).toBe(200)
        expect(
            Number(state.consolidations.get('CL-260701-01').remainingKg),
        ).toBe(1800)

        // Next package on CL-260701-01 increments to -003 (unique, never collides)
        const pkg3Res = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-01T12:00:00Z',
                    packagingTypeCode: 'IBC',
                    grossKg: 1850,
                    tareKg: 50,
                }),
            }),
        )
        expect(pkg3Res.status).toBe(201)
        const pkg3Json = await pkg3Res.json()
        expect(pkg3Json.data.packageNo).toBe('PK-CL-260701-01-003')
        expect(
            Number(state.consolidations.get('CL-260701-01').remainingKg),
        ).toBe(0)

        // Now CL-260701-01 is depleted (0 kg), so packaging allocates CL-260702-01-001!
        const pkg4Res = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-02T10:00:00Z',
                    packagingTypeCode: 'TANK_CAR',
                    grossKg: 3000,
                    tareKg: 0,
                }),
            }),
        )
        expect(pkg4Res.status).toBe(201)
        const pkg4Json = await pkg4Res.json()
        expect(pkg4Json.data.packageNo).toBe('PK-CL-260702-01-001')

        const listRes = await getPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1),
        )
        expect(listRes.status).toBe(200)
        const listJson = await listRes.json()
        expect(listJson.data.packaging.length).toBe(3)
    })

    it('rejects delivery customer mismatch with SO, rejects mixed packageNo + ckLotNo, and blocks deleting a Package linked to DeliveryItems', async () => {
        state.consolidations.set('CL-260701-01', {
            clLotNo: 'CL-260701-01',
            consolidatedAt: new Date('2026-07-01T08:00:00Z'),
            destTankCode: 'TANK-01',
            outputKg: new Prisma.Decimal(2000),
            remainingKg: new Prisma.Decimal(1000),
        })
        state.packaging.set('PK-CL-260701-01-001', {
            packageNo: 'PK-CL-260701-01-001',
            packagedAt: new Date('2026-07-01T10:00:00Z'),
            clLotNo: 'CL-260701-01',
            tankCode: 'TANK-01',
            packagingTypeCode: PackagingTypeCode.IBC,
            containerNo: 'IBC-01',
            grossKg: new Prisma.Decimal(1050),
            tareKg: new Prisma.Decimal(50),
            netKg: new Prisma.Decimal(1000),
        })
        state.cracklingLots.set('CK-260701-01', {
            ckLotNo: 'CK-260701-01',
            collectedAt: new Date('2026-07-01T09:00:00Z'),
            productSku: 'CRACKLING',
            remainingKg: new Prisma.Decimal(500),
        })

        // 1. Reject delivery.customerCode !== so.customerCode
        const mismatchRes = await postDelivery(
            await makeAuthedReq('http://localhost/api/store/deliveries', 1, {
                method: 'POST',
                body: JSON.stringify({
                    soNumber: 'SO-260701-01',
                    customerCode: 'CUS-02', // SO-260701-01 belongs to CUS-01
                    deliveryDate: '2026-07-02T03:00:00Z',
                    dispatchedAt: '2026-07-02T04:00:00Z',
                    items: [{ packageNo: 'PK-CL-260701-01-001' }],
                }),
            }),
        )
        expect(mismatchRes.status).toBe(400)
        const mismatchJson = await mismatchRes.json()
        expect(mismatchJson.error.code).toBe('CUSTOMER_MISMATCH')

        // 2. Reject mixed packageNo + ckLotNo in same DN
        const mixedRes = await postDelivery(
            await makeAuthedReq('http://localhost/api/store/deliveries', 1, {
                method: 'POST',
                body: JSON.stringify({
                    soNumber: 'SO-260701-01',
                    customerCode: 'CUS-01',
                    deliveryDate: '2026-07-02T03:00:00Z',
                    dispatchedAt: '2026-07-02T04:00:00Z',
                    items: [
                        { packageNo: 'PK-CL-260701-01-001' },
                        { ckLotNo: 'CK-260701-01', kg: 100 },
                    ],
                }),
            }),
        )
        expect(mixedRes.status).toBe(400)
        const mixedJson = await mixedRes.json()
        expect(mixedJson.error.code).toBe('MIXED_DELIVERY_ITEM_TYPES')

        // 3. Reject dispatchedAt < packagedAt
        const badDispatchRes = await postDelivery(
            await makeAuthedReq('http://localhost/api/store/deliveries', 1, {
                method: 'POST',
                body: JSON.stringify({
                    soNumber: 'SO-260701-01',
                    customerCode: 'CUS-01',
                    deliveryDate: '2026-07-01T09:00:00Z',
                    dispatchedAt: '2026-07-01T09:00:00Z',
                    items: [{ packageNo: 'PK-CL-260701-01-001' }],
                }),
            }),
        )
        expect(badDispatchRes.status).toBe(400)
        expect((await badDispatchRes.json()).error.code).toBe(
            'INVALID_TIMESTAMP_ORDER',
        )

        // 4. Create valid packaged oil delivery -> DN-260702-01
        const dnRes = await postDelivery(
            await makeAuthedReq('http://localhost/api/store/deliveries', 1, {
                method: 'POST',
                body: JSON.stringify({
                    soNumber: 'SO-260701-01',
                    customerCode: 'CUS-01',
                    deliveryDate: '2026-07-02T03:00:00Z',
                    dispatchedAt: '2026-07-02T04:00:00Z',
                    vehicleNo: '70-9999',
                    items: [{ packageNo: 'PK-CL-260701-01-001' }],
                }),
            }),
        )
        expect(dnRes.status).toBe(201)
        const dnJson = await dnRes.json()
        expect(dnJson.data.deliveryNo).toBe('DN-260702-01')
        expect(dnJson.data.items).toHaveLength(1)
        expect(Number(dnJson.data.items[0].kg)).toBe(1000)

        // 5. Block deleting a Package linked to DeliveryItems (409 DOWNSTREAM_DEPENDENCY_EXISTS)
        const delPkgBlocked = await deletePackaging(
            await makeAuthedReq(
                'http://localhost/api/store/packaging?packageNo=PK-CL-260701-01-001',
                1,
                {
                    method: 'DELETE',
                    body: JSON.stringify({ reason: 'Try delete delivered pkg' }),
                },
            ),
        )
        expect(delPkgBlocked.status).toBe(409)
        expect((await delPkgBlocked.json()).error.code).toBe(
            'DOWNSTREAM_DEPENDENCY_EXISTS',
        )

        // Also block editing netKg/clLotNo of delivered Package
        const patchPkgBlocked = await patchPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'PATCH',
                body: JSON.stringify({
                    packageNo: 'PK-CL-260701-01-001',
                    grossKg: 900,
                    reason: 'Try edit delivered weight',
                }),
            }),
        )
        expect(patchPkgBlocked.status).toBe(409)
        expect((await patchPkgBlocked.json()).error.code).toBe(
            'DOWNSTREAM_DEPENDENCY_EXISTS',
        )
    })

    it('manages CracklingLot remainingKg on delivery create/patch/delete and blocks DELETE when CoaCertificate references DN', async () => {
        state.cracklingLots.set('CK-260701-01', {
            ckLotNo: 'CK-260701-01',
            collectedAt: new Date('2026-07-01T09:00:00Z'),
            productSku: 'CRACKLING',
            remainingKg: new Prisma.Decimal(500),
        })

        // Create CK delivery for 200 kg
        const createRes = await postDelivery(
            await makeAuthedReq('http://localhost/api/store/deliveries', 1, {
                method: 'POST',
                body: JSON.stringify({
                    customerCode: 'CUS-02',
                    deliveryDate: '2026-07-03T03:00:00Z',
                    dispatchedAt: '2026-07-03T04:00:00Z',
                    vehicleNo: '80-1111',
                    items: [{ ckLotNo: 'CK-260701-01', kg: 200 }],
                }),
            }),
        )
        expect(createRes.status).toBe(201)
        const created = (await createRes.json()).data
        expect(created.deliveryNo).toBe('DN-260703-01')
        expect(Number(state.cracklingLots.get('CK-260701-01').remainingKg)).toBe(
            300,
        )

        // GET by deliveryNo returns hydrated DN for A4 Print
        const detailRes = await getDeliveryByNo(
            await makeAuthedReq(
                'http://localhost/api/store/deliveries/DN-260703-01',
                1,
            ),
            { params: Promise.resolve({ deliveryNo: 'DN-260703-01' }) },
        )
        expect(detailRes.status).toBe(200)
        expect((await detailRes.json()).data.customer.name).toBe(
            'Siam Feed Mill Co., Ltd.',
        )

        // PATCH updates item kg 200 -> 350 -> remainingKg becomes 150
        const patchRes = await patchDeliveryByNo(
            await makeAuthedReq(
                'http://localhost/api/store/deliveries/DN-260703-01',
                1,
                {
                    method: 'PATCH',
                    body: JSON.stringify({
                        items: [{ ckLotNo: 'CK-260701-01', kg: 350 }],
                        reason: 'Customer requested extra 150 kg',
                    }),
                },
            ),
            { params: Promise.resolve({ deliveryNo: 'DN-260703-01' }) },
        )
        expect(patchRes.status).toBe(200)
        expect(Number(state.cracklingLots.get('CK-260701-01').remainingKg)).toBe(
            150,
        )

        // Block DELETE when CoaCertificate references DN-260703-01
        state.coaCertificates.push({
            coaNo: 'COA-260703-01',
            deliveryNo: 'DN-260703-01',
        })
        const blockedDel = await deleteDeliveryByNo(
            await makeAuthedReq(
                'http://localhost/api/store/deliveries/DN-260703-01',
                1,
                {
                    method: 'DELETE',
                    body: JSON.stringify({ reason: 'Try delete with COA' }),
                },
            ),
            { params: Promise.resolve({ deliveryNo: 'DN-260703-01' }) },
        )
        expect(blockedDel.status).toBe(409)
        expect((await blockedDel.json()).error.code).toBe(
            'DOWNSTREAM_DEPENDENCY_EXISTS',
        )

        // Remove COA link -> DELETE succeeds and restores 350 kg back to 500 kg
        state.coaCertificates = []
        const okDel = await deleteDeliveryByNo(
            await makeAuthedReq(
                'http://localhost/api/store/deliveries/DN-260703-01',
                1,
                {
                    method: 'DELETE',
                    body: JSON.stringify({ reason: 'Cancel delivery order' }),
                },
            ),
            { params: Promise.resolve({ deliveryNo: 'DN-260703-01' }) },
        )
        expect(okDel.status).toBe(200)
        expect(Number(state.cracklingLots.get('CK-260701-01').remainingKg)).toBe(
            500,
        )

        // List endpoint works with lookups=1
        const listRes = await getDeliveries(
            await makeAuthedReq(
                'http://localhost/api/store/deliveries?lookups=1',
                1,
            ),
        )
        expect(listRes.status).toBe(200)
        const listJson = await listRes.json()
        expect(Array.isArray(listJson.data.deliveries)).toBe(true)
        expect(Array.isArray(listJson.data.customers)).toBe(true)
    })

    it('enforces packaging netKg/timestamp guards, PATCH remainingKg adjustment, and duplicate/already-delivered packageNo checks', async () => {
        state.tankPutAways.set('FG-BT-260701-01', {
            lotNo: 'FG-BT-260701-01',
            at: new Date('2026-07-01T06:00:00Z'),
            tankCode: 'TANK-01',
            kg: new Prisma.Decimal(1500),
        })
        state.consolidations.set('CL-260701-01', {
            clLotNo: 'CL-260701-01',
            consolidatedAt: new Date('2026-07-01T08:00:00Z'),
            destTankCode: 'TANK-01',
            outputKg: new Prisma.Decimal(1500),
            remainingKg: new Prisma.Decimal(1500),
        })

        // Reject netKg <= 0
        const zeroNetRes = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-01T10:00:00Z',
                    packagingTypeCode: 'DRUM',
                    grossKg: 20,
                    tareKg: 20,
                }),
            }),
        )
        expect(zeroNetRes.status).toBe(400)
        expect((await zeroNetRes.json()).error.code).toBe('INVALID_QUANTITY')

        // Reject packagedAt < consolidatedAt
        const badTimeRes = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-01T07:00:00Z',
                    packagingTypeCode: 'DRUM',
                    grossKg: 215,
                    tareKg: 15,
                }),
            }),
        )
        expect(badTimeRes.status).toBe(400)
        expect((await badTimeRes.json()).error.code).toBe(
            'INVALID_TIMESTAMP_ORDER',
        )

        // Create 1,000 kg package (500 kg remaining in CL)
        const pkgRes = await postPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'POST',
                body: JSON.stringify({
                    packagedAt: '2026-07-01T10:00:00Z',
                    packagingTypeCode: 'IBC',
                    grossKg: 1050,
                    tareKg: 50,
                }),
            }),
        )
        expect(pkgRes.status).toBe(201)
        expect(
            Number(state.consolidations.get('CL-260701-01').remainingKg),
        ).toBe(500)

        // PATCH increase netKg from 1000 -> 1200 (remainingKg becomes 300)
        const patchOk = await patchPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'PATCH',
                body: JSON.stringify({
                    packageNo: 'PK-CL-260701-01-001',
                    grossKg: 1250,
                    reason: 'Adjusted scale reading',
                }),
            }),
        )
        expect(patchOk.status).toBe(200)
        expect(
            Number(state.consolidations.get('CL-260701-01').remainingKg),
        ).toBe(300)

        // PATCH increase netKg beyond remaining (1200 -> 1600) -> 409 INSUFFICIENT_STOCK
        const patchOver = await patchPackaging(
            await makeAuthedReq('http://localhost/api/store/packaging', 1, {
                method: 'PATCH',
                body: JSON.stringify({
                    packageNo: 'PK-CL-260701-01-001',
                    grossKg: 1650,
                    reason: 'Exceeds CL output',
                }),
            }),
        )
        expect(patchOver.status).toBe(409)
        expect((await patchOver.json()).error.code).toBe('INSUFFICIENT_STOCK')

        // Deliver PK-CL-260701-01-001 once, then reject second DN claiming same package
        const dn1 = await postDelivery(
            await makeAuthedReq('http://localhost/api/store/deliveries', 1, {
                method: 'POST',
                body: JSON.stringify({
                    soNumber: 'SO-260701-01',
                    customerCode: 'CUS-01',
                    deliveryDate: '2026-07-02T03:00:00Z',
                    dispatchedAt: '2026-07-02T04:00:00Z',
                    items: [{ packageNo: 'PK-CL-260701-01-001' }],
                }),
            }),
        )
        expect(dn1.status).toBe(201)

        const dnDup = await postDelivery(
            await makeAuthedReq('http://localhost/api/store/deliveries', 1, {
                method: 'POST',
                body: JSON.stringify({
                    customerCode: 'CUS-01',
                    deliveryDate: '2026-07-02T05:00:00Z',
                    dispatchedAt: '2026-07-02T06:00:00Z',
                    items: [{ packageNo: 'PK-CL-260701-01-001' }],
                }),
            }),
        )
        expect(dnDup.status).toBe(409)
        expect((await dnDup.json()).error.code).toBe(
            'PACKAGE_ALREADY_DELIVERED',
        )
    })
})
