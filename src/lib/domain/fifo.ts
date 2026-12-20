import type { DbTx } from '@/lib/db'
import { ApiError } from '@/lib/api/response'

/**
 * Domain-layer error that extends `ApiError` so `handleApiError()` maps
 * business-rule violations directly to SPEC §5 JSON responses.
 */
export class DomainError extends ApiError {
    constructor(
        statusCode: number,
        code: string,
        message: string,
        details?: unknown,
    ) {
        super(statusCode, code, message, details)
    }
}

/**
 * Rounds a number to 3 decimal places (kilogram precision) and normalizes `-0` to `0`
 * to prevent IEEE-754 floating-point drift across sequential subtractions.
 */
export function round3(n: number): number {
    const rounded = Math.round(n * 1000) / 1000
    return rounded === 0 ? 0 : rounded
}

function compareStrings(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
}

function toValidDate(value: Date | string, label: string): Date {
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) {
        throw new DomainError(
            400,
            'INVALID_TIMESTAMP_ORDER',
            `Invalid timestamp for ${label}`,
            { label, value },
        )
    }
    return date
}

export interface RmFifoLotInput {
    lotNo: string
    receivedAt: Date
    remainingKg: number
    cabinetCode: string
}

export interface RmFifoAllocation {
    lotNo: string
    cabinetCode: string
    takeKg: number
}

/**
 * Pure strict-FIFO allocator for raw material lots.
 * Skips depleted lots (`remainingKg <= 0`), sorts oldest-first by `(receivedAt ASC, lotNo ASC)`,
 * and splits across multiple lots when a single lot cannot satisfy `requestedKg`.
 */
