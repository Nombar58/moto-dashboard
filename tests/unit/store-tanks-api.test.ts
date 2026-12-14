import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction, Prisma } from '@prisma/client'
import {
    extractDrumIbcContainerCount,
    summarizeDrumIbcTare,
} from '@/lib/packaging-summary'

const { mockPrisma, state, mockAssertTankCapacityTx } = vi.hoisted(() => {
    const dbState = {
        tanks: new Map<string, any>(),
        tankPutAways: new Array<any>(),
        consolidationSources: new Array<any>(),
        consolidations: new Array<any>(),
        packaging: new Array<any>(),
        tankRefs: new Map<
            string,
            {
                batches: number
                tankPutAways: number
                consolidations: number
                consolidationSources: number
                packaging: number
            }
        >(),
        auditLogs: new Array<any>(),
    }

    function clone<T>(val: T): T {
        if (val === null || typeof val !== 'object') {
            return val
        }
        if (val instanceof Date) {
            return new Date(val.getTime()) as T
        }
        if (Prisma.Decimal.isDecimal(val)) {
            return new Prisma.Decimal(val.toString()) as T
        }
        if (Array.isArray(val)) {
            return val.map((item) => clone(item)) as T
        }
        const out: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
            out[k] = clone(v)
        }
        return out as T
    }

    const assertTankCap = vi.fn(async () => ({
        valid: true,
        minKg: 0,
        maxKg: 0,
    }))

    const tx = {
        tank: {
            findUnique: vi.fn(async ({ where, include }: any) => {
                const tank = dbState.tanks.get(where.code)
                if (!tank) return null
                const out = clone(tank)
                if (include?._count) {
                    out._count = dbState.tankRefs.get(where.code) ?? {
                        batches: 0,
                        tankPutAways: 0,
                        consolidations: 0,
                        consolidationSources: 0,
                        packaging: 0,
                    }
                }
                return out
            }),
            create: vi.fn(async ({ data }: any) => {
                const row = {
                    code: data.code,
                    name: data.name,
                    capacityKg: new Prisma.Decimal(data.capacityKg),
                    active: data.active ?? true,
                }
                dbState.tanks.set(row.code, row)
                return clone(row)
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const existing = dbState.tanks.get(where.code)
                const updated = {
                    ...existing,
                    ...(data.name !== undefined ? { name: data.name } : {}),
                    ...(data.capacityKg !== undefined
                        ? { capacityKg: new Prisma.Decimal(data.capacityKg) }
                        : {}),
                    ...(data.active !== undefined ? { active: data.active } : {}),
                }
                dbState.tanks.set(where.code, updated)
                return clone(updated)
            }),
            delete: vi.fn(async ({ where }: any) => {
                const existing = dbState.tanks.get(where.code)
                dbState.tanks.delete(where.code)
                return clone(existing)
            }),
        },
        tankPutAway: {
            findMany: vi.fn(async ({ where }: any) =>
                dbState.tankPutAways
                    .filter((r) => r.tankCode === where.tankCode)
                    .map(clone),
            ),
        },
        consolidationSource: {
            findMany: vi.fn(async ({ where }: any) =>
                dbState.consolidationSources
                    .filter((r) => r.tankCode === where.tankCode)
                    .map(clone),
            ),
        },
        consolidation: {
            findMany: vi.fn(async ({ where }: any) =>
                dbState.consolidations
                    .filter((r) => r.destTankCode === where.destTankCode)
                    .map(clone),
            ),
        },
        packaging: {
            findMany: vi.fn(async ({ where }: any) =>
                dbState.packaging
                    .filter((r) => r.tankCode === where.tankCode)
                    .map(clone),
            ),
        },
        auditLog: {
            create: vi.fn(async ({ data }: any) => {
                const rec = { id: dbState.auditLogs.length + 1, ...clone(data) }
                dbState.auditLogs.push(rec)
                return rec
            }),
        },
    }

    const prismaClient = {
        tank: {
            findMany: vi.fn(async () =>
                Array.from(dbState.tanks.values())
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map(clone),
            ),
        },
        $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    }

    return {
        mockPrisma: prismaClient,
        state: dbState,
        mockAssertTankCapacityTx: assertTankCap,
    }
})

vi.mock('@/lib/db', () => ({
    prisma: mockPrisma,
}))

vi.mock('@/lib/auth/session', () => ({
    requireActiveSession: vi.fn(async () => ({
        userId: 7,
        email: 'store@moto-food.local',
        fullName: 'Store Operator',
        role: 'STORE',
        status: 'ACTIVE',
        tokenVersion: 1,
    })),
}))

vi.mock('@/lib/domain/fifo', async () => {
    const actual = await vi.importActual<typeof import('@/lib/domain/fifo')>(
        '@/lib/domain/fifo',
    )
    return {
        ...actual,
        assertTankCapacityTx: mockAssertTankCapacityTx,
    }
})

import { GET as getTanks, POST as createTank } from '@/app/api/store/tanks/route'
import {
    PATCH as updateTank,
    DELETE as deleteTank,
} from '@/app/api/store/tanks/[code]/route'

function jsonRequest(url: string, method: string, body?: unknown) {
    return new NextRequest(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    })
}

