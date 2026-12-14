import '@testing-library/jest-dom/vitest'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react'
import React from 'react'

const {
    mockSessionState,
    mockSearchParams,
    mockRouterPush,
    mockPrisma,
} = vi.hoisted(() => ({
    mockSessionState: {
        current: null as null | {
            userId: number
            email: string
            fullName: string
            role:
                | 'SUPER_ADMIN'
                | 'EXECUTIVE'
                | 'PLANNER'
                | 'PURCHASE'
                | 'STORE'
                | 'PRODUCTION'
                | 'QA'
            department: string
            mustChangePassword: boolean
            tokenVersion: number
        },
    },
    mockSearchParams: {
        q: '',
    },
    mockRouterPush: vi.fn(),
    mockPrisma: {
        user: { findUnique: vi.fn() },
        supplier: { findUnique: vi.fn(), findMany: vi.fn() },
        customer: { findUnique: vi.fn(), findMany: vi.fn() },
        rawMaterial: { findMany: vi.fn() },
        product: { findMany: vi.fn() },
        tank: { findMany: vi.fn() },
        packagingType: { findMany: vi.fn() },
        coldCabinet: { findMany: vi.fn() },
        receiving: { findUnique: vi.fn(), findMany: vi.fn() },
        receivingSupplier: { findMany: vi.fn() },
        coldPutAway: { findMany: vi.fn() },
        requisition: { findUnique: vi.fn(), findMany: vi.fn() },
        requisitionIssue: { findMany: vi.fn() },
        requisitionReturn: { findMany: vi.fn() },
        batch: { findUnique: vi.fn(), findMany: vi.fn() },
        finishGood: { findMany: vi.fn() },
        cracklingLot: { findUnique: vi.fn(), findMany: vi.fn() },
        cracklingSource: { findMany: vi.fn() },
        qaInspection: { findMany: vi.fn() },
        tankPutAway: { findMany: vi.fn() },
        consolidation: { findUnique: vi.fn(), findMany: vi.fn() },
        consolidationSource: { findMany: vi.fn() },
        packaging: { findUnique: vi.fn(), findMany: vi.fn() },
        salesOrder: { findUnique: vi.fn(), findMany: vi.fn() },
        salesOrderLine: { findMany: vi.fn() },
        delivery: { findUnique: vi.fn(), findMany: vi.fn() },
        deliveryItem: { findMany: vi.fn() },
        auditLog: { create: vi.fn() },
        $transaction: vi.fn(),
    },
}))

vi.mock('@/lib/db', () => ({
    prisma: mockPrisma,
}))

vi.mock('@/lib/auth/session', async () => {
    const actual = await vi.importActual<typeof import('@/lib/auth/session')>(
        '@/lib/auth/session',
    )
    const { UnauthorizedError } = await import('@/lib/api/response')
    return {
        ...actual,
        getActiveSession: vi.fn(async () => mockSessionState.current),
        requireActiveSession: vi.fn(async () => {
            if (!mockSessionState.current) {
                throw new UnauthorizedError('Authentication required')
            }
            return mockSessionState.current
        }),
    }
})

vi.mock('next/navigation', () => ({
    useRouter: () => ({
        push: mockRouterPush,
        replace: vi.fn(),
    }),
    useSearchParams: () => ({
        get: (key: string) => (key === 'q' ? mockSearchParams.q || null : null),
    }),
}))

import { DomainError } from '@/lib/domain/fifo'
import {
    computeWeightedCoaMetrics,
    resolveCoaMetricsTx,
} from '@/lib/domain/coa'
import {
    traceBackward,
    traceForward,
    searchTraceability,
} from '@/lib/domain/traceability'
import {
    exportHistoryReplayWorkbook,
    exportAuditReportWorkbook,
    HISTORY_REPLAY_SHEETS,
    AUDIT_REPORT_SHEETS,
} from '@/lib/excel/exporter'
import { parseAuditWorkbookBuffer } from '@/lib/excel/seed-parser'
import { canAccessPath } from '@/lib/auth/rbac'
import { GET as getBackwardRoute } from '@/app/api/traceability/backward/[deliveryNo]/route'
import { GET as getForwardRoute } from '@/app/api/traceability/forward/[lotNo]/route'
import { GET as getSearchRoute } from '@/app/api/traceability/search/route'
import { POST as postHistoryReplayRoute } from '@/app/api/import-export/history-replay/route'
import { GET as getAuditReportRoute } from '@/app/api/import-export/audit-report/route'
import TraceabilityPage from '@/app/(protected)/traceability/page'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'

const REAL_WORKBOOK_PATH = path.resolve(
    process.cwd(),
    '../Mockup_Audit_FIFO.xlsx',
)

function makeSession(
    role:
        | 'SUPER_ADMIN'
        | 'EXECUTIVE'
        | 'PLANNER'
        | 'PURCHASE'
        | 'STORE'
        | 'PRODUCTION'
        | 'QA',
) {
    return {
        userId: 1,
        email: `${role.toLowerCase()}@motofood.local`,
        fullName: role,
        role,
        department: role === 'SUPER_ADMIN' ? 'ALL' : role,
        mustChangePassword: false,
        tokenVersion: 1,
    }
}

/**
 * Builds a complete, interconnected in-memory dataset for mocked Prisma queries
 * covering Supplier -> RM -> RQ -> BT -> FG-BT -> CL -> PK -> DN -> SO -> Customer
 * as well as Crackling (BT -> CK -> DN).
 */
