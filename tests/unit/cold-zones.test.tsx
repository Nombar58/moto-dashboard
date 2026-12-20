import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
    buildCabinetZones,
    formatColdLocation,
    isValidZoneForCabinet,
    normalizeZoneCode,
    resolveCabinetZoneCount,
} from '@/lib/domain/cold-zones'
import { issueRmStrictFifoTx } from '@/lib/domain/fifo'
import type { DbTx } from '@/lib/db'
import {
    ColdZoneMapPanel,
    type ColdCabinetZoneMapModel,
} from '@/app/(protected)/store/_components/ColdZoneMapPanel'

afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
})

describe('cold-zones domain helper', () => {
    it('resolves MOTO default zone counts (CS-001: 6, CS-002: 6, CS-003: 12)', () => {
        expect(resolveCabinetZoneCount('CS-001')).toBe(6)
        expect(resolveCabinetZoneCount('CS-002')).toBe(6)
        expect(resolveCabinetZoneCount('CS-003')).toBe(12)

        expect(buildCabinetZones('CS-001')).toEqual([
            'Z1',
            'Z2',
            'Z3',
            'Z4',
            'Z5',
            'Z6',
        ])
        expect(buildCabinetZones('CS-002')).toHaveLength(6)
        expect(buildCabinetZones('CS-003')).toEqual([
            'Z1',
            'Z2',
            'Z3',
            'Z4',
            'Z5',
            'Z6',
            'Z7',
            'Z8',
            'Z9',
            'Z10',
            'Z11',
            'Z12',
        ])
    })

    it('normalizes and validates zone codes per cabinet capacity', () => {
        expect(normalizeZoneCode('z3')).toBe('Z3')
        expect(normalizeZoneCode('Zone 12')).toBe('Z12')
        expect(normalizeZoneCode('   ')).toBeNull()

        expect(isValidZoneForCabinet('CS-001', 'Z6')).toBe(true)
        expect(isValidZoneForCabinet('CS-001', 'Z7')).toBe(false)
        expect(isValidZoneForCabinet('CS-002', 'Z7')).toBe(false)
        expect(isValidZoneForCabinet('CS-003', 'Z12')).toBe(true)
        expect(isValidZoneForCabinet('CS-003', 'Z13')).toBe(false)

        expect(formatColdLocation('CS-001', 'z2')).toBe('CS-001 · Z2')
        expect(formatColdLocation('CS-001', null)).toBe('CS-001')
    })
})

describe('issueRmStrictFifoTx multi-zone split', () => {
    it('splits a single RM lot across Z1 and Z2 in FIFO put-away order with incrementing rounds', async () => {
        let nextIssueId = 1
        const createdIssues: Array<Record<string, unknown>> = []
        const tx = {
            $queryRaw: vi.fn(async () => [
                {
                    lot_no: 'RM-261220-01',
                    received_at: new Date('2026-12-20T01:00:00Z'),
                    remaining_kg: 2000,
                },
            ]),
            coldPutAway: {
                findMany: vi.fn(async () => [
                    {
                        lotNo: 'RM-261220-01',
                        cabinetCode: 'CS-001',
                        zoneCode: 'Z1',
                        at: new Date('2026-12-20T02:00:00Z'),
                        kg: 1000,
                    },
                    {
                        lotNo: 'RM-261220-01',
                        cabinetCode: 'CS-001',
                        zoneCode: 'Z2',
                        at: new Date('2026-12-20T02:10:00Z'),
                        kg: 1000,
                    },
                ]),
            },
            requisitionIssue: {
                findMany: vi.fn(async () => []),
                create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
                    createdIssues.push(data)
                    return { id: nextIssueId++, ...data }
                }),
            },
            requisitionReturn: {
                findMany: vi.fn(async () => []),
            },
            receiving: {
                update: vi.fn(async () => ({})),
            },
        } as unknown as DbTx

        const allocations = await issueRmStrictFifoTx(tx, {
            requisitionNo: 'RQ-261220-01',
            round: 1,
            issuedAt: new Date('2026-12-20T04:00:00Z'),
            rawMaterialSku: 'BEEF-FAT',
            requestedKg: 1200,
        })

        expect(allocations).toEqual([
            {
                lotNo: 'RM-261220-01',
                cabinetCode: 'CS-001',
                zoneCode: 'Z1',
                takeKg: 1000,
                round: 1,
                remainingAfterKg: 1000,
                issueId: 1,
            },
            {
                lotNo: 'RM-261220-01',
                cabinetCode: 'CS-001',
                zoneCode: 'Z2',
                takeKg: 200,
                round: 2,
                remainingAfterKg: 800,
                issueId: 2,
            },
        ])
        expect(createdIssues).toHaveLength(2)
        expect(createdIssues[0].zoneCode).toBe('Z1')
        expect(createdIssues[1].zoneCode).toBe('Z2')
    })
})

