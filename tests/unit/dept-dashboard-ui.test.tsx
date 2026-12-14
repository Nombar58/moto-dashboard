import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
    act,
    render,
    screen,
    fireEvent,
    waitFor,
    cleanup,
} from '@testing-library/react'
import React from 'react'

const pushMock = vi.fn()
let mockDeptParam = 'store'

vi.mock('next/navigation', () => ({
    useRouter: () => ({
        push: pushMock,
    }),
    useParams: () => ({
        dept: mockDeptParam,
    }),
}))

vi.mock('react-apexcharts', () => ({
    default: ({
        type,
        series,
        options,
    }: {
        type?: string
        series?: unknown
        options?: unknown
    }) => (
        <div
            data-testid={`mock-apex-chart-${type ?? 'line'}`}
            data-series={JSON.stringify(series)}
            data-options={JSON.stringify(options)}
        />
    ),
}))

import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import type {
    PlanningDepartmentDashboardDto,
    ProductionDepartmentDashboardDto,
    PurchaseDepartmentDashboardDto,
    QaDepartmentDashboardDto,
    StoreDepartmentDashboardDto,
} from '@/lib/domain/dashboards'
import DepartmentDashboardPage from '@/app/(protected)/dashboard/departments/[dept]/page'

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

function makeSession(
    role: ClientSession['role'],
    department: string,
): ClientSession {
    return {
        userId: 10,
        email: `${role.toLowerCase()}@motofood.co.th`,
        fullName: `${role} User`,
        role,
        department,
        mustChangePassword: false,
    }
}

function makePurchaseDto(): PurchaseDepartmentDashboardDto {
    return {
        department: 'purchase',
        kpis: {
            openSoCount: 2,
            openBacklogKg: 4500,
            openBacklogValueThb: 144000,
            overdueSoCount: 1,
            dueSoonSoCount: 1,
            totalRmPurchasedKg: 25000,
            avgRmUnitPriceThb: 12.45,
        },
        openSalesOrders: [
            {
                soNumber: 'SO-261210-01',
                customerCode: 'CUS-001',
                customerName: 'Bangkok Oleo Co., Ltd.',
                customerPoRef: 'PO-BKK-88',
                orderDate: '2026-12-01T00:00:00.000Z',
                targetDeliveryDate: '2026-12-10T00:00:00.000Z',
                status: 'OPEN',
                orderedKg: 5000,
                deliveredKg: 2000,
                backlogKg: 3000,
                fulfillmentPct: 40,
                totalAmountThb: 160000,
                urgency: 'OVERDUE',
            },
            {
                soNumber: 'SO-261212-02',
                customerCode: 'CUS-002',
                customerName: 'Siam Bio Energy',
                customerPoRef: null,
                orderDate: '2026-12-11T00:00:00.000Z',
                targetDeliveryDate: '2026-12-16T00:00:00.000Z',
                status: 'PARTIAL',
                orderedKg: 3000,
                deliveredKg: 1500,
                backlogKg: 1500,
                fulfillmentPct: 50,
                totalAmountThb: 96000,
                urgency: 'DUE_SOON',
            },
        ],
        soAlerts: [
            {
                soNumber: 'SO-261210-01',
                customerCode: 'CUS-001',
                customerName: 'Bangkok Oleo Co., Ltd.',
                customerPoRef: 'PO-BKK-88',
                orderDate: '2026-12-01T00:00:00.000Z',
                targetDeliveryDate: '2026-12-10T00:00:00.000Z',
                status: 'OPEN',
                orderedKg: 5000,
                deliveredKg: 2000,
                backlogKg: 3000,
                fulfillmentPct: 40,
                totalAmountThb: 160000,
                urgency: 'OVERDUE',
            },
        ],
        rmPriceBySupplier: [
            {
                supplierCode: 'TH-MYC',
                supplierName: 'Mittraphap Abattoir',
                province: 'Nakhon Ratchasima',
                billedKg: 15000,
                totalValueThb: 187500,
                avgUnitPriceThb: 12.5,
                lotCount: 6,
            },
        ],
        rmPriceByProvince: [
            {
                province: 'Nakhon Ratchasima',
                supplierCount: 2,
                billedKg: 15000,
                totalValueThb: 187500,
                avgUnitPriceThb: 12.5,
            },
            {
                province: 'Saraburi',
                supplierCount: 1,
                billedKg: 10000,
                totalValueThb: 123750,
                avgUnitPriceThb: 12.38,
            },
        ],
    }
}

