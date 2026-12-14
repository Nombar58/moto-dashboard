import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
    render,
    screen,
    fireEvent,
    waitFor,
    cleanup,
} from '@testing-library/react'
import React from 'react'

const pushMock = vi.fn()

vi.mock('next/navigation', () => ({
    useRouter: () => ({
        push: pushMock,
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
import type { ExecutiveDashboardDto } from '@/lib/domain/dashboards'
import ExecutiveDashboardPage from '@/app/(protected)/dashboard/executive/page'

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

const EXEC_SESSION: ClientSession = {
    userId: 1,
    email: 'exec@motofood.co.th',
    fullName: 'Executive Director',
    role: 'EXECUTIVE',
    department: 'EXECUTIVE',
    mustChangePassword: false,
}

function makeSeededExecutiveDto(
    overrides?: Partial<ExecutiveDashboardDto>,
): ExecutiveDashboardDto {
    return {
        range: {
            preset: 'month',
            from: '2026-12-01T00:00:00.000Z',
            to: '2026-12-31T16:59:59.999Z',
        },
        kpis: {
            oilProducedKg: 17447.5,
            rmIssuedKg: 25000,
            yieldPct: 69.79,
            deliveredKg: 15200,
            estimatedRevenueThb: 486400,
            rmPurchasedValueThb: 312500,
            grossSpreadThb: 173900,
            rmColdStockKg: 8450,
            oilTankStockKg: 18500,
            readyPackagingKg: 4200,
            cracklingStockKg: 1950,
            qaPassRatePct: 95.83,
            qaPassCount: 23,
            qaTotalCount: 24,
            pendingCoaCount: 2,
            overdueSoCount: 1,
        },
        monthlyFlow: [
            {
                month: '2026-11',
                rmReceivedKg: 22000,
                oilProducedKg: 15350,
                deliveredKg: 14100,
            },
            {
                month: '2026-12',
                rmReceivedKg: 26500,
                oilProducedKg: 17447.5,
                deliveredKg: 15200,
            },
        ],
        weeklyYieldAndFfa: [
            {
                week: '2026-12-01',
                rmIssuedKg: 12500,
                oilProducedKg: 8700,
                yieldPct: 69.6,
                avgFfaPct: 0.38,
                inspectionCount: 12,
            },
            {
                week: '2026-12-08',
                rmIssuedKg: 12500,
                oilProducedKg: 8747.5,
                yieldPct: 69.98,
                avgFfaPct: 0.41,
                inspectionCount: 12,
            },
        ],
        tankCapacities: [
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
                currentKg: 5040,
                unconsolidatedKg: 0,
                consolidatedRemainingKg: 5040,
                availableKg: 960,
                utilizationPct: 84,
                active: true,
            },
            {
                code: 'TANK-03',
                name: 'Main Tank 3',
                capacityKg: 10000,
                currentKg: 4500,
                unconsolidatedKg: 500,
                consolidatedRemainingKg: 4000,
                availableKg: 5500,
                utilizationPct: 45,
                active: true,
            },
            {
                code: 'TANK-04',
                name: 'Main Tank 4',
                capacityKg: 10000,
                currentKg: 3200,
                unconsolidatedKg: 0,
                consolidatedRemainingKg: 3200,
                availableKg: 6800,
                utilizationPct: 32,
                active: true,
            },
        ],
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
                activeLotCount: 4,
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
                activeLotCount: 3,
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
        topCustomers: [
            {
                customerCode: 'CUS-001',
                customerName: 'Bangkok Oleo Co., Ltd.',
                deliveredKg: 6200,
                revenueThb: 198400,
                deliveryCount: 4,
            },
            {
                customerCode: 'CUS-002',
                customerName: 'Siam Bio Energy',
                deliveredKg: 4100,
                revenueThb: 131200,
                deliveryCount: 3,
            },
            {
                customerCode: 'CUS-003',
                customerName: 'Chonburi Feedmill',
                deliveredKg: 2400,
                revenueThb: 76800,
                deliveryCount: 2,
            },
            {
                customerCode: 'CUS-004',
                customerName: 'Rayong Industrial Fats',
                deliveredKg: 1500,
                revenueThb: 48000,
                deliveryCount: 1,
            },
            {
                customerCode: 'CUS-005',
                customerName: 'Korat Agro Trade',
                deliveredKg: 1000,
                revenueThb: 32000,
                deliveryCount: 1,
            },
        ],
        topSuppliers: [
            {
                supplierCode: 'TH-MYC',
                supplierName: 'Mittraphap Abattoir',
                province: 'Nakhon Ratchasima',
                billedKg: 9500,
                totalValueThb: 118750,
                avgUnitPriceThb: 12.5,
                lotCount: 4,
            },
            {
                supplierCode: 'TH-CVB',
                supplierName: 'Chokchai Beef Co.',
                province: 'Saraburi',
                billedKg: 6200,
                totalValueThb: 77500,
                avgUnitPriceThb: 12.5,
                lotCount: 3,
            },
            {
                supplierCode: 'TH-BHA',
                supplierName: 'Banpong Halal Slaughterhouse',
                province: 'Ratchaburi',
                billedKg: 4300,
                totalValueThb: 51600,
                avgUnitPriceThb: 12,
                lotCount: 2,
            },
            {
                supplierCode: 'TH-NPT',
                supplierName: 'Nakhon Pathom Meat',
                province: 'Nakhon Pathom',
                billedKg: 3100,
                totalValueThb: 38750,
                avgUnitPriceThb: 12.5,
                lotCount: 2,
            },
            {
                supplierCode: 'TH-KKN',
                supplierName: 'Khon Kaen Livestock',
                province: 'Khon Kaen',
                billedKg: 2000,
                totalValueThb: 25900,
                avgUnitPriceThb: 12.95,
                lotCount: 1,
            },
        ],
        ...overrides,
    }
}

describe('ExecutiveDashboardPage UI', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
        pushMock.mockReset()
    })

    afterEach(() => {
        cleanup()
    })

    it('renders 5 KPI groups with tabular-nums, zero emojis, TANK-01..04 gauges, CS-001..003 bars, and Top 5 tables', async () => {
        const dto = makeSeededExecutiveDto()
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input)
            if (url.startsWith('/api/dashboards/executive')) {
                return new Response(JSON.stringify({ ok: true, data: dto }), {
                    status: 200,
                })
            }
            return new Response(JSON.stringify({ ok: true, data: {} }), {
                status: 200,
            })
        })
        vi.stubGlobal('fetch', fetchMock)

        const { container } = render(
            <AuthProvider session={EXEC_SESSION}>
                <ExecutiveDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('Oil Produced')).toBeInTheDocument()
        })

        // 5 KPI groups
        expect(screen.getByText('Oil Produced')).toBeInTheDocument()
        expect(screen.getByText('Delivered')).toBeInTheDocument()
        expect(screen.getByText('RM Purchased')).toBeInTheDocument()
        expect(screen.getByText('Stocks')).toBeInTheDocument()
        expect(screen.getByText('QA Pass Rate')).toBeInTheDocument()

        // Tabular-nums metrics & paired readouts
        const oilMetric = screen.getByText('17,447.5')
        expect(oilMetric.className).toContain('tabular-nums')
        expect(screen.getByText('69.79%')).toBeInTheDocument()
        expect(screen.getByText('95.83')).toBeInTheDocument()
        expect(screen.getByText('Pending COA')).toBeInTheDocument()
        expect(screen.getByText('Overdue SO')).toBeInTheDocument()

        // Zero NaN% and zero emojis
        const fullText = container.textContent ?? ''
        expect(fullText).not.toContain('NaN')
        expect(fullText).not.toMatch(EMOJI_REGEX)

        // TANK-01..04 gauges and critical/warning threshold badges (>=95% and >=80%) without overlapping labels
        expect(screen.getByText('TANK-01')).toBeInTheDocument()
        expect(screen.getByText('TANK-02')).toBeInTheDocument()
        expect(screen.getByText('TANK-03')).toBeInTheDocument()
        expect(screen.getByText('TANK-04')).toBeInTheDocument()
        expect(screen.getByText('CRITICAL')).toBeInTheDocument()
        expect(screen.getByText('HIGH')).toBeInTheDocument()
        expect(screen.getAllByText('OK').length).toBe(2)
        expect(screen.getByTestId('tank-status-TANK-01')).toHaveAttribute(
            'data-level',
            'critical',
        )
        expect(screen.getByTestId('tank-status-TANK-02')).toHaveAttribute(
            'data-level',
            'warning',
        )
        expect(screen.getByTestId('tank-status-TANK-03')).toHaveAttribute(
            'data-level',
            'normal',
        )
        const radialCharts = await screen.findAllByTestId(
            'mock-apex-chart-radialBar',
        )
        expect(radialCharts.length).toBe(4)
        const firstRadialOptions = JSON.parse(
            radialCharts[0].getAttribute('data-options') ?? '{}',
        )
        expect(
            firstRadialOptions.plotOptions?.radialBar?.dataLabels?.name?.show,
        ).toBe(false)
        expect(radialCharts[0].getAttribute('data-series')).toBe('[96]')
        expect(radialCharts[1].getAttribute('data-series')).toBe('[84]')

        // CS-001..003 cold cabinets & lot counts
        expect(screen.getByText('CS-001')).toBeInTheDocument()
        expect(screen.getByText('CS-002')).toBeInTheDocument()
        expect(screen.getByText('CS-003')).toBeInTheDocument()
        expect(screen.getByText('4 lots')).toBeInTheDocument()

        // Top 5 Customers & Suppliers tables
        expect(screen.getByText('Bangkok Oleo Co., Ltd.')).toBeInTheDocument()
        expect(screen.getByText('Korat Agro Trade')).toBeInTheDocument()
        expect(screen.getByText('TH-MYC')).toBeInTheDocument()
        expect(screen.getByText('Khon Kaen Livestock')).toBeInTheDocument()

        // SSR-safe ApexCharts rendered (next/dynamic resolves asynchronously)
        const barCharts = await screen.findAllByTestId('mock-apex-chart-bar')
        expect(barCharts.length).toBe(2)
        expect(
            await screen.findByTestId('mock-apex-chart-line'),
        ).toBeInTheDocument()
        expect(
            (await screen.findAllByTestId('mock-apex-chart-radialBar')).length,
        ).toBe(4)
    })

    it('switches date range presets (Today, 7D, Month, Quarter, Custom) and refetches API', async () => {
        const dto = makeSeededExecutiveDto()
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input)
            const preset = url.includes('preset=today')
                ? 'today'
                : url.includes('preset=week')
                  ? 'week'
                  : url.includes('preset=quarter')
                    ? 'quarter'
                    : url.includes('preset=custom')
                      ? 'custom'
                      : 'month'
            return new Response(
                JSON.stringify({
                    ok: true,
                    data: makeSeededExecutiveDto({
                        range: { ...dto.range, preset },
                    }),
                }),
                { status: 200 },
            )
        })
        vi.stubGlobal('fetch', fetchMock)

        render(
            <AuthProvider session={EXEC_SESSION}>
                <ExecutiveDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/dashboards/executive?preset=month',
                expect.objectContaining({ signal: expect.any(AbortSignal) }),
            )
        })

        fireEvent.click(screen.getByRole('button', { name: 'Today' }))
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/dashboards/executive?preset=today',
                expect.objectContaining({ signal: expect.any(AbortSignal) }),
            )
        })

        fireEvent.click(screen.getByRole('button', { name: '7D' }))
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/dashboards/executive?preset=week',
                expect.objectContaining({ signal: expect.any(AbortSignal) }),
            )
        })

        fireEvent.click(screen.getByRole('button', { name: 'Quarter' }))
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/dashboards/executive?preset=quarter',
                expect.objectContaining({ signal: expect.any(AbortSignal) }),
            )
        })

        fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
        const fromInput = screen.getByLabelText('From date')
        const toInput = screen.getByLabelText('To date')
        fireEvent.change(fromInput, { target: { value: '2026-12-01' } })
        fireEvent.change(toInput, { target: { value: '2026-12-15' } })
        fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/dashboards/executive?preset=custom&from=2026-12-01&to=2026-12-15',
                expect.objectContaining({ signal: expect.any(AbortSignal) }),
            )
        })
    })

    it('provides GlobalTraceSearch, accessible Excel export icon button, and Print icon button', async () => {
        const dto = makeSeededExecutiveDto()
        const createObjectURLMock = vi.fn(() => 'blob:mock-excel')
        const revokeObjectURLMock = vi.fn()
        vi.stubGlobal('URL', {
            ...URL,
            createObjectURL: createObjectURLMock,
            revokeObjectURL: revokeObjectURLMock,
        })
        const printMock = vi.fn()
        vi.stubGlobal('print', printMock)

        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input)
            if (url === '/api/import-export/audit-report') {
                return new Response(new Blob(['xlsx-bytes']), { status: 200 })
            }
            return new Response(JSON.stringify({ ok: true, data: dto }), {
                status: 200,
            })
        })
        vi.stubGlobal('fetch', fetchMock)

        render(
            <AuthProvider session={EXEC_SESSION}>
                <ExecutiveDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('Oil Produced')).toBeInTheDocument()
        })

        // GlobalTraceSearch navigates on Enter
        const traceInput = screen.getByRole('searchbox', {
            name: 'Global lot traceability search',
        })
        fireEvent.change(traceInput, { target: { value: 'DN-261210-01' } })
        fireEvent.keyDown(traceInput, { key: 'Enter', code: 'Enter' })
        expect(pushMock).toHaveBeenCalledWith('/traceability?q=DN-261210-01')

        // Excel export IconActionButton
        const exportBtn = screen.getByRole('button', {
            name: 'Export Excel audit report',
        })
        expect(exportBtn).toHaveAttribute(
            'aria-label',
            'Export Excel audit report',
        )
        fireEvent.click(exportBtn)
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/import-export/audit-report',
            )
        })

        // Print Summary IconActionButton
        const printBtn = screen.getByRole('button', {
            name: 'Print executive summary',
        })
        expect(printBtn).toHaveAttribute(
            'aria-label',
            'Print executive summary',
        )
        fireEvent.click(printBtn)
        expect(printMock).toHaveBeenCalledTimes(1)
    })

    it('renders em-dash on null Yield % / QA Pass Rate and empty states without NaN%', async () => {
        const emptyDto = makeSeededExecutiveDto({
            kpis: {
                oilProducedKg: 0,
                rmIssuedKg: 0,
                yieldPct: null,
                deliveredKg: 0,
                estimatedRevenueThb: 0,
                rmPurchasedValueThb: 0,
                grossSpreadThb: 0,
                rmColdStockKg: 0,
                oilTankStockKg: 0,
                readyPackagingKg: 0,
                cracklingStockKg: 0,
                qaPassRatePct: null,
                qaPassCount: 0,
                qaTotalCount: 0,
                pendingCoaCount: 0,
                overdueSoCount: 0,
            },
            monthlyFlow: [],
            weeklyYieldAndFfa: [],
            topCustomers: [],
            topSuppliers: [],
        })

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                return new Response(
                    JSON.stringify({ ok: true, data: emptyDto }),
                    { status: 200 },
                )
            }),
        )

        const { container } = render(
            <AuthProvider session={EXEC_SESSION}>
                <ExecutiveDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('Oil Produced')).toBeInTheDocument()
        })

        expect(container.textContent ?? '').not.toContain('NaN')
        expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
        expect(
            screen.getByText('No monthly flow data in selected range'),
        ).toBeInTheDocument()
        expect(
            screen.getByText('No weekly yield or %FFA data in selected range'),
        ).toBeInTheDocument()
        expect(
            screen.getByText('No deliveries in selected range'),
        ).toBeInTheDocument()
        expect(
            screen.getByText('No RM receipts in selected range'),
        ).toBeInTheDocument()
    })

    it('aborts prior in-flight request and prevents slow earlier preset response from overwriting newer preset data', async () => {
        const baseDto = makeSeededExecutiveDto()
        let resolveSlowToday!: (res: Response) => void
        let todaySignal: AbortSignal | null | undefined
        let quarterSignal: AbortSignal | null | undefined

        const fetchMock = vi.fn(
            (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input)
                if (url.includes('preset=today')) {
                    todaySignal = init?.signal
                    return new Promise<Response>((resolve) => {
                        resolveSlowToday = resolve
                    })
                }
                if (url.includes('preset=quarter')) {
                    quarterSignal = init?.signal
                    return Promise.resolve(
                        new Response(
                            JSON.stringify({
                                ok: true,
                                data: makeSeededExecutiveDto({
                                    range: {
                                        ...baseDto.range,
                                        preset: 'quarter',
                                    },
                                    kpis: {
                                        ...baseDto.kpis,
                                        oilProducedKg: 99999,
                                    },
                                }),
                            }),
                            { status: 200 },
                        ),
                    )
                }
                return Promise.resolve(
                    new Response(JSON.stringify({ ok: true, data: baseDto }), {
                        status: 200,
                    }),
                )
            },
        )
        vi.stubGlobal('fetch', fetchMock)

        const { unmount } = render(
            <AuthProvider session={EXEC_SESSION}>
                <ExecutiveDashboardPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('17,447.5')).toBeInTheDocument()
        })

        // Trigger slow Today request
        fireEvent.click(screen.getByRole('button', { name: 'Today' }))
        await waitFor(() => {
            expect(todaySignal).toBeDefined()
        })
        expect(todaySignal?.aborted).toBe(false)

        // Rapidly switch to Quarter before Today resolves
        fireEvent.click(screen.getByRole('button', { name: 'Quarter' }))

        await waitFor(() => {
            expect(todaySignal?.aborted).toBe(true)
            expect(screen.getByText('99,999')).toBeInTheDocument()
        })

        // Late out-of-order resolution from Today must be ignored
        resolveSlowToday(
            new Response(
                JSON.stringify({
                    ok: true,
                    data: makeSeededExecutiveDto({
                        range: { ...baseDto.range, preset: 'today' },
                        kpis: { ...baseDto.kpis, oilProducedKg: 1111 },
                    }),
                }),
                { status: 200 },
            ),
        )

        // Wait a tick to ensure any microtask state updates would have flushed
        await new Promise((r) => setTimeout(r, 20))
        expect(screen.getByText('99,999')).toBeInTheDocument()
        expect(screen.queryByText('1,111')).not.toBeInTheDocument()

        // Unmount aborts any active controller
        expect(quarterSignal?.aborted).toBe(false)
        unmount()
        expect(quarterSignal?.aborted).toBe(true)
    })
})
