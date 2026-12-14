import { DomainError, round3 } from '@/lib/domain/fifo'

export const DEFAULT_TARGET_YIELD_RATE = 0.698
export const DEFAULT_BATCH_SIZE_RM_KG = 2500
export const DEFAULT_LEAD_TIME_DAYS = 2
export const DEFAULT_PRODUCTION_LEAD_DAYS = 1
export const DEFAULT_RAW_MATERIAL_SKU = 'RM-BEEF-FAT'

const MS_PER_DAY = 86_400_000

export interface OpenSalesOrderInput {
    soNumber: string
    targetDeliveryDate: Date
    openOilKg: number
}

export interface SimulateBackwardMrpInput {
    openSalesOrders: OpenSalesOrderInput[]
    readyOilKg: number
    currentRmStockKg: number
    targetYieldRate?: number
    batchSizeRmKg?: number
    leadTimeDays?: number
    productionLeadDays?: number
    rawMaterialSku?: string
}

export interface MrpPlanSuggestion {
    soNumber: string
    targetDeliveryDate: Date
    plannedBatchDate: Date
    neededOilKg: number
    plannedRmKg: number
}

export interface RmProcurementSuggestion {
    rawMaterialSku: string
    expectedArrivalDate: Date
    plannedKg: number
}

export interface SimulateBackwardMrpResult {
    netOilToProduceKg: number
    estimatedBatches: number
    requiredRmKg: number
    rmNetShortageKg: number
    planItems: MrpPlanSuggestion[]
    procurementSuggestions: RmProcurementSuggestion[]
}

function compareStrings(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
}

function toValidDate(value: Date | string, label: string): Date {
    const date =
        value instanceof Date ? new Date(value.getTime()) : new Date(value)
    if (Number.isNaN(date.getTime())) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            `Invalid date for ${label}`,
            { label, value },
        )
    }
    return date
}

function assertNonNegativeKg(value: number, field: string): number {
    if (!Number.isFinite(value) || value < 0) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            `${field} must be a non-negative finite number`,
            { field, value },
        )
    }
    return round3(value)
}

function subtractDays(date: Date, days: number): Date {
    return new Date(date.getTime() - days * MS_PER_DAY)
}

/**
 * Pure Backward MRP calculator aligned with SPEC §3.3.
 * Allocates `readyOilKg` against open sales orders in chronological order
 * (`targetDeliveryDate ASC, soNumber ASC`), converts net oil to raw material
 * via `targetYieldRate`, computes batch counts against `batchSizeRmKg`, and
 * generates RM procurement suggestions for any net shortage against
 * `currentRmStockKg` scheduled `leadTimeDays` before `plannedBatchDate`.
 */
