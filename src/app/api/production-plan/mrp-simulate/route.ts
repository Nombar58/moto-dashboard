import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { parseOptionalJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { round3 } from '@/lib/domain/fifo'
import {
    DEFAULT_BATCH_SIZE_RM_KG,
    DEFAULT_LEAD_TIME_DAYS,
    DEFAULT_PRODUCTION_LEAD_DAYS,
    DEFAULT_RAW_MATERIAL_SKU,
    DEFAULT_TARGET_YIELD_RATE,
    simulateBackwardMrp,
    type OpenSalesOrderInput,
} from '@/lib/domain/mrp'
import { MrpSimulateSchema } from '@/lib/validators/production-plan'

interface SimulationParams {
    targetYieldRate?: number
    targetYieldPct?: number
    batchSizeRmKg?: number
    leadTimeDays?: number
    productionLeadDays?: number
    rawMaterialSku?: string
}

async function computeLiveMrp(params: SimulationParams, includeOptions: boolean) {
    const resolvedYieldRate =
        params.targetYieldRate ??
        (params.targetYieldPct !== undefined
            ? params.targetYieldPct / 100
            : DEFAULT_TARGET_YIELD_RATE)
    const batchSizeRmKg = params.batchSizeRmKg ?? DEFAULT_BATCH_SIZE_RM_KG
    const leadTimeDays = params.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS
    const productionLeadDays =
        params.productionLeadDays ?? DEFAULT_PRODUCTION_LEAD_DAYS
    const rawMaterialSku = params.rawMaterialSku ?? DEFAULT_RAW_MATERIAL_SKU

    const [
        salesOrders,
        unshippedPackaging,
        consolidations,
        unconsolidatedPutAways,
        receivings,
        rawMaterials,
        suppliers,
    ] = await Promise.all([
        prisma.salesOrder.findMany({
            where: { status: { notIn: ['CANCELLED', 'CLOSED'] } },
            include: {
                customer: { select: { name: true } },
                lines: true,
                deliveries: {
                    include: { items: true },
                },
            },
            orderBy: [{ targetDeliveryDate: 'asc' }, { soNumber: 'asc' }],
        }),
        prisma.packaging.findMany({
            where: { deliveryItem: null },
            select: { netKg: true },
        }),
        prisma.consolidation.findMany({
            where: { remainingKg: { gt: 0 } },
            select: { remainingKg: true },
        }),
        prisma.tankPutAway.findMany({
            where: { consolidationSource: null },
            select: { kg: true },
        }),
        prisma.receiving.findMany({
            where: {
                remainingKg: { gt: 0 },
                ...(params.rawMaterialSku
                    ? { rawMaterialSku: params.rawMaterialSku }
                    : {}),
            },
            select: { remainingKg: true },
        }),
        includeOptions
            ? prisma.rawMaterial.findMany({
                  where: { status: 'ACTIVE' },
                  select: { sku: true, name: true, category: true },
                  orderBy: { sku: 'asc' },
              })
            : Promise.resolve([]),
        includeOptions
            ? prisma.supplier.findMany({
                  where: { status: 'ACTIVE' },
                  select: { code: true, name: true, province: true },
                  orderBy: { code: 'asc' },
              })
            : Promise.resolve([]),
    ])

    const openSalesOrders: OpenSalesOrderInput[] = []
    const salesOrderOptions: Array<{
        soNumber: string
        customerCode: string
        customerName: string
        targetDeliveryDate: string
        openOilKg: number
    }> = []

    for (const so of salesOrders) {
        const oilOrderedKg = round3(
            so.lines
                .filter((line) => line.productSku !== 'CRACKLING')
                .reduce((sum, line) => sum + Number(line.kg), 0),
        )
        const oilDeliveredKg = round3(
            so.deliveries.reduce(
                (dSum, delivery) =>
                    dSum +
                    delivery.items
                        .filter((item) => item.packageNo !== null)
                        .reduce((iSum, item) => iSum + Number(item.kg), 0),
                0,
            ),
        )
        const openOilKg = round3(Math.max(0, oilOrderedKg - oilDeliveredKg))
        const targetDeliveryDate = so.targetDeliveryDate ?? so.orderDate

        if (openOilKg > 0) {
            openSalesOrders.push({
                soNumber: so.soNumber,
                targetDeliveryDate,
                openOilKg,
            })
        }

        if (includeOptions) {
            salesOrderOptions.push({
                soNumber: so.soNumber,
                customerCode: so.customerCode,
                customerName: so.customer?.name ?? so.customerCode,
                targetDeliveryDate: targetDeliveryDate.toISOString(),
                openOilKg,
            })
        }
    }

    const openSoKg = round3(
        openSalesOrders.reduce((sum, so) => sum + so.openOilKg, 0),
    )
    const unpackagedPkgKg = round3(
        unshippedPackaging.reduce((sum, row) => sum + Number(row.netKg), 0),
    )
    const consolidationRemainingKg = round3(
        consolidations.reduce((sum, row) => sum + Number(row.remainingKg), 0),
    )
    const unconsolidatedTankKg = round3(
        unconsolidatedPutAways.reduce((sum, row) => sum + Number(row.kg), 0),
    )
    const readyOilKg = round3(
        unpackagedPkgKg + consolidationRemainingKg + unconsolidatedTankKg,
    )
    const currentRmStockKg = round3(
        receivings.reduce((sum, row) => sum + Number(row.remainingKg), 0),
    )

    const simulation = simulateBackwardMrp({
        openSalesOrders,
        readyOilKg,
        currentRmStockKg,
        targetYieldRate: resolvedYieldRate,
        batchSizeRmKg,
        leadTimeDays,
        productionLeadDays,
        rawMaterialSku,
    })

    return {
        summary: {
            openSoKg,
            readyOilKg,
            unpackagedPkgKg,
            consolidationRemainingKg,
            unconsolidatedTankKg,
            currentRmStockKg,
            targetYieldRate: resolvedYieldRate,
            targetYieldPct: Math.round(resolvedYieldRate * 10000) / 100,
            batchSizeRmKg,
            leadTimeDays,
            productionLeadDays,
            rawMaterialSku,
        },
        simulation,
        ...(includeOptions
            ? {
                  options: {
                      salesOrders: salesOrderOptions,
                      rawMaterials,
                      suppliers,
                  },
              }
            : {}),
    }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'read')

        const result = await computeLiveMrp({}, true)
        return apiOk(result)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production_plan', 'write')

        const raw = await parseOptionalJsonBody(req)
        const parsed = MrpSimulateSchema.parse(raw)

        const result = await computeLiveMrp(parsed, false)
        return apiOk(result)
    } catch (err) {
        return handleApiError(err)
    }
}