function setupMockDataset() {
    const suppliers = [
        {
            code: 'TH-MCY',
            name: 'โรงงานแปรรูป มิตรเชียงยืน',
            taxId: null,
            contactName: null,
            phone: null,
            email: null,
            address: null,
            province: 'ขอนแก่น',
            buyerName: 'Purchase Team',
            status: 'ACTIVE',
            aliases: null,
        },
    ]
    const customers = [
        {
            code: 'CUS-002',
            name: 'บริษัท เอส พี เอ็ม อาหารสัตว์ จำกัด',
            taxId: null,
            contactName: 'Sale',
            phone: null,
            email: null,
            address: null,
            status: 'ACTIVE',
        },
    ]
    const rawMaterials = [
        {
            sku: 'BEEF-FAT',
            name: 'มันวัว',
            description: 'Beef fat raw material',
            category: 'RAW_FAT',
            status: 'ACTIVE',
        },
    ]
    const products = [
        {
            sku: 'TALLOW',
            name: 'ไขมันโคบริสุทธิ์',
            description: 'Beef Tallow',
            status: 'ACTIVE',
        },
        {
            sku: 'CRACKLING',
            name: 'กากเจียว',
            description: 'Crackling',
            status: 'ACTIVE',
        },
    ]
    const tanks = [
        { code: 'TANK-04', name: 'Tank 04', capacityKg: 10000, active: true },
    ]
    const packagingTypes = [
        { code: 'TANK_CAR', name: 'Tank Car', unit: 'TRUCK', active: true },
    ]
    const coldCabinets = [
        {
            code: 'CS-001',
            name: 'Cold Room 1',
            room: 'R1',
            minTempC: -20,
            maxTempC: -15,
            status: 'ACTIVE',
        },
    ]
    const receivings = [
        {
            lotNo: 'RM-260401-01',
            receivingNo: 'RCV-260401-001',
            receivedAt: new Date('2026-04-01T00:00:00.000Z'),
            rawMaterialSku: 'BEEF-FAT',
            vehicleNo: '70-1111',
            grossKg: 2050,
            tareKg: 50,
            netKg: 2000,
            remainingKg: 0,
            note: null,
        },
    ]
    const receivingSuppliers = [
        {
            id: 1,
            lotNo: 'RM-260401-01',
            supplierCode: 'TH-MCY',
            billedKg: 2000,
            unitPrice: 18.5,
        },
    ]
    const coldPutAways = [
        {
            id: 1,
            at: new Date('2026-04-01T01:00:00.000Z'),
            lotNo: 'RM-260401-01',
            cabinetCode: 'CS-001',
            kg: 2000,
        },
    ]
    const requisitions = [
        {
            requisitionNo: 'RQ-260610-01',
            requestedAt: new Date('2026-06-09T00:00:00.000Z'),
            neededAt: new Date('2026-06-10T00:00:00.000Z'),
            rawMaterialSku: 'BEEF-FAT',
            kg: 2000,
            note: null,
        },
    ]
    const requisitionIssues = [
        {
            id: 1,
            requisitionNo: 'RQ-260610-01',
            round: 1,
            issuedAt: new Date('2026-06-10T00:00:00.000Z'),
            lotNo: 'RM-260401-01',
            cabinetCode: 'CS-001',
            kg: 2000,
        },
    ]
    const requisitionReturns: unknown[] = []
    const batches = [
        {
            batchNo: 'BT-260610-01',
            batchDate: new Date('2026-06-10T00:00:00.000Z'),
            batchType: 'NORMAL',
            requisitionNo: 'RQ-260610-01',
            hotOilTempC: 130,
            renderingTempC: 115,
            source: 'HISTORICAL',
            ref: null,
            tankCode: 'TANK-04',
            initialOilKg: 500,
            startedAt: new Date('2026-06-10T01:00:00.000Z'),
            endedAt: new Date('2026-06-10T04:00:00.000Z'),
            isBackdated: false,
            note: null,
        },
    ]
    const finishGoods = [
        {
            batchNo: 'BT-260610-01',
            startedAt: new Date('2026-06-10T01:00:00.000Z'),
            endedAt: new Date('2026-06-10T04:00:00.000Z'),
            oilKg: 1400,
            cracklingKg: 400,
        },
    ]
    const cracklingLots = [
        {
            ckLotNo: 'CK-260610-01',
            collectedAt: new Date('2026-06-10T05:00:00.000Z'),
            productSku: 'CRACKLING',
            remainingKg: 100,
        },
    ]
    const cracklingSources = [
        {
            id: 1,
            ckLotNo: 'CK-260610-01',
            batchNo: 'BT-260610-01',
            kg: 400,
        },
    ]
    const qaInspections = [
        {
            id: 10,
            lotNo: 'FG-BT-260610-01',
            stage: 'POST_PRODUCTION',
            inspectedAt: new Date('2026-06-10T04:30:00.000Z'),
            specCode: 'FG-OIL',
            specVersion: 1,
            ffaPct: 0.65,
            mcPct: 0.25,
            moisturePct: null,
            result: 'FAIL',
            retestOfId: null,
        },
        {
            id: 11,
            lotNo: 'FG-BT-260610-01',
            stage: 'POST_PRODUCTION',
            inspectedAt: new Date('2026-06-10T04:45:00.000Z'),
            specCode: 'FG-OIL',
            specVersion: 1,
            ffaPct: 0.32,
            mcPct: 0.14,
            moisturePct: null,
            result: 'PASS',
            retestOfId: 10,
        },
        {
            id: 12,
            lotNo: 'CK-260610-01',
            stage: 'CRACKLING',
            inspectedAt: new Date('2026-06-10T05:30:00.000Z'),
            specCode: 'CK-MOIST',
            specVersion: 1,
            ffaPct: null,
            mcPct: null,
            moisturePct: 4.5,
            result: 'PASS',
            retestOfId: null,
        },
    ]
    const tankPutAways = [
        {
            lotNo: 'FG-BT-260610-01',
            at: new Date('2026-06-10T04:30:00.000Z'),
            tankCode: 'TANK-04',
            kg: 1400,
        },
    ]
    const consolidations = [
        {
            clLotNo: 'CL-260610-01',
            consolidatedAt: new Date('2026-06-10T06:00:00.000Z'),
            destTankCode: 'TANK-04',
            outputKg: 1400,
            remainingKg: 0,
        },
    ]
    const consolidationSources = [
        {
            id: 1,
            clLotNo: 'CL-260610-01',
            lotNo: 'FG-BT-260610-01',
            tankCode: 'TANK-04',
            kg: 1400,
        },
    ]
    const packaging = [
        {
            packageNo: 'PK-CL-260610-01-001',
            packagedAt: new Date('2026-06-10T07:00:00.000Z'),
            clLotNo: 'CL-260610-01',
            tankCode: 'TANK-04',
            packagingTypeCode: 'TANK_CAR',
            containerNo: 'TC-01',
            grossKg: 1400,
            tareKg: 0,
            netKg: 1400,
        },
    ]
    const salesOrders = [
        {
            soNumber: 'SO-260702-01',
            customerCode: 'CUS-002',
            orderDate: new Date('2026-07-02T00:00:00.000Z'),
            targetDeliveryDate: null,
            customerPoRef: 'POF69070015',
            status: 'OPEN',
        },
    ]
    const salesOrderLines = [
        {
            id: 1,
            soNumber: 'SO-260702-01',
            productSku: 'TALLOW',
            kg: 1400,
            unitPrice: 28,
        },
    ]
    const deliveries = [
        {
            deliveryNo: 'DN-260703-01',
            soNumber: 'SO-260702-01',
            customerCode: 'CUS-002',
            deliveryDate: new Date('2026-07-03T08:46:00.000Z'),
            dispatchedAt: new Date('2026-07-03T08:46:00.000Z'),
            vehicleNo: '81-9999',
        },
        {
            deliveryNo: 'DN-260703-02',
            soNumber: 'SO-260702-01',
            customerCode: 'CUS-002',
            deliveryDate: new Date('2026-07-03T09:00:00.000Z'),
            dispatchedAt: new Date('2026-07-03T09:00:00.000Z'),
            vehicleNo: '81-9999',
        },
    ]
    const deliveryItems = [
        {
            id: 1,
            deliveryNo: 'DN-260703-01',
            packageNo: 'PK-CL-260610-01-001',
            ckLotNo: null,
            kg: 1400,
        },
        {
            id: 2,
            deliveryNo: 'DN-260703-02',
            packageNo: null,
            ckLotNo: 'CK-260610-01',
            kg: 300,
        },
    ]

    mockPrisma.supplier.findMany.mockResolvedValue(suppliers)
    mockPrisma.customer.findMany.mockResolvedValue(customers)
    mockPrisma.rawMaterial.findMany.mockResolvedValue(rawMaterials)
    mockPrisma.product.findMany.mockResolvedValue(products)
    mockPrisma.tank.findMany.mockResolvedValue(tanks)
    mockPrisma.packagingType.findMany.mockResolvedValue(packagingTypes)
    mockPrisma.coldCabinet.findMany.mockResolvedValue(coldCabinets)
    mockPrisma.receiving.findMany.mockResolvedValue(receivings)
    mockPrisma.receivingSupplier.findMany.mockResolvedValue(receivingSuppliers)
    mockPrisma.coldPutAway.findMany.mockResolvedValue(coldPutAways)
    mockPrisma.requisition.findMany.mockResolvedValue(requisitions)
    mockPrisma.requisitionIssue.findMany.mockResolvedValue(requisitionIssues)
    mockPrisma.requisitionReturn.findMany.mockResolvedValue(requisitionReturns)
    mockPrisma.batch.findMany.mockResolvedValue(batches)
    mockPrisma.finishGood.findMany.mockResolvedValue(finishGoods)
    mockPrisma.cracklingLot.findMany.mockResolvedValue(cracklingLots)
    mockPrisma.cracklingSource.findMany.mockResolvedValue(cracklingSources)
    mockPrisma.qaInspection.findMany.mockResolvedValue(qaInspections)
    mockPrisma.tankPutAway.findMany.mockResolvedValue(tankPutAways)
    mockPrisma.consolidation.findMany.mockResolvedValue(consolidations)
    mockPrisma.consolidationSource.findMany.mockResolvedValue(consolidationSources)
    mockPrisma.packaging.findMany.mockResolvedValue(packaging)
    mockPrisma.salesOrder.findMany.mockResolvedValue(salesOrders)
    mockPrisma.salesOrderLine.findMany.mockResolvedValue(salesOrderLines)
    mockPrisma.delivery.findMany.mockResolvedValue(deliveries)
    mockPrisma.deliveryItem.findMany.mockResolvedValue(deliveryItems)

    mockPrisma.delivery.findUnique.mockImplementation(
        async ({ where }: { where: { deliveryNo: string } }) =>
            deliveries.find((d) => d.deliveryNo === where.deliveryNo) ?? null,
    )
    mockPrisma.packaging.findUnique.mockImplementation(
        async ({ where }: { where: { packageNo: string } }) =>
            packaging.find((p) => p.packageNo === where.packageNo) ?? null,
    )
    mockPrisma.consolidation.findUnique.mockImplementation(
        async ({ where }: { where: { clLotNo: string } }) =>
            consolidations.find((c) => c.clLotNo === where.clLotNo) ?? null,
    )
    mockPrisma.cracklingLot.findUnique.mockImplementation(
        async ({ where }: { where: { ckLotNo: string } }) =>
            cracklingLots.find((c) => c.ckLotNo === where.ckLotNo) ?? null,
    )
    mockPrisma.batch.findUnique.mockImplementation(
        async ({ where }: { where: { batchNo: string } }) =>
            batches.find((b) => b.batchNo === where.batchNo) ?? null,
    )
    mockPrisma.receiving.findUnique.mockImplementation(
        async ({ where }: { where: { lotNo: string } }) =>
            receivings.find((r) => r.lotNo === where.lotNo) ?? null,
    )
    mockPrisma.supplier.findUnique.mockImplementation(
        async ({ where }: { where: { code: string } }) =>
            suppliers.find((s) => s.code === where.code) ?? null,
    )
    mockPrisma.salesOrder.findUnique.mockImplementation(
        async ({ where }: { where: { soNumber: string } }) =>
            salesOrders.find((so) => so.soNumber === where.soNumber) ?? null,
    )
}

