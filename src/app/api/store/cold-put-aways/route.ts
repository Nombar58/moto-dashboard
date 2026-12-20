import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'
import {
    buildCabinetZones,
    formatColdLocation,
    isValidZoneForCabinet,
    normalizeZoneCode,
    resolveCabinetZoneCount,
} from '@/lib/domain/cold-zones'
import { RECEIVING_INCLUDE } from '@/lib/domain/store-rm'
import {
    CreateColdPutAwaySchema,
    UpdateColdPutAwayZoneSchema,
} from '@/lib/validators/store'

interface LockedReceivingPutAwayRow {
    lot_no: string
    received_at: Date | string
    net_kg: number | string | { toString(): string }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const url = new URL(req.url)
        const rawMaterialSku =
            url.searchParams.get('rawMaterialSku')?.trim() || undefined
        const cabinetCode =
            url.searchParams.get('cabinetCode')?.trim() || undefined

        const [
            cabinets,
            receivings,
            putAways,
            issues,
            returns,
            rawMaterials,
            suppliers,
        ] = await Promise.all([
            prisma.coldCabinet.findMany({
                orderBy: { code: 'asc' },
            }),
            prisma.receiving.findMany({
                where: rawMaterialSku ? { rawMaterialSku } : undefined,
                include: RECEIVING_INCLUDE,
                orderBy: [{ receivedAt: 'asc' }, { lotNo: 'asc' }],
            }),
            prisma.coldPutAway.findMany({
                where: cabinetCode ? { cabinetCode } : undefined,
                orderBy: [{ at: 'desc' }, { id: 'desc' }],
                include: {
                    receiving: {
                        include: {
                            rawMaterial: {
                                select: { sku: true, name: true },
                            },
                        },
                    },
                    cabinet: {
                        select: { code: true, name: true, room: true },
                    },
                },
            }),
            prisma.requisitionIssue.findMany({
                select: { lotNo: true, cabinetCode: true, zoneCode: true, kg: true },
            }),
            prisma.requisitionReturn.findMany({
                select: { lotNo: true, cabinetCode: true, zoneCode: true, kg: true },
            }),
            prisma.rawMaterial.findMany({
                where: { status: 'ACTIVE' },
                select: { sku: true, name: true, category: true },
                orderBy: { sku: 'asc' },
            }),
            prisma.supplier.findMany({
                where: { status: 'ACTIVE' },
                select: { code: true, name: true, province: true },
                orderBy: { code: 'asc' },
            }),
        ])

        const headBySku = new Map<string, string>()
        for (const rec of receivings) {
            if (Number(rec.remainingKg) > 0 && !headBySku.has(rec.rawMaterialSku)) {
                headBySku.set(rec.rawMaterialSku, rec.lotNo)
            }
        }

        // Reconcile balances at (lotNo, cabinetCode, zoneCode) slot granularity in FIFO put-away order
        interface SlotBalance {
            cabinetCode: string
            zoneCode: string | null
            balanceKg: number
        }
        const lotSlots = new Map<string, SlotBalance[]>()
        const ensureLotSlot = (
            lotNo: string,
            cabinetCode: string,
            zoneCode: string | null,
        ): SlotBalance => {
            let list = lotSlots.get(lotNo)
            if (!list) {
                list = []
                lotSlots.set(lotNo, list)
            }
            const normalizedZone = normalizeZoneCode(zoneCode)
            let existing = list.find(
                (s) =>
                    s.cabinetCode === cabinetCode &&
                    s.zoneCode === normalizedZone,
            )
            if (!existing) {
                existing = {
                    cabinetCode,
                    zoneCode: normalizedZone,
                    balanceKg: 0,
                }
                list.push(existing)
            }
            return existing
        }

