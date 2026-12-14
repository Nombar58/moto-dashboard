import { Prisma } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import { BadRequestError } from '@/lib/api/response'
import { round3 } from '@/lib/domain/fifo'

export const CUSTOMER_INCLUDE = {
    _count: {
        select: {
            salesOrders: true,
            deliveries: true,
            coaCertificates: true,
        },
    },
} satisfies Prisma.CustomerInclude

export const SUPPLIER_INCLUDE = {
    _count: {
        select: {
            receivingSuppliers: true,
            rmProcurementPlans: true,
        },
    },
} satisfies Prisma.SupplierInclude

export const SALES_ORDER_INCLUDE = {
    customer: {
        select: {
            code: true,
            name: true,
            taxId: true,
            contactName: true,
            phone: true,
            email: true,
            address: true,
            status: true,
        },
    },
    lines: {
        orderBy: { id: 'asc' },
        include: {
            product: {
                select: { sku: true, name: true },
            },
        },
    },
    deliveries: {
        orderBy: [{ deliveryDate: 'asc' }, { deliveryNo: 'asc' }],
        include: {
            items: {
                orderBy: { id: 'asc' },
                include: {
                    packaging: {
                        select: { packageNo: true, netKg: true },
                    },
                },
            },
        },
    },
    _count: {
        select: {
            deliveries: true,
            planItems: true,
        },
    },
} satisfies Prisma.SalesOrderInclude

/**
 * Parses a stored `Supplier.aliases` string (comma-separated or JSON array)
 * into a deduplicated array of non-empty trimmed alias labels.
 */
export function parseSupplierAliases(raw: string | null | undefined): string[] {
    if (!raw) {
        return []
    }
    const trimmed = raw.trim()
    if (!trimmed) {
        return []
    }

    let tokens: string[]
    if (trimmed.startsWith('[')) {
        try {
            const parsed = JSON.parse(trimmed)
            tokens = Array.isArray(parsed)
                ? parsed.map((item) => String(item))
                : [trimmed]
        } catch {
            tokens = trimmed.split(',')
        }
    } else {
        tokens = trimmed.split(',')
    }

    const unique: string[] = []
    const seen = new Set<string>()
    for (const token of tokens) {
        const clean = token.trim()
        if (!clean) continue
        const key = clean.toLowerCase()
        if (!seen.has(key)) {
            seen.add(key)
            unique.push(clean)
        }
    }
    return unique
}

/**
 * Normalizes supplier `aliases` input (array, JSON string, or comma-separated string)
 * into a clean `string | null` matching `Supplier.aliases` (`@db.Text`).
 */
export function normalizeSupplierAliases(
    input: string[] | string | null | undefined,
): string | null | undefined {
    if (input === undefined) {
        return undefined
    }
    if (input === null) {
        return null
    }
    const list = Array.isArray(input)
        ? parseSupplierAliases(input.join(','))
        : parseSupplierAliases(input)
    return list.length > 0 ? list.join(', ') : null
}

/**
 * Enriches a Supplier row with a parsed `aliasList` array for UI and API consumers.
 */
export function formatSupplierRecord<T extends { aliases: string | null }>(
    supplier: T,
): T & { aliasList: string[] } {
    return {
        ...supplier,
        aliasList: parseSupplierAliases(supplier.aliases),
    }
}

/**
 * Generates the next `CUS-NNN` customer code inside a transaction when omitted on creation.
 */
export async function nextCustomerCodeTx(tx: DbTx): Promise<string> {
    const existing = await tx.customer.findMany({
        where: { code: { startsWith: 'CUS-' } },
        select: { code: true },
    })
    let maxNum = 0
    for (const row of existing) {
        const match = /^CUS-(\d+)$/.exec(row.code)
        if (match) {
            const num = Number(match[1])
            if (Number.isSafeInteger(num) && num > maxNum) {
                maxNum = num
            }
        }
    }
    return `CUS-${String(maxNum + 1).padStart(3, '0')}`
}

/**
 * Verifies that `customerCode` and all `productSkus` exist before saving a SalesOrder.
 */
