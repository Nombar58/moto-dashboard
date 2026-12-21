import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction, Prisma, QaResult, QaStage } from '@prisma/client'

const { mockPrisma, state } = vi.hoisted(() => {
    const dbState = {
        users: new Map<number, any>(),
        sequences: new Map<string, number>(),
        customers: new Map<string, any>(),
        products: new Map<string, any>(),
        qaSpecs: new Array<any>(),
        finishGoods: new Map<string, any>(),
        consolidations: new Map<string, any>(),
        consolidationSources: new Array<any>(),
        cracklingLots: new Map<string, any>(),
        packaging: new Map<string, any>(),
        salesOrders: new Map<string, any>(),
        salesOrderLines: new Array<any>(),
        deliveries: new Map<string, any>(),
        deliveryItems: new Array<any>(),
        qaInspections: new Array<any>(),
        coaCertificates: new Map<string, any>(),
        auditLogs: new Array<any>(),
        nextQaSpecId: 1,
        nextInspectionId: 1,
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

    function hydrateInspection(row: any) {
        const spec =
            dbState.qaSpecs.find(
                (s) =>
                    s.specCode === row.specCode &&
                    s.specVersion === row.specVersion,
            ) ?? null
        const inspector =
            row.inspectorId != null
                ? dbState.users.get(row.inspectorId) ?? null
                : null
        const retestOf =
            row.retestOfId != null
                ? dbState.qaInspections.find((i) => i.id === row.retestOfId) ??
                  null
                : null
        const retests = dbState.qaInspections
            .filter((i) => i.retestOfId === row.id)
            .map(clone)
        return {
            ...clone(row),
            spec: spec ? clone(spec) : null,
            inspector: inspector
                ? {
                      id: inspector.id,
                      fullName: inspector.fullName,
                      email: inspector.email,
                  }
                : null,
            retestOf: retestOf ? clone(retestOf) : null,
            retests,
        }
    }

    function hydrateDelivery(d: any) {
        const customer = dbState.customers.get(d.customerCode) ?? null
        const so = d.soNumber
            ? dbState.salesOrders.get(d.soNumber) ?? null
            : null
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
            .filter((it) => it.deliveryNo === d.deliveryNo)
            .map((it) => {
                const pkg = it.packageNo
                    ? dbState.packaging.get(it.packageNo) ?? null
                    : null
                const pkgConsolidation = pkg
                    ? dbState.consolidations.get(pkg.clLotNo) ?? null
                    : null
                const pkgSources = pkgConsolidation
                    ? dbState.consolidationSources
                          .filter((s) => s.clLotNo === pkgConsolidation.clLotNo)
                          .sort((a, b) => a.id - b.id)
                          .map((s) => ({ lotNo: s.lotNo }))
                    : []
                const ck = it.ckLotNo
                    ? dbState.cracklingLots.get(it.ckLotNo) ?? null
                    : null
                return {
                    ...clone(it),
                    packaging: pkg
                        ? {
                              ...clone(pkg),
                              consolidation: pkgConsolidation
                                  ? {
                                        ...clone(pkgConsolidation),
                                        sources: pkgSources,
                                    }
                                  : null,
                          }
                        : null,
                    cracklingLot: ck
                        ? {
                              ...clone(ck),
                              product: dbState.products.get(ck.productSku)
                                  ? clone(dbState.products.get(ck.productSku))
                                  : null,
                              sources: [],
                          }
                        : null,
                }
            })
        const coaCertificates = Array.from(
            dbState.coaCertificates.values(),
        ).filter((c) => c.deliveryNo === d.deliveryNo)
        return {
            ...clone(d),
            customer: customer ? clone(customer) : null,
            salesOrder: so ? { ...clone(so), lines: soLines } : null,
            items,
            coaCertificates: coaCertificates.map(clone),
        }
    }

    function hydrateCoa(coa: any) {
        const customer = dbState.customers.get(coa.customerCode) ?? null
        const product = dbState.products.get(coa.productSku) ?? null
        const spec =
            dbState.qaSpecs.find(
                (s) =>
                    s.specCode === coa.specCode &&
                    s.specVersion === coa.specVersion,
            ) ?? null
        const issuer =
            coa.issuedBy != null
                ? dbState.users.get(coa.issuedBy) ?? null
                : null
        const delivery = coa.deliveryNo
            ? dbState.deliveries.get(coa.deliveryNo) ?? null
            : null
        const consolidation = coa.clLotNo
            ? dbState.consolidations.get(coa.clLotNo) ?? null
            : null
        const cracklingLot = coa.ckLotNo
            ? dbState.cracklingLots.get(coa.ckLotNo) ?? null
            : null
        return {
            ...clone(coa),
            customer: customer ? clone(customer) : null,
            product: product ? clone(product) : null,
            spec: spec ? clone(spec) : null,
            issuer: issuer
                ? {
                      id: issuer.id,
                      fullName: issuer.fullName,
                      email: issuer.email,
                  }
                : null,
            delivery: delivery ? hydrateDelivery(delivery) : null,
            consolidation: consolidation
                ? {
                      ...clone(consolidation),
                      sources: dbState.consolidationSources
                          .filter((s) => s.clLotNo === consolidation.clLotNo)
                          .sort((a, b) => a.id - b.id)
                          .map((s) => ({ lotNo: s.lotNo })),
                  }
                : null,
            cracklingLot: cracklingLot
                ? {
                      ...clone(cracklingLot),
                      sources: [],
                  }
                : null,
        }
    }

    function matchesSearch(haystack: unknown, needle: string): boolean {
        if (haystack === null || haystack === undefined) return false
        return String(haystack).toLowerCase().includes(needle.toLowerCase())
    }

    function filterInspection(row: any, where: any): boolean {
        if (!where) return true
        if (where.id !== undefined && row.id !== where.id) return false
        if (where.lotNo !== undefined) {
            if (typeof where.lotNo === 'string' && row.lotNo !== where.lotNo) {
                return false
            }
            if (
                typeof where.lotNo === 'object' &&
                Array.isArray(where.lotNo.in) &&
                !where.lotNo.in.includes(row.lotNo)
            ) {
                return false
            }
        }
        if (where.stage !== undefined && row.stage !== where.stage) return false
        if (where.specCode !== undefined && row.specCode !== where.specCode)
            return false
        if (
            where.specVersion !== undefined &&
            row.specVersion !== where.specVersion
        )
            return false
        if (where.result !== undefined && row.result !== where.result)
            return false
        if (where.retestOfId !== undefined && row.retestOfId !== where.retestOfId)
            return false
        if (Array.isArray(where.OR)) {
            const matched = where.OR.some((clause: any) => {
                if (clause.lotNo?.contains) {
                    return matchesSearch(row.lotNo, clause.lotNo.contains)
                }
                if (clause.specCode?.contains) {
                    return matchesSearch(row.specCode, clause.specCode.contains)
                }
                return false
            })
            if (!matched) return false
        }
        return true
    }

    function extractPrefixDate(values: unknown[]): string {
        for (const v of values) {
            if (typeof v === 'string' && v.includes('-')) {
                return v
            }
        }
        return ''
    }

    const prismaClient: any = {
        user: {
            findUnique: vi.fn(async ({ where }: any) => {
                const u = dbState.users.get(where.id)
                return u ? clone(u) : null
            }),
        },
        customer: {
            findUnique: vi.fn(async ({ where }: any) => {
                const c = dbState.customers.get(where.code)
                return c ? clone(c) : null
            }),
            findMany: vi.fn(async () =>
                Array.from(dbState.customers.values()).map(clone),
            ),
        },
        product: {
            findUnique: vi.fn(async ({ where }: any) => {
                const p = dbState.products.get(where.sku)
                return p ? clone(p) : null
            }),
            findFirst: vi.fn(async ({ where }: any = {}) => {
                const all = Array.from(dbState.products.values()).filter((p) =>
                    where?.status ? p.status === where.status : true,
                )
                return all[0] ? clone(all[0]) : null
            }),
            findMany: vi.fn(async () =>
                Array.from(dbState.products.values()).map(clone),
            ),
        },
        qaSpec: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.qaSpecs
                    .filter((s) => {
                        if (where?.specCode && s.specCode !== where.specCode)
                            return false
                        if (
                            where?.active !== undefined &&
                            s.active !== where.active
                        )
                            return false
                        return true
                    })
                    .sort(
                        (a, b) =>
                            a.specCode.localeCompare(b.specCode) ||
                            b.specVersion - a.specVersion,
                    )
                    .map(clone)
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                if (where.id !== undefined) {
                    const found = dbState.qaSpecs.find((s) => s.id === where.id)
                    return found ? clone(found) : null
                }
                if (where.specCode_specVersion) {
                    const { specCode, specVersion } = where.specCode_specVersion
                    const found = dbState.qaSpecs.find(
                        (s) =>
                            s.specCode === specCode &&
                            s.specVersion === specVersion,
                    )
                    return found ? clone(found) : null
                }
                return null
            }),
            findFirst: vi.fn(async ({ where }: any = {}) => {
                const matches = dbState.qaSpecs
                    .filter((s) => {
                        if (where?.specCode && s.specCode !== where.specCode)
                            return false
                        if (
                            where?.active !== undefined &&
                            s.active !== where.active
                        )
                            return false
                        return true
                    })
                    .sort((a, b) => b.specVersion - a.specVersion)
                return matches[0] ? clone(matches[0]) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    id: dbState.nextQaSpecId++,
                    specCode: data.specCode,
                    specVersion: data.specVersion,
                    stage: data.stage,
                    maxFfaPct:
                        data.maxFfaPct != null
                            ? new Prisma.Decimal(data.maxFfaPct)
                            : null,
                    maxMcPct:
                        data.maxMcPct != null
                            ? new Prisma.Decimal(data.maxMcPct)
                            : null,
                    maxMoisturePct:
                        data.maxMoisturePct != null
                            ? new Prisma.Decimal(data.maxMoisturePct)
                            : null,
                    active: data.active ?? true,
                }
                dbState.qaSpecs.push(row)
                return clone(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const idx = dbState.qaSpecs.findIndex((s) => s.id === where.id)
                if (idx === -1) throw new Error('Spec not found')
                const cur = dbState.qaSpecs[idx]
                const updated = {
                    ...cur,
                    ...data,
                    maxFfaPct:
                        data.maxFfaPct !== undefined
                            ? data.maxFfaPct != null
                                ? new Prisma.Decimal(data.maxFfaPct)
                                : null
                            : cur.maxFfaPct,
                    maxMcPct:
                        data.maxMcPct !== undefined
                            ? data.maxMcPct != null
                                ? new Prisma.Decimal(data.maxMcPct)
                                : null
                            : cur.maxMcPct,
                    maxMoisturePct:
                        data.maxMoisturePct !== undefined
                            ? data.maxMoisturePct != null
                                ? new Prisma.Decimal(data.maxMoisturePct)
                                : null
                            : cur.maxMoisturePct,
                }
                dbState.qaSpecs[idx] = updated
                return clone(updated)
            }),
            updateMany: vi.fn(async ({ where, data }: any) => {
                let count = 0
                for (let i = 0; i < dbState.qaSpecs.length; i++) {
                    const s = dbState.qaSpecs[i]
                    if (where?.specCode && s.specCode !== where.specCode) continue
                    if (
                        where?.active !== undefined &&
                        s.active !== where.active
                    )
                        continue
                    dbState.qaSpecs[i] = { ...s, ...data }
                    count++
                }
                return { count }
            }),
        },
        finishGood: {
            findUnique: vi.fn(async ({ where }: any) => {
                const fg = dbState.finishGoods.get(where.batchNo)
                return fg ? clone(fg) : null
            }),
            findMany: vi.fn(async () =>
                Array.from(dbState.finishGoods.values()).map(clone),
            ),
        },
        consolidation: {
            findUnique: vi.fn(async ({ where }: any) => {
                const cl = dbState.consolidations.get(where.clLotNo)
                return cl ? clone(cl) : null
            }),
            findMany: vi.fn(async () =>
                Array.from(dbState.consolidations.values()).map(clone),
            ),
        },
        consolidationSource: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return dbState.consolidationSources
                    .filter((s) => {
                        if (where?.clLotNo && s.clLotNo !== where.clLotNo) {
                            return false
                        }
                        if (where?.lotNo && s.lotNo !== where.lotNo) {
                            return false
                        }
                        return true
                    })
                    .map(clone)
            }),
        },
        cracklingLot: {
            findUnique: vi.fn(async ({ where }: any) => {
                const ck = dbState.cracklingLots.get(where.ckLotNo)
                if (!ck) return null
                return {
                    ...clone(ck),
                    product: dbState.products.get(ck.productSku)
                        ? clone(dbState.products.get(ck.productSku))
                        : null,
                }
            }),
            findMany: vi.fn(async () =>
                Array.from(dbState.cracklingLots.values()).map((ck) => ({
                    ...clone(ck),
                    product: dbState.products.get(ck.productSku)
                        ? clone(dbState.products.get(ck.productSku))
                        : null,
                })),
            ),
        },
        packaging: {
            findUnique: vi.fn(async ({ where }: any) => {
                const pkg = dbState.packaging.get(where.packageNo)
                if (!pkg) return null
                const deliveryItem =
                    dbState.deliveryItems.find(
                        (di) => di.packageNo === pkg.packageNo,
                    ) ?? null
                const delivery = deliveryItem
                    ? dbState.deliveries.get(deliveryItem.deliveryNo) ?? null
                    : null
                return {
                    ...clone(pkg),
                    consolidation: dbState.consolidations.get(pkg.clLotNo)
                        ? clone(dbState.consolidations.get(pkg.clLotNo))
                        : null,
                    deliveryItem: deliveryItem
                        ? {
                              ...clone(deliveryItem),
                              delivery: delivery ? clone(delivery) : null,
                          }
                        : null,
                }
            }),
            findMany: vi.fn(async () =>
                Array.from(dbState.packaging.values()).map((pkg) => {
                    const deliveryItem =
                        dbState.deliveryItems.find(
                            (di) => di.packageNo === pkg.packageNo,
                        ) ?? null
                    return {
                        ...clone(pkg),
                        deliveryItem: deliveryItem
                            ? clone(deliveryItem)
                            : null,
                    }
                }),
            ),
        },
        delivery: {
            findUnique: vi.fn(async ({ where }: any) => {
                const d = dbState.deliveries.get(where.deliveryNo)
                return d ? hydrateDelivery(d) : null
            }),
            findMany: vi.fn(async ({ where }: any = {}) => {
                let rows = Array.from(dbState.deliveries.values())
                if (where?.coaCertificates?.none !== undefined) {
                    const excludedStatus =
                        where.coaCertificates.none?.status?.not
                    rows = rows.filter(
                        (d) =>
                            !Array.from(
                                dbState.coaCertificates.values(),
                            ).some(
                                (c) =>
                                    c.deliveryNo === d.deliveryNo &&
                                    (!excludedStatus ||
                                        c.status !== excludedStatus),
                            ),
                    )
                }
                return rows.map(hydrateDelivery)
            }),
        },
        qaInspection: {
            findMany: vi.fn(async ({ where, skip = 0, take }: any = {}) => {
                const filtered = dbState.qaInspections
                    .filter((row) => filterInspection(row, where))
                    .sort(
                        (a, b) =>
                            new Date(b.inspectedAt).getTime() -
                                new Date(a.inspectedAt).getTime() || b.id - a.id,
                    )
                const sliced =
                    take !== undefined
                        ? filtered.slice(skip, skip + take)
                        : filtered
                return sliced.map(hydrateInspection)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.qaInspections.filter((row) =>
                    filterInspection(row, where),
                ).length
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                const found = dbState.qaInspections.find(
                    (row) => row.id === where.id,
                )
                return found ? hydrateInspection(found) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    id: dbState.nextInspectionId++,
                    lotNo: data.lotNo,
                    stage: data.stage,
                    inspectedAt: new Date(data.inspectedAt),
                    specCode: data.specCode,
                    specVersion: data.specVersion,
                    ffaPct:
                        data.ffaPct != null
                            ? new Prisma.Decimal(data.ffaPct)
                            : null,
                    mcPct:
                        data.mcPct != null
                            ? new Prisma.Decimal(data.mcPct)
                            : null,
                    moisturePct:
                        data.moisturePct != null
                            ? new Prisma.Decimal(data.moisturePct)
                            : null,
                    result: data.result,
                    retestOfId: data.retestOfId ?? null,
                    inspectorId: data.inspectorId ?? null,
                }
                dbState.qaInspections.push(row)
                return hydrateInspection(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const idx = dbState.qaInspections.findIndex(
                    (row) => row.id === where.id,
                )
                if (idx === -1) throw new Error('Inspection not found')
                const cur = dbState.qaInspections[idx]
                const updated = {
                    ...cur,
                    ...data,
                    inspectedAt: data.inspectedAt
                        ? new Date(data.inspectedAt)
                        : cur.inspectedAt,
                    ffaPct:
                        data.ffaPct !== undefined
                            ? data.ffaPct != null
                                ? new Prisma.Decimal(data.ffaPct)
                                : null
                            : cur.ffaPct,
                    mcPct:
                        data.mcPct !== undefined
                            ? data.mcPct != null
                                ? new Prisma.Decimal(data.mcPct)
                                : null
                            : cur.mcPct,
                    moisturePct:
                        data.moisturePct !== undefined
                            ? data.moisturePct != null
                                ? new Prisma.Decimal(data.moisturePct)
                                : null
                            : cur.moisturePct,
                }
                dbState.qaInspections[idx] = updated
                return hydrateInspection(updated)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const idx = dbState.qaInspections.findIndex(
                    (row) => row.id === where.id,
                )
                if (idx === -1) throw new Error('Inspection not found')
                const [removed] = dbState.qaInspections.splice(idx, 1)
                return clone(removed)
            }),
        },
        coaCertificate: {
            findMany: vi.fn(async ({ where, skip = 0, take }: any = {}) => {
                const rows = Array.from(dbState.coaCertificates.values())
                    .filter((c) => {
                        if (typeof where?.status === 'string' && c.status !== where.status)
                            return false
                        if (
                            where?.status &&
                            typeof where.status === 'object' &&
                            where.status.not &&
                            c.status === where.status.not
                        )
                            return false
                        if (Array.isArray(where?.OR)) {
                            const hit = where.OR.some((clause: any) => {
                                if (clause.coaNo?.contains)
                                    return matchesSearch(
                                        c.coaNo,
                                        clause.coaNo.contains,
                                    )
                                if (clause.deliveryNo?.contains)
                                    return matchesSearch(
                                        c.deliveryNo,
                                        clause.deliveryNo.contains,
                                    )
                                if (clause.clLotNo?.contains)
                                    return matchesSearch(
                                        c.clLotNo,
                                        clause.clLotNo.contains,
                                    )
                                if (Array.isArray(clause.clLotNo?.in))
                                    return clause.clLotNo.in.includes(c.clLotNo)
                                if (clause.ckLotNo?.contains)
                                    return matchesSearch(
                                        c.ckLotNo,
                                        clause.ckLotNo.contains,
                                    )
                                if (Array.isArray(clause.ckLotNo?.in))
                                    return clause.ckLotNo.in.includes(c.ckLotNo)
                                if (clause.delivery?.items?.some) {
                                    const someClause = clause.delivery.items.some
                                    const dItems = dbState.deliveryItems.filter(
                                        (it) => it.deliveryNo === c.deliveryNo,
                                    )
                                    return dItems.some((it) => {
                                        if (
                                            Array.isArray(
                                                someClause.packaging?.clLotNo?.in,
                                            )
                                        ) {
                                            const pkg = it.packageNo
                                                ? dbState.packaging.get(it.packageNo)
                                                : null
                                            return (
                                                pkg &&
                                                someClause.packaging.clLotNo.in.includes(
                                                    pkg.clLotNo,
                                                )
                                            )
                                        }
                                        if (Array.isArray(someClause.ckLotNo?.in)) {
                                            return someClause.ckLotNo.in.includes(
                                                it.ckLotNo,
                                            )
                                        }
                                        return false
                                    })
                                }
                                if (clause.customerCode?.contains)
                                    return matchesSearch(
                                        c.customerCode,
                                        clause.customerCode.contains,
                                    )
                                return false
                            })
                            if (!hit) return false
                        }
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(b.issuedAt).getTime() -
                                new Date(a.issuedAt).getTime() ||
                            b.coaNo.localeCompare(a.coaNo),
                    )
                const sliced =
                    take !== undefined ? rows.slice(skip, skip + take) : rows
                return sliced.map(hydrateCoa)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.coaCertificates.values()).filter(
                    (c) => (where?.status ? c.status === where.status : true),
                ).length
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                const c = dbState.coaCertificates.get(where.coaNo)
                return c ? hydrateCoa(c) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    coaNo: data.coaNo,
                    issuedAt: new Date(data.issuedAt),
                    deliveryNo: data.deliveryNo ?? null,
                    clLotNo: data.clLotNo ?? null,
                    ckLotNo: data.ckLotNo ?? null,
                    customerCode: data.customerCode,
                    productSku: data.productSku,
                    ffaPct:
                        data.ffaPct != null
                            ? new Prisma.Decimal(data.ffaPct)
                            : null,
                    mcPct:
                        data.mcPct != null
                            ? new Prisma.Decimal(data.mcPct)
                            : null,
                    moisturePct:
                        data.moisturePct != null
                            ? new Prisma.Decimal(data.moisturePct)
                            : null,
                    specCode: data.specCode,
                    specVersion: data.specVersion,
                    status: data.status ?? 'ISSUED',
                    issuedBy: data.issuedBy ?? null,
                }
                dbState.coaCertificates.set(row.coaNo, row)
                return hydrateCoa(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const cur = dbState.coaCertificates.get(where.coaNo)
                if (!cur) throw new Error('COA not found')
                const updated = {
                    ...cur,
                    ...data,
                    ffaPct:
                        data.ffaPct !== undefined
                            ? data.ffaPct != null
                                ? new Prisma.Decimal(data.ffaPct)
                                : null
                            : cur.ffaPct,
                    mcPct:
                        data.mcPct !== undefined
                            ? data.mcPct != null
                                ? new Prisma.Decimal(data.mcPct)
                                : null
                            : cur.mcPct,
                    moisturePct:
                        data.moisturePct !== undefined
                            ? data.moisturePct != null
                                ? new Prisma.Decimal(data.moisturePct)
                                : null
                            : cur.moisturePct,
                }
                dbState.coaCertificates.set(where.coaNo, updated)
                return hydrateCoa(updated)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const cur = dbState.coaCertificates.get(where.coaNo)
                if (!cur) throw new Error('COA not found')
                dbState.coaCertificates.delete(where.coaNo)
                return clone(cur)
            }),
        },
        documentSequence: {
            update: vi.fn(async ({ where, data }: any) => {
                dbState.sequences.set(where.prefixDate, data.lastSeq)
                return {
                    prefixDate: where.prefixDate,
                    lastSeq: data.lastSeq,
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
        $executeRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
            const prefixDate = extractPrefixDate(values)
            if (prefixDate && !dbState.sequences.has(prefixDate)) {
                dbState.sequences.set(prefixDate, 0)
            }
            return 1
        }),
        $queryRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
            const prefixDate = extractPrefixDate(values)
            return [{ last_seq: dbState.sequences.get(prefixDate) ?? 0 }]
        }),
    }

    prismaClient.$transaction = vi.fn(async (cb: (tx: any) => Promise<any>) => {
        return cb(prismaClient)
    })

    return { mockPrisma: prismaClient, state: dbState }
})

