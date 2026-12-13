import { describe, it, expect, vi } from 'vitest'
import { Prisma } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import { ApiError, handleApiError } from '@/lib/api/response'
import {
    round3,
    DomainError,
    allocateRmFifo,
    issueRmStrictFifoTx,
    allocateOilFifoTx,
    simulateTankChronology,
    assertTankCapacityTx,
    assertTimestampChain,
    assertDeliverySingleType,
    assertNoDownstreamDependenciesTx,
} from '@/lib/domain/fifo'

describe('round3 & DomainError integration', () => {
    it('rounds to 3 decimals without IEEE-754 float drift or negative zero', () => {
        expect(round3(1800.1 - 1800.1)).toBe(0)
        expect(round3(0.1 + 0.2)).toBe(0.3)
        expect(round3(123.4567)).toBe(123.457)
        expect(Object.is(round3(-0.0001), 0)).toBe(true)
    })

    it('DomainError extends ApiError and integrates with handleApiError', async () => {
        const err = new DomainError(
            409,
            'FIFO_VIOLATION',
            'Must issue oldest lot first',
            { expectedLotNo: 'RM-A' },
        )

        expect(err).toBeInstanceOf(ApiError)
        expect(err).toBeInstanceOf(DomainError)

        const res = handleApiError(err)
        expect(res.status).toBe(409)
        const body = await res.json()
        expect(body).toEqual({
            ok: false,
            error: {
                code: 'FIFO_VIOLATION',
                message: 'Must issue oldest lot first',
                details: { expectedLotNo: 'RM-A' },
            },
        })
    })
})

describe('allocateRmFifo (pure allocator)', () => {
    it('skips empty Lot 0 (0 kg) and splits 3,000 kg across Lot A (1,800 kg, Jan 1) and Lot B (2,500 kg, Jan 2)', () => {
        const lots = [
            {
                lotNo: 'RM-260102-01',
                receivedAt: new Date('2026-01-02T08:00:00Z'),
                remainingKg: 2500,
                cabinetCode: 'CS-002',
            },
            {
                lotNo: 'RM-251231-01',
                receivedAt: new Date('2025-12-31T08:00:00Z'),
                remainingKg: 0,
                cabinetCode: 'CS-001',
            },
            {
                lotNo: 'RM-260101-01',
                receivedAt: new Date('2026-01-01T08:00:00Z'),
                remainingKg: 1800,
                cabinetCode: 'CS-001',
            },
        ]

        const result = allocateRmFifo(lots, 3000)

        expect(result).toEqual([
            { lotNo: 'RM-260101-01', cabinetCode: 'CS-001', takeKg: 1800 },
            { lotNo: 'RM-260102-01', cabinetCode: 'CS-002', takeKg: 1200 },
        ])
    })

    it('breaks equal receivedAt timestamps deterministically by lotNo ASC and avoids float drift', () => {
        const sameTime = new Date('2026-01-05T09:00:00Z')
        const lots = [
            {
                lotNo: 'RM-260105-02',
                receivedAt: sameTime,
                remainingKg: 500.2,
                cabinetCode: 'CS-002',
            },
            {
                lotNo: 'RM-260105-01',
                receivedAt: sameTime,
                remainingKg: 100.1,
                cabinetCode: 'CS-001',
            },
        ]

        const result = allocateRmFifo(lots, 300.3)
        expect(result).toEqual([
            { lotNo: 'RM-260105-01', cabinetCode: 'CS-001', takeKg: 100.1 },
            { lotNo: 'RM-260105-02', cabinetCode: 'CS-002', takeKg: 200.2 },
        ])
    })

    it('throws INSUFFICIENT_STOCK when eligible stock is less than requestedKg', () => {
        const lots = [
            {
                lotNo: 'RM-260101-01',
                receivedAt: new Date('2026-01-01T08:00:00Z'),
                remainingKg: 1000,
                cabinetCode: 'CS-001',
            },
        ]

        try {
            allocateRmFifo(lots, 1500)
            expect.fail('Expected INSUFFICIENT_STOCK')
        } catch (err) {
            expect(err).toBeInstanceOf(DomainError)
            expect((err as DomainError).code).toBe('INSUFFICIENT_STOCK')
            expect((err as DomainError).statusCode).toBe(409)
        }
    })
})