function makePlanningDto(): PlanningDepartmentDashboardDto {
    return {
        department: 'planning',
        kpis: {
            totalPlannedOilKg: 20000,
            totalActualOilKg: 17447.5,
            linkedActualOilKg: 16800,
            planVsActualPct: 87.24,
            openSoOilKg: 12000,
            readyOilKg: 5500,
            currentRmStockKg: 4200,
            rmShortage7dKg: 1500,
            rmShortage14dKg: 5112.03,
            rmShortage30dKg: 9800,
            procurementPlannedKg: 15000,
            procurementReceivedKg: 9000,
            procurementAllocationPct: 60,
        },
        planVsActualSeries: [
            {
                period: '2026-12',
                plannedOilKg: 20000,
                actualOilKg: 17447.5,
                plannedRmKg: 28653,
                actualRmKg: 25000,
            },
        ],
        shortageHorizons: [
            {
                horizonDays: 7,
                openOilKg: 6000,
                netOilToProduceKg: 3980,
                requiredRmKg: 5700,
                rmNetShortageKg: 1500,
                estimatedBatches: 3,
            },
            {
                horizonDays: 14,
                openOilKg: 12000,
                netOilToProduceKg: 6500,
                requiredRmKg: 9312.03,
                rmNetShortageKg: 5112.03,
                estimatedBatches: 4,
            },
            {
                horizonDays: 30,
                openOilKg: 18000,
                netOilToProduceKg: 9772,
                requiredRmKg: 14000,
                rmNetShortageKg: 9800,
                estimatedBatches: 6,
            },
        ],
        procurementAllocation: {
            statusBreakdown: [
                { status: 'RECEIVED', count: 3, plannedKg: 9000 },
                { status: 'PLANNED', count: 2, plannedKg: 6000 },
            ],
            byRawMaterial: [
                {
                    rawMaterialSku: 'RM-BEEF-FAT',
                    rawMaterialName: 'Raw Beef Fat',
                    plannedKg: 15000,
                    receivedKg: 9000,
                    totalCount: 5,
                },
            ],
        },
    }
}

function makeStoreDto(): StoreDepartmentDashboardDto {
    return {
        department: 'store',
        kpis: {
            totalColdStockKg: 8450,
            pendingRequisitionCount: 1,
            pendingRequisitionKg: 1250,
            totalTankStockKg: 18500,
            readyPackagingCount: 2,
            readyPackagingKg: 1900,
        },
        coldCabinets: [
            {
                code: 'CS-001',
                name: 'Cold Room A1',
                room: 'Room A',
                minTempC: -18,
                maxTempC: -12,
                status: 'ACTIVE',
                putAwayKg: 12000,
                issuedKg: 9000,
                returnedKg: 200,
                currentKg: 3200,
                activeLotCount: 3,
            },
            {
                code: 'CS-002',
                name: 'Cold Room A2',
                room: 'Room A',
                minTempC: -18,
                maxTempC: -12,
                status: 'ACTIVE',
                putAwayKg: 10000,
                issuedKg: 7150,
                returnedKg: 0,
                currentKg: 2850,
                activeLotCount: 2,
            },
            {
                code: 'CS-003',
                name: 'Cold Room B1',
                room: 'Room B',
                minTempC: -18,
                maxTempC: -12,
                status: 'ACTIVE',
                putAwayKg: 8000,
                issuedKg: 5600,
                returnedKg: 0,
                currentKg: 2400,
                activeLotCount: 2,
            },
        ],
        pendingRequisitions: [
            {
                requisitionNo: 'RQ-261210-01',
                requestedAt: '2026-12-10T01:00:00.000Z',
                neededAt: '2026-12-10T04:00:00.000Z',
                rawMaterialSku: 'RM-BEEF-FAT',
                rawMaterialName: 'Raw Beef Fat',
                requestedKg: 2500,
                issuedKg: 1250,
                returnedKg: 0,
                remainingToIssueKg: 1250,
                batchNo: 'BT-261210-03',
            },
        ],
        headOfFifoQueue: [
            {
                lotNo: 'RM-261205-01',
                receivingNo: 'RCV-261205-001',
                rawMaterialSku: 'RM-BEEF-FAT',
                rawMaterialName: 'Raw Beef Fat',
                receivedAt: '2026-12-05T02:00:00.000Z',
                netKg: 3000,
                remainingKg: 1400,
                cabinetCodes: ['CS-001'],
                isHeadOfFifo: true,
            },
            {
                lotNo: 'RM-261206-02',
                receivingNo: 'RCV-261206-002',
                rawMaterialSku: 'RM-BEEF-FAT',
                rawMaterialName: 'Raw Beef Fat',
                receivedAt: '2026-12-06T02:00:00.000Z',
                netKg: 2500,
                remainingKg: 2500,
                cabinetCodes: ['CS-002'],
                isHeadOfFifo: false,
            },
        ],
        tanks: [
            {
                code: 'TANK-01',
                name: 'Crude Tank 1',
                capacityKg: 6000,
                currentKg: 5760,
                unconsolidatedKg: 1200,
                consolidatedRemainingKg: 4560,
                availableKg: 240,
                utilizationPct: 96,
                active: true,
            },
            {
                code: 'TANK-02',
                name: 'Crude Tank 2',
                capacityKg: 6000,
                currentKg: 4500,
                unconsolidatedKg: 0,
                consolidatedRemainingKg: 4500,
                availableKg: 1500,
                utilizationPct: 75,
                active: true,
            },
        ],
        unshippedPackages: [
            {
                packageNo: 'PKG-261210-01',
                packagedAt: '2026-12-10T07:00:00.000Z',
                clLotNo: 'CL-261210-01',
                tankCode: 'TANK-01',
                packagingTypeCode: 'IBC-1000',
                netKg: 1000,
            },
            {
                packageNo: 'PKG-261210-02',
                packagedAt: '2026-12-10T08:00:00.000Z',
                clLotNo: 'CL-261210-01',
                tankCode: 'TANK-01',
                packagingTypeCode: 'DRUM-190',
                netKg: 900,
            },
        ],
    }
}