        const putAwaysFifo = [...putAways].sort(
            (a, b) =>
                new Date(a.at).getTime() - new Date(b.at).getTime() ||
                a.id - b.id,
        )
        for (const pa of putAwaysFifo) {
            const slot = ensureLotSlot(
                pa.lotNo,
                pa.cabinetCode,
                pa.zoneCode ?? null,
            )
            slot.balanceKg = round3(slot.balanceKg + Number(pa.kg))
        }
        for (const ret of returns) {
            const slot = ensureLotSlot(
                ret.lotNo,
                ret.cabinetCode,
                ret.zoneCode ?? null,
            )
            slot.balanceKg = round3(slot.balanceKg + Number(ret.kg))
        }
        for (const issue of issues) {
            const list = lotSlots.get(issue.lotNo)
            if (!list || list.length === 0) continue
            const issZone = normalizeZoneCode(issue.zoneCode ?? null)
            let remToDeduct = round3(Number(issue.kg))

            const exact = list.find(
                (s) =>
                    s.cabinetCode === issue.cabinetCode &&
                    s.zoneCode === issZone &&
                    s.balanceKg > 0,
            )
            if (exact && remToDeduct > 0) {
                const take = round3(Math.min(exact.balanceKg, remToDeduct))
                exact.balanceKg = round3(exact.balanceKg - take)
                remToDeduct = round3(remToDeduct - take)
            }
            if (remToDeduct > 0) {
                for (const slot of list) {
                    if (remToDeduct <= 0) break
                    if (slot.cabinetCode !== issue.cabinetCode || slot.balanceKg <= 0) {
                        continue
                    }
                    const take = round3(Math.min(slot.balanceKg, remToDeduct))
                    slot.balanceKg = round3(slot.balanceKg - take)
                    remToDeduct = round3(remToDeduct - take)
                }
            }
            if (remToDeduct > 0) {
                for (const slot of list) {
                    if (remToDeduct <= 0) break
                    if (slot.balanceKg <= 0) continue
                    const take = round3(Math.min(slot.balanceKg, remToDeduct))
                    slot.balanceKg = round3(slot.balanceKg - take)
                    remToDeduct = round3(remToDeduct - take)
                }
            }
        }

        const receivingByLot = new Map(receivings.map((rec) => [rec.lotNo, rec]))
        const reconciledLotSlots = new Map<
            string,
            Array<{ cabinetCode: string; zoneCode: string | null; kg: number }>
        >()
        const cabinetStored = new Map<string, number>()
        const cabinetLotSets = new Map<string, Set<string>>()
        const cabinetHeadLot = new Map<string, string | null>()
        const cabinetHeadZone = new Map<string, string | null>()
        const cabinetUnassignedKg = new Map<string, number>()
        const cabinetZoneLots = new Map<
            string,
            Map<
                string,
                Array<{
                    lotNo: string
                    rawMaterialSku: string
                    rawMaterialName: string
                    receivedAt: string
                    kg: number
                    isHeadOfFifo: boolean
                }>
            >
        >()