export function allocateRmFifo(
    lots: RmFifoLotInput[],
    requestedKg: number,
): RmFifoAllocation[] {
    const targetKg = round3(requestedKg)
    if (!Number.isFinite(requestedKg) || targetKg <= 0) {
        throw new DomainError(
            400,
            'INVALID_QUANTITY',
            'requestedKg must be greater than 0',
            { requestedKg },
        )
    }

    const eligible = lots
        .map((lot) => ({
            ...lot,
            receivedAt: toValidDate(lot.receivedAt, `receivedAt (${lot.lotNo})`),
            remainingKg: round3(lot.remainingKg),
        }))
        .filter((lot) => lot.remainingKg > 0)
        .sort(
            (a, b) =>
                a.receivedAt.getTime() - b.receivedAt.getTime() ||
                compareStrings(a.lotNo, b.lotNo),
        )

    const availableKg = round3(
        eligible.reduce((sum, lot) => sum + lot.remainingKg, 0),
    )

    if (availableKg < targetKg) {
        throw new DomainError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient raw material stock: requested ${targetKg} kg, available ${availableKg} kg`,
            {
                requestedKg: targetKg,
                availableKg,
                shortageKg: round3(targetKg - availableKg),
            },
        )
    }

    let remainingNeeded = targetKg
    const allocations: RmFifoAllocation[] = []

    for (const lot of eligible) {
        if (remainingNeeded <= 0) {
            break
        }
        const takeKg = round3(Math.min(remainingNeeded, lot.remainingKg))
        if (takeKg <= 0) {
            continue
        }
        allocations.push({
            lotNo: lot.lotNo,
            cabinetCode: lot.cabinetCode,
            takeKg,
        })
        remainingNeeded = round3(remainingNeeded - takeKg)
    }

    return allocations
}

export interface IssueRmStrictFifoInput {
    requisitionNo: string
    round: number
    issuedAt: Date
    rawMaterialSku: string
    requestedKg: number
    selectedLotNo?: string
}

export interface IssuedAllocation {
    lotNo: string
    cabinetCode: string
    zoneCode?: string | null
    takeKg: number
    round: number
    remainingAfterKg: number
    issueId?: number
}

interface LockedReceivingRow {
    lot_no: string
    received_at: Date | string
    remaining_kg: number | string | { toString(): string }
}

/**
 * Atomically issues raw material inside a Prisma transaction under strict FIFO.
 * Locks eligible `receivings` rows (`FOR UPDATE`), enforces `selectedLotNo` against
 * the oldest non-empty lot, verifies `issuedAt >= coldPutAway.at`, decrements
 * `remaining_kg`, and creates `RequisitionIssue` rows (`round`, `round + 1`, ...).
 */
export async function issueRmStrictFifoTx(
    tx: DbTx,
    input: IssueRmStrictFifoInput,
): Promise<IssuedAllocation[]> {
    if (!Number.isInteger(input.round) || input.round < 1) {
        throw new DomainError(
            400,
            'INVALID_INPUT',
            'round must be a positive integer',
            { round: input.round },
        )
    }

    const issuedAt = toValidDate(input.issuedAt, 'issuedAt')
    const targetKg = round3(input.requestedKg)
    if (!Number.isFinite(input.requestedKg) || targetKg <= 0) {
        throw new DomainError(
            400,
            'INVALID_QUANTITY',
            'requestedKg must be greater than 0',
            { requestedKg: input.requestedKg },
        )
    }

    const lockedRows = await tx.$queryRaw<LockedReceivingRow[]>`
        SELECT lot_no, received_at, remaining_kg
        FROM receivings
        WHERE raw_material_sku = ${input.rawMaterialSku}
          AND remaining_kg > 0
        ORDER BY received_at ASC, lot_no ASC
        FOR UPDATE
    `

    const eligibleLots = lockedRows
        .map((row) => ({
            lotNo: row.lot_no,
            receivedAt: toValidDate(row.received_at, `receivedAt (${row.lot_no})`),
            remainingKg: round3(Number(row.remaining_kg)),
        }))
        .filter((lot) => lot.remainingKg > 0)
        .sort(
            (a, b) =>
                a.receivedAt.getTime() - b.receivedAt.getTime() ||
                compareStrings(a.lotNo, b.lotNo),
        )

    if (eligibleLots.length === 0) {
        throw new DomainError(
            409,
            'INSUFFICIENT_STOCK',
            `No remaining stock for raw material ${input.rawMaterialSku}`,
            { rawMaterialSku: input.rawMaterialSku, requestedKg: targetKg, availableKg: 0 },
        )
    }

    const oldestLot = eligibleLots[0]
    if (
        input.selectedLotNo !== undefined &&
        input.selectedLotNo !== oldestLot.lotNo
    ) {
        throw new DomainError(
            409,
            'FIFO_VIOLATION',
            `FIFO violation: cannot select lot ${input.selectedLotNo} while older lot ${oldestLot.lotNo} still has ${oldestLot.remainingKg} kg remaining`,
            {
                selectedLotNo: input.selectedLotNo,
                expectedLotNo: oldestLot.lotNo,
                oldestRemainingKg: oldestLot.remainingKg,
            },
        )
    }

    const putAways = await tx.coldPutAway.findMany({
        where: { lotNo: { in: eligibleLots.map((lot) => lot.lotNo) } },
        orderBy: [{ at: 'asc' }, { id: 'asc' }],
    })

    const putAwayByLot = new Map<
        string,
        {
            cabinetCode: string
            zoneCode: string | null
            latestAt: Date
            slots: Array<{
                cabinetCode: string
                zoneCode: string | null
                putAwayKg: number
            }>
        }
    >()
    for (const pa of putAways) {
        const paAt = toValidDate(pa.at, `coldPutAway.at (${pa.lotNo})`)
        const paZone =
            'zoneCode' in pa && typeof pa.zoneCode === 'string' && pa.zoneCode.trim()
                ? pa.zoneCode.trim()
                : null
        const paKg =
            'kg' in pa && pa.kg !== undefined && pa.kg !== null
                ? round3(Number(pa.kg))
                : 0
        const existing = putAwayByLot.get(pa.lotNo)
        if (!existing) {
            putAwayByLot.set(pa.lotNo, {
                cabinetCode: pa.cabinetCode,
                zoneCode: paZone,
                latestAt: paAt,
                slots: [
                    {
                        cabinetCode: pa.cabinetCode,
                        zoneCode: paZone,
                        putAwayKg: paKg,
                    },
                ],
            })
        } else {
            if (paAt.getTime() > existing.latestAt.getTime()) {
                existing.latestAt = paAt
            }
            const slotMatch = existing.slots.find(
                (s) => s.cabinetCode === pa.cabinetCode && s.zoneCode === paZone,
            )
            if (slotMatch) {
                slotMatch.putAwayKg = round3(slotMatch.putAwayKg + paKg)
            } else {
                existing.slots.push({
                    cabinetCode: pa.cabinetCode,
                    zoneCode: paZone,
                    putAwayKg: paKg,
                })
            }
        }
    }

    const fifoAllocations = allocateRmFifo(
        eligibleLots.map((lot) => ({
            lotNo: lot.lotNo,
            receivedAt: lot.receivedAt,
            remainingKg: lot.remainingKg,
            cabinetCode: putAwayByLot.get(lot.lotNo)?.cabinetCode ?? '',
        })),
        targetKg,
    )

    const lotRemainingMap = new Map(
        eligibleLots.map((lot) => [lot.lotNo, lot.remainingKg]),
    )
    const timestampChecks: TimestampCheck[] = []

    for (const alloc of fifoAllocations) {
        const pa = putAwayByLot.get(alloc.lotNo)
        if (!pa || !pa.cabinetCode) {
            throw new DomainError(
                409,
                'COLD_PUT_AWAY_REQUIRED',
                `Cold put-away record missing for receiving lot ${alloc.lotNo}`,
                { lotNo: alloc.lotNo },
            )
        }
        timestampChecks.push({
            label: `issuedAt >= coldPutAway.at (${alloc.lotNo})`,
            before: pa.latestAt,
            after: issuedAt,
        })
    }

    assertTimestampChain(timestampChecks)

    const results: IssuedAllocation[] = []
    let currentRound = input.round
    const canQuerySlotHistory =
        typeof tx.requisitionIssue?.findMany === 'function' &&
        typeof tx.requisitionReturn?.findMany === 'function'

    for (let i = 0; i < fifoAllocations.length; i++) {
        const alloc = fifoAllocations[i]
        const pa = putAwayByLot.get(alloc.lotNo)!
        const beforeKg = lotRemainingMap.get(alloc.lotNo)!
        const remainingAfterKg = round3(beforeKg - alloc.takeKg)

        // Resolve per-(cabinetCode, zoneCode) take splits when a lot sits in multiple slots
        const slotTakes: Array<{
            cabinetCode: string
            zoneCode: string | null
            takeKg: number
        }> = []

        if (pa.slots.length > 1 && canQuerySlotHistory) {
            const [existingIssues, existingReturns] = await Promise.all([
                tx.requisitionIssue.findMany({
                    where: { lotNo: alloc.lotNo },
                    select: { cabinetCode: true, zoneCode: true, kg: true },
                }),
                tx.requisitionReturn.findMany({
                    where: { lotNo: alloc.lotNo },
                    select: { cabinetCode: true, zoneCode: true, kg: true },
                }),
            ])

            const slotBalances = pa.slots.map((s) => ({
                cabinetCode: s.cabinetCode,
                zoneCode: s.zoneCode,
                balanceKg: round3(s.putAwayKg),
            }))

            const ensureSlot = (cabinetCode: string, zoneCode: string | null) => {
                let found = slotBalances.find(
                    (s) => s.cabinetCode === cabinetCode && s.zoneCode === zoneCode,
                )
                if (!found) {
                    found = { cabinetCode, zoneCode, balanceKg: 0 }
                    slotBalances.push(found)
                }
                return found
            }

            for (const ret of existingReturns) {
                const retZone =
                    typeof ret.zoneCode === 'string' && ret.zoneCode.trim()
                        ? ret.zoneCode.trim()
                        : null
                const target = ensureSlot(ret.cabinetCode, retZone)
                target.balanceKg = round3(target.balanceKg + Number(ret.kg))
            }

            for (const iss of existingIssues) {
                const issZone =
                    typeof iss.zoneCode === 'string' && iss.zoneCode.trim()
                        ? iss.zoneCode.trim()
                        : null
                let remToDeduct = round3(Number(iss.kg))
                const exact = slotBalances.find(
                    (s) =>
                        s.cabinetCode === iss.cabinetCode &&
                        s.zoneCode === issZone &&
                        s.balanceKg > 0,
                )
                if (exact && remToDeduct > 0) {
                    const take = round3(Math.min(exact.balanceKg, remToDeduct))
                    exact.balanceKg = round3(exact.balanceKg - take)
                    remToDeduct = round3(remToDeduct - take)
                }
                if (remToDeduct > 0) {
                    for (const slot of slotBalances) {
                        if (remToDeduct <= 0) break
                        if (slot.cabinetCode !== iss.cabinetCode || slot.balanceKg <= 0) {
                            continue
                        }
                        const take = round3(Math.min(slot.balanceKg, remToDeduct))
                        slot.balanceKg = round3(slot.balanceKg - take)
                        remToDeduct = round3(remToDeduct - take)
                    }
                }
                if (remToDeduct > 0) {
                    for (const slot of slotBalances) {
                        if (remToDeduct <= 0) break
                        if (slot.balanceKg <= 0) continue
                        const take = round3(Math.min(slot.balanceKg, remToDeduct))
                        slot.balanceKg = round3(slot.balanceKg - take)
                        remToDeduct = round3(remToDeduct - take)
                    }
                }
            }

            let positiveSlots = slotBalances.filter((s) => s.balanceKg > 0)
            const positiveTotal = round3(
                positiveSlots.reduce((sum, s) => sum + s.balanceKg, 0),
            )
            if (positiveTotal > beforeKg && positiveTotal > 0) {
                let allocated = 0
                positiveSlots = positiveSlots.map((s, idx) => {
                    if (idx === positiveSlots.length - 1) {
                        return {
                            ...s,
                            balanceKg: Math.max(0, round3(beforeKg - allocated)),
                        }
                    }
                    const scaled = round3((s.balanceKg / positiveTotal) * beforeKg)
                    allocated = round3(allocated + scaled)
                    return { ...s, balanceKg: scaled }
                })
            }

            let neededFromLot = alloc.takeKg
            for (const slot of positiveSlots) {
                if (neededFromLot <= 0) break
                if (slot.balanceKg <= 0) continue
                const take = round3(Math.min(neededFromLot, slot.balanceKg))
                if (take <= 0) continue
                slotTakes.push({
                    cabinetCode: slot.cabinetCode,
                    zoneCode: slot.zoneCode,
                    takeKg: take,
                })
                neededFromLot = round3(neededFromLot - take)
            }

            if (neededFromLot > 0) {
                slotTakes.push({
                    cabinetCode: alloc.cabinetCode,
                    zoneCode: pa.zoneCode,
                    takeKg: neededFromLot,
                })
            }
        } else {
            slotTakes.push({
                cabinetCode: alloc.cabinetCode,
                zoneCode: pa.zoneCode,
                takeKg: alloc.takeKg,
            })
        }

        await tx.receiving.update({
            where: { lotNo: alloc.lotNo },
            data: { remainingKg: remainingAfterKg },
        })

        let runningLotRemaining = beforeKg
        for (const slotTake of slotTakes) {
            const issueRound = currentRound++
            runningLotRemaining = round3(runningLotRemaining - slotTake.takeKg)

            const createdIssue = await tx.requisitionIssue.create({
                data: {
                    requisitionNo: input.requisitionNo,
                    round: issueRound,
                    issuedAt,
                    lotNo: alloc.lotNo,
                    cabinetCode: slotTake.cabinetCode,
                    ...(slotTake.zoneCode !== null
                        ? { zoneCode: slotTake.zoneCode }
                        : {}),
                    kg: slotTake.takeKg,
                },
            })

            results.push({
                lotNo: alloc.lotNo,
                cabinetCode: slotTake.cabinetCode,
                ...(slotTake.zoneCode !== null
                    ? { zoneCode: slotTake.zoneCode }
                    : {}),
                takeKg: slotTake.takeKg,
                round: issueRound,
                remainingAfterKg: runningLotRemaining,
                ...(createdIssue?.id !== undefined
                    ? { issueId: createdIssue.id }
                    : {}),
            })
        }
    }

    return results
}

export interface AllocateOilFifoInput {
    clLotNo?: string
    requestedKg: number
    packagedAt: Date
}

export interface AllocatedOilResult {
    clLotNo: string
    tankCode: string
    takeKg: number
}

interface LockedConsolidationRow {
    cl_lot_no: string
    consolidated_at: Date | string
    dest_tank_code: string
    remaining_kg: number | string | { toString(): string }
}

/**
 * Atomically allocates consolidated oil for packaging under strict FIFO.
 * Locks `consolidations` (`remaining_kg > 0 ORDER BY consolidated_at ASC, cl_lot_no ASC FOR UPDATE`),
 * enforces oldest-lot selection, checks `packagedAt >= consolidatedAt`, and decrements `remaining_kg`.
 */
export async function allocateOilFifoTx(
    tx: DbTx,
    input: AllocateOilFifoInput,
): Promise<AllocatedOilResult> {
    const packagedAt = toValidDate(input.packagedAt, 'packagedAt')
    const takeKg = round3(input.requestedKg)
    if (!Number.isFinite(input.requestedKg) || takeKg <= 0) {
        throw new DomainError(
            400,
            'INVALID_QUANTITY',
            'requestedKg must be greater than 0',
            { requestedKg: input.requestedKg },
        )
    }

    const lockedRows = await tx.$queryRaw<LockedConsolidationRow[]>`
        SELECT cl_lot_no, consolidated_at, dest_tank_code, remaining_kg
        FROM consolidations
        WHERE remaining_kg > 0
        ORDER BY consolidated_at ASC, cl_lot_no ASC
        FOR UPDATE
    `

    const eligible = lockedRows
        .map((row) => ({
            clLotNo: row.cl_lot_no,
            consolidatedAt: toValidDate(
                row.consolidated_at,
                `consolidatedAt (${row.cl_lot_no})`,
            ),
            destTankCode: row.dest_tank_code,
            remainingKg: round3(Number(row.remaining_kg)),
        }))
        .filter((lot) => lot.remainingKg > 0)
        .sort(
            (a, b) =>
                a.consolidatedAt.getTime() - b.consolidatedAt.getTime() ||
                compareStrings(a.clLotNo, b.clLotNo),
        )

    if (eligible.length === 0) {
        throw new DomainError(
            409,
            'INSUFFICIENT_STOCK',
            'No remaining consolidated oil stock available for packaging',
            { requestedKg: takeKg, availableKg: 0 },
        )
    }

    const oldest = eligible[0]
    if (input.clLotNo !== undefined && input.clLotNo !== oldest.clLotNo) {
        throw new DomainError(
            409,
            'FIFO_VIOLATION',
            `FIFO violation: cannot package consolidation ${input.clLotNo} while older lot ${oldest.clLotNo} still has ${oldest.remainingKg} kg remaining`,
            {
                selectedClLotNo: input.clLotNo,
                expectedClLotNo: oldest.clLotNo,
                oldestRemainingKg: oldest.remainingKg,
            },
        )
    }

    if (takeKg > oldest.remainingKg) {
        throw new DomainError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient stock in oldest consolidation ${oldest.clLotNo}: requested ${takeKg} kg, available ${oldest.remainingKg} kg`,
            {
                clLotNo: oldest.clLotNo,
                requestedKg: takeKg,
                availableKg: oldest.remainingKg,
            },
        )
    }

    assertTimestampChain([
        {
            label: `packagedAt >= consolidatedAt (${oldest.clLotNo})`,
            before: oldest.consolidatedAt,
            after: packagedAt,
        },
    ])

    const remainingAfterKg = round3(oldest.remainingKg - takeKg)
    await tx.consolidation.update({
        where: { clLotNo: oldest.clLotNo },
        data: { remainingKg: remainingAfterKg },
    })

    return {
        clLotNo: oldest.clLotNo,
        tankCode: oldest.destTankCode,
        takeKg,
    }
}

