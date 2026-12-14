import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ConflictError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parseOptionalJsonBody,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    assertTankCapacityTx,
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'
import {
    resolveFinishGoodForLotTx,
    TANK_PUT_AWAY_INCLUDE,
} from '@/lib/domain/store-fg'
import {
    CreateTankPutAwaySchema,
    DeleteTankPutAwaySchema,
    UpdateTankPutAwaySchema,
} from '@/lib/validators/store'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const url = new URL(req.url)
        const tankCode = url.searchParams.get('tankCode')?.trim() || undefined

        const [
            tanks,
            tankPutAways,
            consolidationSources,
            consolidations,
            packaging,
            finishGoods,
        ] = await Promise.all([
            prisma.tank.findMany({ orderBy: { code: 'asc' } }),
            prisma.tankPutAway.findMany({
                where: tankCode ? { tankCode } : undefined,
                include: TANK_PUT_AWAY_INCLUDE,
                orderBy: [{ at: 'desc' }, { lotNo: 'desc' }],
            }),
            prisma.consolidationSource.findMany({
                select: { tankCode: true, kg: true, lotNo: true },
            }),
            prisma.consolidation.findMany({
                select: {
                    clLotNo: true,
                    destTankCode: true,
                    outputKg: true,
                    remainingKg: true,
                },
            }),
            prisma.packaging.findMany({
                select: { tankCode: true, netKg: true },
            }),
            prisma.finishGood.findMany({
                orderBy: [{ endedAt: 'desc' }, { batchNo: 'desc' }],
                include: {
                    batch: {
                        select: {
                            batchNo: true,
                            batchDate: true,
                            batchType: true,
                            tankCode: true,
                        },
                    },
                },
            }),
        ])

        const balanceByTank = new Map<string, number>()
        const addDelta = (code: string, delta: number) => {
            balanceByTank.set(
                code,
                round3((balanceByTank.get(code) ?? 0) + delta),
            )
        }

        const allPutAways = tankCode
            ? await prisma.tankPutAway.findMany({
                  select: { lotNo: true, tankCode: true, kg: true },
              })
            : tankPutAways

        for (const tpa of allPutAways) {
            addDelta(tpa.tankCode, Number(tpa.kg))
        }
        for (const cs of consolidationSources) {
            addDelta(cs.tankCode, -Number(cs.kg))
        }
        for (const cl of consolidations) {
            addDelta(cl.destTankCode, Number(cl.outputKg))
        }
        for (const pkg of packaging) {
            addDelta(pkg.tankCode, -Number(pkg.netKg))
        }

        const putAwayLotSet = new Set(allPutAways.map((t) => t.lotNo))
        const finishGoodByBatch = new Map(
            finishGoods.map((fg) => [fg.batchNo, fg]),
        )

        const enrichedTanks = tanks.map((tank) => {
            const capacityKg = round3(Number(tank.capacityKg))
            const currentKg = Math.max(0, balanceByTank.get(tank.code) ?? 0)
            const utilizationPct =
                capacityKg > 0
                    ? Math.min(100, Math.round((currentKg / capacityKg) * 100))
                    : 0
            const activeClCount = consolidations.filter(
                (cl) =>
                    cl.destTankCode === tank.code && Number(cl.remainingKg) > 0,
            ).length
            return {
                ...tank,
                capacityKg,
                currentKg,
                availableKg: Math.max(0, round3(capacityKg - currentKg)),
                utilizationPct,
                activeClCount,
            }
        })

        const enrichedPutAways = tankPutAways.map((tpa) => {
            const batchNo = tpa.lotNo.startsWith('FG-')
                ? tpa.lotNo.slice(3)
                : tpa.lotNo
            const fg = finishGoodByBatch.get(batchNo) ?? null
            return {
                ...tpa,
                finishGood: fg,
            }
        })

        const availableFinishGoods = finishGoods
            .filter(
                (fg) =>
                    Number(fg.oilKg) > 0 &&
                    !putAwayLotSet.has(`FG-${fg.batchNo}`),
            )
            .map((fg) => ({
                ...fg,
                lotNo: `FG-${fg.batchNo}`,
            }))

        return apiOk({
            tanks: enrichedTanks,
            tankPutAways: enrichedPutAways,
            availableFinishGoods,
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
        const parsed = CreateTankPutAwaySchema.parse(raw)
        const ip = getClientIp(req)
        const putAwayKg = round3(parsed.kg)

        const created = await prisma.$transaction(async (tx) => {
            const finishGood = await resolveFinishGoodForLotTx(tx, parsed.lotNo)

            const duplicate = await tx.tankPutAway.findUnique({
                where: { lotNo: parsed.lotNo },
                select: { lotNo: true },
            })
            if (duplicate) {
                throw new ConflictError(
                    `Tank put-away for lot ${parsed.lotNo} already exists`,
                    'CONFLICT',
                    { lotNo: parsed.lotNo },
                )
            }

            assertTimestampChain([
                {
                    label: `tankPutAway.at >= finishGood.endedAt (${parsed.lotNo})`,
                    before: finishGood.endedAt,
                    after: parsed.at,
                },
            ])

            const tank = await tx.tank.findUnique({
                where: { code: parsed.tankCode },
            })
            if (!tank) {
                throw new NotFoundError(`Tank ${parsed.tankCode} not found`, {
                    tankCode: parsed.tankCode,
                })
            }
            if (!tank.active) {
                throw new BadRequestError(
                    `Tank ${parsed.tankCode} is inactive and cannot accept put-aways`,
                    'TANK_INACTIVE',
                    { tankCode: parsed.tankCode },
                )
            }

            const saved = await tx.tankPutAway.create({
                data: {
                    lotNo: parsed.lotNo,
                    at: parsed.at,
                    tankCode: parsed.tankCode,
                    kg: putAwayKg,
                },
                include: TANK_PUT_AWAY_INCLUDE,
            })

            await assertTankCapacityTx(tx, parsed.tankCode)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'TankPutAway',
                entityId: parsed.lotNo,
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
        const parsed = UpdateTankPutAwaySchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.tankPutAway.findUnique({
                where: { lotNo: parsed.lotNo },
                include: TANK_PUT_AWAY_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(
                    `Tank put-away ${parsed.lotNo} not found`,
                )
            }

            const finishGood = await resolveFinishGoodForLotTx(tx, parsed.lotNo)

            const nextAt = parsed.at ?? existing.at
            const nextTankCode = parsed.tankCode ?? existing.tankCode
            const nextKg =
                parsed.kg !== undefined
                    ? round3(parsed.kg)
                    : round3(Number(existing.kg))

            if (existing.consolidationSource) {
                if (
                    nextTankCode !== existing.tankCode ||
                    Math.abs(nextKg - round3(Number(existing.kg))) > 0.001
                ) {
                    throw new DomainError(
                        409,
                        'DOWNSTREAM_DEPENDENCY_EXISTS',
                        `Cannot change tank or weight of ${parsed.lotNo} because Consolidation ${existing.consolidationSource.clLotNo} references it`,
                        {
                            entityType: 'TANK_PUT_AWAY',
                            id: parsed.lotNo,
                            dependencies: {
                                clLotNo: existing.consolidationSource.clLotNo,
                            },
                        },
                    )
                }

                if (existing.consolidationSource.consolidation) {
                    assertTimestampChain([
                        {
                            label: `consolidation.consolidatedAt >= tankPutAway.at (${parsed.lotNo})`,
                            before: nextAt,
                            after: existing.consolidationSource.consolidation
                                .consolidatedAt,
                        },
                    ])
                }
            }

            assertTimestampChain([
                {
                    label: `tankPutAway.at >= finishGood.endedAt (${parsed.lotNo})`,
                    before: finishGood.endedAt,
                    after: nextAt,
                },
            ])

            if (nextTankCode !== existing.tankCode) {
                const tank = await tx.tank.findUnique({
                    where: { code: nextTankCode },
                })
                if (!tank) {
                    throw new NotFoundError(`Tank ${nextTankCode} not found`)
                }
                if (!tank.active) {
                    throw new BadRequestError(
                        `Tank ${nextTankCode} is inactive and cannot accept put-aways`,
                        'TANK_INACTIVE',
                        { tankCode: nextTankCode },
                    )
                }
            }

            const saved = await tx.tankPutAway.update({
                where: { lotNo: parsed.lotNo },
                data: {
                    at: nextAt,
                    tankCode: nextTankCode,
                    kg: nextKg,
                },
                include: TANK_PUT_AWAY_INCLUDE,
            })

            await assertTankCapacityTx(tx, nextTankCode)
            if (nextTankCode !== existing.tankCode) {
                await assertTankCapacityTx(tx, existing.tankCode)
            }

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'TankPutAway',
                entityId: parsed.lotNo,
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

export async function DELETE(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const url = new URL(req.url)
        const queryLotNo = url.searchParams.get('lotNo')?.trim()
        const raw = await parseOptionalJsonBody(req)
        const parsed = DeleteTankPutAwaySchema.parse(raw)
        const lotNo = queryLotNo || parsed.lotNo

        if (!lotNo) {
            throw new BadRequestError(
                'Tank put-away lotNo is required',
                'INVALID_ID',
            )
        }

        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.tankPutAway.findUnique({
                where: { lotNo },
                include: TANK_PUT_AWAY_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Tank put-away ${lotNo} not found`)
            }

            if (existing.consolidationSource) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot delete TankPutAway ${lotNo} because ConsolidationSource (${existing.consolidationSource.clLotNo}) references it`,
                    {
                        entityType: 'TANK_PUT_AWAY',
                        id: lotNo,
                        dependencies: {
                            consolidationSources: 1,
                            clLotNo: existing.consolidationSource.clLotNo,
                        },
                    },
                )
            }

            await tx.tankPutAway.delete({ where: { lotNo } })
            await assertTankCapacityTx(tx, existing.tankCode)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'TankPutAway',
                entityId: lotNo,
                before: existing,
                reason: parsed.reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, lotNo })
    } catch (err) {
        return handleApiError(err)
    }
}