describe('Store Tanks Master CRUD API & Drum/IBC Tare Summary', () => {
    beforeEach(() => {
        state.tanks.clear()
        state.tankPutAways = []
        state.consolidationSources = []
        state.consolidations = []
        state.packaging = []
        state.tankRefs.clear()
        state.auditLogs = []
        mockAssertTankCapacityTx.mockClear()

        state.tanks.set('TANK-01', {
            code: 'TANK-01',
            name: 'Tank 1',
            capacityKg: new Prisma.Decimal(6000),
            active: true,
        })
        state.tanks.set('TANK-02', {
            code: 'TANK-02',
            name: 'Tank 2',
            capacityKg: new Prisma.Decimal(6000),
            active: false,
        })
    })

    it('lists tanks ordered by code with numeric capacityKg', async () => {
        const res = await getTanks(new NextRequest('http://localhost/api/store/tanks'))
        const json = await res.json()
        expect(res.status).toBe(200)
        expect(json.ok).toBe(true)
        expect(json.data.tanks).toHaveLength(2)
        expect(json.data.tanks[0]).toMatchObject({
            code: 'TANK-01',
            capacityKg: 6000,
            active: true,
        })
        expect(json.data.tanks[1]).toMatchObject({
            code: 'TANK-02',
            active: false,
        })
    })

    it('creates a new tank with uppercase code and rejects duplicate codes', async () => {
        const createRes = await createTank(
            jsonRequest('http://localhost/api/store/tanks', 'POST', {
                code: 'tank-05',
                name: 'Holding Tank 5',
                capacityKg: 12000,
                active: true,
            }),
        )
        const createJson = await createRes.json()
        expect(createRes.status).toBe(201)
        expect(createJson.data.tank).toEqual({
            code: 'TANK-05',
            name: 'Holding Tank 5',
            capacityKg: 12000,
            active: true,
        })
        expect(state.auditLogs[0]).toMatchObject({
            action: AuditAction.CREATE,
            entityType: 'Tank',
            entityId: 'TANK-05',
            userId: 7,
        })

        const dupRes = await createTank(
            jsonRequest('http://localhost/api/store/tanks', 'POST', {
                code: 'TANK-05',
                name: 'Duplicate',
                capacityKg: 1000,
            }),
        )
        const dupJson = await dupRes.json()
        expect(dupRes.status).toBe(409)
        expect(dupJson.error.code).toBe('DUPLICATE_TANK')
    })

    it('updates tank metadata, verifies capacity chronology, and blocks deactivating a tank holding oil', async () => {
        // Put 1200 kg in TANK-01
        state.tankPutAways.push({ tankCode: 'TANK-01', kg: 1200 })

        const failDeactivate = await updateTank(
            jsonRequest('http://localhost/api/store/tanks/TANK-01', 'PATCH', {
                active: false,
                reason: 'Attempt deactivate with stock',
            }),
            { params: Promise.resolve({ code: 'TANK-01' }) },
        )
        const failJson = await failDeactivate.json()
        expect(failDeactivate.status).toBe(409)
        expect(failJson.error.code).toBe('TANK_HAS_STOCK')

        const okUpdate = await updateTank(
            jsonRequest('http://localhost/api/store/tanks/TANK-01', 'PATCH', {
                name: 'Tank 1 Upgraded',
                capacityKg: 8500,
                reason: 'Expanded capacity',
            }),
            { params: Promise.resolve({ code: 'TANK-01' }) },
        )
        const okJson = await okUpdate.json()
        expect(okUpdate.status).toBe(200)
        expect(mockAssertTankCapacityTx).toHaveBeenCalledTimes(1)
        expect(okJson.data.tank).toMatchObject({
            code: 'TANK-01',
            name: 'Tank 1 Upgraded',
            capacityKg: 8500,
            active: true,
        })
    })

    it('blocks deleting referenced tanks (409 TANK_IN_USE) and deletes unreferenced tanks with audit log', async () => {
        state.tankRefs.set('TANK-01', {
            batches: 0,
            tankPutAways: 2,
            consolidations: 0,
            consolidationSources: 0,
            packaging: 0,
        })

        const blockedRes = await deleteTank(
            jsonRequest('http://localhost/api/store/tanks/TANK-01', 'DELETE', {
                reason: 'Try delete in use',
            }),
            { params: Promise.resolve({ code: 'TANK-01' }) },
        )
        const blockedJson = await blockedRes.json()
        expect(blockedRes.status).toBe(409)
        expect(blockedJson.error.code).toBe('TANK_IN_USE')

        const okRes = await deleteTank(
            jsonRequest('http://localhost/api/store/tanks/TANK-02', 'DELETE', {
                reason: 'Decommissioned empty tank',
            }),
            { params: Promise.resolve({ code: 'TANK-02' }) },
        )
        const okJson = await okRes.json()
        expect(okRes.status).toBe(200)
        expect(okJson.data.deletedCode).toBe('TANK-02')
        expect(state.tanks.has('TANK-02')).toBe(false)
        expect(state.auditLogs[0]).toMatchObject({
            action: AuditAction.DELETE,
            entityType: 'Tank',
            entityId: 'TANK-02',
            reason: 'Decommissioned empty tank',
        })
    })

    it('summarizes Drum and IBC container counts and total tare weight while ignoring TANK_CAR', () => {
        expect(extractDrumIbcContainerCount('5 DRUM')).toBe(5)
        expect(extractDrumIbcContainerCount('3 ibc / Seal #12')).toBe(3)
        expect(extractDrumIbcContainerCount('SEAL-998')).toBe(1)

        const summary = summarizeDrumIbcTare([
            {
                packagingTypeCode: 'DRUM',
                containerNo: '4 DRUM',
                tareKg: '60.000',
            },
            {
                packagingTypeCode: 'IBC',
                containerNo: '2 IBC',
                tareKg: 120,
            },
            {
                packagingTypeCode: 'TANK_CAR',
                containerNo: 'TC-881',
                tareKg: 1500,
            },
        ])

        expect(summary).toEqual({
            packageCount: 2,
            totalContainers: 6,
            totalTareKg: 180,
        })
    })
})
