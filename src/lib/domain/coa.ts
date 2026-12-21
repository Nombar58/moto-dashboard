import { AuditAction } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import { writeAuditLog } from '@/lib/domain/audit'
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

export interface CoaCertificateForSync {
    coaNo: string
    status?: string
    clLotNo: string | null
    ckLotNo: string | null
    ffaPct?: unknown
    mcPct?: unknown
    moisturePct?: unknown
    delivery?: {
        items?: Array<{
            kg: unknown
            ckLotNo: string | null
            packaging?: { clLotNo: string } | null
        }>
    } | null
}

export interface SyncedCoaMetrics {
    coaNo: string
    ffaPct: number | null
    mcPct: number | null
    moisturePct: number | null
}

const COA_SYNC_INCLUDE = {
    delivery: {
        include: {
            items: {
                orderBy: { id: 'asc' as const },
                include: {
                    packaging: {
                        select: { clLotNo: true },
                    },
                },
            },
        },
    },
}

function normalizeRoundedMetric(value: unknown): number | null {
    const raw = toNullableMetric(value)
    return raw !== null ? round2(raw) : null
}

function extractCoaRefLots(coa: CoaCertificateForSync): {
    clLotNos: string[]
    ckLotNos: string[]
} {
    const items = coa.delivery?.items ?? []
    const clSet = new Set<string>()
    const ckSet = new Set<string>()

    if (coa.clLotNo) clSet.add(coa.clLotNo)
    if (coa.ckLotNo) ckSet.add(coa.ckLotNo)

    for (const item of items) {
        if (item.packaging?.clLotNo) {
            clSet.add(item.packaging.clLotNo)
        }
        if (item.ckLotNo) {
            ckSet.add(item.ckLotNo)
        }
    }

    return {
        clLotNos: Array.from(clSet),
        ckLotNos: Array.from(ckSet),
    }
}

function isSkippableQaResolutionError(err: unknown): boolean {
    return (
        err instanceof DomainError &&
        (err.code === 'QA_INSPECTION_NOT_FOUND' || err.code === 'NOT_FOUND')
    )
}

/**
 * Computes the latest effective COA metrics for an issued certificate,
 * taking into account QA retests and kg-weighted multi-CL / multi-CK deliveries.
 */
export async function resolveCoaMetricsForCertificateTx(
    tx: DbTx,
    coa: CoaCertificateForSync,
): Promise<{
    ffaPct: number | null
    mcPct: number | null
    moisturePct: number | null
} | null> {
    const items = coa.delivery?.items ?? []
    const clWeights = new Map<string, number>()
    const ckWeights = new Map<string, number>()

    for (const item of items) {
        const kg = round3(Number(item.kg ?? 0))
        if (kg <= 0) continue
        if (item.packaging?.clLotNo) {
            clWeights.set(
                item.packaging.clLotNo,
                round3((clWeights.get(item.packaging.clLotNo) ?? 0) + kg),
            )
        } else if (item.ckLotNo) {
            ckWeights.set(
                item.ckLotNo,
                round3((ckWeights.get(item.ckLotNo) ?? 0) + kg),
            )
        }
    }

    const isCrackling = Boolean(coa.ckLotNo) || (clWeights.size === 0 && ckWeights.size > 0)

    if (isCrackling) {
        if (ckWeights.size === 0 && coa.ckLotNo) {
            ckWeights.set(coa.ckLotNo, 1)
        }
        let weightedSum = 0
        let weightKg = 0
        for (const [ckLotNo, kg] of ckWeights.entries()) {
            try {
                const resolved = await resolveCoaMetricsTx(tx, { ckLotNo })
                if (resolved.moisturePct !== null) {
                    weightedSum += kg * resolved.moisturePct
                    weightKg += kg
                }
            } catch (err) {
                if (isSkippableQaResolutionError(err)) continue
                throw err
            }
        }
        if (weightKg <= 0) {
            return null
        }
        return {
            ffaPct: null,
            mcPct: null,
            moisturePct: round2(weightedSum / weightKg),
        }
    }

    if (clWeights.size === 0 && coa.clLotNo) {
        clWeights.set(coa.clLotNo, 1)
    }
    if (clWeights.size === 0) {
        return null
    }

    const resolvedLots: Array<{
        kg: number
        ffaPct: number | null
        mcPct: number | null
    }> = []

    for (const [clLotNo, kg] of clWeights.entries()) {
        try {
            const resolved = await resolveCoaMetricsTx(tx, { clLotNo })
            resolvedLots.push({
                kg,
                ffaPct: resolved.ffaPct,
                mcPct: resolved.mcPct,
            })
        } catch (err) {
            if (isSkippableQaResolutionError(err)) continue
            throw err
        }
    }

    if (resolvedLots.length === 0) {
        return null
    }

    if (resolvedLots.length === 1) {
        return {
            ffaPct: resolvedLots[0].ffaPct,
            mcPct: resolvedLots[0].mcPct,
            moisturePct: null,
        }
    }

    const weighted = computeWeightedCoaMetrics(resolvedLots)
    return {
        ffaPct: weighted.ffaPct,
        mcPct: weighted.mcPct,
        moisturePct: null,
    }
}