export interface TankChronologyEvent {
    at: Date
    deltaKg: number
    ref: string
    stageOrder?: number
}

export interface TankChronologyResult {
    valid: boolean
    minKg: number
    maxKg: number
    violationRef?: string
}

interface DetailedTankSimulation {
    result: TankChronologyResult
    violationCode?: 'NEGATIVE_TANK_BALANCE' | 'TANK_CAPACITY_EXCEEDED'
}

function simulateTankChronologyDetailed(
    capacityKg: number,
    events: TankChronologyEvent[],
): DetailedTankSimulation {
    const cap = round3(capacityKg)
    if (!Number.isFinite(capacityKg) || cap < 0) {
        throw new DomainError(
            400,
            'INVALID_QUANTITY',
            'capacityKg must be a non-negative number',
            { capacityKg },
        )
    }

    // Sort chronologically (`at ASC`). At identical timestamps:
    // 1. If both events carry a causal `stageOrder` (e.g. TankPutAway=1 ->
    //    ConsolidationSource=2 -> Consolidation=3 -> Packaging=4 in assertTankCapacityTx),
    //    sort by `stageOrder ASC` so same-second flows neither falsely underflow
    //    (1->2, 3->4) nor falsely overflow on same-tank consolidation (2->3).
    // 2. Otherwise fall back to outflows (`deltaKg < 0`) BEFORE inflows (`deltaKg >= 0`).
    const sorted = events
        .map((ev) => ({
            at: toValidDate(ev.at, `tank event (${ev.ref})`),
            deltaKg: round3(ev.deltaKg),
            ref: ev.ref,
            stageOrder: ev.stageOrder,
        }))
        .sort((a, b) => {
            const timeDiff = a.at.getTime() - b.at.getTime()
            if (timeDiff !== 0) {
                return timeDiff
            }
            if (
                a.stageOrder !== undefined &&
                b.stageOrder !== undefined &&
                a.stageOrder !== b.stageOrder
            ) {
                return a.stageOrder - b.stageOrder
            }
            const aOut = a.deltaKg < 0 ? 0 : 1
            const bOut = b.deltaKg < 0 ? 0 : 1
            if (aOut !== bOut) {
                return aOut - bOut
            }
            return compareStrings(a.ref, b.ref)
        })

    let runningKg = 0
    let minKg = 0
    let maxKg = 0
    let valid = true
    let violationRef: string | undefined
    let violationCode: 'NEGATIVE_TANK_BALANCE' | 'TANK_CAPACITY_EXCEEDED' | undefined

    for (const ev of sorted) {
        runningKg = round3(runningKg + ev.deltaKg)
        if (runningKg < minKg) {
            minKg = runningKg
        }
        if (runningKg > maxKg) {
            maxKg = runningKg
        }
        if (valid) {
            if (runningKg < 0) {
                valid = false
                violationRef = ev.ref
                violationCode = 'NEGATIVE_TANK_BALANCE'
            } else if (runningKg > cap) {
                valid = false
                violationRef = ev.ref
                violationCode = 'TANK_CAPACITY_EXCEEDED'
            }
        }
    }

    const result: TankChronologyResult = {
        valid,
        minKg,
        maxKg,
        ...(violationRef !== undefined ? { violationRef } : {}),
    }

    return { result, violationCode }
}