function createMockRmTx(opts: {
    receivings: Array<{
        lot_no: string
        received_at: Date
        remaining_kg: number | Prisma.Decimal
    }>
    coldPutAways: Array<{
        lotNo: string
        cabinetCode: string
        at: Date
    }>
}) {
    const queries: string[] = []
    const remainingMap = new Map(
        opts.receivings.map((r) => [r.lot_no, Number(r.remaining_kg)]),
    )
    let nextIssueId = 100

    const $queryRaw = vi.fn(
        async (strings: TemplateStringsArray, ..._values: unknown[]) => {
            const sql = strings.join('?').replace(/\s+/g, ' ').trim()
            queries.push(sql)
            return opts.receivings
                .filter((r) => Number(r.remaining_kg) > 0)
                .sort(
                    (a, b) =>
                        a.received_at.getTime() - b.received_at.getTime() ||
                        (a.lot_no < b.lot_no ? -1 : a.lot_no > b.lot_no ? 1 : 0),
                )
        },
    )

    const coldPutAwayFindMany = vi.fn(async () => opts.coldPutAways)
    const receivingUpdate = vi.fn(
        async ({
            where,
            data,
        }: {
            where: { lotNo: string }
            data: { remainingKg: number }
        }) => {
            remainingMap.set(where.lotNo, data.remainingKg)
            return { lotNo: where.lotNo, remainingKg: data.remainingKg }
        },
    )
    const requisitionIssueCreate = vi.fn(
        async ({
            data,
        }: {
            data: {
                requisitionNo: string
                round: number
                issuedAt: Date
                lotNo: string
                cabinetCode: string
                kg: number
            }
        }) => ({
            id: nextIssueId++,
            ...data,
        }),
    )

    const tx = {
        $queryRaw,
        coldPutAway: { findMany: coldPutAwayFindMany },
        receiving: { update: receivingUpdate },
        requisitionIssue: { create: requisitionIssueCreate },
    } as unknown as DbTx

    return {
        tx,
        queries,
        remainingMap,
        receivingUpdate,
        requisitionIssueCreate,
    }
}

