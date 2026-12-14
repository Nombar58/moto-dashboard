import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BatchOilSource, BatchType, PackagingTypeCode, QaResult, QaStage } from '@prisma/client'
import {
    getSharedIntegrationPrisma,
    resetSharedIntegrationHarness,
} from './helpers/in-memory-prisma'
import { nextDocumentNo } from '@/lib/domain/sequence'
import { simulateBackwardMrp } from '@/lib/domain/mrp'
import {
    allocateOilFifoTx,
    assertDeliverySingleType,
    assertTankCapacityTx,
    assertTimestampChain,
    DomainError,
    issueRmStrictFifoTx,
    round3,
} from '@/lib/domain/fifo'
import { resolveCoaMetricsTx, round2 } from '@/lib/domain/coa'
import { evaluateQaInspectionResult } from '@/lib/domain/qa'
import { traceBackward, traceForward } from '@/lib/domain/traceability'

vi.mock('@/lib/db', async () => {
    const { getSharedIntegrationPrisma } = await import('./helpers/in-memory-prisma')
    return { prisma: getSharedIntegrationPrisma() }
})

describe('Integration: Full 10-Stage Traceability Lifecycle', () => {
    beforeEach(async () => {
        await resetSharedIntegrationHarness()
    })

    it('executes SO -> PLAN -> RCV/RM -> ColdPutAway -> BT/RQ -> FIFO Issue -> Backdated FG+CK -> QA -> TankPutAway -> CL -> Oil FIFO PK -> DN -> Weighted COA with full forward/backward trace', async () => {
        const prisma = getSharedIntegrationPrisma()
        const users = (await resetSharedIntegrationHarness()).users

        // Chronological timestamps (Asia/Bangkok +07:00, all <= 2026-12-14)
        const orderDate = new Date('2026-12-10T01:00:00.000Z')
        const targetDeliveryDate = new Date('2026-12-13T09:00:00.000Z')
        const planDate = new Date('2026-12-10T01:30:00.000Z')
        const receivedAt = new Date('2026-12-10T02:00:00.000Z')
        const coldPutAwayAt = new Date('2026-12-10T03:00:00.000Z')

        const bt1Date = new Date('2026-12-11T00:00:00.000Z')
        const rq1RequestedAt = new Date('2026-12-11T01:00:00.000Z')
        const rq1IssuedAt = new Date('2026-12-11T01:30:00.000Z')
        const bt1StartedAt = new Date('2026-12-11T02:00:00.000Z')
        const bt1EndedAt = new Date('2026-12-11T03:30:00.000Z')
        const fg1QaAt = new Date('2026-12-11T04:00:00.000Z')
        const fg1TankAt = new Date('2026-12-11T04:15:00.000Z')

        const bt2Date = new Date('2026-12-11T00:00:00.000Z')
        const rq2RequestedAt = new Date('2026-12-11T03:45:00.000Z')
        const rq2IssuedAt = new Date('2026-12-11T04:00:00.000Z')
        const bt2StartedAt = new Date('2026-12-11T04:30:00.000Z')
        const bt2EndedAt = new Date('2026-12-11T06:00:00.000Z')
        const fg2QaAt = new Date('2026-12-11T06:30:00.000Z')
        const fg2TankAt = new Date('2026-12-11T06:45:00.000Z')

        const ckCollectedAt = new Date('2026-12-11T06:30:00.000Z')
        const ckQaAt = new Date('2026-12-11T07:00:00.000Z')

        const consolidatedAt = new Date('2026-12-12T02:00:00.000Z')
        const packagedAt = new Date('2026-12-12T04:00:00.000Z')
        const deliveryDate = new Date('2026-12-13T02:00:00.000Z')
        const dispatchedAt = new Date('2026-12-13T03:00:00.000Z')
        const coaIssuedAt = new Date('2026-12-13T04:00:00.000Z')

        // Stage 1: Sales Order (SO)
        const soNumber = await prisma.$transaction(async (tx) => {
            const no = await nextDocumentNo(tx, 'SO', orderDate)
            await tx.salesOrder.create({
                data: {
                    soNumber: no,
                    customerCode: 'CUS-001',
                    orderDate,
                    targetDeliveryDate,
                    customerPoRef: 'PO-E2E-2026-01',
                    status: 'OPEN',
                    lines: {
                        create: [
                            {
                                productSku: 'TALLOW-PREMIUM',
                                kg: 1400,
                                unitPrice: 32.5,
                            },
                        ],
                    },
                },
            })
            return no
        })
        expect(soNumber).toBe('SO-261210-01')

        // Stage 2: Backward MRP Simulation & Production Plan (PLAN)
        const mrp = simulateBackwardMrp({
            openSalesOrders: [{ soNumber, targetDeliveryDate, openOilKg: 1400 }],
            readyOilKg: 0,
            currentRmStockKg: 0,
            rawMaterialSku: 'BEEF-FAT-PREMIUM',
        })
        expect(mrp.netOilToProduceKg).toBe(1400)
        expect(mrp.estimatedBatches).toBe(1)
        expect(mrp.requiredRmKg).toBe(round3(1400 / 0.698))
        expect(mrp.rmNetShortageKg).toBe(mrp.requiredRmKg)
        expect(mrp.procurementSuggestions).toHaveLength(1)

        const planNo = await prisma.$transaction(async (tx) => {
            const no = await nextDocumentNo(tx, 'PLAN', planDate)
            await tx.productionPlan.create({
                data: {
                    planNo: no,
                    planDate,
                    targetYieldPct: 69.8,
                    status: 'CONFIRMED',
                    createdBy: users.PLANNER.id,
                    items: {
                        create: mrp.planItems.map((item) => ({
                            soNumber: item.soNumber,
                            targetDeliveryDate: item.targetDeliveryDate,
                            plannedBatchDate: item.plannedBatchDate,
                            neededOilKg: item.neededOilKg,
                            plannedRmKg: item.plannedRmKg,
                        })),
                    },
                    procurementPlans: {
                        create: mrp.procurementSuggestions.map((s) => ({
                            rawMaterialSku: s.rawMaterialSku,
                            supplierCode: 'TH-MCY',
                            expectedArrivalDate: s.expectedArrivalDate,
                            plannedKg: s.plannedKg,
                        })),
                    },
                },
            })
            return no
        })
        expect(planNo).toBe('PLAN-261210-01')

        // Stage 3: Receiving (RCV + RM + Multi-Supplier)
        const { receivingNo, rmLotNo } = await prisma.$transaction(async (tx) => {
            const rcvNo = await nextDocumentNo(tx, 'RCV', receivedAt, 3)
            const lotNo = await nextDocumentNo(tx, 'RM', receivedAt, 2)
            await tx.receiving.create({
                data: {
                    lotNo,
                    receivingNo: rcvNo,
                    receivedAt,
                    rawMaterialSku: 'BEEF-FAT-PREMIUM',
                    vehicleNo: '70-8899',
                    grossKg: 2600,
                    tareKg: 100,
                    netKg: 2500,
                    remainingKg: 2500,
                    createdBy: users.STORE.id,
                    suppliers: {
                        create: [
                            { supplierCode: 'TH-MCY', billedKg: 1500, unitPrice: 14.5 },
                            { supplierCode: 'TH-FRF', billedKg: 1000, unitPrice: 14.8 },
                        ],
                    },
                },
            })
            return { receivingNo: rcvNo, rmLotNo: lotNo }
        })
        expect(receivingNo).toBe('RCV-261210-001')
        expect(rmLotNo).toBe('RM-261210-01')

        // Stage 4: Cold Put-Away
        await prisma.$transaction(async (tx) => {
            assertTimestampChain([
                {
                    label: 'coldPutAway.at >= receiving.receivedAt',
                    before: receivedAt,
                    after: coldPutAwayAt,
                },
            ])
            await tx.coldPutAway.create({
                data: {
                    at: coldPutAwayAt,
                    lotNo: rmLotNo,
                    cabinetCode: 'CS-001',
                    kg: 2500,
                },
            })
        })

        // Stage 5 & 6: Two Requisitions + Batches + Strict RM FIFO Issues (1,500 kg + 1,000 kg)
        const { rq1No, bt1No, rq2No, bt2No } = await prisma.$transaction(async (tx) => {
            const rq1 = await nextDocumentNo(tx, 'RQ', bt1Date)
            const bt1 = await nextDocumentNo(tx, 'BT', bt1Date)
            await tx.requisition.create({
                data: {
                    requisitionNo: rq1,
                    requestedAt: rq1RequestedAt,
                    neededAt: bt1StartedAt,
                    rawMaterialSku: 'BEEF-FAT-PREMIUM',
                    kg: 1500,
                    createdBy: users.PRODUCTION.id,
                },
            })
            await tx.batch.create({
                data: {
                    batchNo: bt1,
                    batchDate: bt1Date,
                    batchType: BatchType.NORMAL,
                    requisitionNo: rq1,
                    source: BatchOilSource.UNFILTERED_BATCH,
                    tankCode: 'TANK-01',
                    createdBy: users.PRODUCTION.id,
                },
            })

            const iss1 = await issueRmStrictFifoTx(tx, {
                requisitionNo: rq1,
                round: 1,
                issuedAt: rq1IssuedAt,
                rawMaterialSku: 'BEEF-FAT-PREMIUM',
                requestedKg: 1500,
                selectedLotNo: rmLotNo,
            })
            expect(iss1).toHaveLength(1)
            expect(iss1[0].remainingAfterKg).toBe(1000)

            const rq2 = await nextDocumentNo(tx, 'RQ', bt2Date)
            const bt2 = await nextDocumentNo(tx, 'BT', bt2Date)
            await tx.requisition.create({
                data: {
                    requisitionNo: rq2,
                    requestedAt: rq2RequestedAt,
                    neededAt: bt2StartedAt,
                    rawMaterialSku: 'BEEF-FAT-PREMIUM',
                    kg: 1000,
                    createdBy: users.PRODUCTION.id,
                },
            })
            await tx.batch.create({
                data: {
                    batchNo: bt2,
                    batchDate: bt2Date,
                    batchType: BatchType.NORMAL,
                    requisitionNo: rq2,
                    source: BatchOilSource.UNFILTERED_BATCH,
                    tankCode: 'TANK-01',
                    createdBy: users.PRODUCTION.id,
                },
            })

            const iss2 = await issueRmStrictFifoTx(tx, {
                requisitionNo: rq2,
                round: 1,
                issuedAt: rq2IssuedAt,
                rawMaterialSku: 'BEEF-FAT-PREMIUM',
                requestedKg: 1000,
                selectedLotNo: rmLotNo,
            })
            expect(iss2).toHaveLength(1)
            expect(iss2[0].remainingAfterKg).toBe(0)

            return { rq1No: rq1, bt1No: bt1, rq2No: rq2, bt2No: bt2 }
        })
        expect(rq1No).toBe('RQ-261211-01')
        expect(bt1No).toBe('BT-261211-01')
        expect(rq2No).toBe('RQ-261211-02')
        expect(bt2No).toBe('BT-261211-02')

        // Stage 7: Backdated FinishGood + CracklingLot
        const ckLotNo = await prisma.$transaction(async (tx) => {
            assertTimestampChain([
                { label: 'bt1 startedAt >= issuedAt', before: rq1IssuedAt, after: bt1StartedAt },
                { label: 'bt1 endedAt >= startedAt', before: bt1StartedAt, after: bt1EndedAt },
                { label: 'bt2 startedAt >= issuedAt', before: rq2IssuedAt, after: bt2StartedAt },
                { label: 'bt2 endedAt >= startedAt', before: bt2StartedAt, after: bt2EndedAt },
            ])

            await tx.batch.update({
                where: { batchNo: bt1No },
                data: { startedAt: bt1StartedAt, endedAt: bt1EndedAt, isBackdated: true },
            })
            await tx.finishGood.create({
                data: {
                    batchNo: bt1No,
                    startedAt: bt1StartedAt,
                    endedAt: bt1EndedAt,
                    oilKg: 1050,
                    cracklingKg: 300,
                },
            })

            await tx.batch.update({
                where: { batchNo: bt2No },
                data: { startedAt: bt2StartedAt, endedAt: bt2EndedAt, isBackdated: true },
            })
            await tx.finishGood.create({
                data: {
                    batchNo: bt2No,
                    startedAt: bt2StartedAt,
                    endedAt: bt2EndedAt,
                    oilKg: 700,
                    cracklingKg: 200,
                },
            })

            const ckNo = await nextDocumentNo(tx, 'CK', ckCollectedAt)
            await tx.cracklingLot.create({
                data: {
                    ckLotNo: ckNo,
                    collectedAt: ckCollectedAt,
                    productSku: 'CRACKLING',
                    remainingKg: 500,
                },
            })
            await tx.cracklingSource.createMany({
                data: [
                    { ckLotNo: ckNo, batchNo: bt1No, kg: 300 },
                    { ckLotNo: ckNo, batchNo: bt2No, kg: 200 },
                ],
            })
            return ckNo
        })

        // Stage 8: QA Inspections (POST_PRODUCTION on FG-BT1 & FG-BT2 + CRACKLING on CK)
        await prisma.$transaction(async (tx) => {
            const oilSpec = await tx.qaSpec.findUniqueOrThrow({
                where: { specCode_specVersion: { specCode: 'FG-OIL', specVersion: 1 } },
            })
            const ckSpec = await tx.qaSpec.findUniqueOrThrow({
                where: { specCode_specVersion: { specCode: 'CK-MOIST', specVersion: 1 } },
            })

            const r1 = evaluateQaInspectionResult(oilSpec, {
                stage: QaStage.POST_PRODUCTION,
                ffaPct: 0.2,
                mcPct: 0.1,
                moisturePct: null,
            })
            const r2 = evaluateQaInspectionResult(oilSpec, {
                stage: QaStage.POST_PRODUCTION,
                ffaPct: 0.4,
                mcPct: 0.15,
                moisturePct: null,
            })
            const rCk = evaluateQaInspectionResult(ckSpec, {
                stage: QaStage.CRACKLING,
                ffaPct: null,
                mcPct: null,
                moisturePct: 7.5,
            })
            expect(r1).toBe(QaResult.PASS)
            expect(r2).toBe(QaResult.PASS)
            expect(rCk).toBe(QaResult.PASS)

            await tx.qaInspection.createMany({
                data: [
                    {
                        lotNo: `FG-${bt1No}`,
                        stage: QaStage.POST_PRODUCTION,
                        inspectedAt: fg1QaAt,
                        specCode: 'FG-OIL',
                        specVersion: 1,
                        ffaPct: 0.2,
                        mcPct: 0.1,
                        result: r1,
                        inspectorId: users.QA.id,
                    },
                    {
                        lotNo: `FG-${bt2No}`,
                        stage: QaStage.POST_PRODUCTION,
                        inspectedAt: fg2QaAt,
                        specCode: 'FG-OIL',
                        specVersion: 1,
                        ffaPct: 0.4,
                        mcPct: 0.15,
                        result: r2,
                        inspectorId: users.QA.id,
                    },
                    {
                        lotNo: ckLotNo,
                        stage: QaStage.CRACKLING,
                        inspectedAt: ckQaAt,
                        specCode: 'CK-MOIST',
                        specVersion: 1,
                        moisturePct: 7.5,
                        result: rCk,
                        inspectorId: users.QA.id,
                    },
                ],
            })
        })

        // Stage 9: Tank Put-Away (TANK-01) & Consolidation (TANK-02)
        const clLotNo = await prisma.$transaction(async (tx) => {
            await tx.tankPutAway.create({
                data: {
                    lotNo: `FG-${bt1No}`,
                    at: fg1TankAt,
                    tankCode: 'TANK-01',
                    kg: 1050,
                },
            })
            await tx.tankPutAway.create({
                data: {
                    lotNo: `FG-${bt2No}`,
                    at: fg2TankAt,
                    tankCode: 'TANK-01',
                    kg: 700,
                },
            })
            const tank1AfterPutAway = await assertTankCapacityTx(tx, 'TANK-01')
            expect(tank1AfterPutAway.valid).toBe(true)
            expect(tank1AfterPutAway.minKg).toBeGreaterThanOrEqual(0)
            expect(tank1AfterPutAway.maxKg).toBeLessThanOrEqual(6000)

            const clNo = await nextDocumentNo(tx, 'CL', consolidatedAt)
            await tx.consolidation.create({
                data: {
                    clLotNo: clNo,
                    consolidatedAt,
                    destTankCode: 'TANK-02',
                    outputKg: 1750,
                    remainingKg: 1750,
                },
            })
            await tx.consolidationSource.createMany({
                data: [
                    { clLotNo: clNo, lotNo: `FG-${bt1No}`, tankCode: 'TANK-01', kg: 1050 },
                    { clLotNo: clNo, lotNo: `FG-${bt2No}`, tankCode: 'TANK-01', kg: 700 },
                ],
            })
            await assertTankCapacityTx(tx, 'TANK-01')
            const tank2AfterCl = await assertTankCapacityTx(tx, 'TANK-02')
            expect(tank2AfterCl.valid).toBe(true)
            expect(tank2AfterCl.maxKg).toBeLessThanOrEqual(6000)
            return clNo
        })
        expect(clLotNo).toBe('CL-261212-01')

        // Stage 10a: Strict Oil FIFO — verify skipping older seeded CL-261209-01 fails,
        // then clear CL-261209-01 (683 kg) first, then package 1,400 kg from new CL lot!
        await expect(
            prisma.$transaction((tx) =>
                allocateOilFifoTx(tx, {
                    clLotNo,
                    requestedKg: 700,
                    packagedAt,
                }),
            ),
        ).rejects.toMatchObject({ code: 'FIFO_VIOLATION', statusCode: 409 })

        const packageNos = await prisma.$transaction(async (tx) => {
            // Drain older seeded CL-261209-01 (683 kg) in strict FIFO order first
            const olderAlloc = await allocateOilFifoTx(tx, {
                requestedKg: 683,
                packagedAt: new Date('2026-12-12T03:00:00.000Z'),
            })
            expect(olderAlloc.clLotNo).toBe('CL-261209-01')
            await tx.packaging.create({
                data: {
                    packageNo: `PK-${olderAlloc.clLotNo}-901`,
                    packagedAt: new Date('2026-12-12T03:00:00.000Z'),
                    clLotNo: olderAlloc.clLotNo,
                    tankCode: olderAlloc.tankCode,
                    packagingTypeCode: PackagingTypeCode.IBC,
                    grossKg: 743,
                    tareKg: 60,
                    netKg: 683,
                },
            })
            await assertTankCapacityTx(tx, olderAlloc.tankCode)

            // Now allocate 2 x 700 kg IBCs from our new CL lot (leaving 350 kg)
            const createdPkgs: string[] = []
            for (let i = 1; i <= 2; i++) {
                const alloc = await allocateOilFifoTx(tx, {
                    requestedKg: 700,
                    packagedAt,
                })
                expect(alloc.clLotNo).toBe(clLotNo)
                const packageNo = `PK-${clLotNo}-00${i}`
                await tx.packaging.create({
                    data: {
                        packageNo,
                        packagedAt,
                        clLotNo: alloc.clLotNo,
                        tankCode: alloc.tankCode,
                        packagingTypeCode: PackagingTypeCode.IBC,
                        containerNo: `IBC-${i}`,
                        grossKg: 760,
                        tareKg: 60,
                        netKg: 700,
                    },
                })
                createdPkgs.push(packageNo)
            }
            const tank2AfterPkg = await assertTankCapacityTx(tx, 'TANK-02')
            expect(tank2AfterPkg.valid).toBe(true)
            expect(tank2AfterPkg.maxKg).toBeLessThanOrEqual(6000)
            return createdPkgs
        })

        // Verify Single-Type Delivery Rule rejects mixed oil + crackling
        expect(() =>
            assertDeliverySingleType([
                { packageNo: packageNos[0] },
                { ckLotNo },
            ]),
        ).toThrow(DomainError)

        // Stage 10b: Delivery Note (DN)
        const deliveryNo = await prisma.$transaction(async (tx) => {
            const itemType = assertDeliverySingleType(
                packageNos.map((packageNo) => ({ packageNo })),
            )
            expect(itemType).toBe('PACKAGED_OIL')

            assertTimestampChain([
                { label: 'dispatchedAt >= packagedAt', before: packagedAt, after: dispatchedAt },
            ])

            const dnNo = await nextDocumentNo(tx, 'DN', deliveryDate)
            await tx.delivery.create({
                data: {
                    deliveryNo: dnNo,
                    soNumber,
                    customerCode: 'CUS-001',
                    deliveryDate,
                    dispatchedAt,
                    vehicleNo: '81-4455',
                    items: {
                        create: packageNos.map((packageNo) => ({
                            packageNo,
                            ckLotNo: null,
                            kg: 700,
                        })),
                    },
                },
            })
            return dnNo
        })
        expect(deliveryNo).toBe('DN-261213-01')

        // Stage 10c: Weighted-Average COA Calculation & Issuance
        // Expected weighted FFA = (1050 * 0.20 + 700 * 0.40) / 1750 = 490 / 1750 = 0.28
        // Expected weighted M&I = (1050 * 0.10 + 700 * 0.15) / 1750 = 210 / 1750 = 0.12
        const coa = await prisma.$transaction(async (tx) => {
            const metrics = await resolveCoaMetricsTx(tx, { clLotNo })
            expect(metrics.method).toBe('WEIGHTED_BATCH_AVG')
            expect(metrics.ffaPct).toBe(round2((1050 * 0.2 + 700 * 0.4) / 1750))
            expect(metrics.mcPct).toBe(round2((1050 * 0.1 + 700 * 0.15) / 1750))
            expect(metrics.ffaPct).toBe(0.28)
            expect(metrics.mcPct).toBe(0.12)

            const coaNo = await nextDocumentNo(tx, 'COA', coaIssuedAt)
            return tx.coaCertificate.create({
                data: {
                    coaNo,
                    issuedAt: coaIssuedAt,
                    deliveryNo,
                    clLotNo,
                    customerCode: 'CUS-001',
                    productSku: 'TALLOW-PREMIUM',
                    ffaPct: metrics.ffaPct,
                    mcPct: metrics.mcPct,
                    specCode: metrics.specCode,
                    specVersion: metrics.specVersion,
                    status: 'ISSUED',
                    issuedBy: users.QA.id,
                },
            })
        })
        expect(coa.coaNo).toBe('COA-261213-01')

        // Final Stage: Full Backward & Forward Traceability Graph Assertions
        const backward = await traceBackward(prisma, deliveryNo)
        expect(backward.summary.timeValid).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'SUPPLIER' && n.code === 'TH-MCY')).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'SUPPLIER' && n.code === 'TH-FRF')).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'RECEIVING' && n.code === rmLotNo)).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'BATCH' && n.code === bt1No)).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'BATCH' && n.code === bt2No)).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'CONSOLIDATION' && n.code === clLotNo)).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'SALES_ORDER' && n.code === soNumber)).toBe(true)
        expect(backward.nodes.some((n) => n.stage === 'CUSTOMER' && n.code === 'CUS-001')).toBe(true)

        const forward = await traceForward(prisma, rmLotNo)
        expect(forward.summary.timeValid).toBe(true)
        expect(forward.nodes.some((n) => n.stage === 'SUPPLIER' && n.code === 'TH-MCY')).toBe(true)
        expect(forward.nodes.some((n) => n.stage === 'REQUISITION' && n.code === rq1No)).toBe(true)
        expect(forward.nodes.some((n) => n.stage === 'REQUISITION' && n.code === rq2No)).toBe(true)
        expect(forward.nodes.some((n) => n.stage === 'CRACKLING' && n.code === ckLotNo)).toBe(true)
        expect(forward.nodes.some((n) => n.stage === 'PACKAGING' && n.code === packageNos[0])).toBe(true)
        expect(forward.nodes.some((n) => n.stage === 'DELIVERY' && n.code === deliveryNo)).toBe(true)
        expect(forward.nodes.some((n) => n.stage === 'CUSTOMER' && n.code === 'CUS-001')).toBe(true)
    })
})
