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
import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import ProductionPage from '@/app/(protected)/production/page'

const PRODUCTION_SESSION: ClientSession = {
    userId: 5,
    email: 'prod@motofood.co.th',
    fullName: 'Production Lead',
    role: 'PRODUCTION',
    department: 'PRODUCTION',
    mustChangePassword: false,
}

const VIEWER_SESSION: ClientSession = {
    userId: 6,
    email: 'qa@motofood.co.th',
    fullName: 'QA Viewer',
    role: 'QA',
    department: 'QA',
    mustChangePassword: false,
}

function buildFetchMock(options?: {
    backdatedYieldPct?: number
    backdatedYieldWarning?: boolean
    deleteBatchError?: string
    patchBatchError?: string
}) {
    const batchesData = {
        ok: true,
        data: {
            batches: [
                {
                    batchNo: 'BT-261210-01',
                    batchDate: '2026-12-10T01:00:00.000Z',
                    batchType: 'NORMAL',
                    requisitionNo: 'RQ-261210-01',
                    hotOilTempC: '115.00',
                    renderingTempC: '125.00',
                    source: 'UNKNOWN',
                    ref: 'PLAN-261210-01',
                    tankCode: 'TANK-01',
                    initialOilKg: '0',
                    startedAt: null,
                    endedAt: null,
                    isBackdated: false,
                    recordedAt: '2026-12-10T01:00:00.000Z',
                    note: null,
                    issuedKg: 1000,
                    returnedKg: 0,
                    netRmKg: 1000,
                    yieldPct: null,
                    yieldWarning: false,
                    requisition: {
                        requisitionNo: 'RQ-261210-01',
                        requestedAt: '2026-12-10T00:00:00.000Z',
                        neededAt: '2026-12-10T01:00:00.000Z',
                        rawMaterialSku: 'RM-BEEF-FAT',
                        kg: '1000',
                        rawMaterial: {
                            sku: 'RM-BEEF-FAT',
                            name: 'Beef Fat',
                            category: 'FAT',
                        },
                        issues: [
                            {
                                id: 1,
                                round: 1,
                                issuedAt: '2026-12-10T01:00:00.000Z',
                                lotNo: 'RM-261209-01',
                                cabinetCode: 'CS-001',
                                kg: '1000',
                            },
                        ],
                        returns: [],
                    },
                    finishGood: null,
                },
            ],
            options: {
                rawMaterials: [
                    { sku: 'RM-BEEF-FAT', name: 'Beef Fat', category: 'FAT' },
                ],
                tanks: [
                    {
                        code: 'TANK-01',
                        name: 'Tank 1',
                        capacityKg: '5000',
                        active: true,
                    },
                ],
                products: [{ sku: 'CRACKLING', name: 'Beef Crackling' }],
                availableRequisitions: [],
                cracklingLots: [],
            },
        },
    }

    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.startsWith('/api/production/batches?') && method === 'GET') {
            return new Response(JSON.stringify(batchesData), { status: 200 })
        }
        if (url.startsWith('/api/production/finish-goods') && method === 'GET') {
            return new Response(JSON.stringify({ ok: true, data: [] }), {
                status: 200,
            })
        }
        if (
            url.startsWith('/api/production/crackling-lots') &&
            method === 'GET'
        ) {
            return new Response(JSON.stringify({ ok: true, data: [] }), {
                status: 200,
            })
        }
        if (
            url.startsWith('/api/production/consolidations') &&
            method === 'GET'
        ) {
            return new Response(
                JSON.stringify({
                    ok: true,
                    data: {
                        consolidations: [],
                        options: { tanks: [], availablePutAways: [] },
                    },
                }),
                { status: 200 },
            )
        }
        if (url === '/api/production/backdated-recording') {
            return new Response(
                JSON.stringify({
                    ok: true,
                    data: {
                        batch: { ...batchesData.data.batches[0], isBackdated: true },
                        finishGood: { batchNo: 'BT-261210-01' },
                        yieldPct: options?.backdatedYieldPct ?? 45,
                        yieldWarning: options?.backdatedYieldWarning ?? true,
                    },
                }),
                { status: 200 },
            )
        }
        if (
            url.startsWith('/api/production/batches/BT-261210-01') &&
            method === 'PATCH'
        ) {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'INVALID_TIMESTAMP_ORDER',
                        message:
                            options?.patchBatchError ??
                            'Invalid timestamp order for endedAt >= startedAt',
                    },
                }),
                { status: 400 },
            )
        }
        if (
            url.startsWith('/api/production/batches/BT-261210-01') &&
            method === 'DELETE'
        ) {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'DOWNSTREAM_DEPENDENCY_EXISTS',
                        message:
                            options?.deleteBatchError ??
                            'Cannot delete BATCH BT-261210-01 because downstream records exist',
                    },
                }),
                { status: 409 },
            )
        }
        return new Response(JSON.stringify({ ok: true, data: {} }), {
            status: 200,
        })
    })
}