describe('issueRmStrictFifoTx', () => {
    it('throws FIFO_VIOLATION when manual selectedLotNo skips an older lot with remainingKg > 0', async () => {
        const { tx, receivingUpdate, requisitionIssueCreate } = createMockRmTx({
            receivings: [
                {
                    lot_no: 'RM-260101-01',
                    received_at: new Date('2026-01-01T08:00:00Z'),
                    remaining_kg: new Prisma.Decimal('1800.000'),
                },
                {
                    lot_no: 'RM-260102-01',
                    received_at: new Date('2026-01-02T08:00:00Z'),
                    remaining_kg: new Prisma.Decimal('2500.000'),
                },
            ],
            coldPutAways: [
                {
                    lotNo: 'RM-260101-01',
                    cabinetCode: 'CS-001',
                    at: new Date('2026-01-01T09:00:00Z'),
                },
                {
                    lotNo: 'RM-260102-01',
                    cabinetCode: 'CS-002',
                    at: new Date('2026-01-02T09:00:00Z'),
                },
            ],
        })

        await expect(
            issueRmStrictFifoTx(tx, {
                requisitionNo: 'RQ-260103-01',
                round: 1,
                issuedAt: new Date('2026-01-03T10:00:00Z'),
                rawMaterialSku: 'BEEF-FAT',
                requestedKg: 500,
                selectedLotNo: 'RM-260102-01',
            }),
        ).rejects.toMatchObject({
            code: 'FIFO_VIOLATION',
            statusCode: 409,
        })

        expect(receivingUpdate).not.toHaveBeenCalled()
        expect(requisitionIssueCreate).not.toHaveBeenCalled()
    })

    it('locks receivings FOR UPDATE, splits across lots with incrementing rounds, and updates remainingKg', async () => {
        const { tx, queries, remainingMap, requisitionIssueCreate } =
            createMockRmTx({
                receivings: [
                    {
                        lot_no: 'RM-260101-01',
                        received_at: new Date('2026-01-01T08:00:00Z'),
                        remaining_kg: new Prisma.Decimal('1800.100'),
                    },
                    {
                        lot_no: 'RM-260102-01',
                        received_at: new Date('2026-01-02T08:00:00Z'),
                        remaining_kg: new Prisma.Decimal('2500.000'),
                    },
                ],
                coldPutAways: [
                    {
                        lotNo: 'RM-260101-01',
                        cabinetCode: 'CS-001',
                        at: new Date('2026-01-01T09:00:00Z'),
                    },
                    {
                        lotNo: 'RM-260102-01',
                        cabinetCode: 'CS-002',
                        at: new Date('2026-01-02T09:00:00Z'),
                    },
                ],
            })

        const allocations = await issueRmStrictFifoTx(tx, {
            requisitionNo: 'RQ-260103-01',
            round: 1,
            issuedAt: new Date('2026-01-03T10:00:00Z'),
            rawMaterialSku: 'BEEF-FAT',
            requestedKg: 3000.1,
            selectedLotNo: 'RM-260101-01',
        })

        expect(queries.some((q) => q.includes('FOR UPDATE'))).toBe(true)
        expect(allocations).toEqual([
            {
                lotNo: 'RM-260101-01',
                cabinetCode: 'CS-001',
                takeKg: 1800.1,
                round: 1,
                remainingAfterKg: 0,
                issueId: 100,
            },
            {
                lotNo: 'RM-260102-01',
                cabinetCode: 'CS-002',
                takeKg: 1200,
                round: 2,
                remainingAfterKg: 1300,
                issueId: 101,
            },
        ])
        expect(remainingMap.get('RM-260101-01')).toBe(0)
        expect(remainingMap.get('RM-260102-01')).toBe(1300)
        expect(requisitionIssueCreate).toHaveBeenCalledTimes(2)
    })

    it('rejects issuing before coldPutAway.at with INVALID_TIMESTAMP_ORDER', async () => {
        const { tx, receivingUpdate } = createMockRmTx({
            receivings: [
                {
                    lot_no: 'RM-260101-01',
                    received_at: new Date('2026-01-01T08:00:00Z'),
                    remaining_kg: 1800,
                },
            ],
            coldPutAways: [
                {
                    lotNo: 'RM-260101-01',
                    cabinetCode: 'CS-001',
                    at: new Date('2026-01-01T12:00:00Z'),
                },
            ],
        })

        await expect(
            issueRmStrictFifoTx(tx, {
                requisitionNo: 'RQ-260101-01',
                round: 1,
                issuedAt: new Date('2026-01-01T11:00:00Z'),
                rawMaterialSku: 'BEEF-FAT',
                requestedKg: 500,
            }),
        ).rejects.toMatchObject({
            code: 'INVALID_TIMESTAMP_ORDER',
            statusCode: 400,
        })
        expect(receivingUpdate).not.toHaveBeenCalled()
    })
})