/**
 * Replays tank inflows and outflows in chronological order to guarantee the
 * tank never drops below `0 kg` or exceeds `capacityKg` at any historical point.
 * At equal timestamps, uses `stageOrder ASC` when provided on both events,
 * otherwise processes outflows (`deltaKg < 0`) before inflows (`deltaKg >= 0`).
 */
export function simulateTankChronology(
    capacityKg: number,
    events: TankChronologyEvent[],
): TankChronologyResult {
    return simulateTankChronologyDetailed(capacityKg, events).result
}

interface LockedTankRow {
    code: string
    capacity_kg: number | string | { toString(): string }
    active: boolean
}

/**
 * Transactionally locks `tanks` (`FOR UPDATE`), loads all `TankPutAway`,
 * `ConsolidationSource`, `Consolidation`, and `Packaging` deltas for `tankCode`,
 * and verifies chronological capacity and non-negative balance invariants.
 */
export async function assertTankCapacityTx(
    tx: DbTx,
    tankCode: string,
): Promise<TankChronologyResult> {
    const tankRows = await tx.$queryRaw<LockedTankRow[]>`
        SELECT code, capacity_kg, active
        FROM tanks
        WHERE code = ${tankCode}
        FOR UPDATE
    `

    if (tankRows.length === 0) {
        throw new DomainError(404, 'NOT_FOUND', `Tank ${tankCode} not found`, {
            tankCode,
        })
    }

    const capacityKg = round3(Number(tankRows[0].capacity_kg))

    const [putAways, consolidationSources, consolidations, packaging] =
        await Promise.all([
            tx.tankPutAway.findMany({
                where: { tankCode },
                select: { lotNo: true, at: true, kg: true },
            }),
            tx.consolidationSource.findMany({
                where: { tankCode },
                select: {
                    clLotNo: true,
                    lotNo: true,
                    kg: true,
                    consolidation: { select: { consolidatedAt: true } },
                },
            }),
            tx.consolidation.findMany({
                where: { destTankCode: tankCode },
                select: { clLotNo: true, consolidatedAt: true, outputKg: true },
            }),
            tx.packaging.findMany({
                where: { tankCode },
                select: { packageNo: true, packagedAt: true, netKg: true },
            }),
        ])

    const events: TankChronologyEvent[] = [
        ...putAways.map((row) => ({
            at: row.at,
            deltaKg: Number(row.kg),
            ref: `TankPutAway:${row.lotNo}`,
            stageOrder: 1,
        })),
        ...consolidationSources.map((row) => ({
            at: row.consolidation.consolidatedAt,
            deltaKg: -Number(row.kg),
            ref: `ConsolidationSource:${row.clLotNo}:${row.lotNo}`,
            stageOrder: 2,
        })),
        ...consolidations.map((row) => ({
            at: row.consolidatedAt,
            deltaKg: Number(row.outputKg),
            ref: `Consolidation:${row.clLotNo}`,
            stageOrder: 3,
        })),
        ...packaging.map((row) => ({
            at: row.packagedAt,
            deltaKg: -Number(row.netKg),
            ref: `Packaging:${row.packageNo}`,
            stageOrder: 4,
        })),
    ]

    const { result, violationCode } = simulateTankChronologyDetailed(
        capacityKg,
        events,
    )

    if (!result.valid && violationCode) {
        const message =
            violationCode === 'NEGATIVE_TANK_BALANCE'
                ? `Tank ${tankCode} balance drops below 0 kg (${result.minKg} kg) at ${result.violationRef}`
                : `Tank ${tankCode} exceeds capacity ${capacityKg} kg (peak ${result.maxKg} kg) at ${result.violationRef}`

        throw new DomainError(409, violationCode, message, {
            tankCode,
            capacityKg,
            ...result,
        })
    }

    return result
}