describe('COA Weighted-Average & Resolution Engine', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('computes weighted average metrics (600 kg @ 0.20% FFA + 400 kg @ 0.45% FFA = 0.30% FFA)', () => {
        const result = computeWeightedCoaMetrics([
            { kg: 600, ffaPct: 0.2, mcPct: 0.1 },
            { kg: 400, ffaPct: 0.45, mcPct: 0.2 },
        ])

        expect(result).toEqual({
            ffaPct: 0.3,
            mcPct: 0.14,
            totalKg: 1000,
        })
    })

    it('ignores null metrics safely per metric and guards totalKg <= 0', () => {
        const result = computeWeightedCoaMetrics([
            { kg: 600, ffaPct: 0.2, mcPct: null },
            { kg: 400, ffaPct: 0.45, mcPct: 0.12 },
        ])

        expect(result).toEqual({
            ffaPct: 0.3,
            mcPct: 0.12,
            totalKg: 1000,
        })

        const allNullMc = computeWeightedCoaMetrics([
            { kg: 500, ffaPct: 0.25, mcPct: null },
        ])
        expect(allNullMc).toEqual({
            ffaPct: 0.25,
            mcPct: null,
            totalKg: 500,
        })

        expect(() => computeWeightedCoaMetrics([])).toThrow(DomainError)
        expect(() =>
            computeWeightedCoaMetrics([{ kg: 0, ffaPct: 0.2, mcPct: 0.1 }]),
        ).toThrow(DomainError)
    })

    it('prefers POST_CONSOLIDATION (latest retest) over POST_PRODUCTION weighted batch avg', async () => {
        const mockTx = {
            qaInspection: {
                findMany: vi.fn().mockResolvedValue([
                    {
                        id: 1,
                        lotNo: 'CL-260610-01',
                        stage: 'POST_CONSOLIDATION',
                        inspectedAt: new Date('2026-06-10T06:10:00.000Z'),
                        specCode: 'FG-OIL',
                        specVersion: 1,
                        ffaPct: 0.88,
                        mcPct: 0.31,
                        moisturePct: null,
                        result: 'FAIL',
                        retestOfId: null,
                    },
                    {
                        id: 2,
                        lotNo: 'CL-260610-01',
                        stage: 'POST_CONSOLIDATION',
                        inspectedAt: new Date('2026-06-10T06:20:00.000Z'),
                        specCode: 'FG-OIL',
                        specVersion: 1,
                        ffaPct: 0.28,
                        mcPct: 0.11,
                        moisturePct: null,
                        result: 'PASS',
                        retestOfId: 1,
                    },
                ]),
            },
            consolidationSource: { findMany: vi.fn() },
        }

        const resolved = await resolveCoaMetricsTx(mockTx as never, {
            clLotNo: 'CL-260610-01',
        })

        expect(resolved).toEqual({
            ffaPct: 0.28,
            mcPct: 0.11,
            moisturePct: null,
            specCode: 'FG-OIL',
            specVersion: 1,
            method: 'POST_CONSOLIDATION',
        })
        expect(mockTx.consolidationSource.findMany).not.toHaveBeenCalled()
    })

    it('falls back to WEIGHTED_BATCH_AVG from ConsolidationSources + POST_PRODUCTION inspections and handles CRACKLING', async () => {
        const mockTx = {
            qaInspection: {
                findMany: vi
                    .fn()
                    // 1st call: POST_CONSOLIDATION -> none
                    .mockResolvedValueOnce([])
                    // 2nd call: POST_PRODUCTION for source FG-BT lots
                    .mockResolvedValueOnce([
                        {
                            id: 10,
                            lotNo: 'FG-BT-1',
                            stage: 'POST_PRODUCTION',
                            inspectedAt: new Date('2026-06-10T04:00:00.000Z'),
                            specCode: 'FG-OIL',
                            specVersion: 1,
                            ffaPct: 0.2,
                            mcPct: 0.1,
                            moisturePct: null,
                            result: 'PASS',
                            retestOfId: null,
                        },
                        {
                            id: 11,
                            lotNo: 'FG-BT-2',
                            stage: 'POST_PRODUCTION',
                            inspectedAt: new Date('2026-06-10T05:00:00.000Z'),
                            specCode: 'FG-OIL',
                            specVersion: 1,
                            ffaPct: 0.45,
                            mcPct: 0.2,
                            moisturePct: null,
                            result: 'PASS',
                            retestOfId: null,
                        },
                    ])
                    // 3rd call: CRACKLING for CK-1
                    .mockResolvedValueOnce([
                        {
                            id: 20,
                            lotNo: 'CK-1',
                            stage: 'CRACKLING',
                            inspectedAt: new Date('2026-06-10T06:00:00.000Z'),
                            specCode: 'CK-MOIST',
                            specVersion: 1,
                            ffaPct: null,
                            mcPct: null,
                            moisturePct: 5.4,
                            result: 'PASS',
                            retestOfId: null,
                        },
                    ]),
            },
            consolidationSource: {
                findMany: vi.fn().mockResolvedValue([
                    { clLotNo: 'CL-1', lotNo: 'FG-BT-1', kg: 600 },
                    { clLotNo: 'CL-1', lotNo: 'FG-BT-2', kg: 400 },
                ]),
            },
        }

        const clResolved = await resolveCoaMetricsTx(mockTx as never, {
            clLotNo: 'CL-1',
        })
        expect(clResolved).toEqual({
            ffaPct: 0.3,
            mcPct: 0.14,
            moisturePct: null,
            specCode: 'FG-OIL',
            specVersion: 1,
            method: 'WEIGHTED_BATCH_AVG',
        })

        const ckResolved = await resolveCoaMetricsTx(mockTx as never, {
            ckLotNo: 'CK-1',
        })
        expect(ckResolved).toEqual({
            ffaPct: null,
            mcPct: null,
            moisturePct: 5.4,
            specCode: 'CK-MOIST',
            specVersion: 1,
            method: 'CRACKLING',
        })
    })
})

