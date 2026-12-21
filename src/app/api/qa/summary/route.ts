import { QaResult, QaStage } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import {
    computeWeightedCoaMetrics,
    pickEffectiveInspection,
    round2,
} from '@/lib/domain/coa'
import { evaluateQaInspectionResult } from '@/lib/domain/qa'

const BANGKOK_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
})

function getBangkokWeekStart(date: Date): string {
    const bangkokYmd = BANGKOK_DATE_FORMATTER.format(date) // YYYY-MM-DD
    const [y, m, d] = bangkokYmd.split('-').map(Number)
    const utcMidnight = new Date(Date.UTC(y, m - 1, d))
    const dayOfWeek = utcMidnight.getUTCDay() // 0=Sun..6=Sat
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
    utcMidnight.setUTCDate(utcMidnight.getUTCDate() + diffToMonday)
    return utcMidnight.toISOString().slice(0, 10)
}

function averageMetric(values: Array<number | null>): number | null {
    const nums = values.filter((v): v is number => v !== null)
    if (nums.length === 0) return null
    const sum = nums.reduce((acc, val) => acc + val, 0)
    return round2(sum / nums.length)
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'read')

        const [
            inspections,
            finishGoods,
            consolidations,
            consolidationSources,
            cracklingLots,
            pendingCoaDeliveries,
            activeSpecs,
            totalCoaCount,
        ] = await Promise.all([
            prisma.qaInspection.findMany({
                orderBy: [{ inspectedAt: 'asc' }, { id: 'asc' }],
            }),
            prisma.finishGood.findMany({
                orderBy: [{ endedAt: 'desc' }, { batchNo: 'desc' }],
            }),
            prisma.consolidation.findMany({
                orderBy: [{ consolidatedAt: 'desc' }, { clLotNo: 'desc' }],
            }),
            prisma.consolidationSource.findMany({
                orderBy: [{ clLotNo: 'asc' }, { lotNo: 'asc' }],
            }),
            prisma.cracklingLot.findMany({
                orderBy: [{ collectedAt: 'desc' }, { ckLotNo: 'desc' }],
                include: {
                    product: { select: { sku: true, name: true } },
                },
            }),
            prisma.delivery.findMany({
                where: {
                    coaCertificates: { none: { status: { not: 'VOID' } } },
                },
                orderBy: [{ deliveryDate: 'desc' }, { deliveryNo: 'desc' }],
                include: {
                    customer: { select: { code: true, name: true } },
                    salesOrder: {
                        select: {
                            soNumber: true,
                            customerPoRef: true,
                            lines: {
                                select: {
                                    productSku: true,
                                    product: {
                                        select: { sku: true, name: true },
                                    },
                                },
                            },
                        },
                    },
                    items: {
                        include: {
                            packaging: {
                                select: {
                                    packageNo: true,
                                    clLotNo: true,
                                    netKg: true,
                                },
                            },
                            cracklingLot: {
                                select: {
                                    ckLotNo: true,
                                    productSku: true,
                                },
                            },
                        },
                    },
                },
            }),
            prisma.qaSpec.findMany({
                where: { active: true },
                orderBy: [{ specCode: 'asc' }, { specVersion: 'desc' }],
            }),
            prisma.coaCertificate.count(),
        ])

        const inspectedPostProdLots = new Set(
            inspections
                .filter((i) => i.stage === QaStage.POST_PRODUCTION)
                .map((i) => i.lotNo),
        )
        const inspectedCracklingLots = new Set(
            inspections
                .filter((i) => i.stage === QaStage.CRACKLING)
                .map((i) => i.lotNo),
        )

        const pendingFinishGoods = finishGoods
            .filter((fg) => !inspectedPostProdLots.has(`FG-${fg.batchNo}`))
            .map((fg) => ({
                batchNo: fg.batchNo,
                fgLotNo: `FG-${fg.batchNo}`,
                startedAt: fg.startedAt,
                endedAt: fg.endedAt,
                oilKg: Number(fg.oilKg),
                cracklingKg: Number(fg.cracklingKg),
            }))

        const postProdByLot = new Map<string, typeof inspections>()
        for (const row of inspections) {
            if (row.stage !== QaStage.POST_PRODUCTION) continue
            const list = postProdByLot.get(row.lotNo) ?? []
            list.push(row)
            postProdByLot.set(row.lotNo, list)
        }
        const effectivePostProdByLot = new Map<string, (typeof inspections)[number]>()
        for (const [lotNo, rows] of postProdByLot.entries()) {
            const eff = pickEffectiveInspection(rows)
            if (eff) {
                const matched = rows.find((r) => r.id === eff.id)
                if (matched) effectivePostProdByLot.set(lotNo, matched)
            }
        }

        const postClByLot = new Map<string, typeof inspections>()
        for (const row of inspections) {
            if (row.stage !== QaStage.POST_CONSOLIDATION) continue
            const list = postClByLot.get(row.lotNo) ?? []
            list.push(row)
            postClByLot.set(row.lotNo, list)
        }
        const effectivePostClByLot = new Map<string, (typeof inspections)[number]>()
        for (const [lotNo, rows] of postClByLot.entries()) {
            const eff = pickEffectiveInspection(rows)
            if (eff) {
                const matched = rows.find((r) => r.id === eff.id)
                if (matched) effectivePostClByLot.set(lotNo, matched)
            }
        }

        const sourcesByCl = new Map<string, typeof consolidationSources>()
        for (const src of consolidationSources) {
            const list = sourcesByCl.get(src.clLotNo) ?? []
            list.push(src)
            sourcesByCl.set(src.clLotNo, list)
        }

        const activeOilSpec =
            activeSpecs.find((s) => s.specCode === 'FG-OIL') ?? {
                id: 0,
                specCode: 'FG-OIL',
                specVersion: 1,
                stage: QaStage.POST_PRODUCTION,
                maxFfaPct: 5.0,
                maxMcPct: 2.0,
                maxMoisturePct: null,
                active: true,
            }

        const pendingConsolidations: Array<{
            clLotNo: string
            consolidatedAt: Date
            destTankCode: string
            outputKg: number
            remainingKg: number
        }> = []

        const consolidationAverages: Array<{
            clLotNo: string
            consolidatedAt: Date
            destTankCode: string
            outputKg: number
            remainingKg: number
            ffaPct: number | null
            mcPct: number | null
            specCode: string
            specVersion: number
            result: QaResult
            sourceCount: number
            sourceMethod?: 'LAB_TEST' | 'WEIGHTED_AVG'
            inspectionId?: number
        }> = []

        for (const cl of consolidations) {
            const sources = sourcesByCl.get(cl.clLotNo) ?? []
            const effPostCl = effectivePostClByLot.get(cl.clLotNo)
            if (effPostCl) {
                consolidationAverages.push({
                    clLotNo: cl.clLotNo,
                    consolidatedAt: cl.consolidatedAt,
                    destTankCode: cl.destTankCode,
                    outputKg: Number(cl.outputKg),
                    remainingKg: Number(cl.remainingKg),
                    ffaPct:
                        effPostCl.ffaPct != null
                            ? Number(effPostCl.ffaPct)
                            : null,
                    mcPct:
                        effPostCl.mcPct != null
                            ? Number(effPostCl.mcPct)
                            : null,
                    specCode: effPostCl.specCode,
                    specVersion: effPostCl.specVersion,
                    result: effPostCl.result,
                    sourceCount: sources.length,
                    sourceMethod: 'LAB_TEST',
                    inspectionId: effPostCl.id,
                })
                continue
            }

            const weightedInputs = sources.map((src) => {
                const eff = effectivePostProdByLot.get(src.lotNo)
                return {
                    kg: Number(src.kg),
                    ffaPct: eff?.ffaPct != null ? Number(eff.ffaPct) : null,
                    mcPct: eff?.mcPct != null ? Number(eff.mcPct) : null,
                }
            })

            const hasAnySourceMetric = weightedInputs.some(
                (w) =>
                    w.kg > 0 && (w.ffaPct !== null || w.mcPct !== null),
            )
            if (hasAnySourceMetric) {
                const weighted = computeWeightedCoaMetrics(weightedInputs)
                if (weighted.ffaPct !== null && weighted.mcPct !== null) {
                    const result = evaluateQaInspectionResult(activeOilSpec, {
                        stage: QaStage.POST_CONSOLIDATION,
                        ffaPct: weighted.ffaPct,
                        mcPct: weighted.mcPct,
                        moisturePct: null,
                    })
                    consolidationAverages.push({
                        clLotNo: cl.clLotNo,
                        consolidatedAt: cl.consolidatedAt,
                        destTankCode: cl.destTankCode,
                        outputKg: Number(cl.outputKg),
                        remainingKg: Number(cl.remainingKg),
                        ffaPct: weighted.ffaPct,
                        mcPct: weighted.mcPct,
                        specCode: activeOilSpec.specCode,
                        specVersion: activeOilSpec.specVersion,
                        result,
                        sourceCount: sources.length,
                        sourceMethod: 'WEIGHTED_AVG',
                    })
                    continue
                }
            }

            pendingConsolidations.push({
                clLotNo: cl.clLotNo,
                consolidatedAt: cl.consolidatedAt,
                destTankCode: cl.destTankCode,
                outputKg: Number(cl.outputKg),
                remainingKg: Number(cl.remainingKg),
            })
        }

        const pendingCracklingLots = cracklingLots
            .filter((ck) => !inspectedCracklingLots.has(ck.ckLotNo))
            .map((ck) => ({
                ckLotNo: ck.ckLotNo,
                collectedAt: ck.collectedAt,
                productSku: ck.productSku,
                productName: ck.product?.name ?? ck.productSku,
                remainingKg: Number(ck.remainingKg),
            }))

        const totalInspections = inspections.length
        const passCount = inspections.filter(
            (i) => i.result === QaResult.PASS,
        ).length
        const failCount = totalInspections - passCount
        const retestCount = inspections.filter(
            (i) => i.retestOfId !== null,
        ).length
        const passRatePct =
            totalInspections > 0
                ? round2((passCount / totalInspections) * 100)
                : null

        const avgFfaPct = averageMetric(
            inspections.map((i) =>
                i.ffaPct != null ? Number(i.ffaPct) : null,
            ),
        )
        const avgMcPct = averageMetric(
            inspections.map((i) => (i.mcPct != null ? Number(i.mcPct) : null)),
        )
        const avgMoisturePct = averageMetric(
            inspections.map((i) =>
                i.moisturePct != null ? Number(i.moisturePct) : null,
            ),
        )

        // Weekly trend series (Asia/Bangkok week Monday)
        const weeklyMap = new Map<
            string,
            {
                week: string
                ffaValues: number[]
                mcValues: number[]
                moistureValues: number[]
                inspectionCount: number
                passCount: number
                failCount: number
            }
        >()

        for (const row of inspections) {
            const week = getBangkokWeekStart(new Date(row.inspectedAt))
            let bucket = weeklyMap.get(week)
            if (!bucket) {
                bucket = {
                    week,
                    ffaValues: [],
                    mcValues: [],
                    moistureValues: [],
                    inspectionCount: 0,
                    passCount: 0,
                    failCount: 0,
                }
                weeklyMap.set(week, bucket)
            }
            bucket.inspectionCount += 1
            if (row.result === QaResult.PASS) {
                bucket.passCount += 1
            } else {
                bucket.failCount += 1
            }
            if (row.ffaPct != null) bucket.ffaValues.push(Number(row.ffaPct))
            if (row.mcPct != null) bucket.mcValues.push(Number(row.mcPct))
            if (row.moisturePct != null)
                bucket.moistureValues.push(Number(row.moisturePct))
        }

        const weeklyTrends = Array.from(weeklyMap.values())
            .sort((a, b) => a.week.localeCompare(b.week))
            .map((b) => ({
                week: b.week,
                avgFfaPct: averageMetric(b.ffaValues),
                avgMcPct: averageMetric(b.mcValues),
                avgMoisturePct: averageMetric(b.moistureValues),
                inspectionCount: b.inspectionCount,
                passCount: b.passCount,
                failCount: b.failCount,
            }))

        const lotTrends = inspections.slice(-30).map((i) => ({
            id: i.id,
            lotNo: i.lotNo,
            stage: i.stage,
            inspectedAt: i.inspectedAt,
            ffaPct: i.ffaPct != null ? round2(Number(i.ffaPct)) : null,
            mcPct: i.mcPct != null ? round2(Number(i.mcPct)) : null,
            moisturePct:
                i.moisturePct != null ? round2(Number(i.moisturePct)) : null,
            result: i.result,
            isRetest: i.retestOfId !== null,
        }))

        return apiOk({
            kpis: {
                totalInspections,
                passCount,
                failCount,
                passRatePct,
                retestCount,
                pendingQueueCount:
                    pendingFinishGoods.length + pendingCracklingLots.length,
                pendingPostConsolidationCount: pendingConsolidations.length,
                pendingCoaCount: pendingCoaDeliveries.length,
                totalCoaCount,
                avgFfaPct,
                avgMcPct,
                avgMoisturePct,
            },
            pendingQueue: {
                finishGoods: pendingFinishGoods,
                consolidations: pendingConsolidations,
                cracklingLots: pendingCracklingLots,
            },
            consolidationAverages,
            pendingCoaDeliveries,
            activeSpecs,
            weeklyTrends,
            lotTrends,
        })
    } catch (err) {
        return handleApiError(err)
    }
}
