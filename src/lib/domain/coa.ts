import type { DbTx } from '@/lib/db'
import { DomainError, round3 } from '@/lib/domain/fifo'

export interface WeightedCoaSourceInput {
    kg: number
    ffaPct: number | null
    mcPct: number | null
}

export interface WeightedCoaMetrics {
    ffaPct: number | null
    mcPct: number | null
    totalKg: number
}

export interface ResolveCoaMetricsInput {
    clLotNo?: string
    ckLotNo?: string
}

export interface ResolvedCoaMetrics {
    ffaPct: number | null
    mcPct: number | null
    moisturePct: number | null
    specCode: string
    specVersion: number
    method: 'POST_CONSOLIDATION' | 'WEIGHTED_BATCH_AVG' | 'CRACKLING'
}

interface QaInspectionRow {
    id: number
    lotNo: string
    inspectedAt: Date
    specCode: string
    specVersion: number
    ffaPct: unknown
    mcPct: unknown
    moisturePct: unknown
    retestOfId: number | null
}

/**
 * Rounds a number to 2 decimal places (`DECIMAL(5,2)` QA metric precision) and normalizes `-0` to `0`.
 */
export function round2(n: number): number {
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100
    return rounded === 0 ? 0 : rounded
}

function toNullableMetric(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
        return null
    }
    const num = Number(value)
    return Number.isFinite(num) ? num : null
}

function computeSingleWeightedMetric(
    sources: Array<{ kg: number; value: number | null }>,
): number | null {
    let weightedSum = 0
    let weightKg = 0

    for (const source of sources) {
        if (source.value === null) {
            continue
        }
        weightedSum += source.kg * source.value
        weightKg += source.kg
    }

    if (weightKg <= 0) {
        return null
    }

    return round2(weightedSum / weightKg)
}

/**
 * Computes kg-weighted average %FFA and %MC across consolidation source batches,
 * ignoring null metrics safely per metric and guarding `totalKg <= 0`.
 */
export function computeWeightedCoaMetrics(
    sources: WeightedCoaSourceInput[],
): WeightedCoaMetrics {
    if (sources.length === 0) {
        throw new DomainError(
            400,
            'INVALID_QUANTITY',
            'At least one source lot with positive kg is required to compute COA metrics',
        )
    }

    let totalKg = 0
    const normalized: Array<{
        kg: number
        ffaPct: number | null
        mcPct: number | null
    }> = []

    for (const source of sources) {
        const kg = round3(Number(source.kg))
        if (!Number.isFinite(kg) || kg < 0) {
            throw new DomainError(
                400,
                'INVALID_QUANTITY',
                'Source lot kg must be a non-negative finite number',
                { kg: source.kg },
            )
        }
        totalKg = round3(totalKg + kg)
        normalized.push({
            kg,
            ffaPct: toNullableMetric(source.ffaPct),
            mcPct: toNullableMetric(source.mcPct),
        })
    }

    if (totalKg <= 0) {
        throw new DomainError(
            400,
            'INVALID_QUANTITY',
            'Total source weight (totalKg) must be greater than 0',
            { totalKg },
        )
    }

    return {
        ffaPct: computeSingleWeightedMetric(
            normalized.map((s) => ({ kg: s.kg, value: s.ffaPct })),
        ),
        mcPct: computeSingleWeightedMetric(
            normalized.map((s) => ({ kg: s.kg, value: s.mcPct })),
        ),
        totalKg,
    }
}

/**
 * Selects the latest effective QA inspection (excluding rows superseded by a retest)
 * sorted newest-first by `(inspectedAt DESC, id DESC)`.
 */
export function pickEffectiveInspection(rows: QaInspectionRow[]): QaInspectionRow | null {
    if (rows.length === 0) {
        return null
    }

    const sorted = [...rows].sort(
        (a, b) =>
            new Date(b.inspectedAt).getTime() -
                new Date(a.inspectedAt).getTime() || b.id - a.id,
    )

    const supersededIds = new Set<number>()
    for (const row of sorted) {
        if (row.retestOfId !== null) {
            supersededIds.add(row.retestOfId)
        }
    }

    const active = sorted.filter((row) => !supersededIds.has(row.id))
    return active[0] ?? sorted[0]
}

/**
 * Resolves COA lab metrics inside a Prisma transaction:
 * - For `ckLotNo`: reads latest effective `CRACKLING` inspection.
 * - For `clLotNo`: prefers latest effective `POST_CONSOLIDATION` inspection,
 *   falling back to kg-weighted batch average across `ConsolidationSources` (`FG-<batchNo>`)
 *   and their `POST_PRODUCTION` inspections.
 */