function makeProductionDto(): ProductionDepartmentDashboardDto {
    return {
        department: 'production',
        kpis: {
            totalBatchCount: 12,
            openBatchCount: 2,
            recordedBatchCount: 10,
            backdatedBatchCount: 1,
            avgYieldPct: 69.79,
            unconsolidatedFgCount: 2,
            unconsolidatedFgKg: 3520,
        },
        recentBackdatedEntries: [
            {
                batchNo: 'BT-261208-01',
                batchDate: '2026-12-08T00:00:00.000Z',
                recordedAt: '2026-12-10T03:00:00.000Z',
                batchType: 'PAPER',
                requisitionNo: 'RQ-261208-01',
                rawMaterialSku: 'RM-BEEF-FAT',
                netRmKg: 2500,
                oilKg: 1745,
                cracklingKg: 360,
                yieldPct: 69.8,
            },
        ],
        batchYields: [
            {
                batchNo: 'BT-261209-02',
                batchDate: '2026-12-09T00:00:00.000Z',
                batchType: 'REALTIME',
                netRmKg: 2500,
                oilKg: 1755,
                cracklingKg: 350,
                yieldPct: 70.2,
                yieldWarning: false,
                isBackdated: false,
            },
        ],
        tanksWaitingConsolidation: [
            {
                tankCode: 'TANK-01',
                tankName: 'Crude Tank 1',
                capacityKg: 6000,
                waitingLotsCount: 2,
                waitingKg: 3520,
                lots: [
                    {
                        lotNo: 'FG-BT-261209-02',
                        at: '2026-12-09T09:00:00.000Z',
                        kg: 1775,
                    },
                    {
                        lotNo: 'FG-BT-261208-01',
                        at: '2026-12-10T03:00:00.000Z',
                        kg: 1745,
                    },
                ],
            },
        ],
    }
}