export function simulateBackwardMrp(
    input: SimulateBackwardMrpInput,
): SimulateBackwardMrpResult {
    const targetYieldRate = input.targetYieldRate ?? DEFAULT_TARGET_YIELD_RATE
    if (
        !Number.isFinite(targetYieldRate) ||
        targetYieldRate <= 0 ||
        targetYieldRate > 1
    ) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            'targetYieldRate must be greater than 0 and less than or equal to 1',
            { targetYieldRate },
        )
    }

    const batchSizeRmKg = input.batchSizeRmKg ?? DEFAULT_BATCH_SIZE_RM_KG
    if (!Number.isFinite(batchSizeRmKg) || batchSizeRmKg <= 0) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            'batchSizeRmKg must be greater than 0',
            { batchSizeRmKg },
        )
    }

    const leadTimeDays = input.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS
    if (!Number.isFinite(leadTimeDays) || leadTimeDays < 0) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            'leadTimeDays must be a non-negative finite number',
            { leadTimeDays },
        )
    }

    const productionLeadDays =
        input.productionLeadDays ?? DEFAULT_PRODUCTION_LEAD_DAYS
    if (!Number.isFinite(productionLeadDays) || productionLeadDays < 0) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            'productionLeadDays must be a non-negative finite number',
            { productionLeadDays },
        )
    }

    const rawMaterialSku = (
        input.rawMaterialSku ?? DEFAULT_RAW_MATERIAL_SKU
    ).trim()
    if (!rawMaterialSku) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            'rawMaterialSku must not be empty',
            { rawMaterialSku: input.rawMaterialSku },
        )
    }

    let remainingReadyOilKg = assertNonNegativeKg(
        input.readyOilKg,
        'readyOilKg',
    )
    let remainingRmStockKg = assertNonNegativeKg(
        input.currentRmStockKg,
        'currentRmStockKg',
    )

    const normalizedOrders = input.openSalesOrders
        .map((order, index) => ({
            soNumber: order.soNumber,
            targetDeliveryDate: toValidDate(
                order.targetDeliveryDate,
                `openSalesOrders[${index}].targetDeliveryDate`,
            ),
            openOilKg: assertNonNegativeKg(
                order.openOilKg,
                `openSalesOrders[${index}].openOilKg`,
            ),
        }))
        .filter((order) => order.openOilKg > 0)
        .sort(
            (a, b) =>
                a.targetDeliveryDate.getTime() -
                    b.targetDeliveryDate.getTime() ||
                compareStrings(a.soNumber, b.soNumber),
        )

    const planItems: MrpPlanSuggestion[] = []
    let cumulativeNetOilKg = 0
    let cumulativeRmKg = 0

    for (const order of normalizedOrders) {
        const coveredOilKg = round3(
            Math.min(remainingReadyOilKg, order.openOilKg),
        )
        const neededOilKg = round3(order.openOilKg - coveredOilKg)
        remainingReadyOilKg = round3(remainingReadyOilKg - coveredOilKg)

        if (neededOilKg <= 0) {
            continue
        }

        cumulativeNetOilKg = round3(cumulativeNetOilKg + neededOilKg)
        const nextCumulativeRmKg = round3(cumulativeNetOilKg / targetYieldRate)
        const plannedRmKg = round3(nextCumulativeRmKg - cumulativeRmKg)
        cumulativeRmKg = nextCumulativeRmKg

        const plannedBatchDate = subtractDays(
            order.targetDeliveryDate,
            productionLeadDays,
        )

        planItems.push({
            soNumber: order.soNumber,
            targetDeliveryDate: order.targetDeliveryDate,
            plannedBatchDate,
            neededOilKg,
            plannedRmKg,
        })
    }

    const netOilToProduceKg = cumulativeNetOilKg
    const requiredRmKg = cumulativeRmKg
    const estimatedBatches =
        requiredRmKg > 0 ? Math.ceil(requiredRmKg / batchSizeRmKg) : 0
    const rmNetShortageKg = round3(
        Math.max(0, requiredRmKg - remainingRmStockKg),
    )

    const procurementByArrivalMs = new Map<number, number>()
    for (const item of planItems) {
        if (item.plannedRmKg <= remainingRmStockKg) {
            remainingRmStockKg = round3(remainingRmStockKg - item.plannedRmKg)
            continue
        }

        const shortageKg = round3(item.plannedRmKg - remainingRmStockKg)
        remainingRmStockKg = 0

        if (shortageKg > 0) {
            const arrivalMs = subtractDays(
                item.plannedBatchDate,
                leadTimeDays,
            ).getTime()
            procurementByArrivalMs.set(
                arrivalMs,
                round3(
                    (procurementByArrivalMs.get(arrivalMs) ?? 0) + shortageKg,
                ),
            )
        }
    }

    const procurementSuggestions: RmProcurementSuggestion[] = Array.from(
        procurementByArrivalMs.entries(),
    )
        .sort(([a], [b]) => a - b)
        .map(([arrivalMs, plannedKg]) => ({
            rawMaterialSku,
            expectedArrivalDate: new Date(arrivalMs),
            plannedKg,
        }))

    return {
        netOilToProduceKg,
        estimatedBatches,
        requiredRmKg,
        rmNetShortageKg,
        planItems,
        procurementSuggestions,
    }
}
