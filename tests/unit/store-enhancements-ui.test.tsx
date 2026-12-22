import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach, afterAll } from 'vitest'
import {
    render,
    screen,
    fireEvent,
    cleanup,
    waitFor,
    within,
} from '@testing-library/react'
import React from 'react'
import { TankPutAwayTab } from '@/app/(protected)/store/_components/TankPutAwayTab'
import { PackagingTab } from '@/app/(protected)/store/_components/PackagingTab'
import { ConsolidationsTab } from '@/app/(protected)/production/_components/ConsolidationsTab'
import { DeliveryNotePrintModal } from '@/app/(protected)/store/_components/DeliveryNotePrintModal'
import type {
    DeliveryRow,
    PackagingRow,
    TankPutAwayRow,
    TankSummary,
} from '@/app/(protected)/store/_components/store-utils'
import type { ConsolidationRow } from '@/app/(protected)/production/_components/production-utils'

describe('Store Enhancements UI (Tanks, Drum/IBC Tare, Delivery Note Print)', () => {
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await new Promise((resolve) => setTimeout(resolve, 350))
    })

    it('hides inactive tank cards, filters by clicked tank card, toggles History, and lists all tanks in Manage Tanks', async () => {
        const tanks: TankSummary[] = [
            {
                code: 'TANK-01',
                name: 'Tank 1',
                capacityKg: 6000,
                active: true,
                currentKg: 800,
                availableKg: 5200,
                utilizationPct: 13,
                activeClCount: 1,
            },
            {
                code: 'TANK-02',
                name: 'Tank 2',
                capacityKg: 6000,
                active: true,
                currentKg: 500,
                availableKg: 5500,
                utilizationPct: 8,
                activeClCount: 0,
            },
            {
                code: 'TANK-09',
                name: 'Retired Tank 9',
                capacityKg: 5000,
                active: false,
                currentKg: 0,
                availableKg: 5000,
                utilizationPct: 0,
                activeClCount: 0,
            },
        ]

        const putAways: TankPutAwayRow[] = [
            {
                lotNo: 'FG-BT-261201-01',
                tankCode: 'TANK-01',
                at: '2026-12-01T05:00:00.000Z',
                kg: '800.000',
                consolidationSource: null,
            },
            {
                lotNo: 'FG-BT-261201-02',
                tankCode: 'TANK-02',
                at: '2026-12-01T06:00:00.000Z',
                kg: '500.000',
                consolidationSource: null,
            },
            {
                lotNo: 'FG-BT-261130-01',
                tankCode: 'TANK-01',
                at: '2026-11-30T06:00:00.000Z',
                kg: '900.000',
                consolidationSource: {
                    id: 1,
                    clLotNo: 'CL-261130-01',
                    tankCode: 'TANK-01',
                    kg: '900.000',
                },
            },
        ]

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                ok: true,
                json: async () => ({
                    ok: true,
                    data: {
                        tanks,
                        tankPutAways: putAways,
                        availableFinishGoods: [],
                    },
                }),
            })),
        )

        render(
            <TankPutAwayTab
                canWrite={true}
                refreshVersion={0}
                onDataChanged={vi.fn()}
                onActionMessage={vi.fn()}
                onPageError={vi.fn()}
                onOpenAuditDialog={vi.fn()}
                onCloseAuditDialog={vi.fn()}
                onSetAuditSubmitting={vi.fn()}
            />,
        )

        // Active cards visible, inactive card hidden
        await waitFor(() => {
            expect(screen.getByText('FG-BT-261201-01')).toBeInTheDocument()
        })
        expect(screen.getByRole('button', { name: /TANK-01/i })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /TANK-02/i })).toBeInTheDocument()
        expect(
            screen.queryByRole('button', { name: /TANK-09/i }),
        ).not.toBeInTheDocument()

        // Default hides historical consolidated row, shows only IN TANK rows
        expect(screen.getByText('FG-BT-261201-02')).toBeInTheDocument()
        expect(screen.queryByText('FG-BT-261130-01')).not.toBeInTheDocument()

        // Click TANK-01 card -> filters out FG-BT-261201-02 (in TANK-02)
        fireEvent.click(screen.getByRole('button', { name: /TANK-01/i }))
        expect(screen.getByText('FG-BT-261201-01')).toBeInTheDocument()
        expect(screen.queryByText('FG-BT-261201-02')).not.toBeInTheDocument()

        // Toggle History -> reveals historical consolidated FG-BT-261130-01 in TANK-01
        fireEvent.click(screen.getByRole('button', { name: /History/i }))
        expect(screen.getByText('FG-BT-261130-01')).toBeInTheDocument()
        expect(screen.queryByText('FG-BT-261201-02')).not.toBeInTheDocument()

        // Clear tank filter via Filter: TANK-01 button -> reveals TANK-02 lot too
        fireEvent.click(screen.getByRole('button', { name: /Filter: TANK-01/i }))
        expect(screen.getByText('FG-BT-261201-02')).toBeInTheDocument()

        // Open Manage Tanks drawer -> lists ALL tanks including inactive TANK-09
        fireEvent.click(screen.getByRole('button', { name: /Manage Tanks/i }))
        const dialog = screen.getByRole('dialog')
        expect(within(dialog).getByText('All Tanks (3)')).toBeInTheDocument()
        expect(within(dialog).getByText('TANK-09')).toBeInTheDocument()
    })

    it('calculates Drum/IBC total container tare weight in PackagingTab and renders FIFO card summary', async () => {
        const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
            if (init?.method === 'POST') {
                return {
                    ok: true,
                    json: async () => ({
                        ok: true,
                        data: {
                            packageNo: 'PK-261214-01',
                            netKg: 740,
                            clLotNo: 'CL-261214-01',
                        },
                    }),
                }
            }
            return {
                ok: true,
                json: async () => ({
                    ok: true,
                    data: {
                        packaging: [] as PackagingRow[],
                        packagingTypes: [
                            {
                                code: 'DRUM',
                                name: '200L Steel Drum',
                                unit: 'Drum',
                                active: true,
                            },
                            {
                                code: 'IBC',
                                name: '1000L IBC Tote',
                                unit: 'IBC',
                                active: true,
                            },
                            {
                                code: 'TANK_CAR',
                                name: 'Bulk Tanker',
                                unit: 'Truck',
                                active: true,
                            },
                        ],
                        consolidations: [
                            {
                                clLotNo: 'CL-261214-01',
                                consolidatedAt: '2026-12-14T04:00:00.000Z',
                                destTankCode: 'TANK-03',
                                outputKg: 1000,
                                remainingKg: 800,
                                isHeadOfFifo: true,
                                packaging: [
                                    {
                                        packageNo: 'PK-261214-00',
                                        packagingTypeCode: 'DRUM',
                                        containerNo: '2 DRUM',
                                        tareKg: 30,
                                        netKg: 200,
                                    },
                                ],
                            },
                        ],
                    },
                }),
            }
        })
        vi.stubGlobal('fetch', fetchMock)

        render(
            <PackagingTab
                canWrite={true}
                refreshVersion={0}
                onDataChanged={vi.fn()}
                onActionMessage={vi.fn()}
                onPageError={vi.fn()}
                onOpenAuditDialog={vi.fn()}
                onCloseAuditDialog={vi.fn()}
                onSetAuditSubmitting={vi.fn()}
            />,
        )

        // FIFO queue card displays น้ำหนักถังรวม summary
        await waitFor(() => {
            expect(screen.getByText(/น้ำหนักถังรวม: 30 kg \(2 ถัง\)/)).toBeInTheDocument()
        })

        // Open + Package drawer (defaults to DRUM)
        fireEvent.click(screen.getByRole('button', { name: /\+ Package/i }))
        const dialog = screen.getByRole('dialog')

        // Update container count to 4 drums (default 15 kg/drum -> 60 kg tare) and gross to 800 kg
        const countInput = within(dialog).getByDisplayValue('1')
        fireEvent.change(countInput, { target: { value: '4' } })
        expect(within(dialog).getByText('60 kg')).toBeInTheDocument()
        expect(within(dialog).getByDisplayValue('60')).toBeInTheDocument()

        const grossInput = within(dialog).getByDisplayValue('200')
        fireEvent.change(grossInput, { target: { value: '800' } })
        expect(within(dialog).getByText('740 kg')).toBeInTheDocument()

        // Submit Package -> sends containerNo: "4 DRUM" and tareKg: 60
        fireEvent.click(
            within(dialog).getByRole('button', { name: /Create Package/i }),
        )

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/store/packaging',
                expect.objectContaining({ method: 'POST' }),
            )
        })

        const postCall = fetchMock.mock.calls.find(
            (call) => call[1]?.method === 'POST',
        )
        const postedBody = JSON.parse(String(postCall?.[1]?.body))
        expect(postedBody.containerNo).toBe('4 DRUM')
        expect(postedBody.tareKg).toBe(60)
        expect(postedBody.grossKg).toBe(800)
    })

    it('does not render น้ำหนักถังรวม (Drum/IBC) column in ConsolidationsTab', () => {
        const consolidations: ConsolidationRow[] = [
            {
                clLotNo: 'CL-261214-01',
                consolidatedAt: '2026-12-14T04:00:00.000Z',
                destTankCode: 'TANK-03',
                outputKg: '1500.000',
                remainingKg: '500.000',
                sources: [
                    {
                        id: 1,
                        clLotNo: 'CL-261214-01',
                        lotNo: 'FG-BT-261214-01',
                        tankCode: 'TANK-01',
                        kg: '1500.000',
                    },
                ],
                packaging: [
                    {
                        packageNo: 'PK-01',
                        packagedAt: '2026-12-14T05:00:00.000Z',
                        netKg: 740,
                        tareKg: 60,
                        containerNo: '4 DRUM',
                        packagingTypeCode: 'DRUM',
                    },
                    {
                        packageNo: 'PK-02',
                        packagedAt: '2026-12-14T06:00:00.000Z',
                        netKg: 260,
                        tareKg: 60,
                        containerNo: '1 IBC',
                        packagingTypeCode: 'IBC',
                    },
                ],
            },
        ]

        render(
            <ConsolidationsTab
                canWrite={false}
                consolidations={consolidations}
                tanks={[]}
                availablePutAways={[]}
                onDataChanged={vi.fn()}
                onActionMessage={vi.fn()}
                onPageError={vi.fn()}
                onOpenAuditDialog={vi.fn()}
                onCloseAuditDialog={vi.fn()}
                onSetAuditSubmitting={vi.fn()}
            />,
        )

        expect(screen.getByText('CL-261214-01')).toBeInTheDocument()
        expect(
            screen.queryByText('น้ำหนักถังรวม (Drum/IBC)'),
        ).not.toBeInTheDocument()
    })

    it('renders FM-STO-005, omits Customer code/Contact, simplifies Lot Traceability to CL only, and removes Driver / Carrier on DeliveryNotePrintModal', () => {
        const sampleDelivery: DeliveryRow = {
            deliveryNo: 'DN-261214-01',
            soNumber: 'SO-261214-01',
            customerCode: 'CUST-01',
            deliveryDate: '2026-12-14T00:00:00.000Z',
            dispatchedAt: '2026-12-14T09:45:00.000Z',
            vehicleNo: '70-8888',
            customer: {
                code: 'CUST-01',
                name: 'Siam Feeds Ltd.',
                address: 'Bangkok',
                taxId: null,
                contactName: 'Somchai',
                phone: '02-111-2222',
                email: null,
                status: 'ACTIVE',
            },
            items: [
                {
                    id: 1,
                    deliveryNo: 'DN-261214-01',
                    packageNo: 'PK-261214-01',
                    ckLotNo: null,
                    kg: '740.000',
                    packaging: {
                        packageNo: 'PK-261214-01',
                        packagedAt: '2026-12-14T08:00:00.000Z',
                        clLotNo: 'CL-261214-01',
                        tankCode: 'TK-01',
                        packagingTypeCode: 'IBC',
                        containerNo: 'IBC-01',
                        grossKg: '800',
                        tareKg: '60',
                        netKg: '740',
                    },
                },
            ],
        }

        render(
            <DeliveryNotePrintModal
                delivery={sampleDelivery}
                onClose={vi.fn()}
            />,
        )

        expect(screen.getByText('DELIVERY NOTE (DN)')).toBeInTheDocument()
        const formDocNoEl = screen.getByText('Doc No. : FM-STO-005')
        const dnNoEl = screen.getByText('No. DN-261214-01')
        expect(formDocNoEl).toBeInTheDocument()
        expect(dnNoEl).toBeInTheDocument()
        expect(
            Boolean(
                formDocNoEl.compareDocumentPosition(dnNoEl) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
            ),
        ).toBe(true)

        expect(screen.queryByText(/Customer code/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/Contact :/i)).not.toBeInTheDocument()

        expect(screen.getAllByText('14/12/2026')).toHaveLength(2)
        expect(screen.queryByText(/16:45/)).not.toBeInTheDocument()

        expect(screen.getByText('CL: CL-261214-01')).toBeInTheDocument()
        expect(screen.queryByText(/TK-01/)).not.toBeInTheDocument()
        expect(screen.queryByText(/Pkg:/)).not.toBeInTheDocument()

        expect(screen.getByText('Grade :')).toBeInTheDocument()
        expect(screen.getByText('REGULAR')).toBeInTheDocument()
        expect(screen.queryByText(/Cargo Type/i)).not.toBeInTheDocument()

        expect(screen.getByText('MOTO FOODS CO.,LTD.')).toBeInTheDocument()
        expect(screen.getByText('Prepared By (Store)')).toBeInTheDocument()
        expect(screen.getByText('Customer Received By')).toBeInTheDocument()
        expect(screen.queryByText(/Driver \/ Carrier/i)).not.toBeInTheDocument()
    })
})