describe('ColdZoneMapPanel UI', () => {
    it('renders 6 zones for CS-001 and 12 zones for CS-003, highlights FIFO head, and handles clicks & quick put-away', () => {
        const cs001: ColdCabinetZoneMapModel = {
            code: 'CS-001',
            name: 'Cold Storage 1',
            room: 'Cold Storage',
            status: 'ACTIVE',
            zoneCount: 6,
            occupiedZoneCount: 1,
            unassignedZoneKg: 0,
            storedKg: 500,
            headOfFifoLotNo: 'RM-261210-01',
            headOfFifoZoneCode: 'Z2',
            zones: buildCabinetZones('CS-001').map((zoneCode) =>
                zoneCode === 'Z2'
                    ? {
                          zoneCode,
                          storedKg: 500,
                          activeLotCount: 1,
                          headOfFifoLotNo: 'RM-261210-01',
                          lots: [
                              {
                                  lotNo: 'RM-261210-01',
                                  rawMaterialSku: 'BEEF-FAT',
                                  rawMaterialName: 'ไขมันวัว',
                                  receivedAt: '2026-12-10T01:00:00Z',
                                  kg: 500,
                                  isHeadOfFifo: true,
                              },
                          ],
                      }
                    : {
                          zoneCode,
                          storedKg: 0,
                          activeLotCount: 0,
                          headOfFifoLotNo: null,
                          lots: [],
                      },
            ),
        }

        const onSelectZone = vi.fn()
        const onQuickPutAway = vi.fn()

        const { rerender } = render(
            <ColdZoneMapPanel
                cabinet={cs001}
                selectedZoneCode={null}
                canWrite
                hasUnstoredLots
                onSelectZone={onSelectZone}
                onQuickPutAway={onQuickPutAway}
            />,
        )

        expect(screen.getByText('CS-001 Zone Map (1/6 Zones)')).toBeInTheDocument()
        expect(screen.getByText('FIFO')).toBeInTheDocument()
        expect(screen.getAllByText('RM-261210-01').length).toBeGreaterThanOrEqual(1)

        fireEvent.click(screen.getByText('Z2'))
        expect(onSelectZone).toHaveBeenCalledWith('Z2')

        fireEvent.click(screen.getByLabelText('Put away into CS-001 Z3'))
        expect(onQuickPutAway).toHaveBeenCalledWith('CS-001', 'Z3')

        const cs003: ColdCabinetZoneMapModel = {
            ...cs001,
            code: 'CS-003',
            name: 'Cold Storage 3',
            zoneCount: 12,
            occupiedZoneCount: 0,
            storedKg: 0,
            headOfFifoLotNo: null,
            headOfFifoZoneCode: null,
            zones: buildCabinetZones('CS-003').map((zoneCode) => ({
                zoneCode,
                storedKg: 0,
                activeLotCount: 0,
                headOfFifoLotNo: null,
                lots: [],
            })),
        }

        rerender(
            <ColdZoneMapPanel
                cabinet={cs003}
                selectedZoneCode={null}
                canWrite={false}
                hasUnstoredLots={false}
                onSelectZone={onSelectZone}
            />,
        )

        expect(screen.getByText('CS-003 Zone Map (0/12 Zones)')).toBeInTheDocument()
        expect(screen.getByText('Z12')).toBeInTheDocument()
    })
})
