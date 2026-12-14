import type { DbTx } from '@/lib/db'
import { BadRequestError } from '@/lib/api/response'

export interface MasterRefCheckInput {
    soNumbers?: string[]
    rawMaterialSkus?: string[]
    supplierCodes?: Array<string | null | undefined>
}

/**
 * Verifies referenced sales orders, raw materials, and suppliers exist before
 * inserting or updating production plan / procurement rows inside a transaction.
 */
export async function assertPlanMasterReferencesTx(
    tx: DbTx,
    refs: MasterRefCheckInput,
): Promise<void> {
    const uniqueSos = Array.from(
        new Set((refs.soNumbers ?? []).filter(Boolean)),
    )
    if (uniqueSos.length > 0) {
        const foundSos = await tx.salesOrder.findMany({
            where: { soNumber: { in: uniqueSos } },
            select: { soNumber: true },
        })
        const foundSet = new Set(foundSos.map((row) => row.soNumber))
        const missing = uniqueSos.filter((so) => !foundSet.has(so))
        if (missing.length > 0) {
            throw new BadRequestError(
                `Referenced sales order(s) not found: ${missing.join(', ')}`,
                'SALES_ORDER_NOT_FOUND',
                { missing },
            )
        }
    }

    const uniqueSkus = Array.from(
        new Set((refs.rawMaterialSkus ?? []).filter(Boolean)),
    )
    if (uniqueSkus.length > 0) {
        const foundSkus = await tx.rawMaterial.findMany({
            where: { sku: { in: uniqueSkus } },
            select: { sku: true },
        })
        const foundSet = new Set(foundSkus.map((row) => row.sku))
        const missing = uniqueSkus.filter((sku) => !foundSet.has(sku))
        if (missing.length > 0) {
            throw new BadRequestError(
                `Referenced raw material SKU(s) not found: ${missing.join(', ')}`,
                'RAW_MATERIAL_NOT_FOUND',
                { missing },
            )
        }
    }

    const uniqueSuppliers = Array.from(
        new Set(
            (refs.supplierCodes ?? []).filter(
                (code): code is string => typeof code === 'string' && code.length > 0,
            ),
        ),
    )
    if (uniqueSuppliers.length > 0) {
        const foundSuppliers = await tx.supplier.findMany({
            where: { code: { in: uniqueSuppliers } },
            select: { code: true },
        })
        const foundSet = new Set(foundSuppliers.map((row) => row.code))
        const missing = uniqueSuppliers.filter((code) => !foundSet.has(code))
        if (missing.length > 0) {
            throw new BadRequestError(
                `Referenced supplier code(s) not found: ${missing.join(', ')}`,
                'SUPPLIER_NOT_FOUND',
                { missing },
            )
        }
    }
}
