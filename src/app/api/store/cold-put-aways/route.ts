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
import { RECEIVING_INCLUDE } from '@/lib/domain/store-rm'
import { CreateColdPutAwaySchema } from '@/lib/validators/store'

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
                select: { lotNo: true, cabinetCode: true, kg: true },
            }),
            prisma.requisitionReturn.findMany({
                select: { lotNo: true, cabinetCode: true, kg: true },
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

        const lotCabinetBalances = new Map<string, Map<string, number>>()
        const addLotCabinetDelta = (
            lotNo: string,
            cab: string,
            delta: number,
        ) => {
            let map = lotCabinetBalances.get(lotNo)
            if (!map) {
                map = new Map<string, number>()
                lotCabinetBalances.set(lotNo, map)
            }
            map.set(cab, round3((map.get(cab) ?? 0) + delta))
        }

        for (const pa of putAways) {
            addLotCabinetDelta(pa.lotNo, pa.cabinetCode, Number(pa.kg))
        }
        for (const issue of issues) {
            addLotCabinetDelta(issue.lotNo, issue.cabinetCode, -Number(issue.kg))
        }
        for (const ret of returns) {
            addLotCabinetDelta(ret.lotNo, ret.cabinetCode, Number(ret.kg))
        }

        const receivingByLot = new Map(receivings.map((rec) => [rec.lotNo, rec]))
        const reconciledLotCabinets = new Map<string, Map<string, number>>()
        const cabinetStored = new Map<string, number>()
        const cabinetLotSets = new Map<string, Set<string>>()
        const cabinetHeadLot = new Map<string, string | null>()

        for (const [lotNo, cabMap] of lotCabinetBalances.entries()) {
            const rec = receivingByLot.get(lotNo)
            if (!rec) continue

            const remainingKg = round3(Number(rec.remainingKg))
            if (remainingKg <= 0) continue

            const positiveEntries = Array.from(cabMap.entries()).filter(
                ([, kg]) => kg > 0,
            )
            if (positiveEntries.length === 0) continue

            const positiveTotal = round3(
                positiveEntries.reduce((sum, [, kg]) => sum + kg, 0),
            )

            let reconciledEntries: Array<[string, number]>
            if (positiveTotal <= remainingKg) {
                reconciledEntries = positiveEntries
            } else {
                let allocated = 0
                reconciledEntries = positiveEntries.map(([cab, kg], idx) => {
                    if (idx === positiveEntries.length - 1) {
                        return [
                            cab,
                            Math.max(0, round3(remainingKg - allocated)),
                        ]
                    }
                    const scaled = round3((kg / positiveTotal) * remainingKg)
                    allocated = round3(allocated + scaled)
                    return [cab, scaled]
                })
            }

            const recCabMap = new Map<string, number>()
            for (const [cab, kg] of reconciledEntries) {
                if (kg <= 0) continue
                recCabMap.set(cab, kg)
                cabinetStored.set(
                    cab,
                    round3((cabinetStored.get(cab) ?? 0) + kg),
                )
                let set = cabinetLotSets.get(cab)
                if (!set) {
                    set = new Set<string>()
                    cabinetLotSets.set(cab, set)
                }
                set.add(lotNo)
            }
            if (recCabMap.size > 0) {
                reconciledLotCabinets.set(lotNo, recCabMap)
            }
        }

        const lots = receivings.map((rec) => {
            const putAwayTotalKg = round3(
                rec.coldPutAways.reduce((sum, pa) => sum + Number(pa.kg), 0),
            )
            const netKg = round3(Number(rec.netKg))
            const unstoredKg = Math.max(0, round3(netKg - putAwayTotalKg))
            const isHeadOfFifo = headBySku.get(rec.rawMaterialSku) === rec.lotNo

            const cabBalances = reconciledLotCabinets.get(rec.lotNo)
            const activeCabinetCodes = cabBalances
                ? Array.from(cabBalances.entries())
                      .filter(([, kg]) => kg > 0)
                      .map(([cab]) => cab)
                : []
            const historicalCabinetCodes = rec.coldPutAways.map(
                (pa) => pa.cabinetCode,
            )
            const cabinetCodes =
                activeCabinetCodes.length > 0
                    ? activeCabinetCodes
                    : historicalCabinetCodes

            if (isHeadOfFifo) {
                for (const cab of cabinetCodes) {
                    if (!cabinetHeadLot.has(cab)) {
                        cabinetHeadLot.set(cab, rec.lotNo)
                    }
                }
            }

            return {
                ...rec,
                putAwayTotalKg,
                unstoredKg,
                cabinetCodes: Array.from(new Set(cabinetCodes)),
                isHeadOfFifo,
            }
        })

        const cabinetSummaries = cabinets.map((cab) => ({
            ...cab,
            storedKg: cabinetStored.get(cab.code) ?? 0,
            activeLotCount: cabinetLotSets.get(cab.code)?.size ?? 0,
            headOfFifoLotNo: cabinetHeadLot.get(cab.code) ?? null,
        }))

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