const mockCookieValue = vi.hoisted(() => ({ current: null as string | null }))

vi.mock('@/lib/db', () => ({
    prisma: mockPrisma,
}))

vi.mock('next/headers', () => ({
    cookies: vi.fn(async () => ({
        get: (name: string) =>
            name === 'moto_session' && mockCookieValue.current
                ? { value: mockCookieValue.current }
                : undefined,
    })),
}))

import { AUTH_COOKIE_NAME, signSessionJwt } from '@/lib/auth/jwt'
import {
    GET as listInspectionsHandler,
    POST as createInspectionHandler,
} from '@/app/api/qa/inspections/route'
import {
    GET as getInspectionHandler,
    PATCH as patchInspectionHandler,
    DELETE as deleteInspectionHandler,
} from '@/app/api/qa/inspections/[id]/route'
import {
    GET as listSpecsHandler,
    POST as createSpecHandler,
    PATCH as patchSpecHandler,
} from '@/app/api/qa/specs/route'
import { GET as getQaSummaryHandler } from '@/app/api/qa/summary/route'
import {
    GET as listCoaHandler,
    POST as createCoaHandler,
} from '@/app/api/qa/coa/route'
import {
    GET as getCoaHandler,
    PATCH as patchCoaHandler,
    DELETE as deleteCoaHandler,
} from '@/app/api/qa/coa/[coaNo]/route'
import { GET as printCoaHandler } from '@/app/api/qa/coa/[coaNo]/print/route'
import { POST as syncCoaHandler } from '@/app/api/qa/coa/sync/route'