export interface TimestampCheck {
    label: string
    before: Date
    after: Date
}

/**
 * Verifies every `{ before, after }` check satisfies `before <= after`.
 * Throws `INVALID_TIMESTAMP_ORDER` (400) on the first violated link.
 */
export function assertTimestampChain(checks: TimestampCheck[]): void {
    for (const check of checks) {
        const beforeDate = toValidDate(check.before, `${check.label} (before)`)
        const afterDate = toValidDate(check.after, `${check.label} (after)`)

        if (afterDate.getTime() < beforeDate.getTime()) {
            throw new DomainError(
                400,
                'INVALID_TIMESTAMP_ORDER',
                `Invalid timestamp order for ${check.label}: ${afterDate.toISOString()} precedes ${beforeDate.toISOString()}`,
                {
                    label: check.label,
                    before: beforeDate.toISOString(),
                    after: afterDate.toISOString(),
                },
            )
        }
    }
}

export interface DeliveryItemTypeInput {
    packageNo?: string | null
    ckLotNo?: string | null
}

/**
 * Enforces SPEC §3.5 Single-Type Item Rule for Delivery Notes:
 * every item must specify `packageNo` XOR `ckLotNo`, and all items on the
 * same `DN` must belong to the same type (`PACKAGED_OIL` or `CRACKLING`).
 */