        for (const [lotNo, slotList] of lotSlots.entries()) {
            const rec = receivingByLot.get(lotNo)
            if (!rec) continue

            const remainingKg = round3(Number(rec.remainingKg))
            if (remainingKg <= 0) continue

            const positiveEntries = slotList.filter((s) => s.balanceKg > 0)
            if (positiveEntries.length === 0) continue

            const positiveTotal = round3(
                positiveEntries.reduce((sum, s) => sum + s.balanceKg, 0),
            )

            let reconciledEntries: Array<{
                cabinetCode: string
                zoneCode: string | null
                kg: number
            }>
            if (positiveTotal <= remainingKg) {
                reconciledEntries = positiveEntries.map((s) => ({
                    cabinetCode: s.cabinetCode,
                    zoneCode: s.zoneCode,
                    kg: s.balanceKg,
                }))
            } else {
                let allocated = 0
                reconciledEntries = positiveEntries.map((s, idx) => {
                    if (idx === positiveEntries.length - 1) {
                        return {
                            cabinetCode: s.cabinetCode,
                            zoneCode: s.zoneCode,
                            kg: Math.max(0, round3(remainingKg - allocated)),
                        }
                    }
                    const scaled = round3((s.balanceKg / positiveTotal) * remainingKg)
                    allocated = round3(allocated + scaled)
                    return {
                        cabinetCode: s.cabinetCode,
                        zoneCode: s.zoneCode,
                        kg: scaled,
                    }
                })
            }

            const validEntries = reconciledEntries.filter((e) => e.kg > 0)
            if (validEntries.length === 0) continue

            reconciledLotSlots.set(lotNo, validEntries)
            const isHead = headBySku.get(rec.rawMaterialSku) === lotNo
            const recReceivedAt =
                rec.receivedAt instanceof Date
                    ? rec.receivedAt.toISOString()
                    : String(rec.receivedAt)

            for (const entry of validEntries) {
                const cab = entry.cabinetCode
                cabinetStored.set(
                    cab,
                    round3((cabinetStored.get(cab) ?? 0) + entry.kg),
                )
                let set = cabinetLotSets.get(cab)
                if (!set) {
                    set = new Set<string>()
                    cabinetLotSets.set(cab, set)
                }
                set.add(lotNo)

                if (entry.zoneCode) {
                    let zoneMap = cabinetZoneLots.get(cab)
                    if (!zoneMap) {
                        zoneMap = new Map()
                        cabinetZoneLots.set(cab, zoneMap)
                    }
                    let zLots = zoneMap.get(entry.zoneCode)
                    if (!zLots) {
                        zLots = []
                        zoneMap.set(entry.zoneCode, zLots)
                    }
                    zLots.push({
                        lotNo,
                        rawMaterialSku: rec.rawMaterialSku,
                        rawMaterialName: rec.rawMaterial?.name ?? rec.rawMaterialSku,
                        receivedAt: recReceivedAt,
                        kg: entry.kg,
                        isHeadOfFifo: isHead,
                    })
                } else {
                    cabinetUnassignedKg.set(
                        cab,
                        round3((cabinetUnassignedKg.get(cab) ?? 0) + entry.kg),
                    )
                }
            }
        }

        const lots = receivings.map((rec) => {
            const putAwayTotalKg = round3(
                rec.coldPutAways.reduce((sum, pa) => sum + Number(pa.kg), 0),
            )
            const netKg = round3(Number(rec.netKg))
            const unstoredKg = Math.max(0, round3(netKg - putAwayTotalKg))
            const isHeadOfFifo = headBySku.get(rec.rawMaterialSku) === rec.lotNo

            const activeSlots = reconciledLotSlots.get(rec.lotNo) ?? []
            const historicalSlotMap = new Map<
                string,
                { cabinetCode: string; zoneCode: string | null; kg: number }
            >()
            for (const pa of rec.coldPutAways) {
                const paZone = normalizeZoneCode(pa.zoneCode ?? null)
                const key = `${pa.cabinetCode}::${paZone ?? ''}`
                const prev = historicalSlotMap.get(key)
                if (prev) {
                    prev.kg = round3(prev.kg + Number(pa.kg))
                } else {
                    historicalSlotMap.set(key, {
                        cabinetCode: pa.cabinetCode,
                        zoneCode: paZone,
                        kg: round3(Number(pa.kg)),
                    })
                }
            }
            const locations =
                activeSlots.length > 0
                    ? activeSlots
                    : Array.from(historicalSlotMap.values())

            const cabinetCodes = Array.from(
                new Set(locations.map((loc) => loc.cabinetCode)),
            )
            const zoneLabels = Array.from(
                new Set(
                    locations.map((loc) =>
                        formatColdLocation(loc.cabinetCode, loc.zoneCode),
                    ),
                ),
            )

            if (isHeadOfFifo) {
                for (const loc of locations) {
                    if (!cabinetHeadLot.has(loc.cabinetCode)) {
                        cabinetHeadLot.set(loc.cabinetCode, rec.lotNo)
                        cabinetHeadZone.set(loc.cabinetCode, loc.zoneCode)
                    } else if (
                        cabinetHeadLot.get(loc.cabinetCode) === rec.lotNo &&
                        !cabinetHeadZone.get(loc.cabinetCode) &&
                        loc.zoneCode
                    ) {
                        cabinetHeadZone.set(loc.cabinetCode, loc.zoneCode)
                    }
                }
            }

            return {
                ...rec,
                putAwayTotalKg,
                unstoredKg,
                cabinetCodes,
                locations,
                zoneLabels,
                isHeadOfFifo,
            }
        })