export async function resolveCoaMetricsTx(
    tx: DbTx,
    input: ResolveCoaMetricsInput,
): Promise<ResolvedCoaMetrics> {
    const clLotNo = input.clLotNo?.trim() || undefined
    const ckLotNo = input.ckLotNo?.trim() || undefined

    if ((clLotNo && ckLotNo) || (!clLotNo && !ckLotNo)) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            'Specify exactly one of clLotNo or ckLotNo to resolve COA metrics',
            { clLotNo, ckLotNo },
        )
    }

    if (ckLotNo) {
        const inspections = (await tx.qaInspection.findMany({
            where: { lotNo: ckLotNo, stage: 'CRACKLING' },
            orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }],
        })) as QaInspectionRow[]

        const effective = pickEffectiveInspection(inspections)
        if (!effective) {
            throw new DomainError(
                404,
                'QA_INSPECTION_NOT_FOUND',
                `No CRACKLING QA inspection found for ${ckLotNo}`,
                { ckLotNo },
            )
        }

        const rawMoisture = toNullableMetric(effective.moisturePct)
        return {
            ffaPct: null,
            mcPct: null,
            moisturePct: rawMoisture !== null ? round2(rawMoisture) : null,
            specCode: effective.specCode,
            specVersion: effective.specVersion,
            method: 'CRACKLING',
        }
    }

    const postConsolidationRows = (await tx.qaInspection.findMany({
        where: { lotNo: clLotNo!, stage: 'POST_CONSOLIDATION' },
        orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }],
    })) as QaInspectionRow[]

    const effectivePostCl = pickEffectiveInspection(postConsolidationRows)
    if (effectivePostCl) {
        const ffa = toNullableMetric(effectivePostCl.ffaPct)
        const mc = toNullableMetric(effectivePostCl.mcPct)
        return {
            ffaPct: ffa !== null ? round2(ffa) : null,
            mcPct: mc !== null ? round2(mc) : null,
            moisturePct: null,
            specCode: effectivePostCl.specCode,
            specVersion: effectivePostCl.specVersion,
            method: 'POST_CONSOLIDATION',
        }
    }

    const sources = await tx.consolidationSource.findMany({
        where: { clLotNo: clLotNo! },
        select: { lotNo: true, kg: true },
        orderBy: { lotNo: 'asc' },
    })

    if (sources.length === 0) {
        throw new DomainError(
            404,
            'NOT_FOUND',
            `Consolidation lot ${clLotNo} has no source lots`,
            { clLotNo },
        )
    }

    const sourceLotNos = sources.map((s) => s.lotNo)
    const postProdRows = (await tx.qaInspection.findMany({
        where: {
            lotNo: { in: sourceLotNos },
            stage: 'POST_PRODUCTION',
        },
        orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }],
    })) as QaInspectionRow[]

    const byLot = new Map<string, QaInspectionRow[]>()
    for (const row of postProdRows) {
        const list = byLot.get(row.lotNo) ?? []
        list.push(row)
        byLot.set(row.lotNo, list)
    }

    const effectiveByLot = new Map<string, QaInspectionRow>()
    for (const [lotNo, rows] of byLot.entries()) {
        const eff = pickEffectiveInspection(rows)
        if (eff) {
            effectiveByLot.set(lotNo, eff)
        }
    }

    if (effectiveByLot.size === 0) {
        throw new DomainError(
            404,
            'QA_INSPECTION_NOT_FOUND',
            `No POST_CONSOLIDATION or source POST_PRODUCTION QA inspection found for ${clLotNo}`,
            { clLotNo, sourceLotNos },
        )
    }

    const weighted = computeWeightedCoaMetrics(
        sources.map((src) => {
            const eff = effectiveByLot.get(src.lotNo)
            return {
                kg: Number(src.kg),
                ffaPct: eff ? toNullableMetric(eff.ffaPct) : null,
                mcPct: eff ? toNullableMetric(eff.mcPct) : null,
            }
        }),
    )

    const referenceInspection = Array.from(effectiveByLot.values())[0]
    return {
        ffaPct: weighted.ffaPct,
        mcPct: weighted.mcPct,
        moisturePct: null,
        specCode: referenceInspection?.specCode ?? 'FG-OIL',
        specVersion: referenceInspection?.specVersion ?? 1,
        method: 'WEIGHTED_BATCH_AVG',
    }
}