function makeQaDto(): QaDepartmentDashboardDto {
    return {
        department: 'qa',
        kpis: {
            totalInspections: 24,
            passCount: 23,
            failCount: 1,
            passRatePct: 95.83,
            pendingFgCount: 1,
            pendingCkCount: 1,
            pendingCoaCount: 1,
            avgFfaPct: 0.42,
            avgMcPct: 0.14,
            avgMoisturePct: 5.8,
        },
        pendingQueue: {
            finishGoods: [
                {
                    batchNo: 'BT-261210-02',
                    fgLotNo: 'FG-BT-261210-02',
                    endedAt: '2026-12-10T06:00:00.000Z',
                    oilKg: 1740,
                },
            ],
            cracklingLots: [
                {
                    ckLotNo: 'CK-261210-02',
                    collectedAt: '2026-12-10T06:30:00.000Z',
                    productSku: 'CRACKLING',
                    productName: 'Beef Crackling',
                    remainingKg: 380,
                },
            ],
        },
        metricsVsSpecs: [
            {
                specCode: 'FG-OIL',
                specVersion: 1,
                stage: 'POST_PRODUCTION',
                maxFfaPct: 0.8,
                maxMcPct: 0.2,
                maxMoisturePct: null,
                avgFfaPct: 0.42,
                avgMcPct: 0.14,
                avgMoisturePct: null,
                latestFfaPct: 0.41,
                latestMcPct: 0.13,
                latestMoisturePct: null,
                sampleCount: 18,
            },
            {
                specCode: 'CK-MOIST',
                specVersion: 1,
                stage: 'CRACKLING',
                maxFfaPct: null,
                maxMcPct: null,
                maxMoisturePct: 8,
                avgFfaPct: null,
                avgMcPct: null,
                avgMoisturePct: 5.8,
                latestFfaPct: null,
                latestMcPct: null,
                latestMoisturePct: 5.6,
                sampleCount: 6,
            },
        ],
        pendingCoaDeliveries: [
            {
                deliveryNo: 'DN-261210-02',
                deliveryDate: '2026-12-10T08:00:00.000Z',
                customerCode: 'CUS-001',
                customerName: 'Bangkok Oleo Co., Ltd.',
                soNumber: 'SO-261210-01',
                totalKg: 1900,
                itemType: 'PACKAGED_OIL',
            },
        ],
    }
}