describe('Traceability Graph Engine & PURCHASE Role Scoping', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        setupMockDataset()
    })

    it('traceBackward resolves DN -> PK -> CL -> FG-BT -> BT -> RQ -> RM -> Supplier and crackling path', async () => {
        const oilGraph = await traceBackward(mockPrisma as never, 'DN-260703-01')
        expect(oilGraph.direction).toBe('BACKWARD')
        expect(oilGraph.scopeMode).toBe('FULL')
        expect(oilGraph.summary.stagesPresent).toEqual(
            expect.arrayContaining([
                'DELIVERY',
                'PACKAGING',
                'CONSOLIDATION',
                'FINISH_GOOD',
                'BATCH',
                'REQUISITION',
                'RECEIVING',
                'SUPPLIER',
                'SALES_ORDER',
                'CUSTOMER',
            ]),
        )
        expect(oilGraph.nodes.some((n) => n.code === 'TH-MCY')).toBe(true)
        expect(oilGraph.nodes.some((n) => n.code === 'RM-260401-01')).toBe(true)
        expect(oilGraph.nodes.some((n) => n.code === 'BT-260610-01')).toBe(true)
        expect(oilGraph.nodes.some((n) => n.code === 'CL-260610-01')).toBe(true)
        expect(oilGraph.edges.length).toBeGreaterThanOrEqual(7)

        const ckGraph = await traceBackward(mockPrisma as never, 'DN-260703-02')
        expect(ckGraph.nodes.some((n) => n.code === 'CK-260610-01')).toBe(true)
        expect(ckGraph.nodes.some((n) => n.code === 'BT-260610-01')).toBe(true)
        expect(ckGraph.nodes.some((n) => n.code === 'TH-MCY')).toBe(true)
    })

    it('traceForward resolves Supplier / RM- -> RQ -> BT -> FG-BT -> CL -> PK -> DN -> Customer + CK', async () => {
        const rmGraph = await traceForward(mockPrisma as never, 'RM-260401-01')
        expect(rmGraph.direction).toBe('FORWARD')
        expect(rmGraph.scopeMode).toBe('FULL')
        expect(rmGraph.nodes.some((n) => n.code === 'TH-MCY')).toBe(true)
        expect(rmGraph.nodes.some((n) => n.code === 'BT-260610-01')).toBe(true)
        expect(rmGraph.nodes.some((n) => n.code === 'CL-260610-01')).toBe(true)
        expect(rmGraph.nodes.some((n) => n.code === 'CK-260610-01')).toBe(true)
        expect(rmGraph.nodes.some((n) => n.code === 'DN-260703-01')).toBe(true)
        expect(rmGraph.nodes.some((n) => n.code === 'DN-260703-02')).toBe(true)
        expect(rmGraph.nodes.some((n) => n.code === 'CUS-002')).toBe(true)

        const supGraph = await traceForward(mockPrisma as never, 'TH-MCY')
        expect(supGraph.nodes.some((n) => n.code === 'RM-260401-01')).toBe(true)
        expect(supGraph.nodes.some((n) => n.code === 'CUS-002')).toBe(true)
    })

    it('strictly scopes PURCHASE traceability to RM-SO (Supplier, Receiving, SalesOrder, Customer) without internal Production/QA metrics', async () => {
        const backwardPurchase = await traceBackward(
            mockPrisma as never,
            'DN-260703-01',
            { role: 'PURCHASE' },
        )
        expect(backwardPurchase.scopeMode).toBe('RM_SO_ONLY')
        const allowedStages = new Set([
            'SUPPLIER',
            'RECEIVING',
            'SALES_ORDER',
            'CUSTOMER',
        ])
        expect(backwardPurchase.nodes.length).toBeGreaterThanOrEqual(4)
        for (const node of backwardPurchase.nodes) {
            expect(allowedStages.has(node.stage)).toBe(true)
        }
        expect(
            backwardPurchase.nodes.some((n) => n.code === 'BT-260610-01'),
        ).toBe(false)
        expect(
            backwardPurchase.nodes.some((n) => n.code === 'CL-260610-01'),
        ).toBe(false)

        const forwardPurchase = await traceForward(
            mockPrisma as never,
            'RM-260401-01',
            { role: 'PURCHASE' },
        )
        expect(forwardPurchase.scopeMode).toBe('RM_SO_ONLY')
        for (const node of forwardPurchase.nodes) {
            expect(allowedStages.has(node.stage)).toBe(true)
        }
        expect(
            forwardPurchase.nodes.some((n) => n.code === 'SO-260702-01'),
        ).toBe(true)
        expect(
            forwardPurchase.nodes.some((n) => n.code === 'CUS-002'),
        ).toBe(true)

        const purchaseSearch = await searchTraceability(
            mockPrisma as never,
            'BT-260610',
            { role: 'PURCHASE' },
        )
        expect(purchaseSearch.matches).toEqual([])
    })

    it('does NOT emit Cartesian RM_TO_SO_LINK edges between disconnected RM lots and Sales Orders in PURCHASE projection', async () => {
        // Extend mock dataset: same supplier TH-MCY has RM-A (-> SO-A), RM-B (-> SO-B), and RM-OPEN (undelivered)
        const receivings = [
            {
                lotNo: 'RM-260401-01',
                receivingNo: 'RCV-1',
                receivedAt: new Date('2026-04-01T00:00:00.000Z'),
                rawMaterialSku: 'BEEF-FAT',
                vehicleNo: null,
                grossKg: 1000,
                tareKg: 0,
                netKg: 1000,
                remainingKg: 0,
                note: null,
            },
            {
                lotNo: 'RM-260402-01',
                receivingNo: 'RCV-2',
                receivedAt: new Date('2026-04-02T00:00:00.000Z'),
                rawMaterialSku: 'BEEF-FAT',
                vehicleNo: null,
                grossKg: 1000,
                tareKg: 0,
                netKg: 1000,
                remainingKg: 0,
                note: null,
            },
            {
                lotNo: 'RM-260403-01',
                receivingNo: 'RCV-3',
                receivedAt: new Date('2026-04-03T00:00:00.000Z'),
                rawMaterialSku: 'BEEF-FAT',
                vehicleNo: null,
                grossKg: 500,
                tareKg: 0,
                netKg: 500,
                remainingKg: 500,
                note: null,
            },
        ]
        mockPrisma.receiving.findMany.mockResolvedValue(receivings)
        mockPrisma.receivingSupplier.findMany.mockResolvedValue([
            { id: 1, lotNo: 'RM-260401-01', supplierCode: 'TH-MCY', billedKg: 1000, unitPrice: 18 },
            { id: 2, lotNo: 'RM-260402-01', supplierCode: 'TH-MCY', billedKg: 1000, unitPrice: 18 },
            { id: 3, lotNo: 'RM-260403-01', supplierCode: 'TH-MCY', billedKg: 500, unitPrice: 18 },
        ])
        mockPrisma.requisition.findMany.mockResolvedValue([
            { requisitionNo: 'RQ-1', requestedAt: new Date('2026-05-01T00:00:00Z'), neededAt: new Date('2026-05-01T01:00:00Z'), rawMaterialSku: 'BEEF-FAT', kg: 1000, note: null },
            { requisitionNo: 'RQ-2', requestedAt: new Date('2026-05-02T00:00:00Z'), neededAt: new Date('2026-05-02T01:00:00Z'), rawMaterialSku: 'BEEF-FAT', kg: 1000, note: null },
        ])
        mockPrisma.requisitionIssue.findMany.mockResolvedValue([
            { id: 1, requisitionNo: 'RQ-1', round: 1, issuedAt: new Date('2026-05-01T01:00:00Z'), lotNo: 'RM-260401-01', cabinetCode: 'CS-001', kg: 1000 },
            { id: 2, requisitionNo: 'RQ-2', round: 1, issuedAt: new Date('2026-05-02T01:00:00Z'), lotNo: 'RM-260402-01', cabinetCode: 'CS-001', kg: 1000 },
        ])
        mockPrisma.batch.findMany.mockResolvedValue([
            { batchNo: 'BT-1', batchDate: new Date('2026-05-01T02:00:00Z'), batchType: 'NORMAL', requisitionNo: 'RQ-1', source: 'HISTORICAL', initialOilKg: 0, isBackdated: false },
            { batchNo: 'BT-2', batchDate: new Date('2026-05-02T02:00:00Z'), batchType: 'NORMAL', requisitionNo: 'RQ-2', source: 'HISTORICAL', initialOilKg: 0, isBackdated: false },
        ])
        mockPrisma.finishGood.findMany.mockResolvedValue([
            { batchNo: 'BT-1', startedAt: new Date('2026-05-01T02:00:00Z'), endedAt: new Date('2026-05-01T04:00:00Z'), oilKg: 700, cracklingKg: 200 },
            { batchNo: 'BT-2', startedAt: new Date('2026-05-02T02:00:00Z'), endedAt: new Date('2026-05-02T04:00:00Z'), oilKg: 700, cracklingKg: 200 },
        ])
        mockPrisma.tankPutAway.findMany.mockResolvedValue([
            { lotNo: 'FG-BT-1', at: new Date('2026-05-01T04:30:00Z'), tankCode: 'TANK-04', kg: 700 },
            { lotNo: 'FG-BT-2', at: new Date('2026-05-02T04:30:00Z'), tankCode: 'TANK-04', kg: 700 },
        ])
        mockPrisma.consolidationSource.findMany.mockResolvedValue([
            { id: 1, clLotNo: 'CL-1', lotNo: 'FG-BT-1', tankCode: 'TANK-04', kg: 700 },
            { id: 2, clLotNo: 'CL-2', lotNo: 'FG-BT-2', tankCode: 'TANK-04', kg: 700 },
        ])
        mockPrisma.consolidation.findMany.mockResolvedValue([
            { clLotNo: 'CL-1', consolidatedAt: new Date('2026-05-01T05:00:00Z'), destTankCode: 'TANK-04', outputKg: 700, remainingKg: 0 },
            { clLotNo: 'CL-2', consolidatedAt: new Date('2026-05-02T05:00:00Z'), destTankCode: 'TANK-04', outputKg: 700, remainingKg: 0 },
        ])
        mockPrisma.cracklingSource.findMany.mockResolvedValue([])
        mockPrisma.cracklingLot.findMany.mockResolvedValue([])
        mockPrisma.packaging.findMany.mockResolvedValue([
            { packageNo: 'PK-1', packagedAt: new Date('2026-05-01T06:00:00Z'), clLotNo: 'CL-1', tankCode: 'TANK-04', packagingTypeCode: 'TANK_CAR', containerNo: null, grossKg: 700, tareKg: 0, netKg: 700 },
            { packageNo: 'PK-2', packagedAt: new Date('2026-05-02T06:00:00Z'), clLotNo: 'CL-2', tankCode: 'TANK-04', packagingTypeCode: 'TANK_CAR', containerNo: null, grossKg: 700, tareKg: 0, netKg: 700 },
        ])
        mockPrisma.deliveryItem.findMany.mockResolvedValue([
            { id: 1, deliveryNo: 'DN-1', packageNo: 'PK-1', ckLotNo: null, kg: 700 },
            { id: 2, deliveryNo: 'DN-2', packageNo: 'PK-2', ckLotNo: null, kg: 700 },
        ])
        mockPrisma.delivery.findMany.mockResolvedValue([
            { deliveryNo: 'DN-1', soNumber: 'SO-1', customerCode: 'CUS-002', deliveryDate: new Date('2026-05-01T07:00:00Z'), dispatchedAt: new Date('2026-05-01T07:00:00Z'), vehicleNo: null },
            { deliveryNo: 'DN-2', soNumber: 'SO-2', customerCode: 'CUS-002', deliveryDate: new Date('2026-05-02T07:00:00Z'), dispatchedAt: new Date('2026-05-02T07:00:00Z'), vehicleNo: null },
        ])
        mockPrisma.salesOrder.findMany.mockResolvedValue([
            { soNumber: 'SO-1', customerCode: 'CUS-002', orderDate: new Date('2026-05-01T00:00:00Z'), targetDeliveryDate: null, customerPoRef: null, status: 'CLOSED' },
            { soNumber: 'SO-2', customerCode: 'CUS-002', orderDate: new Date('2026-05-02T00:00:00Z'), targetDeliveryDate: null, customerPoRef: null, status: 'CLOSED' },
        ])
        mockPrisma.qaInspection.findMany.mockResolvedValue([])

        const supPurchase = await traceForward(
            mockPrisma as never,
            'TH-MCY',
            { role: 'PURCHASE' },
        )

        const rmToSoEdges = supPurchase.edges.filter(
            (e) => e.stage === 'RM_TO_SO_LINK',
        )
        expect(rmToSoEdges).toHaveLength(2)
        expect(rmToSoEdges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    from: 'RECEIVING:RM-260401-01',
                    to: 'SALES_ORDER:SO-1',
                }),
                expect.objectContaining({
                    from: 'RECEIVING:RM-260402-01',
                    to: 'SALES_ORDER:SO-2',
                }),
            ]),
        )
        // Disconnected cross-links & unconsumed RM-260403-01 MUST NOT appear
        expect(
            rmToSoEdges.some(
                (e) =>
                    e.from === 'RECEIVING:RM-260401-01' &&
                    e.to === 'SALES_ORDER:SO-2',
            ),
        ).toBe(false)
        expect(
            rmToSoEdges.some((e) => e.from === 'RECEIVING:RM-260403-01'),
        ).toBe(false)
    })

    it('pushes targeted where/take filters to Prisma in traceBackward, traceForward, and searchTraceability', async () => {
        await traceBackward(mockPrisma as never, 'DN-260703-01')
        expect(mockPrisma.qaInspection.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { lotNo: { in: expect.any(Array) } },
            }),
        )
        expect(mockPrisma.tankPutAway.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { lotNo: { in: expect.any(Array) } },
            }),
        )
        expect(mockPrisma.salesOrder.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { soNumber: { in: ['SO-260702-01'] } },
            }),
        )
        expect(mockPrisma.supplier.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { code: { in: ['TH-MCY'] } },
            }),
        )

        vi.clearAllMocks()
        setupMockDataset()

        await traceForward(mockPrisma as never, 'RM-260401-01')
        expect(mockPrisma.requisitionIssue.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { lotNo: { in: ['RM-260401-01'] } },
            }),
        )
        expect(mockPrisma.qaInspection.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { lotNo: { in: expect.any(Array) } },
            }),
        )

        vi.clearAllMocks()
        setupMockDataset()

        await searchTraceability(mockPrisma as never, 'DN-2607')
        expect(mockPrisma.delivery.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { deliveryNo: { contains: 'DN-2607' } },
                take: 15,
            }),
        )
        expect(mockPrisma.supplier.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { OR: expect.any(Array) },
                take: 15,
            }),
        )
    })
})