async function applyCoaMetricSyncTx(
    tx: DbTx,
    coa: CoaCertificateForSync,
    params: {
        userId: number | null
        ipAddress?: string
        reason: string
    },
): Promise<SyncedCoaMetrics | null> {
    const next = await resolveCoaMetricsForCertificateTx(tx, coa)
    if (!next) {
        return null
    }

    const curFfa = normalizeRoundedMetric(coa.ffaPct)
    const curMc = normalizeRoundedMetric(coa.mcPct)
    const curMoisture = normalizeRoundedMetric(coa.moisturePct)

    if (
        curFfa === next.ffaPct &&
        curMc === next.mcPct &&
        curMoisture === next.moisturePct
    ) {
        return null
    }

    await tx.coaCertificate.update({
        where: { coaNo: coa.coaNo },
        data: {
            ffaPct: next.ffaPct,
            mcPct: next.mcPct,
            moisturePct: next.moisturePct,
        },
    })

    await writeAuditLog(tx, {
        userId: params.userId,
        action: AuditAction.UPDATE,
        entityType: 'CoaCertificate',
        entityId: coa.coaNo,
        before: {
            ffaPct: curFfa,
            mcPct: curMc,
            moisturePct: curMoisture,
        },
        after: next,
        reason: params.reason,
        ipAddress: params.ipAddress,
    })

    return {
        coaNo: coa.coaNo,
        ...next,
    }
}

/**
 * Automatically recalculates and updates any non-VOID COA certificates affected
 * by a QA inspection create/retest, update, or delete on `lotNo`.
 */
export async function syncAffectedCoasForLotTx(
    tx: DbTx,
    params: {
        lotNo: string
        stage: 'POST_PRODUCTION' | 'POST_CONSOLIDATION' | 'CRACKLING'
        userId: number | null
        ipAddress?: string
        reason: string
    },
): Promise<SyncedCoaMetrics[]> {
    let affectedClLots: string[] = []
    let affectedCkLots: string[] = []

    if (params.stage === 'POST_PRODUCTION') {
        const sources = await tx.consolidationSource.findMany({
            where: { lotNo: params.lotNo },
            select: { clLotNo: true, lotNo: true },
        })
        affectedClLots = Array.from(
            new Set(
                sources
                    .filter((s) => s.lotNo === params.lotNo)
                    .map((s) => s.clLotNo),
            ),
        )
        if (affectedClLots.length === 0) {
            return []
        }
    } else if (params.stage === 'POST_CONSOLIDATION') {
        affectedClLots = [params.lotNo]
    } else {
        affectedCkLots = [params.lotNo]
    }

    const orClauses: Array<Record<string, unknown>> = []
    if (affectedClLots.length > 0) {
        orClauses.push(
            { clLotNo: { in: affectedClLots } },
            {
                delivery: {
                    items: {
                        some: {
                            packaging: {
                                clLotNo: { in: affectedClLots },
                            },
                        },
                    },
                },
            },
        )
    }
    if (affectedCkLots.length > 0) {
        orClauses.push(
            { ckLotNo: { in: affectedCkLots } },
            {
                delivery: {
                    items: {
                        some: {
                            ckLotNo: { in: affectedCkLots },
                        },
                    },
                },
            },
        )
    }

    const candidates = (await tx.coaCertificate.findMany({
        where: {
            status: { not: 'VOID' },
            OR: orClauses,
        } as never,
        include: COA_SYNC_INCLUDE,
    })) as CoaCertificateForSync[]

    const clSet = new Set(affectedClLots)
    const ckSet = new Set(affectedCkLots)
    const synced: SyncedCoaMetrics[] = []

    for (const coa of candidates) {
        if (coa.status === 'VOID') continue
        const refs = extractCoaRefLots(coa)
        const matches =
            refs.clLotNos.some((cl) => clSet.has(cl)) ||
            refs.ckLotNos.some((ck) => ckSet.has(ck))
        if (!matches) continue

        const updated = await applyCoaMetricSyncTx(tx, coa, {
            userId: params.userId,
            ipAddress: params.ipAddress,
            reason: params.reason,
        })
        if (updated) {
            synced.push(updated)
        }
    }

    return synced
}

/**
 * Re-syncs all non-VOID COA certificates against the latest effective QA results.
 */
export async function syncAllCoasFromQaTx(
    tx: DbTx,
    params: {
        userId: number | null
        ipAddress?: string
        reason?: string
    },
): Promise<{
    totalChecked: number
    updatedCount: number
    updated: SyncedCoaMetrics[]
}> {
    const candidates = (await tx.coaCertificate.findMany({
        where: { status: { not: 'VOID' } },
        include: COA_SYNC_INCLUDE,
    })) as CoaCertificateForSync[]

    const updated: SyncedCoaMetrics[] = []
    let totalChecked = 0
    for (const coa of candidates) {
        if (coa.status === 'VOID') continue
        totalChecked++
        const result = await applyCoaMetricSyncTx(tx, coa, {
            userId: params.userId,
            ipAddress: params.ipAddress,
            reason:
                params.reason ?? 'Manual sync all COAs from latest QA results',
        })
        if (result) {
            updated.push(result)
        }
    }

    return {
        totalChecked,
        updatedCount: updated.length,
        updated,
    }
}
