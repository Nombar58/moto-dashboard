import { Prisma } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from '@/lib/api/response'
import {
    assertNoDownstreamDependenciesTx,
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'

export const YIELD_MIN_NORMAL_PCT = 55
export const YIELD_MAX_NORMAL_PCT = 85

export const BATCH_INCLUDE = {
    requisition: {
        include: {
            rawMaterial: {
                select: { sku: true, name: true, category: true },
            },
            issues: {
                orderBy: [{ issuedAt: 'asc' }, { round: 'asc' }],
                select: {
                    id: true,
                    round: true,
                    issuedAt: true,
                    lotNo: true,
                    cabinetCode: true,
                    kg: true,
                },
            },
            returns: {
                orderBy: [{ at: 'asc' }, { id: 'asc' }],
                select: {
                    id: true,
                    at: true,
                    lotNo: true,
                    cabinetCode: true,
                    kg: true,
                },
            },
        },
    },
    tank: {
        select: { code: true, name: true, capacityKg: true, active: true },
    },
    finishGood: true,
    cracklingSources: {
        orderBy: { id: 'asc' },
        include: {
            cracklingLot: {
                select: {
                    ckLotNo: true,
                    collectedAt: true,
                    productSku: true,
                    remainingKg: true,
                },
            },
        },
    },
    planItems: {
        select: {
            id: true,
            planNo: true,
            soNumber: true,
            status: true,
        },
    },
} satisfies Prisma.BatchInclude

export const FINISH_GOOD_INCLUDE = {
    batch: {
        include: BATCH_INCLUDE,
    },
} satisfies Prisma.FinishGoodInclude

export const CRACKLING_LOT_INCLUDE = {
    product: {
        select: { sku: true, name: true, status: true },
    },
    sources: {
        orderBy: { id: 'asc' },
        include: {
            batch: {
                select: {
                    batchNo: true,
                    batchDate: true,
                    batchType: true,
                    startedAt: true,
                    endedAt: true,
                    isBackdated: true,
                },
            },
        },
    },
    _count: {
        select: {
            deliveryItems: true,
            coaCertificates: true,
        },
    },
} satisfies Prisma.CracklingLotInclude

export const CONSOLIDATION_INCLUDE = {
    destTank: {
        select: { code: true, name: true, capacityKg: true, active: true },
    },
    sources: {
        orderBy: { id: 'asc' },
        include: {
            tank: {
                select: { code: true, name: true },
            },
            tankPutAway: {
                select: {
                    lotNo: true,
                    at: true,
                    tankCode: true,
                    kg: true,
                },
            },
        },
    },
    packaging: {
        select: {
            packageNo: true,
            packagedAt: true,
            netKg: true,
            tareKg: true,
            containerNo: true,
            packagingTypeCode: true,
        },
    },
    _count: {
        select: {
            packaging: true,
            coaCertificates: true,
        },
    },
} satisfies Prisma.ConsolidationInclude

export function round2(n: number): number {
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100
    return rounded === 0 ? 0 : rounded
}

export interface BatchYieldMetrics {
    issuedKg: number
    returnedKg: number
    netRmKg: number
    yieldPct: number | null
    yieldWarning: boolean
}

export function computeBatchYieldMetrics(params: {
    issues: ReadonlyArray<{ kg: unknown }>
    returns: ReadonlyArray<{ kg: unknown }>
    oilKg: number | null | undefined
}): BatchYieldMetrics {
    const issuedKg = round3(
        params.issues.reduce((sum, item) => sum + Number(item.kg ?? 0), 0),
    )
    const returnedKg = round3(
        params.returns.reduce((sum, item) => sum + Number(item.kg ?? 0), 0),
    )
    const netRmKg = round3(issuedKg - returnedKg)
    const oil = params.oilKg !== null && params.oilKg !== undefined
        ? Number(params.oilKg)
        : null

    const yieldPct =
        oil !== null && Number.isFinite(oil) && netRmKg > 0
            ? round2((oil / netRmKg) * 100)
            : null
    const yieldWarning =
        yieldPct !== null &&
        (yieldPct < YIELD_MIN_NORMAL_PCT || yieldPct > YIELD_MAX_NORMAL_PCT)

    return {
        issuedKg,
        returnedKg,
        netRmKg,
        yieldPct,
        yieldWarning,
    }
}

export function getMaxIssuedAt(
    issues: ReadonlyArray<{ issuedAt: Date | string }>,
): Date | null {
    if (issues.length === 0) {
        return null
    }
    let maxTime = -Infinity
    let maxDate: Date | null = null
    for (const issue of issues) {
        const d =
            issue.issuedAt instanceof Date
                ? issue.issuedAt
                : new Date(issue.issuedAt)
        const t = d.getTime()
        if (!Number.isNaN(t) && t > maxTime) {
            maxTime = t
            maxDate = d
        }
    }
    return maxDate
}

export async function assertActiveTankTx(
    tx: DbTx,
    tankCode: string,
    actionLabel = 'receive oil',
) {
    const tank = await tx.tank.findUnique({ where: { code: tankCode } })
    if (!tank) {
        throw new NotFoundError(`Tank ${tankCode} not found`, { tankCode })
    }
    if (!tank.active) {
        throw new BadRequestError(
            `Tank ${tankCode} is inactive and cannot ${actionLabel}`,
            'TANK_INACTIVE',
            { tankCode },
        )
    }
    return tank
}

/**
 * Verifies all downstream FKs before deleting a `Batch` (`SPEC.md` §3.8 + Plan/FinishGood/QA).
 */
export async function assertBatchDeletableTx(
    tx: DbTx,
    batchNo: string,
): Promise<void> {
    await assertNoDownstreamDependenciesTx(tx, 'BATCH', batchNo)

    const fgLotNo = `FG-${batchNo}`
    const [planItemCount, finishGoodCount, qaCount] = await Promise.all([
        tx.productionPlanItem.count({ where: { linkedBatchNo: batchNo } }),
        tx.finishGood.count({ where: { batchNo } }),
        tx.qaInspection.count({
            where: { lotNo: { in: [batchNo, fgLotNo] } },
        }),
    ])

    const dependencies: Record<string, number> = {}
    if (planItemCount > 0) {
        dependencies.productionPlanItems = planItemCount
    }
    if (finishGoodCount > 0) {
        dependencies.finishGood = finishGoodCount
    }
    if (qaCount > 0) {
        dependencies.qaInspections = qaCount
    }

    if (Object.keys(dependencies).length > 0) {
        throw new DomainError(
            409,
            'DOWNSTREAM_DEPENDENCY_EXISTS',
            `Cannot delete BATCH ${batchNo} because downstream records exist`,
            { entityType: 'BATCH', id: batchNo, dependencies },
        )
    }
}

/**
 * Verifies all downstream FKs before deleting a `FinishGood`.
 */
export async function assertFinishGoodDeletableTx(
    tx: DbTx,
    batchNo: string,
): Promise<void> {
    const fgLotNo = `FG-${batchNo}`
    const [tankPutAwayCount, cracklingSourceCount, qaCount] = await Promise.all([
        tx.tankPutAway.count({ where: { lotNo: fgLotNo } }),
        tx.cracklingSource.count({ where: { batchNo } }),
        tx.qaInspection.count({ where: { lotNo: fgLotNo } }),
    ])

    const dependencies: Record<string, number> = {}
    if (tankPutAwayCount > 0) {
        dependencies.tankPutAways = tankPutAwayCount
    }
    if (cracklingSourceCount > 0) {
        dependencies.cracklingSources = cracklingSourceCount
    }
    if (qaCount > 0) {
        dependencies.qaInspections = qaCount
    }

    if (Object.keys(dependencies).length > 0) {
        throw new DomainError(
            409,
            'DOWNSTREAM_DEPENDENCY_EXISTS',
            `Cannot delete FinishGood ${fgLotNo} because downstream records exist`,
            { entityType: 'FINISH_GOOD', id: batchNo, dependencies },
        )
    }
}

/**
 * Verifies all downstream FKs before deleting a `CracklingLot` (`CK-*`).
 */
export async function assertCracklingLotDeletableTx(
    tx: DbTx,
    ckLotNo: string,
): Promise<void> {
    const [deliveryItemCount, qaCount, coaCount] = await Promise.all([
        tx.deliveryItem.count({ where: { ckLotNo } }),
        tx.qaInspection.count({ where: { lotNo: ckLotNo } }),
        tx.coaCertificate.count({ where: { ckLotNo } }),
    ])

    const dependencies: Record<string, number> = {}
    if (deliveryItemCount > 0) {
        dependencies.deliveryItems = deliveryItemCount
    }
    if (qaCount > 0) {
        dependencies.qaInspections = qaCount
    }
    if (coaCount > 0) {
        dependencies.coaCertificates = coaCount
    }

    if (Object.keys(dependencies).length > 0) {
        throw new DomainError(
            409,
            'DOWNSTREAM_DEPENDENCY_EXISTS',
            `Cannot delete CracklingLot ${ckLotNo} because downstream records exist`,
            { entityType: 'CRACKLING_LOT', id: ckLotNo, dependencies },
        )
    }
}

/**
 * Verifies all downstream FKs before deleting a `Consolidation` (`CL-*`).
 */
export async function assertConsolidationDeletableTx(
    tx: DbTx,
    clLotNo: string,
): Promise<void> {
    await assertNoDownstreamDependenciesTx(tx, 'CONSOLIDATION', clLotNo)

    const [qaCount, coaCount] = await Promise.all([
        tx.qaInspection.count({ where: { lotNo: clLotNo } }),
        tx.coaCertificate.count({ where: { clLotNo } }),
    ])

    const dependencies: Record<string, number> = {}
    if (qaCount > 0) {
        dependencies.qaInspections = qaCount
    }
    if (coaCount > 0) {
        dependencies.coaCertificates = coaCount
    }

    if (Object.keys(dependencies).length > 0) {
        throw new DomainError(
            409,
            'DOWNSTREAM_DEPENDENCY_EXISTS',
            `Cannot delete Consolidation ${clLotNo} because downstream records exist`,
            { entityType: 'CONSOLIDATION', id: clLotNo, dependencies },
        )
    }
}

/**
 * Verifies a `FinishGood` update (or backdated re-submission / batch timestamp update)
 * against downstream `TankPutAway`, `CracklingSource`/`CracklingLot`, and `QaInspection` records.
 */
export async function assertFinishGoodDownstreamConsistencyTx(
    tx: DbTx,
    params: {
        batchNo: string
        startedAt: Date
        endedAt: Date
        oilKg: number
        cracklingKg: number
    },
): Promise<void> {
    const fgLotNo = `FG-${params.batchNo}`
    const [tpa, ckSources, qaList] = await Promise.all([
        tx.tankPutAway.findUnique({ where: { lotNo: fgLotNo } }),
        tx.cracklingSource.findMany({
            where: { batchNo: params.batchNo },
            include: { cracklingLot: true },
        }),
        tx.qaInspection.findMany({
            where: { lotNo: fgLotNo },
            select: { inspectedAt: true },
        }),
    ])

    const checks = [
        {
            label: 'endedAt >= startedAt',
            before: params.startedAt,
            after: params.endedAt,
        },
    ]

    if (tpa) {
        checks.push({
            label: `tankPutAway.at >= endedAt (${fgLotNo})`,
            before: params.endedAt,
            after: tpa.at,
        })
        if (round3(params.oilKg) < round3(Number(tpa.kg)) - 0.001) {
            throw new BadRequestError(
                `Cannot reduce oilKg (${round3(params.oilKg)} kg) below TankPutAway weight (${tpa.kg} kg)`,
                'INVALID_QUANTITY',
                { oilKg: round3(params.oilKg), tankPutAwayKg: Number(tpa.kg) },
            )
        }
    }

    let totalAllocatedCk = 0
    for (const src of ckSources) {
        totalAllocatedCk = round3(totalAllocatedCk + Number(src.kg))
        if (src.cracklingLot) {
            checks.push({
                label: `cracklingLot.collectedAt >= endedAt (${src.ckLotNo})`,
                before: params.endedAt,
                after: src.cracklingLot.collectedAt,
            })
        }
    }
    if (round3(params.cracklingKg) < totalAllocatedCk - 0.001) {
        throw new BadRequestError(
            `Cannot reduce cracklingKg (${round3(params.cracklingKg)} kg) below allocated crackling sources (${totalAllocatedCk} kg)`,
            'INVALID_QUANTITY',
            {
                cracklingKg: round3(params.cracklingKg),
                allocatedCracklingKg: totalAllocatedCk,
            },
        )
    }

    for (const qa of qaList) {
        checks.push({
            label: `qaInspection.inspectedAt >= endedAt (${fgLotNo})`,
            before: params.endedAt,
            after: qa.inspectedAt,
        })
    }

    assertTimestampChain(checks)
}

/**
 * Validates `CracklingLot` source batches:
 * - No duplicate `batchNo` within the same payload
 * - Each `batchNo` exists and has an `endedAt` timestamp (preferring `FinishGood.endedAt`)
 * - `collectedAt >= max(sourceBatches.endedAt)`
 * - When `FinishGood` exists, total crackling allocated across all lots does not exceed `finishGood.cracklingKg`
 */
export async function validateCracklingSourcesTx(
    tx: DbTx,
    params: {
        collectedAt: Date
        sources: ReadonlyArray<{ batchNo: string; kg: number }>
        excludeCkLotNo?: string
    },
): Promise<number> {
    const seen = new Set<string>()
    for (const src of params.sources) {
        if (seen.has(src.batchNo)) {
            throw new BadRequestError(
                `Duplicate source batch ${src.batchNo} in crackling lot`,
                'DUPLICATE_SOURCE',
                { batchNo: src.batchNo },
            )
        }
        seen.add(src.batchNo)
    }

    const timestampChecks = []
    let totalKg = 0

    for (const src of params.sources) {
        const batch = await tx.batch.findUnique({
            where: { batchNo: src.batchNo },
            include: { finishGood: true },
        })
        if (!batch) {
            throw new NotFoundError(`Source batch ${src.batchNo} not found`, {
                batchNo: src.batchNo,
            })
        }

        const effectiveEndedAt = batch.finishGood?.endedAt ?? batch.endedAt
        if (!effectiveEndedAt) {
            throw new BadRequestError(
                `Source batch ${src.batchNo} has no endedAt timestamp yet`,
                'BATCH_NOT_FINISHED',
                { batchNo: src.batchNo },
            )
        }

        timestampChecks.push({
            label: `collectedAt >= sourceBatch.endedAt (${src.batchNo})`,
            before: effectiveEndedAt,
            after: params.collectedAt,
        })

        const srcKg = round3(src.kg)
        if (batch.finishGood) {
            const existingSources = await tx.cracklingSource.findMany({
                where: { batchNo: src.batchNo },
            })
            const usedElsewhere = round3(
                existingSources
                    .filter((row) => row.ckLotNo !== params.excludeCkLotNo)
                    .reduce((sum, row) => sum + Number(row.kg), 0),
            )
            const availableCracklingKg = round3(
                Number(batch.finishGood.cracklingKg) - usedElsewhere,
            )
            if (srcKg > availableCracklingKg + 0.001) {
                throw new DomainError(
                    409,
                    'INSUFFICIENT_STOCK',
                    `Crackling allocation (${srcKg} kg) exceeds available crackling (${Math.max(0, availableCracklingKg)} kg) for batch ${src.batchNo}`,
                    {
                        batchNo: src.batchNo,
                        requestedKg: srcKg,
                        availableKg: Math.max(0, availableCracklingKg),
                    },
                )
            }
        }

        totalKg = round3(totalKg + srcKg)
    }

    assertTimestampChain(timestampChecks)
    return totalKg
}

export interface ResolvedConsolidationSource {
    lotNo: string
    tankCode: string
    kg: number
}

/**
 * Validates consolidation sources against `TankPutAway` records:
 * - No duplicate `lotNo`
 * - Each `TankPutAway` exists and is not already claimed by another `ConsolidationSource`
 * - `consolidatedAt >= max(TankPutAway.at)`
 * - `Math.abs(round3(sum(sources.kg)) - outputKg) <= 0.001`
 */
export async function validateConsolidationSourcesTx(
    tx: DbTx,
    params: {
        consolidatedAt: Date
        outputKg: number
        sources: ReadonlyArray<{ lotNo: string; kg?: number }>
        excludeClLotNo?: string
    },
): Promise<{
    resolvedSources: ResolvedConsolidationSource[]
    affectedTankCodes: string[]
}> {
    const seen = new Set<string>()
    for (const src of params.sources) {
        if (seen.has(src.lotNo)) {
            throw new BadRequestError(
                `Duplicate source lot ${src.lotNo} in consolidation`,
                'DUPLICATE_SOURCE',
                { lotNo: src.lotNo },
            )
        }
        seen.add(src.lotNo)
    }

    const timestampChecks = []
    const resolvedSources: ResolvedConsolidationSource[] = []
    const tankCodeSet = new Set<string>()
    let sumKg = 0

    for (const src of params.sources) {
        const tpa = await tx.tankPutAway.findUnique({
            where: { lotNo: src.lotNo },
            include: { consolidationSource: true },
        })
        if (!tpa) {
            throw new NotFoundError(
                `Tank put-away ${src.lotNo} not found`,
                { lotNo: src.lotNo },
            )
        }

        if (
            tpa.consolidationSource &&
            tpa.consolidationSource.clLotNo !== params.excludeClLotNo
        ) {
            throw new ConflictError(
                `Lot ${src.lotNo} is already consolidated into ${tpa.consolidationSource.clLotNo}`,
                'SOURCE_ALREADY_CONSOLIDATED',
                {
                    lotNo: src.lotNo,
                    clLotNo: tpa.consolidationSource.clLotNo,
                },
            )
        }

        const tpaKg = round3(Number(tpa.kg))
        const srcKg = src.kg !== undefined ? round3(src.kg) : tpaKg
        if (!Number.isFinite(srcKg) || srcKg <= 0) {
            throw new BadRequestError(
                `Source weight for ${src.lotNo} must be greater than 0`,
                'INVALID_QUANTITY',
                { lotNo: src.lotNo, kg: src.kg },
            )
        }
        if (srcKg > tpaKg + 0.001) {
            throw new DomainError(
                409,
                'INSUFFICIENT_STOCK',
                `Source weight (${srcKg} kg) exceeds TankPutAway weight (${tpaKg} kg) for ${src.lotNo}`,
                { lotNo: src.lotNo, requestedKg: srcKg, availableKg: tpaKg },
            )
        }

        timestampChecks.push({
            label: `consolidatedAt >= tankPutAway.at (${src.lotNo})`,
            before: tpa.at,
            after: params.consolidatedAt,
        })

        resolvedSources.push({
            lotNo: tpa.lotNo,
            tankCode: tpa.tankCode,
            kg: srcKg,
        })
        tankCodeSet.add(tpa.tankCode)
        sumKg = round3(sumKg + srcKg)
    }

    assertTimestampChain(timestampChecks)

    const targetOutputKg = round3(params.outputKg)
    if (Math.abs(sumKg - targetOutputKg) > 0.001) {
        throw new BadRequestError(
            `Sum of source weights (${sumKg} kg) must equal outputKg (${targetOutputKg} kg)`,
            'CONSOLIDATION_WEIGHT_MISMATCH',
            { sumSourcesKg: sumKg, outputKg: targetOutputKg },
        )
    }

    return {
        resolvedSources,
        affectedTankCodes: Array.from(tankCodeSet),
    }
}