describe('allocateOilFifoTx', () => {
    function createMockOilTx(
        consolidations: Array<{
            cl_lot_no: string
            consolidated_at: Date
            dest_tank_code: string
            remaining_kg: number | Prisma.Decimal
        }>,
    ) {
        const queries: string[] = []
        const update = vi.fn(
            async ({
                where,
                data,
            }: {
                where: { clLotNo: string }
                data: { remainingKg: number }
            }) => ({ clLotNo: where.clLotNo, remainingKg: data.remainingKg }),
        )
        const $queryRaw = vi.fn(async (strings: TemplateStringsArray) => {
            queries.push(strings.join('?').replace(/\s+/g, ' ').trim())
            return consolidations
        })

        const tx = {
            $queryRaw,
            consolidation: { update },
        } as unknown as DbTx

        return { tx, queries, update }
    }

    it('allocates from oldest consolidation FOR UPDATE and decrements remainingKg', async () => {
        const { tx, queries, update } = createMockOilTx([
            {
                cl_lot_no: 'CL-260101-01',
                consolidated_at: new Date('2026-01-01T14:00:00Z'),
                dest_tank_code: 'TANK-01',
                remaining_kg: new Prisma.Decimal('2000.500'),
            },
            {
                cl_lot_no: 'CL-260102-01',
                consolidated_at: new Date('2026-01-02T14:00:00Z'),
                dest_tank_code: 'TANK-02',
                remaining_kg: new Prisma.Decimal('3000.000'),
            },
        ])

        const res = await allocateOilFifoTx(tx, {
            requestedKg: 1000.25,
            packagedAt: new Date('2026-01-03T10:00:00Z'),
        })

        expect(queries.some((q) => q.includes('FOR UPDATE'))).toBe(true)
        expect(res).toEqual({
            clLotNo: 'CL-260101-01',
            tankCode: 'TANK-01',
            takeKg: 1000.25,
        })
        expect(update).toHaveBeenCalledWith({
            where: { clLotNo: 'CL-260101-01' },
            data: { remainingKg: 1000.25 },
        })
    })

    it('throws FIFO_VIOLATION if clLotNo skips an older consolidation with remaining_kg > 0', async () => {
        const { tx, update } = createMockOilTx([
            {
                cl_lot_no: 'CL-260101-01',
                consolidated_at: new Date('2026-01-01T14:00:00Z'),
                dest_tank_code: 'TANK-01',
                remaining_kg: 500,
            },
            {
                cl_lot_no: 'CL-260102-01',
                consolidated_at: new Date('2026-01-02T14:00:00Z'),
                dest_tank_code: 'TANK-01',
                remaining_kg: 3000,
            },
        ])

        await expect(
            allocateOilFifoTx(tx, {
                clLotNo: 'CL-260102-01',
                requestedKg: 500,
                packagedAt: new Date('2026-01-03T10:00:00Z'),
            }),
        ).rejects.toMatchObject({
            code: 'FIFO_VIOLATION',
            statusCode: 409,
        })
        expect(update).not.toHaveBeenCalled()
    })

    it('rejects packagedAt < consolidatedAt with INVALID_TIMESTAMP_ORDER', async () => {
        const { tx, update } = createMockOilTx([
            {
                cl_lot_no: 'CL-260102-01',
                consolidated_at: new Date('2026-01-02T14:00:00Z'),
                dest_tank_code: 'TANK-01',
                remaining_kg: 3000,
            },
        ])

        await expect(
            allocateOilFifoTx(tx, {
                requestedKg: 500,
                packagedAt: new Date('2026-01-02T13:59:59Z'),
            }),
        ).rejects.toMatchObject({
            code: 'INVALID_TIMESTAMP_ORDER',
            statusCode: 400,
        })
        expect(update).not.toHaveBeenCalled()
    })
})