        const cabinetSummaries = cabinets.map((cab) => {
            const zoneCount = resolveCabinetZoneCount(cab.code, cab.zoneCount)
            const zoneCodes = buildCabinetZones(cab.code, zoneCount)
            const zoneMap = cabinetZoneLots.get(cab.code)
            const zones = zoneCodes.map((zoneCode) => {
                const zLots = zoneMap?.get(zoneCode) ?? []
                const sortedLots = [...zLots].sort(
                    (a, b) =>
                        new Date(a.receivedAt).getTime() -
                            new Date(b.receivedAt).getTime() ||
                        (a.lotNo < b.lotNo ? -1 : a.lotNo > b.lotNo ? 1 : 0),
                )
                const storedKg = round3(
                    sortedLots.reduce((sum, l) => sum + l.kg, 0),
                )
                const headLot = sortedLots.find((l) => l.isHeadOfFifo)
                return {
                    zoneCode,
                    storedKg,
                    activeLotCount: sortedLots.length,
                    headOfFifoLotNo: headLot?.lotNo ?? null,
                    lots: sortedLots,
                }
            })
            const occupiedZoneCount = zones.filter((z) => z.storedKg > 0).length

            return {
                ...cab,
                zoneCount,
                occupiedZoneCount,
                unassignedZoneKg: cabinetUnassignedKg.get(cab.code) ?? 0,
                storedKg: cabinetStored.get(cab.code) ?? 0,
                activeLotCount: cabinetLotSets.get(cab.code)?.size ?? 0,
                headOfFifoLotNo: cabinetHeadLot.get(cab.code) ?? null,
                headOfFifoZoneCode: cabinetHeadZone.get(cab.code) ?? null,
                zones,
            }
        })

        return apiOk({
            cabinets: cabinetSummaries,
            lots,
            putAways,
            rawMaterials,
            suppliers,
        })
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateColdPutAwaySchema.parse(raw)
        const ip = getClientIp(req)
        const putAwayKg = round3(parsed.kg)

