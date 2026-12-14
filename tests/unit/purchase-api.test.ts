import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction, Prisma } from '@prisma/client'

const { mockPrisma, state } = vi.hoisted(() => {
    const dbState = {
        users: new Map<number, any>(),
        sequences: new Map<string, number>(),
        customers: new Map<string, any>(),
        suppliers: new Map<string, any>(),
        products: new Map<string, any>(),
        salesOrders: new Map<string, any>(),
        salesOrderLines: new Map<number, any>(),
        deliveries: new Map<string, any>(),
        deliveryItems: new Map<number, any>(),
        packaging: new Map<string, any>(),
        receivingSuppliers: new Array<any>(),
        rmProcurementPlans: new Array<any>(),
        productionPlanItems: new Array<any>(),
        coaCertificates: new Array<any>(),
        auditLogs: new Array<any>(),
        nextSoLineId: 1,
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

    function hydrateCustomer(c: any) {
        const salesOrders = Array.from(dbState.salesOrders.values()).filter(
            (so) => so.customerCode === c.code,
        ).length
        const deliveries = Array.from(dbState.deliveries.values()).filter(
            (dn) => dn.customerCode === c.code,
        ).length
        const coaCertificates = dbState.coaCertificates.filter(
            (coa) => coa.customerCode === c.code,
        ).length
        return {
            ...clone(c),
            _count: {
                salesOrders,
                deliveries,
                coaCertificates,
            },
        }
    }

    function hydrateSupplier(s: any) {
        const receivingSuppliers = dbState.receivingSuppliers.filter(
            (rs) => rs.supplierCode === s.code,
        ).length
        const rmProcurementPlans = dbState.rmProcurementPlans.filter(
            (rp) => rp.supplierCode === s.code,
        ).length
        return {
            ...clone(s),
            _count: {
                receivingSuppliers,
                rmProcurementPlans,
            },
        }
    }

    function hydrateSalesOrder(so: any) {
        const customer = dbState.customers.get(so.customerCode) ?? null
        const lines = Array.from(dbState.salesOrderLines.values())
            .filter((line) => line.soNumber === so.soNumber)
            .sort((a, b) => a.id - b.id)
            .map((line) => ({
                ...clone(line),
                product: dbState.products.get(line.productSku)
                    ? {
                          sku: line.productSku,
                          name: dbState.products.get(line.productSku).name,
                      }
                    : null,
            }))
        const deliveries = Array.from(dbState.deliveries.values())
            .filter((dn) => dn.soNumber === so.soNumber)
            .sort(
                (a, b) =>
                    new Date(a.deliveryDate).getTime() -
                    new Date(b.deliveryDate).getTime(),
            )
            .map((dn) => {
                const items = Array.from(dbState.deliveryItems.values())
                    .filter((item) => item.deliveryNo === dn.deliveryNo)
                    .map((item) => ({
                        ...clone(item),
                        packaging: item.packageNo
                            ? (clone(dbState.packaging.get(item.packageNo)) ?? null)
                            : null,
                    }))
                return {
                    ...clone(dn),
                    items,
                }
            })
        const planItemsCount = dbState.productionPlanItems.filter(
            (pi) => pi.soNumber === so.soNumber,
        ).length

        return {
            ...clone(so),
            customer: customer ? clone(customer) : null,
            lines,
            deliveries,
            _count: {
                deliveries: deliveries.length,
                planItems: planItemsCount,
            },
        }
    }

    function matchStringContains(haystack: unknown, needle: unknown): boolean {
        if (typeof needle !== 'string' || !needle) return true
        if (typeof haystack !== 'string') return false
        return haystack.toLowerCase().includes(needle.toLowerCase())
    }

    function matchOrClause(record: any, orClauses: any[]): boolean {
        return orClauses.some((clause) => {
            for (const [field, cond] of Object.entries(clause)) {
                if (
                    cond &&
                    typeof cond === 'object' &&
                    'contains' in (cond as Record<string, unknown>)
                ) {
                    if (
                        matchStringContains(
                            record[field],
                            (cond as { contains: string }).contains,
                        )
                    ) {
                        return true
                    }
                } else if (
                    field === 'customer' &&
                    cond &&
                    typeof cond === 'object' &&
                    'name' in (cond as Record<string, unknown>)
                ) {
                    const cust = dbState.customers.get(record.customerCode)
                    const nameCond = (cond as { name?: { contains?: string } }).name
                    if (cust && matchStringContains(cust.name, nameCond?.contains)) {
                        return true
                    }
                }
            }
            return false
        })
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
        customer: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.customers.values())
                    .filter((c) => {
                        if (where?.code?.startsWith) {
                            return c.code.startsWith(where.code.startsWith)
                        }
                        return true
                    })
                    .map((c) => clone(c))
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                const c = dbState.customers.get(where.code)
                return c ? hydrateCustomer(c) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.customers.has(data.code)) {
                    throw makePrismaError('P2002', 'Duplicate customer code')
                }
                const rec = {
                    code: data.code,
                    name: data.name,
                    taxId: data.taxId ?? null,
                    contactName: data.contactName ?? null,
                    phone: data.phone ?? null,
                    email: data.email ?? null,
                    address: data.address ?? null,
                    status: data.status ?? 'ACTIVE',
                }
                dbState.customers.set(rec.code, rec)
                return hydrateCustomer(rec)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const rec = dbState.customers.get(where.code)
                if (!rec) {
                    throw makePrismaError('P2025', 'Customer not found')
                }
                Object.assign(rec, data)
                return hydrateCustomer(rec)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const rec = dbState.customers.get(where.code)
                if (!rec) {
                    throw makePrismaError('P2025', 'Customer not found')
                }
                dbState.customers.delete(where.code)
                return clone(rec)
            }),
        },
        supplier: {
            findUnique: vi.fn(async ({ where }: any) => {
                const s = dbState.suppliers.get(where.code)
                return s ? hydrateSupplier(s) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.suppliers.has(data.code)) {
                    throw makePrismaError('P2002', 'Duplicate supplier code')
                }
                const rec = {
                    code: data.code,
                    name: data.name,
                    taxId: data.taxId ?? null,
                    contactName: data.contactName ?? null,
                    phone: data.phone ?? null,
                    email: data.email ?? null,
                    address: data.address ?? null,
                    province: data.province ?? null,
                    buyerName: data.buyerName ?? null,
                    status: data.status ?? 'ACTIVE',
                    aliases: data.aliases ?? null,
                }
                dbState.suppliers.set(rec.code, rec)
                return hydrateSupplier(rec)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const rec = dbState.suppliers.get(where.code)
                if (!rec) {
                    throw makePrismaError('P2025', 'Supplier not found')
                }
                Object.assign(rec, data)
                return hydrateSupplier(rec)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const rec = dbState.suppliers.get(where.code)
                if (!rec) {
                    throw makePrismaError('P2025', 'Supplier not found')
                }
                dbState.suppliers.delete(where.code)
                return clone(rec)
            }),
        },
        product: {
            findMany: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.products.values())
                    .filter((p) => {
                        if (where?.sku?.in) {
                            return where.sku.in.includes(p.sku)
                        }
                        if (where?.status) {
                            return p.status === where.status
                        }
                        return true
                    })
                    .map((p) => clone(p))
            }),
        },
        salesOrder: {
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.salesOrders.values()).filter((so) =>
                    where?.customerCode ? so.customerCode === where.customerCode : true,
                ).length
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                const so = dbState.salesOrders.get(where.soNumber)
                return so ? hydrateSalesOrder(so) : null
            }),
            create: vi.fn(async ({ data }: any) => {
                if (dbState.salesOrders.has(data.soNumber)) {
                    throw makePrismaError('P2002', 'Duplicate SO')
                }
                const so = {
                    soNumber: data.soNumber,
                    customerCode: data.customerCode,
                    orderDate: new Date(data.orderDate),
                    targetDeliveryDate: data.targetDeliveryDate
                        ? new Date(data.targetDeliveryDate)
                        : null,
                    customerPoRef: data.customerPoRef ?? null,
                    status: data.status ?? 'OPEN',
                }
                dbState.salesOrders.set(so.soNumber, so)
                for (const line of data.lines?.create ?? []) {
                    const id = dbState.nextSoLineId++
                    dbState.salesOrderLines.set(id, {
                        id,
                        soNumber: so.soNumber,
                        productSku: line.productSku,
                        kg: new Prisma.Decimal(line.kg),
                        unitPrice: new Prisma.Decimal(line.unitPrice),
                    })
                }
                return hydrateSalesOrder(so)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const so = dbState.salesOrders.get(where.soNumber)
                if (!so) {
                    throw makePrismaError('P2025', 'SalesOrder not found')
                }
                if (data.customerCode !== undefined) so.customerCode = data.customerCode
                if (data.orderDate !== undefined) so.orderDate = new Date(data.orderDate)
                if (data.targetDeliveryDate !== undefined) {
                    so.targetDeliveryDate = data.targetDeliveryDate
                        ? new Date(data.targetDeliveryDate)
                        : null
                }
                if (data.customerPoRef !== undefined) so.customerPoRef = data.customerPoRef
                if (data.status !== undefined) so.status = data.status
                return hydrateSalesOrder(so)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const so = dbState.salesOrders.get(where.soNumber)
                if (!so) {
                    throw makePrismaError('P2025', 'SalesOrder not found')
                }
                dbState.salesOrders.delete(where.soNumber)
                for (const [id, line] of dbState.salesOrderLines.entries()) {
                    if (line.soNumber === where.soNumber) {
                        dbState.salesOrderLines.delete(id)
                    }
                }
                return clone(so)
            }),
        },
        salesOrderLine: {
            deleteMany: vi.fn(async ({ where }: any) => {
                let count = 0
                for (const [id, line] of dbState.salesOrderLines.entries()) {
                    if (!where?.soNumber || line.soNumber === where.soNumber) {
                        dbState.salesOrderLines.delete(id)
                        count++
                    }
                }
                return { count }
            }),
            createMany: vi.fn(async ({ data }: any) => {
                for (const line of data) {
                    const id = dbState.nextSoLineId++
                    dbState.salesOrderLines.set(id, {
                        id,
                        soNumber: line.soNumber,
                        productSku: line.productSku,
                        kg: new Prisma.Decimal(line.kg),
                        unitPrice: new Prisma.Decimal(line.unitPrice),
                    })
                }
                return { count: data.length }
            }),
        },
        delivery: {
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.deliveries.values()).filter((dn) => {
                    if (where?.customerCode && dn.customerCode !== where.customerCode) {
                        return false
                    }
                    if (where?.soNumber && dn.soNumber !== where.soNumber) {
                        return false
                    }
                    return true
                }).length
            }),
        },
        receivingSupplier: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.receivingSuppliers.filter((rs) =>
                    where?.supplierCode ? rs.supplierCode === where.supplierCode : true,
                ).length
            }),
        },
        rmProcurementPlan: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.rmProcurementPlans.filter((rp) =>
                    where?.supplierCode ? rp.supplierCode === where.supplierCode : true,
                ).length
            }),
        },
        productionPlanItem: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.productionPlanItems.filter((pi) =>
                    where?.soNumber ? pi.soNumber === where.soNumber : true,
                ).length
            }),
        },
        coaCertificate: {
            count: vi.fn(async ({ where }: any = {}) => {
                return dbState.coaCertificates.filter((c) =>
                    where?.customerCode ? c.customerCode === where.customerCode : true,
                ).length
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
        customer: {
            findMany: vi.fn(async ({ where, skip = 0, take = 20 }: any = {}) => {
                const list = Array.from(dbState.customers.values())
                    .filter((c) => {
                        if (where?.status && c.status !== where.status) return false
                        if (where?.OR && !matchOrClause(c, where.OR)) return false
                        return true
                    })
                    .sort((a, b) => a.code.localeCompare(b.code))
                return list.slice(skip, skip + take).map(hydrateCustomer)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.customers.values()).filter((c) => {
                    if (where?.status && c.status !== where.status) return false
                    if (where?.OR && !matchOrClause(c, where.OR)) return false
                    return true
                }).length
            }),
            findUnique: tx.customer.findUnique,
        },
        supplier: {
            findMany: vi.fn(async ({ where, skip = 0, take = 20 }: any = {}) => {
                const list = Array.from(dbState.suppliers.values())
                    .filter((s) => {
                        if (where?.status && s.status !== where.status) return false
                        if (where?.OR && !matchOrClause(s, where.OR)) return false
                        return true
                    })
                    .sort((a, b) => a.code.localeCompare(b.code))
                return list.slice(skip, skip + take).map(hydrateSupplier)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.suppliers.values()).filter((s) => {
                    if (where?.status && s.status !== where.status) return false
                    if (where?.OR && !matchOrClause(s, where.OR)) return false
                    return true
                }).length
            }),
            findUnique: tx.supplier.findUnique,
        },
        product: tx.product,
        salesOrder: {
            findMany: vi.fn(async ({ where, skip = 0, take = 20 }: any = {}) => {
                const list = Array.from(dbState.salesOrders.values())
                    .filter((so) => {
                        if (where?.status && so.status !== where.status) return false
                        if (where?.customerCode && so.customerCode !== where.customerCode) {
                            return false
                        }
                        if (where?.OR && !matchOrClause(so, where.OR)) return false
                        return true
                    })
                    .sort(
                        (a, b) =>
                            new Date(b.orderDate).getTime() -
                                new Date(a.orderDate).getTime() ||
                            b.soNumber.localeCompare(a.soNumber),
                    )
                return list.slice(skip, skip + take).map(hydrateSalesOrder)
            }),
            count: vi.fn(async ({ where }: any = {}) => {
                return Array.from(dbState.salesOrders.values()).filter((so) => {
                    if (where?.status && so.status !== where.status) return false
                    if (where?.customerCode && so.customerCode !== where.customerCode) {
                        return false
                    }
                    if (where?.OR && !matchOrClause(so, where.OR)) return false
                    return true
                }).length
            }),
            findUnique: tx.salesOrder.findUnique,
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
import {
    GET as customersGet,
    POST as customersPost,
} from '@/app/api/purchase/customers/route'
import {
    GET as customerGet,
    PATCH as customerPatch,
    DELETE as customerDelete,
} from '@/app/api/purchase/customers/[code]/route'
import {
    GET as suppliersGet,
    POST as suppliersPost,
} from '@/app/api/purchase/suppliers/route'
import {
    GET as supplierGet,
    PATCH as supplierPatch,
    DELETE as supplierDelete,
} from '@/app/api/purchase/suppliers/[code]/route'
import {
    GET as salesOrdersGet,
    POST as salesOrdersPost,
} from '@/app/api/purchase/sales-orders/route'
import {
    GET as salesOrderGet,
    PATCH as salesOrderPatch,
    DELETE as salesOrderDelete,
} from '@/app/api/purchase/sales-orders/[soNo]/route'
import { GET as salesOrderVarianceGet } from '@/app/api/purchase/sales-orders/[soNo]/variance/route'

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
    state.customers.clear()
    state.suppliers.clear()
    state.products.clear()
    state.salesOrders.clear()
    state.salesOrderLines.clear()
    state.deliveries.clear()
    state.deliveryItems.clear()
    state.packaging.clear()
    state.receivingSuppliers.length = 0
    state.rmProcurementPlans.length = 0
    state.productionPlanItems.length = 0
    state.coaCertificates.length = 0
    state.auditLogs.length = 0
    state.nextSoLineId = 1

    const users = [
        { id: 1, role: 'SUPER_ADMIN', department: 'ALL' },
        { id: 2, role: 'PURCHASE', department: 'PURCHASE' },
        { id: 3, role: 'EXECUTIVE', department: 'EXECUTIVE' },
        { id: 4, role: 'PRODUCTION', department: 'PRODUCTION' },
        { id: 5, role: 'QA', department: 'QA' },
        { id: 6, role: 'STORE', department: 'STORE' },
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

    state.products.set('TALLOW', {
        sku: 'TALLOW',
        name: 'Refined Beef Tallow',
        status: 'ACTIVE',
    })
    state.products.set('TALLOW-PREMIUM', {
        sku: 'TALLOW-PREMIUM',
        name: 'Premium Beef Tallow',
        status: 'ACTIVE',
    })
    state.products.set('CRACKLING', {
        sku: 'CRACKLING',
        name: 'Beef Crackling',
        status: 'ACTIVE',
    })

    state.customers.set('CUS-001', {
        code: 'CUS-001',
        name: 'Siam Food Oils Co., Ltd.',
        taxId: '0105559001122',
        contactName: 'Somchai K.',
        phone: '02-111-2233',
        email: 'somchai@siamfood.co.th',
        address: 'Bangkok',
        status: 'ACTIVE',
    })

    state.suppliers.set('TH-MYC', {
        code: 'TH-MYC',
        name: 'MYC Slaughterhouse',
        taxId: '0105551009988',
        contactName: 'Anan P.',
        phone: '081-222-3344',
        email: 'anan@myc.co.th',
        address: 'Nakhon Pathom',
        province: 'Nakhon Pathom',
        buyerName: 'Kanya',
        status: 'ACTIVE',
        aliases: 'MYC Branch 1, MYC Slaughter',
    })
}

describe('Menu 4 Purchase APIs', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
        seedBaseState()
    })

    afterEach(() => {
        if (originalSecret === undefined) {
            delete process.env.JWT_SECRET
        } else {
            process.env.JWT_SECRET = originalSecret
        }
    })

    describe('RBAC Enforcement', () => {
        it('allows PURCHASE full CRUD while denying PRODUCTION (403) and unauthenticated (401)', async () => {
            const purchaseToken = await signUserToken(2, 'PURCHASE', 'PURCHASE')
            const productionToken = await signUserToken(
                4,
                'PRODUCTION',
                'PRODUCTION',
            )
            const executiveToken = await signUserToken(
                3,
                'EXECUTIVE',
                'EXECUTIVE',
            )

            // Unauthenticated -> 401
            const unauthRes = await customersGet(
                makeNextRequest('http://localhost/api/purchase/customers'),
            )
            expect(unauthRes.status).toBe(401)

            // PRODUCTION -> 403 on read & write across purchase endpoints
            const prodCustGet = await customersGet(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    token: productionToken,
                }),
            )
            expect(prodCustGet.status).toBe(403)

            const prodSupGet = await suppliersGet(
                makeNextRequest('http://localhost/api/purchase/suppliers', {
                    token: productionToken,
                }),
            )
            expect(prodSupGet.status).toBe(403)

            const prodSoGet = await salesOrdersGet(
                makeNextRequest('http://localhost/api/purchase/sales-orders', {
                    token: productionToken,
                }),
            )
            expect(prodSoGet.status).toBe(403)

            const prodPost = await customersPost(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    method: 'POST',
                    token: productionToken,
                    body: { name: 'Blocked' },
                }),
            )
            expect(prodPost.status).toBe(403)

            // EXECUTIVE -> allowed GET, denied POST
            const execGet = await customersGet(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    token: executiveToken,
                }),
            )
            expect(execGet.status).toBe(200)

            const execPost = await customersPost(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    method: 'POST',
                    token: executiveToken,
                    body: { name: 'ReadOnly' },
                }),
            )
            expect(execPost.status).toBe(403)

            // PURCHASE -> allowed GET and POST
            const purGet = await customersGet(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    token: purchaseToken,
                }),
            )
            expect(purGet.status).toBe(200)

            // User with mustChangePassword: true -> 403
            state.users.set(99, {
                id: 99,
                role: 'PURCHASE',
                department: 'PURCHASE',
                email: 'pwchange@motofood.co.th',
                fullName: 'PW Change',
                status: 'ACTIVE',
                mustChangePassword: true,
                tokenVersion: 1,
                deletedAt: null,
            })
            const mustChangeToken = await signUserToken(
                99,
                'PURCHASE',
                'PURCHASE',
            )
            const mustChangeRes = await customersGet(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    token: mustChangeToken,
                }),
            )
            expect(mustChangeRes.status).toBe(403)
        })
    })

    describe('Customers CRUD (/api/purchase/customers)', () => {
        it('creates customer with auto-generated CUS-NNN or explicit code, updates with audit reason, and guards delete on SO/DN', async () => {
            const purchaseToken = await signUserToken(2, 'PURCHASE', 'PURCHASE')

            // Invalid code format -> 400
            const badRes = await customersPost(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    method: 'POST',
                    token: purchaseToken,
                    body: { code: 'BAD-1', name: 'Bad Co' },
                }),
            )
            expect(badRes.status).toBe(400)

            // Auto-generate next CUS-002 when code omitted
            const autoRes = await customersPost(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        name: 'Chonburi Biofuel',
                        taxId: '0205560004455',
                        contactName: 'Narin',
                        phone: '038-111-000',
                        email: 'narin@biofuel.co.th',
                        address: 'Chonburi',
                    },
                }),
            )
            expect(autoRes.status).toBe(201)
            const autoJson = await autoRes.json()
            expect(autoJson.ok).toBe(true)
            expect(autoJson.data.code).toBe('CUS-002')
            expect(autoJson.data.status).toBe('ACTIVE')

            // Explicit CUS-010
            const explicitRes = await customersPost(
                makeNextRequest('http://localhost/api/purchase/customers', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        code: 'CUS-010',
                        name: 'Pacific Oleochemicals',
                    },
                }),
            )
            expect(explicitRes.status).toBe(201)

            // GET list with search
            const listRes = await customersGet(
                makeNextRequest(
                    'http://localhost/api/purchase/customers?search=Biofuel',
                    { token: purchaseToken },
                ),
            )
            expect(listRes.status).toBe(200)
            const listJson = await listRes.json()
            expect(listJson.data).toHaveLength(1)
            expect(listJson.data[0].code).toBe('CUS-002')

            // PATCH requires reason
            const patchNoReason = await customerPatch(
                makeNextRequest(
                    'http://localhost/api/purchase/customers/CUS-002',
                    {
                        method: 'PATCH',
                        token: purchaseToken,
                        body: { name: 'Updated Name', reason: '   ' },
                    },
                ),
                { params: Promise.resolve({ code: 'CUS-002' }) },
            )
            expect(patchNoReason.status).toBe(400)

            // Valid PATCH records audit log
            const patchOk = await customerPatch(
                makeNextRequest(
                    'http://localhost/api/purchase/customers/CUS-002',
                    {
                        method: 'PATCH',
                        token: purchaseToken,
                        body: {
                            name: 'Chonburi Biofuel PCL',
                            status: 'INACTIVE',
                            reason: 'Updated legal name',
                        },
                    },
                ),
                { params: Promise.resolve({ code: 'CUS-002' }) },
            )
            expect(patchOk.status).toBe(200)
            const patchJson = await patchOk.json()
            expect(patchJson.data.name).toBe('Chonburi Biofuel PCL')
            expect(patchJson.data.status).toBe('INACTIVE')

            // Guard DELETE when referenced by SalesOrder
            state.salesOrders.set('SO-261214-99', {
                soNumber: 'SO-261214-99',
                customerCode: 'CUS-002',
                orderDate: new Date('2026-12-14T00:00:00Z'),
                targetDeliveryDate: null,
                customerPoRef: null,
                status: 'OPEN',
            })

            const delBlocked = await customerDelete(
                makeNextRequest(
                    'http://localhost/api/purchase/customers/CUS-002',
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Cleanup' },
                    },
                ),
                { params: Promise.resolve({ code: 'CUS-002' }) },
            )
            expect(delBlocked.status).toBe(409)
            const delBlockedJson = await delBlocked.json()
            expect(delBlockedJson.error.code).toBe('DOWNSTREAM_DEPENDENCY_EXISTS')

            // Guard DELETE when referenced by CoaCertificate
            state.coaCertificates.push({
                coaNo: 'COA-261214-01',
                customerCode: 'CUS-010',
            })
            const delBlockedCoa = await customerDelete(
                makeNextRequest(
                    'http://localhost/api/purchase/customers/CUS-010',
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Cleanup COA customer' },
                    },
                ),
                { params: Promise.resolve({ code: 'CUS-010' }) },
            )
            expect(delBlockedCoa.status).toBe(409)
            const delBlockedCoaJson = await delBlockedCoa.json()
            expect(delBlockedCoaJson.error.code).toBe(
                'DOWNSTREAM_DEPENDENCY_EXISTS',
            )
            expect(delBlockedCoaJson.error.details.dependencies).toEqual({
                coaCertificates: 1,
            })
            state.coaCertificates.length = 0

            // Delete unreferenced CUS-010 succeeds and writes audit log
            const delOk = await customerDelete(
                makeNextRequest(
                    'http://localhost/api/purchase/customers/CUS-010',
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Duplicate entry' },
                    },
                ),
                { params: Promise.resolve({ code: 'CUS-010' }) },
            )
            expect(delOk.status).toBe(200)

            const deleteAudit = state.auditLogs.find(
                (l) =>
                    l.action === AuditAction.DELETE &&
                    l.entityType === 'Customer' &&
                    l.entityId === 'CUS-010',
            )
            expect(deleteAudit).toBeDefined()
            expect(deleteAudit.reason).toBe('Duplicate entry')
        })
    })

    describe('Suppliers CRUD (/api/purchase/suppliers)', () => {
        it('creates supplier with TH-XXX and aliases array/string, updates with reason, and guards delete on ReceivingSupplier / RmProcurementPlan', async () => {
            const purchaseToken = await signUserToken(2, 'PURCHASE', 'PURCHASE')

            // Create with array aliases
            const createRes = await suppliersPost(
                makeNextRequest('http://localhost/api/purchase/suppliers', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        code: 'TH-CVB',
                        name: 'Chonburi Beef Abattoir',
                        province: 'Chonburi',
                        buyerName: 'Wipa',
                        aliases: ['CVB-North', 'CVB-South', 'CVB-North'],
                    },
                }),
            )
            expect(createRes.status).toBe(201)
            const createJson = await createRes.json()
            expect(createJson.data.code).toBe('TH-CVB')
            expect(createJson.data.aliases).toBe('CVB-North, CVB-South')
            expect(createJson.data.aliasList).toEqual(['CVB-North', 'CVB-South'])

            // GET search matches alias
            const searchRes = await suppliersGet(
                makeNextRequest(
                    'http://localhost/api/purchase/suppliers?search=CVB-South',
                    { token: purchaseToken },
                ),
            )
            expect(searchRes.status).toBe(200)
            const searchJson = await searchRes.json()
            expect(searchJson.data).toHaveLength(1)
            expect(searchJson.data[0].code).toBe('TH-CVB')

            // PATCH with comma string aliases & reason
            const patchRes = await supplierPatch(
                makeNextRequest(
                    'http://localhost/api/purchase/suppliers/TH-CVB',
                    {
                        method: 'PATCH',
                        token: purchaseToken,
                        body: {
                            province: 'Rayong',
                            aliases: 'CVB-East, CVB-West',
                            reason: 'Relocated branch',
                        },
                    },
                ),
                { params: Promise.resolve({ code: 'TH-CVB' }) },
            )
            expect(patchRes.status).toBe(200)
            const patchJson = await patchRes.json()
            expect(patchJson.data.province).toBe('Rayong')
            expect(patchJson.data.aliases).toBe('CVB-East, CVB-West')

            // Guard DELETE when referenced by ReceivingSupplier
            state.receivingSuppliers.push({
                id: 1,
                lotNo: 'RM-261214-01',
                supplierCode: 'TH-CVB',
            })
            const delBlocked = await supplierDelete(
                makeNextRequest(
                    'http://localhost/api/purchase/suppliers/TH-CVB',
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Test delete' },
                    },
                ),
                { params: Promise.resolve({ code: 'TH-CVB' }) },
            )
            expect(delBlocked.status).toBe(409)
            expect((await delBlocked.json()).error.code).toBe(
                'DOWNSTREAM_DEPENDENCY_EXISTS',
            )

            // Guard DELETE when referenced by RmProcurementPlan
            state.receivingSuppliers.length = 0
            state.rmProcurementPlans.push({
                id: 1,
                planNo: 'PLAN-261214-01',
                supplierCode: 'TH-CVB',
            })
            const delBlockedPlan = await supplierDelete(
                makeNextRequest(
                    'http://localhost/api/purchase/suppliers/TH-CVB',
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Test delete' },
                    },
                ),
                { params: Promise.resolve({ code: 'TH-CVB' }) },
            )
            expect(delBlockedPlan.status).toBe(409)

            // Unreferenced delete succeeds
            state.rmProcurementPlans.length = 0
            const delOk = await supplierDelete(
                makeNextRequest(
                    'http://localhost/api/purchase/suppliers/TH-CVB',
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Decommissioned vendor' },
                    },
                ),
                { params: Promise.resolve({ code: 'TH-CVB' }) },
            )
            expect(delOk.status).toBe(200)
        })
    })

    describe('Sales Orders CRUD & Fulfillment Variance', () => {
        it('creates multi-line SO-YYMMDD-NN via nextDocumentNo, calculates varianceKg = orderedKg - deliveredKg, updates lines, and guards delete', async () => {
            const purchaseToken = await signUserToken(2, 'PURCHASE', 'PURCHASE')

            // Create SO with multiple lines
            const createRes = await salesOrdersPost(
                makeNextRequest('http://localhost/api/purchase/sales-orders', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        customerCode: 'CUS-001',
                        orderDate: '2026-12-14T00:00:00.000Z',
                        targetDeliveryDate: '2026-12-22T00:00:00.000Z',
                        customerPoRef: 'PO-SF-2026-88',
                        lines: [
                            { productSku: 'TALLOW', kg: 5000.5, unitPrice: 34.5 },
                            { productSku: 'CRACKLING', kg: 1200.25, unitPrice: 15 },
                        ],
                    },
                }),
            )
            expect(createRes.status).toBe(201)
            const createJson = await createRes.json()
            expect(createJson.ok).toBe(true)
            const soNo = createJson.data.soNumber
            expect(soNo).toBe('SO-261214-01')
            expect(createJson.data.lines).toHaveLength(2)
            expect(createJson.data.orderedKg).toBe(6200.75)
            expect(createJson.data.deliveredKg).toBe(0)
            expect(createJson.data.varianceKg).toBe(6200.75)

            // Add partial deliveries (one via Packaging.netKg, one via DeliveryItem.kg)
            state.packaging.set('PK-CL-261214-01-001', {
                packageNo: 'PK-CL-261214-01-001',
                netKg: new Prisma.Decimal(1800.125),
            })
            state.deliveries.set('DN-261218-01', {
                deliveryNo: 'DN-261218-01',
                soNumber: soNo,
                customerCode: 'CUS-001',
                deliveryDate: new Date('2026-12-18T08:00:00Z'),
                dispatchedAt: new Date('2026-12-18T09:00:00Z'),
                vehicleNo: '70-1234',
            })
            state.deliveryItems.set(1, {
                id: 1,
                deliveryNo: 'DN-261218-01',
                packageNo: 'PK-CL-261214-01-001',
                ckLotNo: null,
                kg: new Prisma.Decimal(1800.125),
            })
            state.deliveryItems.set(2, {
                id: 2,
                deliveryNo: 'DN-261218-01',
                packageNo: null,
                ckLotNo: 'CK-261215-01',
                kg: new Prisma.Decimal(400.125),
            })

            // GET variance endpoint
            const varRes = await salesOrderVarianceGet(
                makeNextRequest(
                    `http://localhost/api/purchase/sales-orders/${soNo}/variance`,
                    { token: purchaseToken },
                ),
                { params: Promise.resolve({ soNo }) },
            )
            expect(varRes.status).toBe(200)
            const varJson = await varRes.json()
            expect(varJson.data.soNumber).toBe(soNo)
            expect(varJson.data.orderedKg).toBe(6200.75)
            expect(varJson.data.deliveredKg).toBe(2200.25)
            expect(varJson.data.varianceKg).toBe(4000.5)
            expect(varJson.data.deliveries).toHaveLength(1)

            // Guard DELETE when referenced by Delivery
            const delBlocked = await salesOrderDelete(
                makeNextRequest(
                    `http://localhost/api/purchase/sales-orders/${soNo}`,
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Try delete' },
                    },
                ),
                { params: Promise.resolve({ soNo }) },
            )
            expect(delBlocked.status).toBe(409)
            expect((await delBlocked.json()).error.code).toBe(
                'DOWNSTREAM_DEPENDENCY_EXISTS',
            )

            // PATCH lines & status with audit reason
            const patchRes = await salesOrderPatch(
                makeNextRequest(
                    `http://localhost/api/purchase/sales-orders/${soNo}`,
                    {
                        method: 'PATCH',
                        token: purchaseToken,
                        body: {
                            status: 'PARTIAL',
                            lines: [
                                {
                                    productSku: 'TALLOW-PREMIUM',
                                    kg: 4500,
                                    unitPrice: 36,
                                },
                            ],
                            reason: 'Customer revised qty & grade',
                        },
                    },
                ),
                { params: Promise.resolve({ soNo }) },
            )
            expect(patchRes.status).toBe(200)
            const patchJson = await patchRes.json()
            expect(patchJson.data.status).toBe('PARTIAL')
            expect(patchJson.data.lines).toHaveLength(1)
            expect(patchJson.data.orderedKg).toBe(4500)
            expect(patchJson.data.deliveredKg).toBe(2200.25)
            expect(patchJson.data.varianceKg).toBe(2299.75)

            // Create second SO and delete it cleanly when unreferenced
            const secondRes = await salesOrdersPost(
                makeNextRequest('http://localhost/api/purchase/sales-orders', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        customerCode: 'CUS-001',
                        orderDate: '2026-12-14T00:00:00.000Z',
                        lines: [{ productSku: 'TALLOW', kg: 1000, unitPrice: 35 }],
                    },
                }),
            )
            expect(secondRes.status).toBe(201)
            const secondSo = (await secondRes.json()).data.soNumber
            expect(secondSo).toBe('SO-261214-02')

            const delOk = await salesOrderDelete(
                makeNextRequest(
                    `http://localhost/api/purchase/sales-orders/${secondSo}`,
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Cancelled by customer' },
                    },
                ),
                { params: Promise.resolve({ soNo: secondSo }) },
            )
            expect(delOk.status).toBe(200)

            // 404 checks for missing entities
            const missingCust = await customerGet(
                makeNextRequest(
                    'http://localhost/api/purchase/customers/CUS-999',
                    { token: purchaseToken },
                ),
                { params: Promise.resolve({ code: 'CUS-999' }) },
            )
            expect(missingCust.status).toBe(404)

            const missingSup = await supplierGet(
                makeNextRequest(
                    'http://localhost/api/purchase/suppliers/TH-NONE',
                    { token: purchaseToken },
                ),
                { params: Promise.resolve({ code: 'TH-NONE' }) },
            )
            expect(missingSup.status).toBe(404)

            const missingSo = await salesOrderGet(
                makeNextRequest(
                    'http://localhost/api/purchase/sales-orders/SO-999999-99',
                    { token: purchaseToken },
                ),
                { params: Promise.resolve({ soNo: 'SO-999999-99' }) },
            )
            expect(missingSo.status).toBe(404)

            // Reject invalid customer / productSku / empty lines on SO create
            const badCustSo = await salesOrdersPost(
                makeNextRequest('http://localhost/api/purchase/sales-orders', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        customerCode: 'CUS-999',
                        orderDate: '2026-12-14T00:00:00.000Z',
                        lines: [{ productSku: 'TALLOW', kg: 100, unitPrice: 30 }],
                    },
                }),
            )
            expect(badCustSo.status).toBe(400)

            const badSkuSo = await salesOrdersPost(
                makeNextRequest('http://localhost/api/purchase/sales-orders', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        customerCode: 'CUS-001',
                        orderDate: '2026-12-14T00:00:00.000Z',
                        lines: [{ productSku: 'NO-SUCH-SKU', kg: 100, unitPrice: 30 }],
                    },
                }),
            )
            expect(badSkuSo.status).toBe(400)

            // Guard SO delete on ProductionPlanItem
            const thirdRes = await salesOrdersPost(
                makeNextRequest('http://localhost/api/purchase/sales-orders', {
                    method: 'POST',
                    token: purchaseToken,
                    body: {
                        customerCode: 'CUS-001',
                        orderDate: '2026-12-14T00:00:00.000Z',
                        lines: [{ productSku: 'TALLOW', kg: 500, unitPrice: 35 }],
                    },
                }),
            )
            const thirdSo = (await thirdRes.json()).data.soNumber
            state.productionPlanItems.push({ id: 1, soNumber: thirdSo })

            const delBlockedByPlan = await salesOrderDelete(
                makeNextRequest(
                    `http://localhost/api/purchase/sales-orders/${thirdSo}`,
                    {
                        method: 'DELETE',
                        token: purchaseToken,
                        body: { reason: 'Try delete' },
                    },
                ),
                { params: Promise.resolve({ soNo: thirdSo }) },
            )
            expect(delBlockedByPlan.status).toBe(409)
        })
    })
})