describe('26-Sheet History Replay & 7-Sheet Audit Report Excel Engine', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        setupMockDataset()
    })

    it('exports a valid .xlsx Buffer with all 26 exact sheet names and headers matching Mockup_Audit_FIFO.xlsx', async () => {
        const refWb = new ExcelJS.Workbook()
        await refWb.xlsx.readFile(REAL_WORKBOOK_PATH)
        const expectedSheets = refWb.worksheets.map((ws) => {
            const headers: string[] = []
            ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
                headers[col] = String(cell.value)
            })
            return {
                name: ws.name,
                headers: headers.filter(Boolean),
            }
        })

        expect(expectedSheets).toHaveLength(26)
        expect(HISTORY_REPLAY_SHEETS).toHaveLength(26)

        const buffer = await exportHistoryReplayWorkbook(mockPrisma as never)
        expect(Buffer.isBuffer(buffer)).toBe(true)

        const outWb = new ExcelJS.Workbook()
        await outWb.xlsx.load(buffer as unknown as ArrayBuffer)
        expect(outWb.worksheets.map((ws) => ws.name)).toEqual(
            expectedSheets.map((s) => s.name),
        )

        for (const expected of expectedSheets) {
            const ws = outWb.getWorksheet(expected.name)
            expect(ws).toBeDefined()
            const actualHeaders: string[] = []
            ws!.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
                actualHeaders[col] = String(cell.value)
            })
            expect(actualHeaders.filter(Boolean)).toEqual(expected.headers)
        }

        // Round-trips cleanly back through parseAuditWorkbookBuffer including QA retestOfRow
        const reparsed = await parseAuditWorkbookBuffer(buffer)
        expect(reparsed.suppliers).toHaveLength(1)
        expect(reparsed.receivings).toHaveLength(1)
        expect(reparsed.batches).toHaveLength(1)
        expect(reparsed.qaInspections).toHaveLength(3)
        expect(reparsed.qaInspections[1].retestOfRow).toBe(2)
        expect(reparsed.qaInspections[1].retestOfIndex).toBe(0)
    })

    it('exports a valid 7-sheet Audit Report workbook and scopes PURCHASE output', async () => {
        const buffer = await exportAuditReportWorkbook(mockPrisma as never)
        const wb = new ExcelJS.Workbook()
        await wb.xlsx.load(buffer as unknown as ArrayBuffer)

        expect(wb.worksheets.map((ws) => ws.name)).toEqual(
            AUDIT_REPORT_SHEETS,
        )
        expect(wb.worksheets).toHaveLength(7)

        const yieldWs = wb.getWorksheet('Yield_Summary')
        expect(yieldWs!.rowCount).toBe(2) // header + 1 batch

        const purchaseBuffer = await exportAuditReportWorkbook(
            mockPrisma as never,
            { role: 'PURCHASE' },
        )
        const purchaseWb = new ExcelJS.Workbook()
        await purchaseWb.xlsx.load(purchaseBuffer as unknown as ArrayBuffer)
        expect(purchaseWb.getWorksheet('Yield_Summary')!.rowCount).toBe(1) // headers only
        expect(purchaseWb.getWorksheet('QA_Summary')!.rowCount).toBe(1) // headers only
        expect(purchaseWb.getWorksheet('SO_Variance')!.rowCount).toBe(2) // allowed
    })
})