describe('simulateTankChronology & assertTankCapacityTx', () => {
    it('rejects a backdated +3,000 kg put-away on TANK-01 (cap 6,000) when historical peak hits 6,500 kg even though final stock is 2,000 kg', () => {
        // Timeline:
        // Jan 1: +3,500 (FG-1) -> 3,500
        // Jan 2 (backdated put-away inserted): +3,000 (FG-BACKDATED) -> 6,500 (> 6,000!)
        // Jan 3: -4,500 (PK-1) -> final stock 2,000
        const res = simulateTankChronology(6000, [
            {
                at: new Date('2026-01-03T10:00:00Z'),
                deltaKg: -4500,
                ref: 'Packaging:PK-1',
            },
            {
                at: new Date('2026-01-01T10:00:00Z'),
                deltaKg: 3500,
                ref: 'TankPutAway:FG-1',
            },
            {
                at: new Date('2026-01-02T10:00:00Z'),
                deltaKg: 3000,
                ref: 'TankPutAway:FG-BACKDATED',
            },
        ])

        expect(res.valid).toBe(false)
        expect(res.maxKg).toBe(6500)
        expect(res.minKg).toBe(0)
        expect(res.violationRef).toBe('TankPutAway:FG-BACKDATED')
    })

    it('rejects going < 0 kg mid-timeline even if later inflows restore positive balance', () => {
        const res = simulateTankChronology(6000, [
            {
                at: new Date('2026-01-01T10:00:00Z'),
                deltaKg: 1000,
                ref: 'TankPutAway:FG-1',
            },
            {
                at: new Date('2026-01-02T10:00:00Z'),
                deltaKg: -1500,
                ref: 'Packaging:PK-1',
            },
            {
                at: new Date('2026-01-03T10:00:00Z'),
                deltaKg: 2000,
                ref: 'TankPutAway:FG-2',
            },
        ])

        expect(res.valid).toBe(false)
        expect(res.minKg).toBe(-500)
        expect(res.violationRef).toBe('Packaging:PK-1')
    })

    it('processes outflows before inflows at identical timestamps so same-tank consolidation does not falsely overflow', () => {
        const sameTs = new Date('2026-01-02T12:00:00Z')
        const res = simulateTankChronology(6000, [
            {
                at: new Date('2026-01-01T10:00:00Z'),
                deltaKg: 5000,
                ref: 'TankPutAway:FG-1',
            },
            {
                at: sameTs,
                deltaKg: 5000,
                ref: 'Consolidation:CL-1',
            },
            {
                at: sameTs,
                deltaKg: -5000,
                ref: 'ConsolidationSource:CL-1:FG-1',
            },
        ])

        expect(res).toEqual({ valid: true, minKg: 0, maxKg: 5000 })
    })

    it('assertTankCapacityTx loads tank + 4 event tables and throws TANK_CAPACITY_EXCEEDED or NEGATIVE_TANK_BALANCE', async () => {
        const createTankTx = (opts: {
            capacityKg: number
            putAways: Array<{ lotNo: string; at: Date; kg: number }>
            sources: Array<{
                clLotNo: string
                lotNo: string
                kg: number
                consolidatedAt: Date
            }>
            consolidations: Array<{
                clLotNo: string
                consolidatedAt: Date
                outputKg: number
            }>
            packaging: Array<{ packageNo: string; packagedAt: Date; netKg: number }>
        }) =>
            ({
                $queryRaw: vi.fn(async () => [
                    {
                        code: 'TANK-01',
                        capacity_kg: new Prisma.Decimal(opts.capacityKg),
                        active: true,
                    },
                ]),
                tankPutAway: {
                    findMany: vi.fn(async () => opts.putAways),
                },
                consolidationSource: {
                    findMany: vi.fn(async () =>
                        opts.sources.map((s) => ({
                            clLotNo: s.clLotNo,
                            lotNo: s.lotNo,
                            kg: s.kg,
                            consolidation: { consolidatedAt: s.consolidatedAt },
                        })),
                    ),
                },
                consolidation: {
                    findMany: vi.fn(async () => opts.consolidations),
                },
                packaging: {
                    findMany: vi.fn(async () => opts.packaging),
                },
            }) as unknown as DbTx

        const overflowTx = createTankTx({
            capacityKg: 6000,
            putAways: [
                { lotNo: 'FG-1', at: new Date('2026-01-01T10:00:00Z'), kg: 3500 },
                { lotNo: 'FG-2', at: new Date('2026-01-02T10:00:00Z'), kg: 3000 },
            ],
            sources: [],
            consolidations: [],
            packaging: [
                {
                    packageNo: 'PK-1',
                    packagedAt: new Date('2026-01-03T10:00:00Z'),
                    netKg: 4500,
                },
            ],
        })

        await expect(
            assertTankCapacityTx(overflowTx, 'TANK-01'),
        ).rejects.toMatchObject({
            code: 'TANK_CAPACITY_EXCEEDED',
            statusCode: 409,
        })

        const negativeTx = createTankTx({
            capacityKg: 6000,
            putAways: [
                { lotNo: 'FG-1', at: new Date('2026-01-01T10:00:00Z'), kg: 1000 },
            ],
            sources: [
                {
                    clLotNo: 'CL-1',
                    lotNo: 'FG-1',
                    kg: 1200,
                    consolidatedAt: new Date('2026-01-02T10:00:00Z'),
                },
            ],
            consolidations: [],
            packaging: [],
        })

        await expect(
            assertTankCapacityTx(negativeTx, 'TANK-01'),
        ).rejects.toMatchObject({
            code: 'NEGATIVE_TANK_BALANCE',
            statusCode: 409,
        })
    })

    it('assertTankCapacityTx uses causal stageOrder (1..4) so same-second TankPutAway -> ConsolidationSource -> Consolidation -> Packaging on an empty tank succeeds without false negative or overflow', async () => {
        const sameSec = new Date('2026-01-05T10:00:00Z')
        const sameSecondTx = {
            $queryRaw: vi.fn(async () => [
                {
                    code: 'TANK-01',
                    capacity_kg: new Prisma.Decimal(6000),
                    active: true,
                },
            ]),
            tankPutAway: {
                findMany: vi.fn(async () => [
                    { lotNo: 'FG-1', at: sameSec, kg: 5000 },
                ]),
            },
            consolidationSource: {
                findMany: vi.fn(async () => [
                    {
                        clLotNo: 'CL-1',
                        lotNo: 'FG-1',
                        kg: 5000,
                        consolidation: { consolidatedAt: sameSec },
                    },
                ]),
            },
            consolidation: {
                findMany: vi.fn(async () => [
                    {
                        clLotNo: 'CL-1',
                        consolidatedAt: sameSec,
                        outputKg: 5000,
                    },
                ]),
            },
            packaging: {
                findMany: vi.fn(async () => [
                    {
                        packageNo: 'PK-CL-1-001',
                        packagedAt: sameSec,
                        netKg: 5000,
                    },
                ]),
            },
        } as unknown as DbTx

        await expect(
            assertTankCapacityTx(sameSecondTx, 'TANK-01'),
        ).resolves.toEqual({
            valid: true,
            minKg: 0,
            maxKg: 5000,
        })

        // Also test pure simulateTankChronology with explicit stageOrder on an empty tank
        const pureRes = simulateTankChronology(6000, [
            { at: sameSec, deltaKg: -3000, ref: 'Packaging:PK-1', stageOrder: 4 },
            { at: sameSec, deltaKg: 3000, ref: 'Consolidation:CL-1', stageOrder: 3 },
            {
                at: sameSec,
                deltaKg: -3000,
                ref: 'ConsolidationSource:CL-1:FG-1',
                stageOrder: 2,
            },
            { at: sameSec, deltaKg: 3000, ref: 'TankPutAway:FG-1', stageOrder: 1 },
        ])
        expect(pureRes).toEqual({ valid: true, minKg: 0, maxKg: 3000 })
    })
})

