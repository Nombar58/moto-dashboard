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
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    assertTankCapacityTx,
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'
import {
    assertActiveTankTx,
    assertFinishGoodDownstreamConsistencyTx,
    BATCH_INCLUDE,
    computeBatchYieldMetrics,
    getMaxIssuedAt,
} from '@/lib/domain/production'
import { nextDocumentNo } from '@/lib/domain/sequence'
import { BackdatedRecordingSchema } from '@/lib/validators/production'

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const raw = await parseJsonBody(req)
        const parsed = BackdatedRecordingSchema.parse(raw)
        const ip = getClientIp(req)

        const result = await prisma.$transaction(async (tx) => {
            const existing = await tx.batch.findUnique({
                where: { batchNo: parsed.batchNo },
                include: BATCH_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Batch ${parsed.batchNo} not found`, {
                    batchNo: parsed.batchNo,
                })
            }

            const now = new Date()
            const timestampChecks = []
            const maxIssuedAt = getMaxIssuedAt(
                existing.requisition?.issues ?? [],
            )
            if (maxIssuedAt) {
                timestampChecks.push({
                    label: 'startedAt >= max(requisitionIssues.issuedAt)',
                    before: maxIssuedAt,
                    after: parsed.startedAt,
                })
            }
            timestampChecks.push(
                {
                    label: 'endedAt >= startedAt',
                    before: parsed.startedAt,
                    after: parsed.endedAt,
                },
                {
                    label: 'filteredAt >= endedAt',
                    before: parsed.endedAt,
                    after: parsed.filteredAt,
                },
                {
                    label: 'filteredAt <= now',
                    before: parsed.filteredAt,
                    after: now,
                },
            )
            assertTimestampChain(timestampChecks)

            const oilKg = round3(parsed.oilKg)
            const cracklingKg = round3(parsed.cracklingKg)
            const recordedAt = new Date()
            const reason =
                parsed.reason ?? 'Backdated paper production recording'

            await assertFinishGoodDownstreamConsistencyTx(tx, {
                batchNo: parsed.batchNo,
                startedAt: parsed.startedAt,
                endedAt: parsed.endedAt,
                oilKg,
                cracklingKg,
            })

            const updatedBatch = await tx.batch.update({
                where: { batchNo: parsed.batchNo },
                data: {
                    startedAt: parsed.startedAt,
                    endedAt: parsed.endedAt,
                    isBackdated: true,
                    recordedAt,
                    ...(parsed.hotOilTempC !== undefined
                        ? { hotOilTempC: parsed.hotOilTempC }
                        : {}),
                    ...(parsed.renderingTempC !== undefined
                        ? { renderingTempC: parsed.renderingTempC }
                        : {}),
                    ...(parsed.note !== undefined ? { note: parsed.note } : {}),
                },
                include: BATCH_INCLUDE,
            })

            const finishGood = await tx.finishGood.upsert({
                where: { batchNo: parsed.batchNo },
                create: {
                    batchNo: parsed.batchNo,
                    startedAt: parsed.startedAt,
                    endedAt: parsed.endedAt,
                    oilKg,
                    cracklingKg,
                },
                update: {
                    startedAt: parsed.startedAt,
                    endedAt: parsed.endedAt,
                    oilKg,
                    cracklingKg,
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Batch',
                entityId: parsed.batchNo,
                before: existing,
                after: updatedBatch,
                reason,
                ipAddress: ip,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: existing.finishGood
                    ? AuditAction.UPDATE
                    : AuditAction.CREATE,
                entityType: 'FinishGood',
                entityId: parsed.batchNo,
                before: existing.finishGood ?? undefined,
                after: finishGood,
                reason,
                ipAddress: ip,
            })

            let tankPutAway = null
            if (parsed.tankPutAway) {
                const fgLotNo = `FG-${parsed.batchNo}`
                const putAwayAt = parsed.tankPutAway.at ?? parsed.filteredAt
                const putAwayKg = round3(parsed.tankPutAway.kg ?? oilKg)

                if (putAwayKg <= 0) {
                    throw new BadRequestError(
                        'Tank put-away kg must be greater than 0',
                        'INVALID_QUANTITY',
                        { putAwayKg },
                    )
                }

                if (putAwayKg > oilKg + 0.001) {
                    throw new BadRequestError(
                        `Tank put-away kg (${putAwayKg} kg) cannot exceed recorded oilKg (${oilKg} kg)`,
                        'INVALID_QUANTITY',
                        { putAwayKg, oilKg },
                    )
                }

                assertTimestampChain([
                    {
                        label: `tankPutAway.at >= endedAt (${fgLotNo})`,
                        before: parsed.endedAt,
                        after: putAwayAt,
                    },
                    {
                        label: `tankPutAway.at <= now (${fgLotNo})`,
                        before: putAwayAt,
                        after: now,
                    },
                ])

                await assertActiveTankTx(
                    tx,
                    parsed.tankPutAway.tankCode,
                    'accept put-aways',
                )

                const duplicatePutAway = await tx.tankPutAway.findUnique({
                    where: { lotNo: fgLotNo },
                    select: { lotNo: true },
                })
                if (duplicatePutAway) {
                    throw new ConflictError(
                        `Tank put-away for ${fgLotNo} already exists`,
                        'CONFLICT',
                        { lotNo: fgLotNo },
                    )
                }

                tankPutAway = await tx.tankPutAway.create({
                    data: {
                        lotNo: fgLotNo,
                        at: putAwayAt,
                        tankCode: parsed.tankPutAway.tankCode,
                        kg: putAwayKg,
                    },
                })

                await assertTankCapacityTx(tx, parsed.tankPutAway.tankCode)

                await writeAuditLog(tx, {
                    userId: session.userId,
                    action: AuditAction.CREATE,
                    entityType: 'TankPutAway',
                    entityId: fgLotNo,
                    after: tankPutAway,
                    reason,
                    ipAddress: ip,
                })
            }

            let cracklingLot = null
            if (parsed.crackling) {
                const ckKg = round3(parsed.crackling.kg ?? cracklingKg)
                if (ckKg <= 0) {
                    throw new BadRequestError(
                        'Crackling lot kg must be greater than 0',
                        'INVALID_QUANTITY',
                        { ckKg },
                    )
                }

                const existingBatchCkSources = await tx.cracklingSource.findMany({
                    where: { batchNo: parsed.batchNo },
                })
                const usedElsewhere = round3(
                    existingBatchCkSources.reduce(
                        (sum, s) => sum + Number(s.kg),
                        0,
                    ),
                )
                const availableCracklingKg = round3(cracklingKg - usedElsewhere)
                if (ckKg > availableCracklingKg + 0.001) {
                    throw new DomainError(
                        409,
                        'INSUFFICIENT_STOCK',
                        `Crackling allocation (${ckKg} kg) exceeds available crackling (${Math.max(0, availableCracklingKg)} kg) for batch ${parsed.batchNo}`,
                        {
                            batchNo: parsed.batchNo,
                            requestedKg: ckKg,
                            availableKg: Math.max(0, availableCracklingKg),
                        },
                    )
                }

                if (parsed.crackling.ckLotNo) {
                    const existingCk = await tx.cracklingLot.findUnique({
                        where: { ckLotNo: parsed.crackling.ckLotNo },
                    })
                    if (!existingCk) {
                        throw new NotFoundError(
                            `Crackling lot ${parsed.crackling.ckLotNo} not found`,
                            { ckLotNo: parsed.crackling.ckLotNo },
                        )
                    }

                    const duplicateBatchOnLot = existingBatchCkSources.some(
                        (s) => s.ckLotNo === existingCk.ckLotNo,
                    )
                    if (duplicateBatchOnLot) {
                        throw new ConflictError(
                            `Batch ${parsed.batchNo} is already a source on crackling lot ${existingCk.ckLotNo}`,
                            'DUPLICATE_SOURCE',
                            {
                                ckLotNo: existingCk.ckLotNo,
                                batchNo: parsed.batchNo,
                            },
                        )
                    }

                    assertTimestampChain([
                        {
                            label: `cracklingLot.collectedAt >= endedAt (${existingCk.ckLotNo})`,
                            before: parsed.endedAt,
                            after: existingCk.collectedAt,
                        },
                    ])

                    await tx.cracklingSource.create({
                        data: {
                            ckLotNo: existingCk.ckLotNo,
                            batchNo: parsed.batchNo,
                            kg: ckKg,
                        },
                    })

                    cracklingLot = await tx.cracklingLot.update({
                        where: { ckLotNo: existingCk.ckLotNo },
                        data: {
                            remainingKg: round3(
                                Number(existingCk.remainingKg) + ckKg,
                            ),
                        },
                    })

                    await writeAuditLog(tx, {
                        userId: session.userId,
                        action: AuditAction.UPDATE,
                        entityType: 'CracklingLot',
                        entityId: existingCk.ckLotNo,
                        before: existingCk,
                        after: cracklingLot,
                        reason,
                        ipAddress: ip,
                    })
                } else {
                    const collectedAt =
                        parsed.crackling.collectedAt ?? parsed.endedAt
                    assertTimestampChain([
                        {
                            label: 'crackling.collectedAt >= endedAt',
                            before: parsed.endedAt,
                            after: collectedAt,
                        },
                        {
                            label: 'crackling.collectedAt <= now',
                            before: collectedAt,
                            after: now,
                        },
                    ])

                    const productSku =
                        parsed.crackling.productSku ?? 'CRACKLING'
                    const product = await tx.product.findUnique({
                        where: { sku: productSku },
                        select: { sku: true },
                    })
                    if (!product) {
                        throw new NotFoundError(
                            `Product SKU ${productSku} not found`,
                            { productSku },
                        )
                    }

                    const ckLotNo = await nextDocumentNo(tx, 'CK', collectedAt)
                    cracklingLot = await tx.cracklingLot.create({
                        data: {
                            ckLotNo,
                            collectedAt,
                            productSku,
                            remainingKg: ckKg,
                        },
                    })

                    await tx.cracklingSource.create({
                        data: {
                            ckLotNo,
                            batchNo: parsed.batchNo,
                            kg: ckKg,
                        },
                    })

                    await writeAuditLog(tx, {
                        userId: session.userId,
                        action: AuditAction.CREATE,
                        entityType: 'CracklingLot',
                        entityId: ckLotNo,
                        after: cracklingLot,
                        reason,
                        ipAddress: ip,
                    })
                }
            }

            const metrics = computeBatchYieldMetrics({
                issues: updatedBatch.requisition?.issues ?? [],
                returns: updatedBatch.requisition?.returns ?? [],
                oilKg,
            })

            return {
                batch: updatedBatch,
                finishGood,
                tankPutAway,
                cracklingLot,
                filteredAt: parsed.filteredAt,
                ...metrics,
            }
        })

        return apiOk(result)
    } catch (err) {
        return handleApiError(err)
    }
}
