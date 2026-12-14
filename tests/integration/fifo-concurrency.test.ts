import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
    getSharedIntegrationPrisma,
    resetSharedIntegrationHarness,
} from './helpers/in-memory-prisma'
import {
    allocateOilFifoTx,
    DomainError,
    issueRmStrictFifoTx,
} from '@/lib/domain/fifo'

vi.mock('@/lib/db', async () => {
    const { getSharedIntegrationPrisma } = await import('./helpers/in-memory-prisma')
    return { prisma: getSharedIntegrationPrisma() }
})

describe('Integration: FIFO Concurrency & FOR UPDATE Serialization', () => {
    beforeEach(async () => {
        await resetSharedIntegrationHarness()
    })

    it('serializes two concurrent 2,000 kg issues across Lot 1 (2,500 kg) + Lot 2 (1,500 kg) with zero negative balance', async () => {
        const prisma = getSharedIntegrationPrisma()
        const sku = 'BEEF-FAT-PREMIUM'

        const lot1Time = new Date('2026-12-10T01:00:00.000Z')
        const lot2Time = new Date('2026-12-10T02:00:00.000Z')
        const putAwayTime = new Date('2026-12-10T03:00:00.000Z')
        const issuedAt = new Date('2026-12-11T01:00:00.000Z')

        await prisma.$transaction(async (tx) => {
            await tx.receiving.create({
                data: {
                    lotNo: 'RM-RACE-01',
                    receivingNo: 'RCV-RACE-001',
                    receivedAt: lot1Time,
                    rawMaterialSku: sku,
                    grossKg: 2500,
                    tareKg: 0,
                    netKg: 2500,
                    remainingKg: 2500,
                },
            })
            await tx.receiving.create({
                data: {
                    lotNo: 'RM-RACE-02',
                    receivingNo: 'RCV-RACE-002',
                    receivedAt: lot2Time,
                    rawMaterialSku: sku,
                    grossKg: 1500,
                    tareKg: 0,
                    netKg: 1500,
                    remainingKg: 1500,
                },
            })
            await tx.coldPutAway.createMany({
                data: [
                    { at: putAwayTime, lotNo: 'RM-RACE-01', cabinetCode: 'CS-001', kg: 2500 },
                    { at: putAwayTime, lotNo: 'RM-RACE-02', cabinetCode: 'CS-001', kg: 1500 },
                ],
            })
            await tx.requisition.createMany({
                data: [
                    {
                        requisitionNo: 'RQ-RACE-01',
                        requestedAt: putAwayTime,
                        neededAt: issuedAt,
                        rawMaterialSku: sku,
                        kg: 2000,
                    },
                    {
                        requisitionNo: 'RQ-RACE-02',
                        requestedAt: putAwayTime,
                        neededAt: issuedAt,
                        rawMaterialSku: sku,
                        kg: 2000,
                    },
                ],
            })
        })

        const [resA, resB] = await Promise.all([
            prisma.$transaction((tx) =>
                issueRmStrictFifoTx(tx, {
                    requisitionNo: 'RQ-RACE-01',
                    round: 1,
                    issuedAt,
                    rawMaterialSku: sku,
                    requestedKg: 2000,
                }),
            ),
            prisma.$transaction((tx) =>
                issueRmStrictFifoTx(tx, {
                    requisitionNo: 'RQ-RACE-02',
                    round: 1,
                    issuedAt,
                    rawMaterialSku: sku,
                    requestedKg: 2000,
                }),
            ),
        ])

        const totalIssuedA = resA.reduce((s, r) => s + r.takeKg, 0)
        const totalIssuedB = resB.reduce((s, r) => s + r.takeKg, 0)
        expect(totalIssuedA).toBe(2000)
        expect(totalIssuedB).toBe(2000)

        // First serialized tx takes 2,000 from RM-RACE-01 (leaving 500);
        // Second serialized tx splits 500 from RM-RACE-01 + 1,500 from RM-RACE-02.
        const splitResult = [resA, resB].find((r) => r.length === 2)
        const singleResult = [resA, resB].find((r) => r.length === 1)
        expect(singleResult).toHaveLength(1)
        expect(singleResult![0]).toMatchObject({ lotNo: 'RM-RACE-01', takeKg: 2000 })
        expect(splitResult).toHaveLength(2)
        expect(splitResult![0]).toMatchObject({ lotNo: 'RM-RACE-01', takeKg: 500 })
        expect(splitResult![1]).toMatchObject({ lotNo: 'RM-RACE-02', takeKg: 1500 })

        const [lot1, lot2, issues] = await Promise.all([
            prisma.receiving.findUniqueOrThrow({ where: { lotNo: 'RM-RACE-01' } }),
            prisma.receiving.findUniqueOrThrow({ where: { lotNo: 'RM-RACE-02' } }),
            prisma.requisitionIssue.findMany({
                where: { requisitionNo: { in: ['RQ-RACE-01', 'RQ-RACE-02'] } },
            }),
        ])

        expect(Number(lot1.remainingKg)).toBe(0)
        expect(Number(lot2.remainingKg)).toBe(0)
        expect(issues).toHaveLength(3)
    })

    it('serializes two concurrent 2,000 kg issues against a single 2,500 kg lot so one succeeds and one rolls back with INSUFFICIENT_STOCK', async () => {
        const prisma = getSharedIntegrationPrisma()
        const sku = 'BEEF-FAT-PREMIUM'

        const lotTime = new Date('2026-12-10T01:00:00.000Z')
        const putAwayTime = new Date('2026-12-10T02:00:00.000Z')
        const issuedAt = new Date('2026-12-11T01:00:00.000Z')

        await prisma.$transaction(async (tx) => {
            await tx.receiving.create({
                data: {
                    lotNo: 'RM-SINGLE-01',
                    receivingNo: 'RCV-SINGLE-001',
                    receivedAt: lotTime,
                    rawMaterialSku: sku,
                    grossKg: 2500,
                    tareKg: 0,
                    netKg: 2500,
                    remainingKg: 2500,
                },
            })
            await tx.coldPutAway.create({
                data: { at: putAwayTime, lotNo: 'RM-SINGLE-01', cabinetCode: 'CS-001', kg: 2500 },
            })
            await tx.requisition.createMany({
                data: [
                    {
                        requisitionNo: 'RQ-SINGLE-01',
                        requestedAt: putAwayTime,
                        neededAt: issuedAt,
                        rawMaterialSku: sku,
                        kg: 2000,
                    },
                    {
                        requisitionNo: 'RQ-SINGLE-02',
                        requestedAt: putAwayTime,
                        neededAt: issuedAt,
                        rawMaterialSku: sku,
                        kg: 2000,
                    },
                ],
            })
        })

        const outcomes = await Promise.allSettled([
            prisma.$transaction((tx) =>
                issueRmStrictFifoTx(tx, {
                    requisitionNo: 'RQ-SINGLE-01',
                    round: 1,
                    issuedAt,
                    rawMaterialSku: sku,
                    requestedKg: 2000,
                }),
            ),
            prisma.$transaction((tx) =>
                issueRmStrictFifoTx(tx, {
                    requisitionNo: 'RQ-SINGLE-02',
                    round: 1,
                    issuedAt,
                    rawMaterialSku: sku,
                    requestedKg: 2000,
                }),
            ),
        ])

        const fulfilled = outcomes.filter(
            (o): o is PromiseFulfilledResult<Awaited<ReturnType<typeof issueRmStrictFifoTx>>> =>
                o.status === 'fulfilled',
        )
        const rejected = outcomes.filter(
            (o): o is PromiseRejectedResult => o.status === 'rejected',
        )

        expect(fulfilled).toHaveLength(1)
        expect(rejected).toHaveLength(1)
        expect(fulfilled[0].value[0]).toMatchObject({
            lotNo: 'RM-SINGLE-01',
            takeKg: 2000,
            remainingAfterKg: 500,
        })

        const err = rejected[0].reason
        expect(err).toBeInstanceOf(DomainError)
        expect((err as DomainError).code).toBe('INSUFFICIENT_STOCK')
        expect((err as DomainError).statusCode).toBe(409)

        const lot = await prisma.receiving.findUniqueOrThrow({
            where: { lotNo: 'RM-SINGLE-01' },
        })
        expect(Number(lot.remainingKg)).toBe(500)

        const issues = await prisma.requisitionIssue.findMany({
            where: { requisitionNo: { in: ['RQ-SINGLE-01', 'RQ-SINGLE-02'] } },
        })
        expect(issues).toHaveLength(1)
    })

    it('serializes concurrent allocateOilFifoTx packaging calls on the oldest consolidation lot', async () => {
        const prisma = getSharedIntegrationPrisma()

        // Seeded CL-261209-01 has 683 kg remaining; run two concurrent 500 kg allocations
        const packagedAt = new Date('2026-12-12T04:00:00.000Z')

        const outcomes = await Promise.allSettled([
            prisma.$transaction((tx) =>
                allocateOilFifoTx(tx, { requestedKg: 500, packagedAt }),
            ),
            prisma.$transaction((tx) =>
                allocateOilFifoTx(tx, { requestedKg: 500, packagedAt }),
            ),
        ])

        const fulfilled = outcomes.filter((o) => o.status === 'fulfilled')
        const rejected = outcomes.filter(
            (o): o is PromiseRejectedResult => o.status === 'rejected',
        )

        expect(fulfilled).toHaveLength(1)
        expect(rejected).toHaveLength(1)
        expect((rejected[0].reason as DomainError).code).toBe('INSUFFICIENT_STOCK')

        const cl = await prisma.consolidation.findUniqueOrThrow({
            where: { clLotNo: 'CL-261209-01' },
        })
        expect(Number(cl.remainingKg)).toBe(183)
    })
})