describe('assertTimestampChain', () => {
    it('accepts valid chronological and equal timestamps', () => {
        const t1 = new Date('2026-01-01T08:00:00Z')
        const t2 = new Date('2026-01-01T08:00:00Z')
        const t3 = new Date('2026-01-01T12:00:00Z')

        expect(() =>
            assertTimestampChain([
                { label: 'startedAt >= max(issuedAt)', before: t1, after: t2 },
                { label: 'packagedAt >= consolidatedAt', before: t2, after: t3 },
            ]),
        ).not.toThrow()
    })

    it('rejects startedAt < max(issuedAt) and packagedAt < consolidatedAt with INVALID_TIMESTAMP_ORDER', () => {
        expect(() =>
            assertTimestampChain([
                {
                    label: 'startedAt >= max(issuedAt)',
                    before: new Date('2026-01-01T10:00:00Z'),
                    after: new Date('2026-01-01T09:59:00Z'),
                },
            ]),
        ).toThrowError(DomainError)

        try {
            assertTimestampChain([
                {
                    label: 'packagedAt >= consolidatedAt',
                    before: new Date('2026-01-02T15:00:00Z'),
                    after: new Date('2026-01-02T14:00:00Z'),
                },
            ])
            expect.fail('Expected INVALID_TIMESTAMP_ORDER')
        } catch (err) {
            expect((err as DomainError).code).toBe('INVALID_TIMESTAMP_ORDER')
            expect((err as DomainError).statusCode).toBe(400)
        }
    })
})

describe('assertDeliverySingleType', () => {
    it('returns PACKAGED_OIL or CRACKLING when all items share one valid type', () => {
        expect(
            assertDeliverySingleType([
                { packageNo: 'PK-CL-260101-01-001', ckLotNo: null },
                { packageNo: 'PK-CL-260101-01-002' },
            ]),
        ).toBe('PACKAGED_OIL')

        expect(
            assertDeliverySingleType([
                { ckLotNo: 'CK-260101-01', packageNo: null },
                { ckLotNo: 'CK-260101-02' },
            ]),
        ).toBe('CRACKLING')
    })

    it('rejects mixing packageNo and ckLotNo, or an item having both or neither', () => {
        expect(() =>
            assertDeliverySingleType([
                { packageNo: 'PK-CL-260101-01-001' },
                { ckLotNo: 'CK-260101-01' },
            ]),
        ).toThrowError(
            expect.objectContaining({
                code: 'MIXED_DELIVERY_ITEM_TYPES',
                statusCode: 400,
            }),
        )

        expect(() =>
            assertDeliverySingleType([
                { packageNo: 'PK-CL-260101-01-001', ckLotNo: 'CK-260101-01' },
            ]),
        ).toThrowError(
            expect.objectContaining({
                code: 'MIXED_DELIVERY_ITEM_TYPES',
                statusCode: 400,
            }),
        )

        expect(() =>
            assertDeliverySingleType([{ packageNo: null, ckLotNo: null }]),
        ).toThrowError(
            expect.objectContaining({
                code: 'MIXED_DELIVERY_ITEM_TYPES',
                statusCode: 400,
            }),
        )
    })
})