describe('ProductionPage UI', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })
    afterEach(() => {
        cleanup()
    })

    it('renders batches, launches Backdated Paper Entry with live Yield % and non-blocking amber warning', async () => {
        const fetchMock = buildFetchMock({
            backdatedYieldPct: 45,
            backdatedYieldWarning: true,
        })
        vi.stubGlobal('fetch', fetchMock)

        render(
            <AuthProvider session={PRODUCTION_SESSION}>
                <ProductionPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('BT-261210-01')).toBeInTheDocument()
        })

        // Jump straight to Backdated Paper Entry for BT-261210-01
        fireEvent.click(
            screen.getByLabelText('Backdated paper entry for BT-261210-01'),
        )

        await waitFor(() => {
            expect(
                screen.getByText('Backdated Paper-to-Digital Entry'),
            ).toBeInTheDocument()
        })

        // Enter oilKg = 450 on 1000 kg netRmKg -> live 45.00% + LOW <55% StatusPill
        const numberInputs = document.querySelectorAll('input[type="number"]')
        fireEvent.change(numberInputs[0], { target: { value: '450' } })
        fireEvent.change(numberInputs[1], { target: { value: '200' } })

        expect(screen.getByTestId('live-yield-readout')).toHaveTextContent(
            '45.00%',
        )
        expect(screen.getByText('LOW <55%')).toBeInTheDocument()

        // Submit should succeed (non-blocking warning)
        fireEvent.click(screen.getByRole('button', { name: /Record Entry/i }))

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/production/backdated-recording',
                expect.objectContaining({ method: 'POST' }),
            )
        })
    })

    it('closes AuditReasonDialog and surfaces API error on delete failure, and hides write controls for read-only roles', async () => {
        vi.stubGlobal('fetch', buildFetchMock())

        const { unmount } = render(
            <AuthProvider session={PRODUCTION_SESSION}>
                <ProductionPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('BT-261210-01')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByLabelText('Delete batch BT-261210-01'))

        await waitFor(() => {
            expect(
                screen.getByLabelText('Audit reason'),
            ).toBeInTheDocument()
        })

        fireEvent.change(screen.getByLabelText('Audit reason'), {
            target: { value: 'Duplicate test batch' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Delete Batch' }))

        await waitFor(() => {
            expect(
                screen.getByText(
                    'Cannot delete BATCH BT-261210-01 because downstream records exist',
                ),
            ).toBeInTheDocument()
        })

        unmount()

        render(
            <AuthProvider session={VIEWER_SESSION}>
                <ProductionPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('BT-261210-01')).toBeInTheDocument()
        })
        expect(
            screen.queryByRole('button', { name: /\+ Batch/i }),
        ).not.toBeInTheDocument()
    })

    it('renders PATCH error inside the open CrudSlideDrawer when AuditReasonDialog confirms and fails', async () => {
        vi.stubGlobal(
            'fetch',
            buildFetchMock({
                patchBatchError:
                    'TankPutAway timestamp precedes updated batch endedAt',
            }),
        )

        render(
            <AuthProvider session={PRODUCTION_SESSION}>
                <ProductionPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('BT-261210-01')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByLabelText('Edit batch BT-261210-01'))
        expect(
            await screen.findByText('Edit Batch BT-261210-01'),
        ).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Save Batch' }))

        await waitFor(() => {
            expect(screen.getByLabelText('Audit reason')).toBeInTheDocument()
        })
        fireEvent.change(screen.getByLabelText('Audit reason'), {
            target: { value: 'Fix batch time' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

        await waitFor(() => {
            // Drawer stays open and shows the error inside the drawer
            expect(screen.getByText('Edit Batch BT-261210-01')).toBeInTheDocument()
            expect(
                screen.getByText(
                    'TankPutAway timestamp precedes updated batch endedAt',
                ),
            ).toBeInTheDocument()
        })
    })
})
