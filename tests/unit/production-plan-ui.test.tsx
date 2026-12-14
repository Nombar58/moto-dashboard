import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
    render,
    screen,
    fireEvent,
    waitFor,
    cleanup,
    within,
} from '@testing-library/react'
import React from 'react'
import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import ProductionPlanPage from '@/app/(protected)/production-plan/page'

const PLANNER_SESSION: ClientSession = {
    userId: 2,
    email: 'planner@motofood.co.th',
    fullName: 'Planner User',
    role: 'PLANNER',
    department: 'PLANNING',
    mustChangePassword: false,
}

function makeInitialFetchMock(options?: {
    patchPlanError?: string
    patchProcError?: string
}) {
    const mrpPayload = {
        ok: true,
        data: {
            summary: {
                openSoKg: 4000,
                readyOilKg: 1000,
                unpackagedPkgKg: 500,
                consolidationRemainingKg: 300,
                unconsolidatedTankKg: 200,
                currentRmStockKg: 1500,
                targetYieldRate: 0.698,
                targetYieldPct: 69.8,
                batchSizeRmKg: 2500,
                leadTimeDays: 2,
                productionLeadDays: 1,
                rawMaterialSku: 'RM-BEEF-FAT',
            },
            simulation: {
                netOilToProduceKg: 3000,
                estimatedBatches: 2,
                requiredRmKg: 4297.994,
                rmNetShortageKg: 2797.994,
                planItems: [
                    {
                        soNumber: 'SO-261201-01',
                        targetDeliveryDate: '2026-12-20T00:00:00.000Z',
                        plannedBatchDate: '2026-12-19T00:00:00.000Z',
                        neededOilKg: 3000,
                        plannedRmKg: 4297.994,
                    },
                ],
                procurementSuggestions: [],
            },
            options: {
                salesOrders: [
                    {
                        soNumber: 'SO-261201-01',
                        customerCode: 'CUS-001',
                        targetDeliveryDate: '2026-12-20T00:00:00.000Z',
                        openOilKg: 4000,
                    },
                    {
                        soNumber: 'SO-261205-02',
                        customerCode: 'CUS-002',
                        targetDeliveryDate: '2026-12-28T00:00:00.000Z',
                        openOilKg: 2500,
                    },
                ],
                rawMaterials: [
                    {
                        sku: 'RM-BEEF-FAT',
                        name: 'Beef Fat',
                        category: 'FAT',
                    },
                ],
                suppliers: [
                    {
                        code: 'TH-MYC',
                        name: 'MYC Slaughterhouse',
                        province: 'Bangkok',
                    },
                ],
            },
        },
    }

    const plansPayload = {
        ok: true,
        data: [
            {
                planNo: 'PLAN-261214-01',
                planDate: '2026-12-14T00:00:00.000Z',
                targetYieldPct: '69.80',
                status: 'DRAFT',
                note: 'Initial weekly plan',
                items: [
                    {
                        id: 1,
                        planNo: 'PLAN-261214-01',
                        soNumber: 'SO-261201-01',
                        targetDeliveryDate: '2026-12-20T00:00:00.000Z',
                        plannedBatchDate: '2026-12-19T00:00:00.000Z',
                        neededOilKg: '3000',
                        plannedRmKg: '4297.994',
                        linkedBatchNo: null,
                        status: 'PLANNED',
                        salesOrder: {
                            soNumber: 'SO-261201-01',
                            customerCode: 'CUS-001',
                            status: 'OPEN',
                        },
                    },
                ],
                procurementPlans: [],
            },
        ],
    }

    const procurementPayload = {
        ok: true,
        data: [
            {
                id: 11,
                planNo: 'PLAN-261214-01',
                rawMaterialSku: 'RM-BEEF-FAT',
                supplierCode: 'TH-MYC',
                expectedArrivalDate: '2026-12-17T00:00:00.000Z',
                plannedKg: '2797.994',
                status: 'PLANNED',
                linkedReceivingNo: null,
            },
        ],
    }

    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.startsWith('/api/production-plan/mrp-simulate')) {
            return new Response(JSON.stringify(mrpPayload), { status: 200 })
        }
        if (
            url.startsWith('/api/production-plan/plans/') &&
            method === 'PATCH'
        ) {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'CONFLICT',
                        message:
                            options?.patchPlanError ??
                            'Cannot update locked plan item',
                    },
                }),
                { status: 409 },
            )
        }
        if (url.startsWith('/api/production-plan/plans')) {
            return new Response(JSON.stringify(plansPayload), { status: 200 })
        }
        if (
            url.startsWith('/api/production-plan/procurement') &&
            method === 'PATCH'
        ) {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'VALIDATION_ERROR',
                        message:
                            options?.patchProcError ??
                            'Procurement date out of range',
                    },
                }),
                { status: 400 },
            )
        }
        if (url.startsWith('/api/production-plan/procurement')) {
            return new Response(JSON.stringify(procurementPayload), {
                status: 200,
            })
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 })
    })
}