export function assertDeliverySingleType(
    items: DeliveryItemTypeInput[],
): 'PACKAGED_OIL' | 'CRACKLING' {
    if (items.length === 0) {
        throw new DomainError(
            400,
            'MIXED_DELIVERY_ITEM_TYPES',
            'Delivery must contain at least one item',
        )
    }

    let detectedType: 'PACKAGED_OIL' | 'CRACKLING' | null = null

    for (let index = 0; index < items.length; index++) {
        const item = items[index]
        const hasPackage =
            typeof item.packageNo === 'string' && item.packageNo.trim().length > 0
        const hasCrackling =
            typeof item.ckLotNo === 'string' && item.ckLotNo.trim().length > 0

        if (hasPackage && hasCrackling) {
            throw new DomainError(
                400,
                'MIXED_DELIVERY_ITEM_TYPES',
                `Delivery item at index ${index} cannot specify both packageNo and ckLotNo`,
                { index, packageNo: item.packageNo, ckLotNo: item.ckLotNo },
            )
        }

        if (!hasPackage && !hasCrackling) {
            throw new DomainError(
                400,
                'MIXED_DELIVERY_ITEM_TYPES',
                `Delivery item at index ${index} must specify either packageNo or ckLotNo`,
                { index },
            )
        }

        const itemType: 'PACKAGED_OIL' | 'CRACKLING' = hasPackage
            ? 'PACKAGED_OIL'
            : 'CRACKLING'

        if (detectedType === null) {
            detectedType = itemType
        } else if (detectedType !== itemType) {
            throw new DomainError(
                400,
                'MIXED_DELIVERY_ITEM_TYPES',
                'Delivery cannot mix packaged oil (packageNo) and crackling (ckLotNo) items in the same DN',
                { index, expectedType: detectedType, foundType: itemType },
            )
        }
    }

    return detectedType!
}