export async function assertSalesOrderRefsTx(
    tx: DbTx,
    refs: {
        customerCode?: string
        productSkus?: string[]
    },
): Promise<void> {
    if (refs.customerCode) {
        const customer = await tx.customer.findUnique({
            where: { code: refs.customerCode },
            select: { code: true },
        })
        if (!customer) {
            throw new BadRequestError(
                `Customer ${refs.customerCode} not found`,
                'CUSTOMER_NOT_FOUND',
                { customerCode: refs.customerCode },
            )
        }
    }

    const uniqueSkus = Array.from(
        new Set((refs.productSkus ?? []).filter(Boolean)),
    )
    if (uniqueSkus.length > 0) {
        const products = await tx.product.findMany({
            where: { sku: { in: uniqueSkus } },
            select: { sku: true },
        })
        const foundSet = new Set(products.map((p) => p.sku))
        const missing = uniqueSkus.filter((sku) => !foundSet.has(sku))
        if (missing.length > 0) {
            throw new BadRequestError(
                `Product SKU(s) not found: ${missing.join(', ')}`,
                'PRODUCT_NOT_FOUND',
                { missing },
            )
        }
    }
}

export interface SalesOrderDeliveryItemShape {
    id: number
    packageNo: string | null
    ckLotNo: string | null
    kg: unknown
    packaging?: {
        packageNo?: string
        netKg?: unknown
    } | null
}

export interface SalesOrderDeliveryShape {
    deliveryNo: string
    deliveryDate: Date | string
    dispatchedAt: Date | string | null
    vehicleNo: string | null
    items: SalesOrderDeliveryItemShape[]
}

export interface SalesOrderLineShape {
    id: number
    productSku: string
    kg: unknown
    unitPrice: unknown
    product?: {
        sku: string
        name: string
    } | null
}

export interface SalesOrderLike {
    soNumber: string
    customerCode: string
    orderDate: Date | string
    targetDeliveryDate: Date | string | null
    customerPoRef: string | null
    status: string
    customer?: {
        code: string
        name: string
        taxId?: string | null
        contactName?: string | null
        phone?: string | null
        email?: string | null
        address?: string | null
        status?: string
    } | null
    lines: SalesOrderLineShape[]
    deliveries: SalesOrderDeliveryShape[]
}

/**
 * Computes kilogram fulfillment metrics (`orderedKg`, `deliveredKg`, `varianceKg`, `fulfillmentPct`, `totalAmount`)
 * from `SalesOrderLines` and `Deliveries` + `DeliveryItems` (`Packaging.netKg` or `DeliveryItems.kg`).
 */
export function computeSalesOrderFulfillment(so: SalesOrderLike) {
    const orderedKg = round3(
        so.lines.reduce((sum, line) => sum + Number(line.kg ?? 0), 0),
    )

    const totalAmount =
        Math.round(
            so.lines.reduce(
                (sum, line) =>
                    sum + Number(line.kg ?? 0) * Number(line.unitPrice ?? 0),
                0,
            ) * 100,
        ) / 100

    let deliveredKgRaw = 0
    let packagedOilKgRaw = 0
    let cracklingKgRaw = 0

    const deliverySummaries = (so.deliveries ?? []).map((dn) => {
        let dnKg = 0
        for (const item of dn.items ?? []) {
            const itemKg = Number(item.packaging?.netKg ?? item.kg ?? 0)
            dnKg += itemKg
            if (item.packageNo) {
                packagedOilKgRaw += itemKg
            } else if (item.ckLotNo) {
                cracklingKgRaw += itemKg
            }
        }
        deliveredKgRaw += dnKg
        return {
            deliveryNo: dn.deliveryNo,
            deliveryDate: dn.deliveryDate,
            dispatchedAt: dn.dispatchedAt,
            vehicleNo: dn.vehicleNo,
            deliveredKg: round3(dnKg),
            itemsCount: (dn.items ?? []).length,
        }
    })

    const deliveredKg = round3(deliveredKgRaw)
    const varianceKg = round3(orderedKg - deliveredKg)
    const fulfillmentPct =
        orderedKg > 0 ? Math.round((deliveredKg / orderedKg) * 10000) / 100 : 0

    return {
        orderedKg,
        deliveredKg,
        varianceKg,
        fulfillmentPct,
        totalAmount,
        packagedOilKg: round3(packagedOilKgRaw),
        cracklingKg: round3(cracklingKgRaw),
        deliverySummaries,
    }
}

export function enrichSalesOrder<T extends SalesOrderLike>(so: T) {
    const metrics = computeSalesOrderFulfillment(so)
    return {
        ...so,
        orderedKg: metrics.orderedKg,
        deliveredKg: metrics.deliveredKg,
        varianceKg: metrics.varianceKg,
        fulfillmentPct: metrics.fulfillmentPct,
        totalAmount: metrics.totalAmount,
    }
}
