import { describe, it, expect } from 'vitest'
import { DomainError } from '@/lib/domain/fifo'
import { simulateBackwardMrp } from '@/lib/domain/mrp'

const MS_PER_DAY = 86_400_000

describe('simulateBackwardMrp', () => {
    it('calculates net oil, required RM, batches, shortage, and dates for SPEC §3.3 baseline', () => {
        const deliveryDate = new Date('2026-04-10T08:00:00.000Z')
        const result = simulateBackwardMrp({
            openSalesOrders: [
                {
                    soNumber: 'SO-260401-01',
                    targetDeliveryDate: deliveryDate,
                    openOilKg: 5000,
                },
            ],
            readyOilKg: 1500,
            currentRmStockKg: 2000,
        })

        expect(result.netOilToProduceKg).toBe(3500)
        expect(result.requiredRmKg).toBe(5014.327)
        expect(result.estimatedBatches).toBe(3)
        expect(result.rmNetShortageKg).toBe(3014.327)

        expect(result.planItems).toHaveLength(1)
        const item = result.planItems[0]
        expect(item.soNumber).toBe('SO-260401-01')
        expect(item.targetDeliveryDate.getTime()).toBe(deliveryDate.getTime())
        expect(item.plannedBatchDate.getTime()).toBeLessThanOrEqual(
            deliveryDate.getTime(),
        )
        expect(item.neededOilKg).toBe(3500)
        expect(item.plannedRmKg).toBe(5014.327)

        expect(result.procurementSuggestions).toHaveLength(1)
        const proc = result.procurementSuggestions[0]
        expect(proc.rawMaterialSku).toBe('RM-BEEF-FAT')
        expect(proc.plannedKg).toBe(3014.327)
        expect(proc.expectedArrivalDate.getTime()).toBe(
            item.plannedBatchDate.getTime() - 2 * MS_PER_DAY,
        )
    })

    it('returns zero production and zero shortage when readyOilKg >= total backlog', () => {
        const resExcess = simulateBackwardMrp({
            openSalesOrders: [
                {
                    soNumber: 'SO-260401-01',
                    targetDeliveryDate: new Date('2026-04-10T00:00:00.000Z'),
                    openOilKg: 2000,
                },
            ],
            readyOilKg: 2500,
            currentRmStockKg: 500,
        })

        expect(resExcess).toEqual({
            netOilToProduceKg: 0,
            estimatedBatches: 0,
            requiredRmKg: 0,
            rmNetShortageKg: 0,
            planItems: [],
            procurementSuggestions: [],
        })

        const resExact = simulateBackwardMrp({
            openSalesOrders: [
                {
                    soNumber: 'SO-260401-02',
                    targetDeliveryDate: new Date('2026-04-11T00:00:00.000Z'),
                    openOilKg: 1500,
                },
            ],
            readyOilKg: 1500,
            currentRmStockKg: 0,
        })

        expect(resExact).toEqual({
            netOilToProduceKg: 0,
            estimatedBatches: 0,
            requiredRmKg: 0,
            rmNetShortageKg: 0,
            planItems: [],
            procurementSuggestions: [],
        })
    })

    it('returns plan items but no procurement suggestions when currentRmStockKg covers requiredRmKg', () => {
        const result = simulateBackwardMrp({
            openSalesOrders: [
                {
                    soNumber: 'SO-260401-03',
                    targetDeliveryDate: new Date('2026-04-12T00:00:00.000Z'),
                    openOilKg: 3500,
                },
            ],
            readyOilKg: 0,
            currentRmStockKg: 6000,
        })

        expect(result.netOilToProduceKg).toBe(3500)
        expect(result.requiredRmKg).toBe(5014.327)
        expect(result.estimatedBatches).toBe(3)
        expect(result.rmNetShortageKg).toBe(0)
        expect(result.planItems).toHaveLength(1)
        expect(result.procurementSuggestions).toEqual([])
    })

    it('handles empty sales orders and skips zero-kg open orders', () => {
        const emptyRes = simulateBackwardMrp({
            openSalesOrders: [],
            readyOilKg: 0,
            currentRmStockKg: 1000,
        })
        expect(emptyRes).toEqual({
            netOilToProduceKg: 0,
            estimatedBatches: 0,
            requiredRmKg: 0,
            rmNetShortageKg: 0,
            planItems: [],
            procurementSuggestions: [],
        })

        const zeroRes = simulateBackwardMrp({
            openSalesOrders: [
                {
                    soNumber: 'SO-260401-00',
                    targetDeliveryDate: new Date('2026-04-10T00:00:00.000Z'),
                    openOilKg: 0,
                },
            ],
            readyOilKg: 0,
            currentRmStockKg: 0,
        })
        expect(zeroRes.netOilToProduceKg).toBe(0)
        expect(zeroRes.planItems).toEqual([])
    })

    it('allocates ready oil and RM stock chronologically across multiple SOs and merges same-day procurements', () => {
        const day10 = new Date('2026-04-10T00:00:00.000Z')
        const day12 = new Date('2026-04-12T00:00:00.000Z')
        const day15 = new Date('2026-04-15T00:00:00.000Z')

        const result = simulateBackwardMrp({
            openSalesOrders: [
                // Deliberately unsorted
                {
                    soNumber: 'SO-260401-04',
                    targetDeliveryDate: day15,
                    openOilKg: 1000,
                },
                {
                    soNumber: 'SO-260401-01',
                    targetDeliveryDate: day10,
                    openOilKg: 1000,
                },
                {
                    soNumber: 'SO-260401-03',
                    targetDeliveryDate: day15,
                    openOilKg: 1500,
                },
                {
                    soNumber: 'SO-260401-02',
                    targetDeliveryDate: day12,
                    openOilKg: 2000,
                },
            ],
            // Covers SO-01 (1,000) completely + 500 of SO-02 (leaving 1,500)
            readyOilKg: 1500,
            // 1,500 oil on day12 + 2,500 oil on day15 = 4,000 oil net
            currentRmStockKg: 2500,
            targetYieldRate: 0.8,
            batchSizeRmKg: 2000,
            leadTimeDays: 3,
        })

        expect(result.netOilToProduceKg).toBe(4000)
        expect(result.requiredRmKg).toBe(5000)
        expect(result.estimatedBatches).toBe(3)
        expect(result.rmNetShortageKg).toBe(2500)

        // SO-01 fully covered by readyOilKg; SO-02, SO-03, SO-04 remain in chronological order
        expect(result.planItems.map((p) => p.soNumber)).toEqual([
            'SO-260401-02',
            'SO-260401-03',
            'SO-260401-04',
        ])
        expect(result.planItems[0].neededOilKg).toBe(1500)
        expect(result.planItems[0].plannedRmKg).toBe(1875)
        expect(result.planItems[1].neededOilKg).toBe(1500)
        expect(result.planItems[1].plannedRmKg).toBe(1875)
        expect(result.planItems[2].neededOilKg).toBe(1000)
        expect(result.planItems[2].plannedRmKg).toBe(1250)

        // Day 12 needs 1,875 RM -> covered by 2,500 stock (625 left)
        // Day 15 needs 1,875 + 1,250 = 3,125 RM -> 625 covered, 2,500 shortage merged into one arrival date
        expect(result.procurementSuggestions).toHaveLength(1)
        expect(result.procurementSuggestions[0].plannedKg).toBe(2500)
        expect(
            result.procurementSuggestions[0].expectedArrivalDate.getTime(),
        ).toBe(result.planItems[1].plannedBatchDate.getTime() - 3 * MS_PER_DAY)
    })

    it('supports custom rawMaterialSku, targetYieldRate, batchSizeRmKg, and leadTimeDays without float drift', () => {
        const delivery = new Date('2026-05-05T00:00:00.000Z')
        const result = simulateBackwardMrp({
            openSalesOrders: [
                {
                    soNumber: 'SO-260501-01',
                    targetDeliveryDate: delivery,
                    openOilKg: 1000.123,
                },
                {
                    soNumber: 'SO-260501-02',
                    targetDeliveryDate: new Date('2026-05-06T00:00:00.000Z'),
                    openOilKg: 2000.456,
                },
            ],
            readyOilKg: 500.123,
            currentRmStockKg: 1000,
            targetYieldRate: 0.7,
            batchSizeRmKg: 1000,
            leadTimeDays: 5,
            rawMaterialSku: 'RM-TALLOW-FAT',
        })

        expect(result.netOilToProduceKg).toBe(2500.456)
        expect(result.requiredRmKg).toBe(3572.08)
        expect(result.estimatedBatches).toBe(4)
        expect(result.rmNetShortageKg).toBe(2572.08)

        const totalItemRm = result.planItems.reduce(
            (s, p) => s + p.plannedRmKg,
            0,
        )
        expect(Math.round(totalItemRm * 1000) / 1000).toBe(result.requiredRmKg)

        const totalProcRm = result.procurementSuggestions.reduce(
            (s, p) => s + p.plannedKg,
            0,
        )
        expect(Math.round(totalProcRm * 1000) / 1000).toBe(
            result.rmNetShortageKg,
        )
        expect(result.procurementSuggestions).toHaveLength(1)
        expect(result.procurementSuggestions[0].rawMaterialSku).toBe(
            'RM-TALLOW-FAT',
        )
        expect(
            result.procurementSuggestions[0].expectedArrivalDate.getTime(),
        ).toBe(result.planItems[1].plannedBatchDate.getTime() - 5 * MS_PER_DAY)
    })

    it('throws DomainError(400) for invalid targetYieldRate, batchSizeRmKg, leadTimeDays, or negative quantities', () => {
        const validOrder = {
            soNumber: 'SO-260401-01',
            targetDeliveryDate: new Date('2026-04-10T00:00:00.000Z'),
            openOilKg: 1000,
        }

        for (const badYield of [0, -0.5, 1.01, 69.8, Number.NaN, Infinity]) {
            try {
                simulateBackwardMrp({
                    openSalesOrders: [validOrder],
                    readyOilKg: 0,
                    currentRmStockKg: 0,
                    targetYieldRate: badYield,
                })
                expect.unreachable(
                    `Expected error for targetYieldRate=${badYield}`,
                )
            } catch (err) {
                expect(err).toBeInstanceOf(DomainError)
                expect((err as DomainError).statusCode).toBe(400)
            }
        }

        for (const badBatch of [0, -100, Number.NaN, Infinity]) {
            try {
                simulateBackwardMrp({
                    openSalesOrders: [validOrder],
                    readyOilKg: 0,
                    currentRmStockKg: 0,
                    batchSizeRmKg: badBatch,
                })
                expect.unreachable(
                    `Expected error for batchSizeRmKg=${badBatch}`,
                )
            } catch (err) {
                expect(err).toBeInstanceOf(DomainError)
                expect((err as DomainError).statusCode).toBe(400)
            }
        }

        expect(() =>
            simulateBackwardMrp({
                openSalesOrders: [validOrder],
                readyOilKg: 0,
                currentRmStockKg: 0,
                leadTimeDays: -1,
            }),
        ).toThrow(DomainError)

        expect(() =>
            simulateBackwardMrp({
                openSalesOrders: [validOrder],
                readyOilKg: -10,
                currentRmStockKg: 0,
            }),
        ).toThrow(DomainError)

        expect(() =>
            simulateBackwardMrp({
                openSalesOrders: [validOrder],
                readyOilKg: 0,
                currentRmStockKg: -10,
            }),
        ).toThrow(DomainError)

        expect(() =>
            simulateBackwardMrp({
                openSalesOrders: [
                    {
                        soNumber: 'SO-BAD',
                        targetDeliveryDate: new Date('invalid-date'),
                        openOilKg: 100,
                    },
                ],
                readyOilKg: 0,
                currentRmStockKg: 0,
            }),
        ).toThrow(DomainError)

        expect(() =>
            simulateBackwardMrp({
                openSalesOrders: [
                    {
                        soNumber: 'SO-NEG',
                        targetDeliveryDate: new Date(
                            '2026-04-10T00:00:00.000Z',
                        ),
                        openOilKg: -5,
                    },
                ],
                readyOilKg: 0,
                currentRmStockKg: 0,
            }),
        ).toThrow(DomainError)
    })
})