async function makeReq(
    url: string,
    method: string,
    userId: number | null,
    body?: unknown,
): Promise<NextRequest> {
    const headers = new Headers()
    if (body !== undefined) {
        headers.set('content-type', 'application/json')
    }
    if (userId !== null) {
        const user = state.users.get(userId)!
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
    return new NextRequest(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    })
}

function seedBaseline() {
    state.users.clear()
    state.sequences.clear()
    state.customers.clear()
    state.products.clear()
    state.qaSpecs.length = 0
    state.finishGoods.clear()
    state.consolidations.clear()
    state.consolidationSources.length = 0
    state.cracklingLots.clear()
    state.packaging.clear()
    state.salesOrders.clear()
    state.salesOrderLines.length = 0
    state.deliveries.clear()
    state.deliveryItems.length = 0
    state.qaInspections.length = 0
    state.coaCertificates.clear()
    state.auditLogs.length = 0
    state.nextQaSpecId = 1
    state.nextInspectionId = 1

    state.users.set(1, {
        id: 1,
        email: 'qa@motofood.local',
        fullName: 'QA Inspector',
        role: 'QA',
        department: 'QA',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        deletedAt: null,
    })
    state.users.set(2, {
        id: 2,
        email: 'prod@motofood.local',
        fullName: 'Production Lead',
        role: 'PRODUCTION',
        department: 'PRODUCTION',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        deletedAt: null,
    })
    state.users.set(3, {
        id: 3,
        email: 'purchase@motofood.local',
        fullName: 'Purchase Officer',
        role: 'PURCHASE',
        department: 'PURCHASE',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        deletedAt: null,
    })

    state.qaSpecs.push(
        {
            id: state.nextQaSpecId++,
            specCode: 'FG-OIL',
            specVersion: 1,
            stage: QaStage.POST_PRODUCTION,
            maxFfaPct: new Prisma.Decimal('5.00'),
            maxMcPct: new Prisma.Decimal('2.00'),
            maxMoisturePct: null,
            active: true,
        },
        {
            id: state.nextQaSpecId++,
            specCode: 'CK-MOIST',
            specVersion: 1,
            stage: QaStage.CRACKLING,
            maxFfaPct: null,
            maxMcPct: null,
            maxMoisturePct: new Prisma.Decimal('10.00'),
            active: true,
        },
    )

    state.customers.set('CUS-001', {
        code: 'CUS-001',
        name: 'Bangkok Oleochemicals Co., Ltd.',
        taxId: '0105559998881',
        contactName: 'Somchai K.',
        phone: '02-111-2222',
        email: 'qc@bkko.co.th',
        address: '88 Bangna-Trad Rd, Bangkok',
        status: 'ACTIVE',
    })

    state.products.set('TALLOW-A', {
        sku: 'TALLOW-A',
        name: 'Refined Beef Tallow Grade A',
        description: 'Industrial & feed grade tallow oil',
        status: 'ACTIVE',
    })
    state.products.set('CRACKLING', {
        sku: 'CRACKLING',
        name: 'Rendered Beef Crackling',
        description: 'Dry crackling protein meal',
        status: 'ACTIVE',
    })

    // Two FinishGoods: BT-261210-01 and BT-261210-02
    state.finishGoods.set('BT-261210-01', {
        batchNo: 'BT-261210-01',
        startedAt: new Date('2026-12-10T01:00:00.000Z'),
        endedAt: new Date('2026-12-10T03:00:00.000Z'),
        oilKg: new Prisma.Decimal('600.000'),
        cracklingKg: new Prisma.Decimal('200.000'),
    })
    state.finishGoods.set('BT-261210-02', {
        batchNo: 'BT-261210-02',
        startedAt: new Date('2026-12-10T04:00:00.000Z'),
        endedAt: new Date('2026-12-10T06:00:00.000Z'),
        oilKg: new Prisma.Decimal('400.000'),
        cracklingKg: new Prisma.Decimal('150.000'),
    })

    // Consolidation CL-261210-01 combining 600 kg + 400 kg
    state.consolidations.set('CL-261210-01', {
        clLotNo: 'CL-261210-01',
        consolidatedAt: new Date('2026-12-10T08:00:00.000Z'),
        destTankCode: 'TANK-01',
        outputKg: new Prisma.Decimal('1000.000'),
        remainingKg: new Prisma.Decimal('1000.000'),
    })
    state.consolidationSources.push(
        {
            id: 1,
            clLotNo: 'CL-261210-01',
            lotNo: 'FG-BT-261210-01',
            tankCode: 'TANK-01',
            kg: new Prisma.Decimal('600.000'),
        },
        {
            id: 2,
            clLotNo: 'CL-261210-01',
            lotNo: 'FG-BT-261210-02',
            tankCode: 'TANK-01',
            kg: new Prisma.Decimal('400.000'),
        },
    )

    // CracklingLot CK-261210-01
    state.cracklingLots.set('CK-261210-01', {
        ckLotNo: 'CK-261210-01',
        collectedAt: new Date('2026-12-10T07:00:00.000Z'),
        productSku: 'CRACKLING',
        remainingKg: new Prisma.Decimal('350.000'),
    })

    // Packaging, SO, Delivery
    state.packaging.set('PKG-261210-01', {
        packageNo: 'PKG-261210-01',
        packagedAt: new Date('2026-12-10T09:00:00.000Z'),
        clLotNo: 'CL-261210-01',
        tankCode: 'TANK-01',
        packagingTypeCode: 'IBC',
        containerNo: 'IBC-001',
        grossKg: new Prisma.Decimal('1050.000'),
        tareKg: new Prisma.Decimal('50.000'),
        netKg: new Prisma.Decimal('1000.000'),
    })
    state.salesOrders.set('SO-261210-01', {
        soNumber: 'SO-261210-01',
        customerCode: 'CUS-001',
        orderDate: new Date('2026-12-09T01:00:00.000Z'),
        targetDeliveryDate: new Date('2026-12-11T01:00:00.000Z'),
        customerPoRef: 'PO-BKK-9001',
        status: 'OPEN',
    })
    state.salesOrderLines.push({
        id: 1,
        soNumber: 'SO-261210-01',
        productSku: 'TALLOW-A',
        kg: new Prisma.Decimal('1000.000'),
        unitPrice: new Prisma.Decimal('38.5000'),
    })
    state.deliveries.set('DN-261210-01', {
        deliveryNo: 'DN-261210-01',
        soNumber: 'SO-261210-01',
        customerCode: 'CUS-001',
        deliveryDate: new Date('2026-12-10T10:00:00.000Z'),
        dispatchedAt: new Date('2026-12-10T10:30:00.000Z'),
        vehicleNo: '70-1234',
    })
    state.deliveryItems.push({
        id: 1,
        deliveryNo: 'DN-261210-01',
        packageNo: 'PKG-261210-01',
        ckLotNo: null,
        kg: new Prisma.Decimal('1000.000'),
    })
}