        const created = await prisma.$transaction(async (tx) => {
            const locked = await tx.$queryRaw<LockedReceivingPutAwayRow[]>`
                SELECT lot_no, received_at, net_kg
                FROM receivings
                WHERE lot_no = ${parsed.lotNo}
                FOR UPDATE
            `

            if (locked.length === 0) {
                throw new NotFoundError(`Receiving lot ${parsed.lotNo} not found`)
            }

            const cabinet = await tx.coldCabinet.findUnique({
                where: { code: parsed.cabinetCode },
            })

            if (!cabinet) {
                throw new NotFoundError(
                    `Cold cabinet ${parsed.cabinetCode} not found`,
                )
            }

            if (cabinet.status !== 'ACTIVE') {
                throw new BadRequestError(
                    `Cold cabinet ${parsed.cabinetCode} is ${cabinet.status} and cannot accept put-aways`,
                    'CABINET_INACTIVE',
                    { cabinetCode: parsed.cabinetCode, status: cabinet.status },
                )
            }

            const zoneCount = resolveCabinetZoneCount(
                cabinet.code,
                cabinet.zoneCount,
            )
            const normalizedZone = normalizeZoneCode(parsed.zoneCode)
            if (
                normalizedZone &&
                !isValidZoneForCabinet(cabinet.code, normalizedZone, zoneCount)
            ) {
                throw new BadRequestError(
                    `Invalid zone ${normalizedZone} for ${cabinet.code} (valid: Z1–Z${zoneCount})`,
                    'INVALID_ZONE',
                    { cabinetCode: cabinet.code, zoneCode: normalizedZone, zoneCount },
                )
            }

            const receivedAt =
                locked[0].received_at instanceof Date
                    ? locked[0].received_at
                    : new Date(locked[0].received_at)

            assertTimestampChain([
                {
                    label: `coldPutAway.at >= receiving.receivedAt (${parsed.lotNo})`,
                    before: receivedAt,
                    after: parsed.at,
                },
            ])

            const existingPutAways = await tx.coldPutAway.findMany({
                where: { lotNo: parsed.lotNo },
                select: { kg: true },
            })
            const existingTotalKg = round3(
                existingPutAways.reduce((sum, row) => sum + Number(row.kg), 0),
            )
            const netKg = round3(Number(locked[0].net_kg))
            const afterTotalKg = round3(existingTotalKg + putAwayKg)

            if (afterTotalKg > netKg) {
                throw new DomainError(
                    409,
                    'PUT_AWAY_EXCEEDS_NET_KG',
                    `Total cold put-away (${afterTotalKg} kg) exceeds receiving netKg (${netKg} kg)`,
                    {
                        lotNo: parsed.lotNo,
                        existingPutAwayKg: existingTotalKg,
                        requestedKg: putAwayKg,
                        netKg,
                    },
                )
            }

            const saved = await tx.coldPutAway.create({
                data: {
                    at: parsed.at,
                    lotNo: parsed.lotNo,
                    cabinetCode: parsed.cabinetCode,
                    zoneCode: normalizedZone,
                    kg: putAwayKg,
                },
                include: {
                    cabinet: {
                        select: { code: true, name: true, room: true },
                    },
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'ColdPutAway',
                entityId: String(saved.id),
                after: saved,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const raw = await parseJsonBody(req)
        const parsed = UpdateColdPutAwayZoneSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.coldPutAway.findUnique({
                where: { id: parsed.id },
            })
            if (!existing) {
                throw new NotFoundError(
                    `Cold put-away #${parsed.id} not found`,
                )
            }

            const targetCabinetCode =
                parsed.cabinetCode ?? existing.cabinetCode
            const cabinet = await tx.coldCabinet.findUnique({
                where: { code: targetCabinetCode },
            })
            if (!cabinet) {
                throw new NotFoundError(
                    `Cold cabinet ${targetCabinetCode} not found`,
                )
            }
            if (cabinet.status !== 'ACTIVE') {
                throw new BadRequestError(
                    `Cold cabinet ${targetCabinetCode} is ${cabinet.status} and cannot accept zone updates`,
                    'CABINET_INACTIVE',
                    { cabinetCode: targetCabinetCode, status: cabinet.status },
                )
            }

            const zoneCount = resolveCabinetZoneCount(
                cabinet.code,
                cabinet.zoneCount,
            )
            const normalizedZone =
                parsed.zoneCode === undefined
                    ? existing.zoneCode
                    : normalizeZoneCode(parsed.zoneCode)
            if (
                normalizedZone &&
                !isValidZoneForCabinet(cabinet.code, normalizedZone, zoneCount)
            ) {
                throw new BadRequestError(
                    `Invalid zone ${normalizedZone} for ${cabinet.code} (valid: Z1–Z${zoneCount})`,
                    'INVALID_ZONE',
                    {
                        cabinetCode: cabinet.code,
                        zoneCode: normalizedZone,
                        zoneCount,
                    },
                )
            }

            const saved = await tx.coldPutAway.update({
                where: { id: parsed.id },
                data: {
                    cabinetCode: targetCabinetCode,
                    zoneCode: normalizedZone,
                },
                include: {
                    cabinet: {
                        select: { code: true, name: true, room: true },
                    },
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'ColdPutAway',
                entityId: String(saved.id),
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
}