describe('Traceability & Import/Export API Routes + RBAC', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        setupMockDataset()
        mockSessionState.current = null
    })

    it('allows department roles on /api/import-export/audit-report while keeping history-replay SUPER_ADMIN only', async () => {
        expect(canAccessPath('SUPER_ADMIN', '/api/import-export/history-replay')).toBe(true)
        expect(canAccessPath('EXECUTIVE', '/api/import-export/history-replay')).toBe(false)
        expect(canAccessPath('STORE', '/api/import-export/history-replay')).toBe(false)
        expect(canAccessPath('QA', '/api/import-export/audit-report')).toBe(true)
        expect(canAccessPath('STORE', '/api/import-export/audit-report')).toBe(true)
        expect(canAccessPath('PURCHASE', '/api/import-export/audit-report')).toBe(true)

        for (const deniedRole of [
            'EXECUTIVE',
            'PLANNER',
            'PURCHASE',
            'STORE',
            'PRODUCTION',
            'QA',
        ] as const) {
            mockSessionState.current = makeSession(deniedRole)
            const res = await postHistoryReplayRoute(
                new Request('http://localhost/api/import-export/history-replay', {
                    method: 'POST',
                }),
            )
            expect(res.status).toBe(403)
        }

        mockSessionState.current = makeSession('STORE')
        const auditRes = await getAuditReportRoute(
            new Request('http://localhost/api/import-export/audit-report'),
        )
        expect(auditRes.status).toBe(200)
        expect(auditRes.headers.get('content-type')).toContain(
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )

        mockSessionState.current = makeSession('QA')
        const backRes = await getBackwardRoute(
            new Request('http://localhost/api/traceability/backward/DN-260703-01'),
            { params: Promise.resolve({ deliveryNo: 'DN-260703-01' }) },
        )
        expect(backRes.status).toBe(200)
        const backJson = await backRes.json()
        expect(backJson.ok).toBe(true)
        expect(backJson.data.direction).toBe('BACKWARD')

        mockSessionState.current = makeSession('PURCHASE')
        const forwardDenied = await getForwardRoute(
            new Request('http://localhost/api/traceability/forward/BT-260610-01'),
            { params: Promise.resolve({ lotNo: 'BT-260610-01' }) },
        )
        expect(forwardDenied.status).toBe(403)

        const searchRes = await getSearchRoute(
            new Request('http://localhost/api/traceability/search?q=RM-260401-01'),
        )
        expect(searchRes.status).toBe(200)
        const searchJson = await searchRes.json()
        expect(searchJson.ok).toBe(true)
        expect(searchJson.data.scopeMode).toBe('RM_SO_ONLY')
    })
})