export type ProtectedEntityType =
    | 'RECEIVING'
    | 'BATCH'
    | 'CONSOLIDATION'
    | 'PACKAGING'

/**
 * Blocks deleting upstream traceability entities when downstream records reference them.
 */
export async function assertNoDownstreamDependenciesTx(
    tx: DbTx,
    entityType: ProtectedEntityType,
    id: string,
): Promise<void> {
    const dependencies: Record<string, number> = {}

    if (entityType === 'RECEIVING') {
        const issueCount = await tx.requisitionIssue.count({
            where: { lotNo: id },
        })
        if (issueCount > 0) {
            dependencies.requisitionIssues = issueCount
        }
        if (tx.requisitionReturn) {
            const returnCount = await tx.requisitionReturn.count({
                where: { lotNo: id },
            })
            if (returnCount > 0) {
                dependencies.requisitionReturns = returnCount
            }
        }
    } else if (entityType === 'BATCH') {
        const fgLotNo = id.startsWith('FG-') ? id : `FG-${id}`
        const [tankPutAwayCount, consolidationSourceCount, cracklingSourceCount] =
            await Promise.all([
                tx.tankPutAway.count({ where: { lotNo: { in: [id, fgLotNo] } } }),
                tx.consolidationSource.count({
                    where: { lotNo: { in: [id, fgLotNo] } },
                }),
                tx.cracklingSource.count({ where: { batchNo: id } }),
            ])

        if (tankPutAwayCount > 0) {
            dependencies.tankPutAways = tankPutAwayCount
        }
        if (consolidationSourceCount > 0) {
            dependencies.consolidationSources = consolidationSourceCount
        }
        if (cracklingSourceCount > 0) {
            dependencies.cracklingSources = cracklingSourceCount
        }
    } else if (entityType === 'CONSOLIDATION') {
        const packagingCount = await tx.packaging.count({
            where: { clLotNo: id },
        })
        if (packagingCount > 0) {
            dependencies.packaging = packagingCount
        }
    } else if (entityType === 'PACKAGING') {
        const deliveryItemCount = await tx.deliveryItem.count({
            where: { packageNo: id },
        })
        if (deliveryItemCount > 0) {
            dependencies.deliveryItems = deliveryItemCount
        }
    }

    if (Object.keys(dependencies).length > 0) {
        throw new DomainError(
            409,
            'DOWNSTREAM_DEPENDENCY_EXISTS',
            `Cannot delete ${entityType} ${id} because downstream records exist`,
            { entityType, id, dependencies },
        )
    }
}