describe('DepartmentDashboardPage UI', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
        pushMock.mockReset()
        mockDeptParam = 'store'
    })

    afterEach(() => {
        cleanup()
    })

    it('renders 5 department switcher pills for EXECUTIVE / SUPER_ADMIN and navigates on click', async () => {
        mockDeptParam = 'purchase'
        const dto = makePurchaseDto()
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                return new Response(JSON.stringify({ ok: true, data: dto }), {
                    status: 200,
                })
            }),
        )

        render(
            <AuthProvider session={makeSession('EXECUTIVE', 'EXECUTIVE')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getAllByText('SO-261210-01').length).toBeGreaterThanOrEqual(1)
        })

        expect(
            screen.getByRole('button', { name: 'Purchase' }),
        ).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Planning' }),
        ).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Store' })).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Production' }),
        ).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'QA' })).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'QA' }))
        expect(pushMock).toHaveBeenCalledWith('/dashboard/departments/qa')
    })

    it('renders STORE dashboard with CS-001..003, Pending RQ, Head-of-FIFO queue, Tanks, Ready Packages and hides other dept pills', async () => {
        mockDeptParam = 'store'
        const dto = makeStoreDto()
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                return new Response(JSON.stringify({ ok: true, data: dto }), {
                    status: 200,
                })
            }),
        )

        const { container } = render(
            <AuthProvider session={makeSession('STORE', 'STORE')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('RQ-261210-01')).toBeInTheDocument()
        })

        // Staff sees ONLY their own department switcher pill
        expect(screen.getByRole('button', { name: 'Store' })).toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: 'Purchase' }),
        ).not.toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: 'Planning' }),
        ).not.toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: 'Production' }),
        ).not.toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: 'QA' }),
        ).not.toBeInTheDocument()

        // Cold cabinets CS-001..003
        expect(screen.getAllByText('CS-001').length).toBeGreaterThanOrEqual(1)
        expect(screen.getAllByText('CS-002').length).toBeGreaterThanOrEqual(1)
        expect(screen.getAllByText('CS-003').length).toBeGreaterThanOrEqual(1)

        // Pending RQ & Head-of-FIFO queue with FIFO StatusPill
        expect(screen.getByText('RQ-261210-01')).toBeInTheDocument()
        expect(screen.getByText('RM-261205-01')).toBeInTheDocument()
        expect(screen.getByText('RM-261206-02')).toBeInTheDocument()
        expect(screen.getByText('FIFO')).toBeInTheDocument()

        // Tank gauges & ready packages
        expect(screen.getAllByText('TANK-01').length).toBeGreaterThanOrEqual(1)
        expect(screen.getByText('PKG-261210-01')).toBeInTheDocument()
        expect(screen.getByText('PKG-261210-02')).toBeInTheDocument()

        // Deep link to /store
        const storeLink = screen.getByRole('link', { name: 'Open Store' })
        expect(storeLink).toHaveAttribute('href', '/store')

        const fullText = container.textContent ?? ''
        expect(fullText).not.toContain('NaN')
        expect(fullText).not.toMatch(EMOJI_REGEX)
    })

    it('renders QA dashboard with Pending FG/CK queue, %FFA/%M&I/%Moisture vs Specs, and Pending COA deliveries', async () => {
        mockDeptParam = 'qa'
        const dto = makeQaDto()
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                return new Response(JSON.stringify({ ok: true, data: dto }), {
                    status: 200,
                })
            }),
        )

        const { container } = render(
            <AuthProvider session={makeSession('QA', 'QA')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('FG-BT-261210-02')).toBeInTheDocument()
        })

        expect(screen.getByText('CK-261210-02')).toBeInTheDocument()
        expect(screen.getByText('FG-OIL')).toBeInTheDocument()
        expect(screen.getByText('CK-MOIST')).toBeInTheDocument()
        expect(screen.getByText('DN-261210-02')).toBeInTheDocument()
        expect(screen.getByText('95.83')).toBeInTheDocument()

        const qaLink = screen.getByRole('link', { name: 'Open QA' })
        expect(qaLink).toHaveAttribute('href', '/qa')

        expect(container.textContent ?? '').not.toContain('NaN')
        expect(container.textContent ?? '').not.toMatch(EMOJI_REGEX)
    })

    it('renders PURCHASE, PLANNING, and PRODUCTION views with SPEC §3.2 widgets and deep links', async () => {
        // 1. PURCHASE
        mockDeptParam = 'purchase'
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                new Response(
                    JSON.stringify({ ok: true, data: makePurchaseDto() }),
                    { status: 200 },
                ),
            ),
        )
        render(
            <AuthProvider session={makeSession('PURCHASE', 'PURCHASE')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )
        await waitFor(() => {
            expect(screen.getAllByText('SO-261210-01').length).toBeGreaterThanOrEqual(1)
        })
        expect(screen.getByText('TH-MYC')).toBeInTheDocument()
        expect(screen.getAllByText('Nakhon Ratchasima').length).toBeGreaterThanOrEqual(1)
        expect(screen.getAllByText('OVERDUE').length).toBeGreaterThanOrEqual(1)
        expect(await screen.findByTestId('mock-apex-chart-bar')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Open Purchase' })).toHaveAttribute(
            'href',
            '/purchase',
        )
        cleanup()

        // 2. PLANNING
        mockDeptParam = 'planning'
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                new Response(
                    JSON.stringify({ ok: true, data: makePlanningDto() }),
                    { status: 200 },
                ),
            ),
        )
        render(
            <AuthProvider session={makeSession('PLANNER', 'PLANNING')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )
        await waitFor(() => {
            expect(screen.getByText('7 Days')).toBeInTheDocument()
        })
        expect(screen.getByText('14 Days')).toBeInTheDocument()
        expect(screen.getByText('30 Days')).toBeInTheDocument()
        expect(screen.getByText('RM-BEEF-FAT')).toBeInTheDocument()
        expect(await screen.findByTestId('mock-apex-chart-bar')).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Open MRP Plan' }),
        ).toHaveAttribute('href', '/production-plan')
        cleanup()

        // 3. PRODUCTION
        mockDeptParam = 'production'
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                new Response(
                    JSON.stringify({ ok: true, data: makeProductionDto() }),
                    { status: 200 },
                ),
            ),
        )
        render(
            <AuthProvider session={makeSession('PRODUCTION', 'PRODUCTION')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )
        await waitFor(() => {
            expect(screen.getByText('BT-261208-01')).toBeInTheDocument()
        })
        expect(screen.getByText('BACKDATED')).toBeInTheDocument()
        expect(screen.getByText('BT-261209-02')).toBeInTheDocument()
        expect(screen.getByText('FG-BT-261209-02')).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Open Production' }),
        ).toHaveAttribute('href', '/production')
    })

    it('blocks unauthorized cross-department access with a clean 403 banner without fetching cross-dept data', async () => {
        mockDeptParam = 'qa'
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)

        render(
            <AuthProvider session={makeSession('STORE', 'STORE')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )

        expect(screen.getAllByText(/403/).length).toBeGreaterThanOrEqual(1)
        expect(screen.queryByText('FG-OIL')).not.toBeInTheDocument()
        expect(fetchMock).not.toHaveBeenCalled()

        const ownLink = screen.getByRole('link', {
            name: /Go to Store Dashboard/i,
        })
        expect(ownLink).toHaveAttribute('href', '/dashboard/departments/store')
    })

    it('aborts stale department fetch on rapid dept switch and ignores out-of-order response', async () => {
        mockDeptParam = 'store'
        let resolveSlowStore!: (res: Response) => void
        let storeSignal: AbortSignal | null | undefined
        let qaSignal: AbortSignal | null | undefined

        const fetchMock = vi.fn(
            (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input)
                if (url.endsWith('/store')) {
                    storeSignal = init?.signal
                    return new Promise<Response>((resolve) => {
                        resolveSlowStore = resolve
                    })
                }
                if (url.endsWith('/qa')) {
                    qaSignal = init?.signal
                    return Promise.resolve(
                        new Response(
                            JSON.stringify({ ok: true, data: makeQaDto() }),
                            { status: 200 },
                        ),
                    )
                }
                return Promise.resolve(
                    new Response(JSON.stringify({ ok: false }), { status: 404 }),
                )
            },
        )
        vi.stubGlobal('fetch', fetchMock)

        const session = makeSession('SUPER_ADMIN', 'ALL')
        const { rerender, unmount } = render(
            <AuthProvider session={session}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(storeSignal).toBeDefined()
        })
        expect(storeSignal?.aborted).toBe(false)

        // Rapidly switch dept param to qa before store resolves
        mockDeptParam = 'qa'
        rerender(
            <AuthProvider session={session}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(storeSignal?.aborted).toBe(true)
            expect(screen.getByText('FG-BT-261210-02')).toBeInTheDocument()
        })

        // Late store response must be ignored
        await act(async () => {
            resolveSlowStore(
                new Response(
                    JSON.stringify({ ok: true, data: makeStoreDto() }),
                    { status: 200 },
                ),
            )
            await new Promise((r) => setTimeout(r, 20))
        })
        expect(screen.getByText('FG-BT-261210-02')).toBeInTheDocument()
        expect(screen.queryByText('RQ-261210-01')).not.toBeInTheDocument()

        expect(qaSignal?.aborted).toBe(false)
        unmount()
        expect(qaSignal?.aborted).toBe(true)
    })

    it('renders em-dash on null metrics with zero NaN% and supports Refresh IconActionButton', async () => {
        mockDeptParam = 'qa'
        const emptyQaDto: QaDepartmentDashboardDto = {
            department: 'qa',
            kpis: {
                totalInspections: 0,
                passCount: 0,
                failCount: 0,
                passRatePct: null,
                pendingFgCount: 0,
                pendingCkCount: 0,
                pendingCoaCount: 0,
                avgFfaPct: null,
                avgMcPct: null,
                avgMoisturePct: null,
            },
            pendingQueue: {
                finishGoods: [],
                cracklingLots: [],
            },
            metricsVsSpecs: [],
            pendingCoaDeliveries: [],
        }

        const fetchMock = vi.fn(async () => {
            return new Response(
                JSON.stringify({ ok: true, data: emptyQaDto }),
                { status: 200 },
            )
        })
        vi.stubGlobal('fetch', fetchMock)

        const { container } = render(
            <AuthProvider session={makeSession('QA', 'QA')}>
                <DepartmentDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('QA Pass Rate')).toBeInTheDocument()
        })

        expect(container.textContent ?? '').not.toContain('NaN')
        expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
        expect(screen.getByText('No pending FG lots')).toBeInTheDocument()
        expect(screen.getByText('No pending crackling lots')).toBeInTheDocument()
        expect(screen.getByText('No active QA specs')).toBeInTheDocument()
        expect(
            screen.getByText('All deliveries have issued COA certificates'),
        ).toBeInTheDocument()

        const refreshBtn = screen.getByRole('button', {
            name: 'Refresh department dashboard',
        })
        expect(refreshBtn).toHaveAttribute(
            'aria-label',
            'Refresh department dashboard',
        )
        fireEvent.click(refreshBtn)
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(2)
        })
    })
})