describe('/traceability Icon-First UI Page', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockSearchParams.q = 'DN-260703-01'
    })

    it('reads ?q= on load, renders backward/forward trace stages without emojis, and provides Excel audit export button', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                ok: true,
                data: {
                    direction: 'BACKWARD',
                    rootKey: 'DN-260703-01',
                    scopedToRole: 'QA',
                    scopeMode: 'FULL',
                    nodes: [
                        {
                            id: 'SUPPLIER:TH-MCY',
                            stage: 'SUPPLIER',
                            code: 'TH-MCY',
                            label: 'Mit Chiang Yuen',
                            timestamp: '2026-04-01T00:00:00.000Z',
                            kg: 2000,
                        },
                        {
                            id: 'DELIVERY:DN-260703-01',
                            stage: 'DELIVERY',
                            code: 'DN-260703-01',
                            label: 'Delivery DN-260703-01',
                            timestamp: '2026-07-03T08:46:00.000Z',
                            kg: 1400,
                        },
                    ],
                    edges: [
                        {
                            id: 'e1',
                            from: 'SUPPLIER:TH-MCY',
                            to: 'DELIVERY:DN-260703-01',
                            stage: 'CHAIN',
                            kg: 1400,
                        },
                    ],
                    summary: {
                        nodeCount: 2,
                        edgeCount: 1,
                        stagesPresent: ['SUPPLIER', 'DELIVERY'],
                        timeValid: true,
                        earliestAt: '2026-04-01T00:00:00.000Z',
                        latestAt: '2026-07-03T08:46:00.000Z',
                    },
                },
            }),
        })
        vi.stubGlobal('fetch', fetchMock)

        render(
            React.createElement(
                SessionContext.Provider,
                {
                    value: {
                        session: {
                            userId: 1,
                            email: 'qa@motofood.local',
                            fullName: 'QA User',
                            role: 'QA',
                            department: 'QA',
                            avatarUrl: null,
                            mustChangePassword: false,
                        },
                        setSession: vi.fn(),
                        refreshSession: vi.fn(),
                    },
                },
                React.createElement(TraceabilityPage),
            ),
        )

        await waitFor(() => {
            expect(screen.getByText('TH-MCY')).toBeInTheDocument()
            expect(screen.getByText('DN-260703-01')).toBeInTheDocument()
        })

        expect(
            screen.getByRole('button', { name: /export audit report/i }),
        ).toBeInTheDocument()

        // Submit an RM- lot directly without stale BACKWARD direction or duplicate requests
        const callsBeforeSubmit = fetchMock.mock.calls.length
        expect(callsBeforeSubmit).toBe(1)

        const searchInput = screen.getByLabelText(
            /search lot or document code/i,
        )
        fireEvent.change(searchInput, { target: { value: 'RM-260401-01' } })
        fireEvent.submit(searchInput.closest('form')!)

        await waitFor(() => {
            expect(fetchMock.mock.calls.length).toBe(2)
        })
        expect(fetchMock.mock.calls[1][0]).toBe(
            '/api/traceability/forward/RM-260401-01',
        )

        cleanup()
        vi.unstubAllGlobals()
    })
})