describe('QA & COA API endpoints', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        seedBaseline()
    })

    describe('RBAC permissions', () => {
        it('returns 401 when unauthenticated, 403 for PURCHASE read and PRODUCTION write', async () => {
            const unauth = await listInspectionsHandler(
                await makeReq('http://localhost/api/qa/inspections', 'GET', null),
            )
            expect(unauth.status).toBe(401)

            const purchaseRead = await listInspectionsHandler(
                await makeReq('http://localhost/api/qa/inspections', 'GET', 3),
            )
            expect(purchaseRead.status).toBe(403)

            const purchaseSummary = await getQaSummaryHandler(
                await makeReq('http://localhost/api/qa/summary', 'GET', 3),
            )
            expect(purchaseSummary.status).toBe(403)

            const prodRead = await listInspectionsHandler(
                await makeReq('http://localhost/api/qa/inspections', 'GET', 2),
            )
            expect(prodRead.status).toBe(200)

            const prodWrite = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    2,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T04:00:00.000Z',
                        ffaPct: 0.4,
                        mcPct: 0.15,
                    },
                ),
            )
            expect(prodWrite.status).toBe(403)
        })
    })

    describe('QA Inspections CRUD & Retest chain', () => {
        it('evaluates FG-OIL PASS/FAIL against active qa_specs and enforces inspectedAt >= sourceAt', async () => {
            // Reject inspectedAt < FinishGood.endedAt (03:00Z)
            const earlyRes = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T02:59:00.000Z',
                        ffaPct: 0.35,
                        mcPct: 0.12,
                    },
                ),
            )
            expect(earlyRes.status).toBe(400)
            const earlyBody = await earlyRes.json()
            expect(earlyBody.error.code).toBe('INVALID_TIMESTAMP_ORDER')

            // Boundary PASS (5.00 / 2.00)
            const passRes = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T04:00:00.000Z',
                        ffaPct: 5.0,
                        mcPct: 2.0,
                    },
                ),
            )
            expect(passRes.status).toBe(201)
            const passBody = await passRes.json()
            expect(passBody.data.result).toBe(QaResult.PASS)
            expect(passBody.data.specCode).toBe('FG-OIL')
            expect(passBody.data.specVersion).toBe(1)

            // FAIL when ffaPct > 5.00
            const failRes = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-02',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T07:00:00.000Z',
                        ffaPct: 5.5,
                        mcPct: 0.18,
                    },
                ),
            )
            expect(failRes.status).toBe(201)
            const failBody = await failRes.json()
            expect(failBody.data.result).toBe(QaResult.FAIL)

            // CRACKLING PASS & FAIL against CK-MOIST (<= 10.00)
            const ckFail = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'CK-261210-01',
                        stage: 'CRACKLING',
                        inspectedAt: '2026-12-10T08:00:00.000Z',
                        moisturePct: 11.2,
                    },
                ),
            )
            expect(ckFail.status).toBe(201)
            expect((await ckFail.json()).data.result).toBe(QaResult.FAIL)
        })

        it('enforces retest.inspectedAt > original.inspectedAt, blocks delete of parent with retest, and audits PATCH/DELETE', async () => {
            const origRes = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T04:00:00.000Z',
                        ffaPct: 0.72,
                        mcPct: 0.25,
                    },
                ),
            )
            expect(origRes.status).toBe(201)
            const origId = (await origRes.json()).data.id

            // Equal timestamp -> 400 INVALID_TIMESTAMP_ORDER
            const equalRetest = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T04:00:00.000Z',
                        ffaPct: 0.42,
                        mcPct: 0.14,
                        retestOfId: origId,
                    },
                ),
            )
            expect(equalRetest.status).toBe(400)
            expect((await equalRetest.json()).error.code).toBe(
                'INVALID_TIMESTAMP_ORDER',
            )

            // Valid retest after original
            const okRetest = await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T05:00:00.000Z',
                        ffaPct: 0.42,
                        mcPct: 0.14,
                        retestOfId: origId,
                    },
                ),
            )
            expect(okRetest.status).toBe(201)
            const retestId = (await okRetest.json()).data.id

            // Deleting parent with retest is blocked 409 DOWNSTREAM_DEPENDENCY_EXISTS
            const delParentRes = await deleteInspectionHandler(
                await makeReq(
                    `http://localhost/api/qa/inspections/${origId}`,
                    'DELETE',
                    1,
                    { reason: 'Attempt deleting parent' },
                ),
                { params: Promise.resolve({ id: String(origId) }) },
            )
            expect(delParentRes.status).toBe(409)
            expect((await delParentRes.json()).error.code).toBe(
                'DOWNSTREAM_DEPENDENCY_EXISTS',
            )

            // PATCH retest recalculates result and logs AuditLog
            const patchRes = await patchInspectionHandler(
                await makeReq(
                    `http://localhost/api/qa/inspections/${retestId}`,
                    'PATCH',
                    1,
                    {
                        ffaPct: 5.55,
                        reason: 'Correct titration reading',
                    },
                ),
                { params: Promise.resolve({ id: String(retestId) }) },
            )
            expect(patchRes.status).toBe(200)
            expect((await patchRes.json()).data.result).toBe(QaResult.FAIL)
            expect(
                state.auditLogs.some(
                    (a) =>
                        a.action === AuditAction.UPDATE &&
                        a.entityType === 'QaInspection' &&
                        a.entityId === String(retestId) &&
                        a.reason === 'Correct titration reading',
                ),
            ).toBe(true)

            // GET single inspection works
            const getRes = await getInspectionHandler(
                await makeReq(
                    `http://localhost/api/qa/inspections/${retestId}`,
                    'GET',
                    1,
                ),
                { params: Promise.resolve({ id: String(retestId) }) },
            )
            expect(getRes.status).toBe(200)

            // Delete child retest succeeds, then parent can be deleted
            const delChildRes = await deleteInspectionHandler(
                await makeReq(
                    `http://localhost/api/qa/inspections/${retestId}`,
                    'DELETE',
                    1,
                    { reason: 'Remove erroneous retest' },
                ),
                { params: Promise.resolve({ id: String(retestId) }) },
            )
            expect(delChildRes.status).toBe(200)
        })
    })

    describe('Specs & QA Summary Analytics', () => {
        it('creates new QA spec versions and returns pending queues + weekly trend series', async () => {
            // Seed 1 inspection on BT-261210-01 so BT-261210-02 & CK-261210-01 remain pending
            await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T04:00:00.000Z',
                        ffaPct: 0.4,
                        mcPct: 0.1,
                    },
                ),
            )

            const summaryRes = await getQaSummaryHandler(
                await makeReq('http://localhost/api/qa/summary', 'GET', 1),
            )
            expect(summaryRes.status).toBe(200)
            const summaryBody = await summaryRes.json()
            expect(summaryBody.data.pendingQueue.finishGoods).toHaveLength(1)
            expect(
                summaryBody.data.pendingQueue.finishGoods[0].fgLotNo,
            ).toBe('FG-BT-261210-02')
            expect(summaryBody.data.pendingQueue.cracklingLots).toHaveLength(1)
            expect(
                summaryBody.data.pendingQueue.cracklingLots[0].ckLotNo,
            ).toBe('CK-261210-01')
            expect(summaryBody.data.pendingCoaDeliveries).toHaveLength(1)
            expect(summaryBody.data.weeklyTrends.length).toBeGreaterThan(0)
            expect(summaryBody.data.kpis.avgFfaPct).toBe(0.4)

            // Create spec v2 for FG-OIL
            const specRes = await createSpecHandler(
                await makeReq('http://localhost/api/qa/specs', 'POST', 1, {
                    specCode: 'FG-OIL',
                    stage: 'POST_PRODUCTION',
                    maxFfaPct: 0.45,
                    maxMcPct: 0.18,
                    active: true,
                    reason: 'Tighter customer spec v2',
                }),
            )
            expect(specRes.status).toBe(201)
            const createdSpec = (await specRes.json()).data
            expect(createdSpec.specVersion).toBe(2)

            const specsList = await listSpecsHandler(
                await makeReq('http://localhost/api/qa/specs', 'GET', 1),
            )
            const specsData = (await specsList.json()).data
            const v1 = specsData.find(
                (s: any) => s.specCode === 'FG-OIL' && s.specVersion === 1,
            )
            expect(v1.active).toBe(false)

            const patchSpec = await patchSpecHandler(
                await makeReq('http://localhost/api/qa/specs', 'PATCH', 1, {
                    id: createdSpec.id,
                    maxFfaPct: 0.48,
                    reason: 'Adjust max FFA',
                }),
            )
            expect(patchSpec.status).toBe(200)

            // Reject mismatched specCode vs stage
            const mismatchedOilSpec = await createSpecHandler(
                await makeReq('http://localhost/api/qa/specs', 'POST', 1, {
                    specCode: 'FG-OIL',
                    stage: 'CRACKLING',
                    maxMoisturePct: 9.0,
                }),
            )
            expect(mismatchedOilSpec.status).toBe(400)

            const mismatchedCkSpec = await createSpecHandler(
                await makeReq('http://localhost/api/qa/specs', 'POST', 1, {
                    specCode: 'CK-MOIST',
                    stage: 'POST_PRODUCTION',
                    maxFfaPct: 5.0,
                    maxMcPct: 2.0,
                }),
            )
            expect(mismatchedCkSpec.status).toBe(400)

            // Auto-weighted CL-* average: inspect second source batch and verify CL-261210-01 moves out of pendingConsolidations into consolidationAverages
            await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-02',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T07:00:00.000Z',
                        ffaPct: 0.6,
                        mcPct: 0.2,
                    },
                ),
            )
            const clSummaryRes = await getQaSummaryHandler(
                await makeReq('http://localhost/api/qa/summary', 'GET', 1),
            )
            const clSummaryBody = await clSummaryRes.json()
            expect(
                clSummaryBody.data.pendingQueue.consolidations,
            ).toHaveLength(0)
            expect(clSummaryBody.data.consolidationAverages).toHaveLength(1)
            expect(clSummaryBody.data.consolidationAverages[0]).toMatchObject({
                clLotNo: 'CL-261210-01',
                ffaPct: 0.48,
                mcPct: 0.14,
                result: QaResult.PASS,
                sourceCount: 2,
                sourceMethod: 'WEIGHTED_AVG',
            })

            // Recording a POST_CONSOLIDATION lab test keeps CL-261210-01 visible in consolidationAverages with LAB_TEST
            await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'CL-261210-01',
                        stage: 'POST_CONSOLIDATION',
                        inspectedAt: '2026-12-10T08:30:00.000Z',
                        ffaPct: 0.55,
                        mcPct: 0.18,
                    },
                ),
            )
            const labSummaryRes = await getQaSummaryHandler(
                await makeReq('http://localhost/api/qa/summary', 'GET', 1),
            )
            const labSummaryBody = await labSummaryRes.json()
            expect(
                labSummaryBody.data.pendingQueue.consolidations,
            ).toHaveLength(0)
            expect(labSummaryBody.data.consolidationAverages).toHaveLength(1)
            expect(labSummaryBody.data.consolidationAverages[0]).toMatchObject({
                clLotNo: 'CL-261210-01',
                ffaPct: 0.55,
                mcPct: 0.18,
                sourceMethod: 'LAB_TEST',
            })

            // Updating Spec threshold via PATCH /api/qa/specs re-evaluates existing inspections using that specVersion
            await patchSpecHandler(
                await makeReq('http://localhost/api/qa/specs', 'PATCH', 1, {
                    id: v1.id,
                    maxFfaPct: 0.5,
                    reason: 'Tighten v1 back to 0.50%',
                }),
            )
            const bt2Inspect = state.qaInspections.find(
                (i) => i.lotNo === 'FG-BT-261210-02',
            )
            expect(bt2Inspect?.result).toBe(QaResult.FAIL)
        })

        it('keeps deliveries with only VOID COAs in pendingCoaDeliveries and excludes deliveries with ISSUED COAs', async () => {
            await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T04:00:00.000Z',
                        ffaPct: 0.4,
                        mcPct: 0.1,
                    },
                ),
            )

            // Issue COA -> DN-261210-01 leaves pendingCoaDeliveries
            const coaRes = await createCoaHandler(
                await makeReq('http://localhost/api/qa/coa', 'POST', 1, {
                    issuedAt: '2026-12-10T11:00:00.000Z',
                    deliveryNo: 'DN-261210-01',
                }),
            )
            expect(coaRes.status).toBe(201)
            const coaNo = (await coaRes.json()).data.coaNo

            const afterIssuedSummary = await getQaSummaryHandler(
                await makeReq('http://localhost/api/qa/summary', 'GET', 1),
            )
            expect(afterIssuedSummary.status).toBe(200)
            expect(
                (await afterIssuedSummary.json()).data.pendingCoaDeliveries,
            ).toHaveLength(0)
            expect(mockPrisma.delivery.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        coaCertificates: { none: { status: { not: 'VOID' } } },
                    },
                }),
            )

            // Void COA -> DN-261210-01 reappears in pendingCoaDeliveries
            const voidRes = await patchCoaHandler(
                await makeReq(
                    `http://localhost/api/qa/coa/${coaNo}`,
                    'PATCH',
                    1,
                    {
                        status: 'VOID',
                        reason: 'Void incorrect certificate',
                    },
                ),
                { params: Promise.resolve({ coaNo }) },
            )
            expect(voidRes.status).toBe(200)

            const afterVoidSummary = await getQaSummaryHandler(
                await makeReq('http://localhost/api/qa/summary', 'GET', 1),
            )
            expect(afterVoidSummary.status).toBe(200)
            const pendingAfterVoid = (await afterVoidSummary.json()).data
                .pendingCoaDeliveries
            expect(pendingAfterVoid).toHaveLength(1)
            expect(pendingAfterVoid[0].deliveryNo).toBe('DN-261210-01')
        })
    })

    describe('COA Generation (Weighted Batch Average) & A4 Print', () => {
        it('auto-fills kg-weighted average lab values when POST_CONSOLIDATION is absent and generates A4 print payload', async () => {
            // Batch 1 (600 kg): FFA 0.40, MC 0.10
            await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-01',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T04:00:00.000Z',
                        ffaPct: 0.4,
                        mcPct: 0.1,
                    },
                ),
            )
            // Batch 2 (400 kg): FFA 0.65, MC 0.20
            await createInspectionHandler(
                await makeReq(
                    'http://localhost/api/qa/inspections',
                    'POST',
                    1,
                    {
                        lotNo: 'FG-BT-261210-02',
                        stage: 'POST_PRODUCTION',
                        inspectedAt: '2026-12-10T07:00:00.000Z',
                        ffaPct: 0.65,
                        mcPct: 0.2,
                    },
                ),
            )

            // Weighted FFA = (600*0.40 + 400*0.65)/1000 = 500/1000 = 0.50
            // Weighted MC = (600*0.10 + 400*0.20)/1000 = 140/1000 = 0.14
            const coaRes = await createCoaHandler(
                await makeReq('http://localhost/api/qa/coa', 'POST', 1, {
                    issuedAt: '2026-12-10T11:00:00.000Z',
                    deliveryNo: 'DN-261210-01',
                }),
            )
            expect(coaRes.status).toBe(201)
            const coaBody = await coaRes.json()
            expect(coaBody.data.coaNo).toBe('COA-261210-01')
            expect(coaBody.data.clLotNo).toBe('CL-261210-01')
            expect(coaBody.data.customerCode).toBe('CUS-001')
            expect(coaBody.data.productSku).toBe('TALLOW-A')
            expect(Number(coaBody.data.ffaPct)).toBe(0.5)
            expect(Number(coaBody.data.mcPct)).toBe(0.14)
            expect(coaBody.data.resolutionMethod).toBe('WEIGHTED_BATCH_AVG')

            // List & Get COA
            const listRes = await listCoaHandler(
                await makeReq('http://localhost/api/qa/coa', 'GET', 1),
            )
            expect(listRes.status).toBe(200)
            expect((await listRes.json()).data).toHaveLength(1)

            const getRes = await getCoaHandler(
                await makeReq(
                    'http://localhost/api/qa/coa/COA-261210-01',
                    'GET',
                    1,
                ),
                { params: Promise.resolve({ coaNo: 'COA-261210-01' }) },
            )
            expect(getRes.status).toBe(200)

            // Printable A4 endpoint
            const printRes = await printCoaHandler(
                await makeReq(
                    'http://localhost/api/qa/coa/COA-261210-01/print',
                    'GET',
                    1,
                ),
                { params: Promise.resolve({ coaNo: 'COA-261210-01' }) },
            )
            expect(printRes.status).toBe(200)
            const printBody = await printRes.json()
            expect(printBody.data.coaNo).toBe('COA-261210-01')
            expect(printBody.data.customer.name).toBe(
                'Bangkok Oleochemicals Co., Ltd.',
            )
            expect(printBody.data.references.soNumber).toBe('SO-261210-01')
            expect(printBody.data.references.customerPoRef).toBe('PO-BKK-9001')
            expect(printBody.data.references.packageNos).toContain(
                'PKG-261210-01',
            )
            expect(printBody.data.references.batchNos).toEqual([
                'BT-261210-01',
                'BT-261210-02',
            ])
            expect(printBody.data.company.name).toBe('MOTO FOODS CO.,LTD.')
            expect(printBody.data.references.mfgDate).toBeTruthy()
            expect(printBody.data.references.bbfDate).toBeTruthy()
            expect(printBody.data.testRows).toHaveLength(4)
            expect(
                printBody.data.testRows.map((r: { parameter: string }) => r.parameter),
            ).toEqual([
                'Appearance',
                'Odor',
                'Moisture',
                'Free fatty acid (as oleic acid)',
            ])
            expect(printBody.data.overallResult).toBe('PASS')
            expect(printBody.data.signOff.approvedByName).toBe(
                '(Miss Phornthip Saetan)',
            )
            expect(printBody.data.signOff.qaManagerTitle).toBe('QA/QC Manager')

            // PATCH COA manual override with audit reason
            const patchCoaRes = await patchCoaHandler(
                await makeReq(
                    'http://localhost/api/qa/coa/COA-261210-01',
                    'PATCH',
                    1,
                    {
                        ffaPct: 0.49,
                        reason: 'Verified lab re-entry',
                    },
                ),
                { params: Promise.resolve({ coaNo: 'COA-261210-01' }) },
            )
            expect(patchCoaRes.status).toBe(200)
            expect(Number((await patchCoaRes.json()).data.ffaPct)).toBe(0.49)

            // DELETE COA with audit reason
            const delCoaRes = await deleteCoaHandler(
                await makeReq(
                    'http://localhost/api/qa/coa/COA-261210-01',
                    'DELETE',
                    1,
                    { reason: 'Void duplicate certificate' },
                ),
                { params: Promise.resolve({ coaNo: 'COA-261210-01' }) },
            )
            expect(delCoaRes.status).toBe(200)
        })

        it('auto-syncs issued COA across multi-CL deliveries on QA retest, edit, delete, and bulk sync', async () => {
            // Add a third batch (BT-03), second consolidation (CL-02), packaging, and delivery item
            // Fixture already has CL-01 = BT-01 (600 kg) + BT-02 (400 kg) shipped as PKG-261210-01 (1000 kg)
            state.finishGoods.set('BT-261210-03', {
                batchNo: 'BT-261210-03',
                startedAt: new Date('2026-12-10T01:00:00Z'),
                endedAt: new Date('2026-12-10T03:00:00Z'),
                oilKg: new Prisma.Decimal('1000.000'),
                cracklingKg: new Prisma.Decimal('100.000'),
            })
            state.consolidations.set('CL-261210-02', {
                clLotNo: 'CL-261210-02',
                consolidatedAt: new Date('2026-12-10T08:00:00Z'),
                destTankCode: 'TANK-01',
                outputKg: new Prisma.Decimal('1000.000'),
                remainingKg: new Prisma.Decimal('0.000'),
            })
            state.consolidationSources.push({
                id: 3,
                clLotNo: 'CL-261210-02',
                lotNo: 'FG-BT-261210-03',
                tankCode: 'TANK-01',
                kg: new Prisma.Decimal('1000.000'),
            })
            state.packaging.set('PKG-261210-02', {
                packageNo: 'PKG-261210-02',
                packagedAt: new Date('2026-12-10T09:00:00Z'),
                clLotNo: 'CL-261210-02',
                tankCode: 'TANK-01',
                packagingTypeCode: 'IBC',
                containerNo: 'IBC-02',
                grossKg: new Prisma.Decimal('1050.000'),
                tareKg: new Prisma.Decimal('50.000'),
                netKg: new Prisma.Decimal('1000.000'),
            })
            state.deliveryItems.push({
                id: 2,
                deliveryNo: 'DN-261210-01',
                packageNo: 'PKG-261210-02',
                ckLotNo: null,
                kg: new Prisma.Decimal('1000.000'),
            })

            // Initial POST_PRODUCTION inspections:
            // CL-01 = (BT-01 600kg * 5.40 + BT-02 400kg * 5.40) / 1000 = 5.40 / 0.30
            // CL-02 = BT-03 1000kg * 3.00 = 3.00 / 0.10
            const ins1Res = await createInspectionHandler(
                await makeReq('http://localhost/api/qa/inspections', 'POST', 1, {
                    lotNo: 'FG-BT-261210-01',
                    stage: QaStage.POST_PRODUCTION,
                    inspectedAt: '2026-12-10T04:00:00Z',
                    ffaPct: 5.4,
                    mcPct: 0.3,
                }),
            )
            expect(ins1Res.status).toBe(201)
            const ins1Id = (await ins1Res.json()).data.id

            const ins2Res = await createInspectionHandler(
                await makeReq('http://localhost/api/qa/inspections', 'POST', 1, {
                    lotNo: 'FG-BT-261210-02',
                    stage: QaStage.POST_PRODUCTION,
                    inspectedAt: '2026-12-10T06:30:00Z',
                    ffaPct: 5.4,
                    mcPct: 0.3,
                }),
            )
            expect(ins2Res.status).toBe(201)

            const ins3Res = await createInspectionHandler(
                await makeReq('http://localhost/api/qa/inspections', 'POST', 1, {
                    lotNo: 'FG-BT-261210-03',
                    stage: QaStage.POST_PRODUCTION,
                    inspectedAt: '2026-12-10T04:00:00Z',
                    ffaPct: 3.0,
                    mcPct: 0.1,
                }),
            )
            expect(ins3Res.status).toBe(201)
            const ins3Id = (await ins3Res.json()).data.id

            // Issue COA from 2-CL delivery -> weighted avg (5.40 + 3.00) / 2 = 4.20, (0.30 + 0.10) / 2 = 0.20
            const coaRes = await createCoaHandler(
                await makeReq('http://localhost/api/qa/coa', 'POST', 1, {
                    deliveryNo: 'DN-261210-01',
                    issuedAt: '2026-12-10T11:00:00Z',
                }),
            )
            expect(coaRes.status).toBe(201)
            const coaNo = (await coaRes.json()).data.coaNo
            expect(Number(state.coaCertificates.get(coaNo).ffaPct)).toBe(4.2)
            expect(Number(state.coaCertificates.get(coaNo).mcPct)).toBe(0.2)

            // Retest BT-01 -> 4.00 / 0.20 => CL-01 = (4.00*600 + 5.40*400)/1000 = 4.56 / 0.24
            // COA auto-syncs to (4.56 + 3.00)/2 = 3.78, (0.24 + 0.10)/2 = 0.17
            const retestRes = await createInspectionHandler(
                await makeReq('http://localhost/api/qa/inspections', 'POST', 1, {
                    lotNo: 'FG-BT-261210-01',
                    stage: QaStage.POST_PRODUCTION,
                    inspectedAt: '2026-12-10T05:00:00Z',
                    ffaPct: 4.0,
                    mcPct: 0.2,
                    retestOfId: ins1Id,
                }),
            )
            expect(retestRes.status).toBe(201)
            const retestId = (await retestRes.json()).data.id
            expect(Number(state.coaCertificates.get(coaNo).ffaPct)).toBe(3.78)
            expect(Number(state.coaCertificates.get(coaNo).mcPct)).toBe(0.17)
            expect(
                state.auditLogs.some(
                    (l) =>
                        l.entityType === 'CoaCertificate' &&
                        l.entityId === coaNo &&
                        l.action === AuditAction.UPDATE,
                ),
            ).toBe(true)

            // PATCH BT-03 -> 2.00 / 0.06 => COA auto-syncs to (4.56 + 2.00)/2 = 3.28, (0.24 + 0.06)/2 = 0.15
            const patchRes = await patchInspectionHandler(
                await makeReq(
                    `http://localhost/api/qa/inspections/${ins3Id}`,
                    'PATCH',
                    1,
                    { ffaPct: 2.0, mcPct: 0.06, reason: 'Lab recalibration' },
                ),
                { params: Promise.resolve({ id: String(ins3Id) }) },
            )
            expect(patchRes.status).toBe(200)
            expect(Number(state.coaCertificates.get(coaNo).ffaPct)).toBe(3.28)
            expect(Number(state.coaCertificates.get(coaNo).mcPct)).toBe(0.15)

            // DELETE Retest on BT-01 => CL-01 reverts to 5.40 / 0.30 => COA auto-syncs to (5.40 + 2.00)/2 = 3.70, (0.30 + 0.06)/2 = 0.18
            const delRetestRes = await deleteInspectionHandler(
                await makeReq(
                    `http://localhost/api/qa/inspections/${retestId}`,
                    'DELETE',
                    1,
                    { reason: 'Duplicate retest entry' },
                ),
                { params: Promise.resolve({ id: String(retestId) }) },
            )
            expect(delRetestRes.status).toBe(200)
            expect(Number(state.coaCertificates.get(coaNo).ffaPct)).toBe(3.7)
            expect(Number(state.coaCertificates.get(coaNo).mcPct)).toBe(0.18)

            // Simulate stale historical COA snapshot and run POST /api/qa/coa/sync
            const stale = state.coaCertificates.get(coaNo)
            stale.ffaPct = new Prisma.Decimal('9.99')
            stale.mcPct = new Prisma.Decimal('0.99')

            const syncRes = await syncCoaHandler(
                await makeReq('http://localhost/api/qa/coa/sync', 'POST', 1),
            )
            expect(syncRes.status).toBe(200)
            const syncBody = await syncRes.json()
            expect(syncBody.data.updatedCount).toBe(1)
            expect(Number(state.coaCertificates.get(coaNo).ffaPct)).toBe(3.7)
            expect(Number(state.coaCertificates.get(coaNo).mcPct)).toBe(0.18)
        })
    })
})