describe('Production Plan Icon-First UI', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })

    afterEach(() => {
        cleanup()
    })

    it('renders the 4 required KPI strip labels (Open SO kg, RM Stock, RM Shortage, Batches Needed) and Ready Oil summary', async () => {
        global.fetch = makeInitialFetchMock() as unknown as typeof fetch

        render(
            <AuthProvider session={PLANNER_SESSION}>
                <ProductionPlanPage />
            </AuthProvider>,
        )

        expect(await screen.findByText('Open SO kg')).toBeInTheDocument()
        expect(screen.getByText('RM Stock')).toBeInTheDocument()
        expect(screen.getByText('RM Shortage')).toBeInTheDocument()
        expect(screen.getByText('Batches Needed')).toBeInTheDocument()
        expect(screen.getByText(/Ready Oil:/)).toBeInTheDocument()
        expect(screen.getByText('2')).toBeInTheDocument()
    })

    it('renders Stitch-style Daily Planning Calendar with Yield presets, Week/Month filter, live RM recalculation, and Save CTA', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date('2026-12-14T09:00:00+07:00'))
        global.fetch = makeInitialFetchMock() as unknown as typeof fetch

        try {
            render(
                <AuthProvider session={PLANNER_SESSION}>
                    <ProductionPlanPage />
                </AuthProvider>,
            )

            // Toolbar: Yield presets & Week/Month toggle filter
            expect(
                await screen.findByRole('button', { name: 'สัปดาห์นี้' }),
            ).toHaveAttribute('aria-pressed', 'true')
            const monthBtn = screen.getByRole('button', { name: 'เดือนนี้' })
            expect(monthBtn).toHaveAttribute('aria-pressed', 'false')

            // Initial week (14 - 20 Dec 2026) has 7 day cards + 2026-12-19 saved item (3000 kg)
            expect(screen.getByTestId('calendar-summary-fg')).toHaveTextContent(
                '3,000 kg',
            )
            expect(
                screen.getByTestId('calendar-summary-incoming'),
            ).toHaveTextContent('2,798 kg')
            // Unconfirmed PLANNED procurement badge on 2026-12-17
            expect(screen.getByText(/รอยืนยันรับ 2,798 kg/)).toBeInTheDocument()

            // Click 75% yield preset and edit day 2026-12-14 FG target
            fireEvent.click(screen.getByRole('button', { name: '75%' }))
            const day14Input = screen.getByLabelText(
                'Beef Tallow FG 2026-12-14',
            ) as HTMLInputElement
            fireEvent.change(day14Input, { target: { value: '3000' } })

            // 3,000 + 3,000 = 6,000 kg FG; at 75% yield -> 8,000 kg RM
            expect(screen.getByTestId('calendar-summary-fg')).toHaveTextContent(
                '6,000 kg',
            )
            expect(screen.getByTestId('calendar-summary-rm')).toHaveTextContent(
                '8,000 kg',
            )
            // Start RM 1,500 - day14 4,000 = -2,500 -> shortage 2,500 on day 14
            expect(
                within(
                    screen.getByTestId('calendar-day-2026-12-14'),
                ).getByText(/ขาดสะสม 2,500 kg/),
            ).toBeInTheDocument()

            // Switch to เดือนนี้ filter -> expands grid to all days of December 2026 (including Dec 28 customer badge)
            fireEvent.click(monthBtn)
            expect(monthBtn).toHaveAttribute('aria-pressed', 'true')
            expect(
                screen.getByTestId('calendar-day-2026-12-28'),
            ).toBeInTheDocument()
            expect(screen.getAllByText('ลูกค้า (1)').length).toBeGreaterThanOrEqual(
                2,
            )

            // Click บันทึกแผนผลิต -> opens New Production Plan drawer prefilled with daily items
            fireEvent.click(
                screen.getByRole('button', { name: /บันทึกแผนผลิต/ }),
            )
            expect(
                await screen.findByText('New Production Plan'),
            ).toBeInTheDocument()
        } finally {
            vi.useRealTimers()
        }
    })

    it('closes AuditReasonDialog and surfaces PATCH error inside the open Plan Edit Drawer, and updates Deliv. Date on SO change', async () => {
        global.fetch = makeInitialFetchMock({
            patchPlanError: 'Cannot update locked plan item',
        }) as unknown as typeof fetch

        render(
            <AuthProvider session={PLANNER_SESSION}>
                <ProductionPlanPage />
            </AuthProvider>,
        )

        const editBtn = await screen.findByRole('button', { name: 'Edit Plan' })
        fireEvent.click(editBtn)

        expect(
            await screen.findByText('Edit PLAN-261214-01'),
        ).toBeInTheDocument()
        expect(screen.getByLabelText('SO')).toBeInTheDocument()
        const delivInput = screen.getByLabelText(
            'Deliv. Date',
        ) as HTMLInputElement
        expect(delivInput.value).toBe('2026-12-20')
        expect(screen.getByLabelText('Batch Date')).toBeInTheDocument()
        expect(screen.getByLabelText('Oil kg')).toBeInTheDocument()
        expect(screen.getByLabelText('RM kg')).toBeInTheDocument()

        // Change SO via react-select menu
        const soInput = screen.getByLabelText('SO')
        fireEvent.keyDown(soInput, { key: 'ArrowDown' })
        const secondSoOption = await screen.findByText(
            'SO-261205-02 (2,500 kg)',
        )
        fireEvent.click(secondSoOption)
        expect(
            (screen.getByLabelText('Deliv. Date') as HTMLInputElement).value,
        ).toBe('2026-12-28')

        // Submit drawer -> opens AuditReasonDialog
        fireEvent.click(screen.getByRole('button', { name: 'Review & Save' }))
        expect(
            await screen.findByText('Update PLAN-261214-01'),
        ).toBeInTheDocument()

        const reasonInput = screen.getByLabelText('Audit reason')
        fireEvent.change(reasonInput, {
            target: { value: 'Updated SO delivery schedule' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

        await waitFor(() => {
            expect(
                screen.queryByText('Update PLAN-261214-01'),
            ).not.toBeInTheDocument()
        })

        expect(
            await screen.findByText('Cannot update locked plan item'),
        ).toBeInTheDocument()
        expect(screen.getByText('Edit PLAN-261214-01')).toBeInTheDocument()
    })

    it('closes AuditReasonDialog and surfaces PATCH error inside the open RM Procurement Edit Drawer', async () => {
        global.fetch = makeInitialFetchMock({
            patchProcError: 'Procurement date out of range',
        }) as unknown as typeof fetch

        render(
            <AuthProvider session={PLANNER_SESSION}>
                <ProductionPlanPage />
            </AuthProvider>,
        )

        const procTab = await screen.findByRole('tab', {
            name: /RM Procurement/,
        })
        fireEvent.click(procTab)

        const editProcBtn = await screen.findByRole('button', {
            name: 'Edit RM Order',
        })
        fireEvent.click(editProcBtn)

        expect(await screen.findByText('Edit RM Order #11')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Review & Save' }))
        expect(
            await screen.findByText('Update RM Order #11'),
        ).toBeInTheDocument()

        fireEvent.change(screen.getByLabelText('Audit reason'), {
            target: { value: 'Rescheduled arrival' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

        await waitFor(() => {
            expect(
                screen.queryByText('Update RM Order #11'),
            ).not.toBeInTheDocument()
        })

        expect(
            await screen.findByText('Procurement date out of range'),
        ).toBeInTheDocument()
        expect(screen.getByText('Edit RM Order #11')).toBeInTheDocument()
    })
})