describe('assertNoDownstreamDependenciesTx', () => {
    function createDeleteGuardTx(counts: {
        requisitionIssue?: number
        requisitionReturn?: number
        tankPutAway?: number
        consolidationSource?: number
        cracklingSource?: number
        packaging?: number
        coaCertificate?: number
        deliveryItem?: number
    }) {
        return {
            requisitionIssue: {
                count: vi.fn(async () => counts.requisitionIssue ?? 0),
            },
            requisitionReturn: {
                count: vi.fn(async () => counts.requisitionReturn ?? 0),
            },
            tankPutAway: {
                count: vi.fn(async () => counts.tankPutAway ?? 0),
            },
            consolidationSource: {
                count: vi.fn(async () => counts.consolidationSource ?? 0),
            },
            cracklingSource: {
                count: vi.fn(async () => counts.cracklingSource ?? 0),
            },
            packaging: {
                count: vi.fn(async () => counts.packaging ?? 0),
            },
            coaCertificate: {
                count: vi.fn(async () => counts.coaCertificate ?? 0),
            },
            deliveryItem: {
                count: vi.fn(async () => counts.deliveryItem ?? 0),
            },
        } as unknown as DbTx
    }

    it('blocks deleting Receiving referenced by RequisitionIssues', async () => {
        const tx = createDeleteGuardTx({ requisitionIssue: 1 })
        await expect(
            assertNoDownstreamDependenciesTx(tx, 'RECEIVING', 'RM-260101-01'),
        ).rejects.toMatchObject({
            code: 'DOWNSTREAM_DEPENDENCY_EXISTS',
            statusCode: 409,
        })
    })

    it('blocks deleting Batch referenced by TankPutAways, ConsolidationSources, or CracklingSources', async () => {
        await expect(
            assertNoDownstreamDependenciesTx(
                createDeleteGuardTx({ tankPutAway: 1 }),
                'BATCH',
                'BT-260101-01',
            ),
        ).rejects.toMatchObject({ code: 'DOWNSTREAM_DEPENDENCY_EXISTS' })

        await expect(
            assertNoDownstreamDependenciesTx(
                createDeleteGuardTx({ consolidationSource: 1 }),
                'BATCH',
                'BT-260101-01',
            ),
        ).rejects.toMatchObject({ code: 'DOWNSTREAM_DEPENDENCY_EXISTS' })

        await expect(
            assertNoDownstreamDependenciesTx(
                createDeleteGuardTx({ cracklingSource: 1 }),
                'BATCH',
                'BT-260101-01',
            ),
        ).rejects.toMatchObject({ code: 'DOWNSTREAM_DEPENDENCY_EXISTS' })
    })

    it('blocks deleting Consolidation referenced by Packaging', async () => {
        const tx = createDeleteGuardTx({ packaging: 2 })
        await expect(
            assertNoDownstreamDependenciesTx(tx, 'CONSOLIDATION', 'CL-260101-01'),
        ).rejects.toMatchObject({
            code: 'DOWNSTREAM_DEPENDENCY_EXISTS',
            statusCode: 409,
        })
    })

    it('blocks deleting Packaging referenced by DeliveryItems', async () => {
        const tx = createDeleteGuardTx({ deliveryItem: 1 })
        await expect(
            assertNoDownstreamDependenciesTx(
                tx,
                'PACKAGING',
                'PK-CL-260101-01-001',
            ),
        ).rejects.toMatchObject({
            code: 'DOWNSTREAM_DEPENDENCY_EXISTS',
            statusCode: 409,
        })
    })

    it('allows deletion when zero downstream dependencies exist', async () => {
        const tx = createDeleteGuardTx({})
        await expect(
            assertNoDownstreamDependenciesTx(tx, 'RECEIVING', 'RM-260101-01'),
        ).resolves.toBeUndefined()
        await expect(
            assertNoDownstreamDependenciesTx(tx, 'BATCH', 'BT-260101-01'),
        ).resolves.toBeUndefined()
        await expect(
            assertNoDownstreamDependenciesTx(tx, 'CONSOLIDATION', 'CL-260101-01'),
        ).resolves.toBeUndefined()
        await expect(
            assertNoDownstreamDependenciesTx(tx, 'PACKAGING', 'PK-CL-260101-01-001'),
        ).resolves.toBeUndefined()
    })
})
