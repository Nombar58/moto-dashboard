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

vi.mock('react-apexcharts', () => ({
    default: ({ type }: { type?: string }) => (
        <div data-testid={`mock-apex-chart-${type ?? 'line'}`} />
    ),
}))

import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import QaPage from '@/app/(protected)/qa/page'
import { CoaPrintModal } from '@/app/(protected)/qa/_components/CoaPrintModal'
import { CoaTab } from '@/app/(protected)/qa/_components/CoaTab'
import { buildCoaPrintPayload } from '@/lib/domain/qa'

const QA_SESSION: ClientSession = {
    userId: 1,
    email: 'qa@motofood.co.th',
    fullName: 'QA Lead',
    role: 'QA',
    department: 'QA',
    mustChangePassword: false,
}

const VIEWER_SESSION: ClientSession = {
    userId: 2,
    email: 'prod@motofood.co.th',
    fullName: 'Production Viewer',
    role: 'PRODUCTION',
    department: 'PRODUCTION',
    mustChangePassword: false,
}

function buildFetchMock(options?: {
    patchError?: string
    deleteError?: string
}) {
    const inspectionsPayload = {
        ok: true,
        data: {
            inspections: [
                {
                    id: 1,
                    lotNo: 'FG-BT-261210-01',
                    stage: 'POST_PRODUCTION',
                    inspectedAt: '2026-12-10T04:00:00.000Z',
                    specCode: 'FG-OIL',
                    specVersion: 1,
                    ffaPct: '0.42',
                    mcPct: '0.14',
                    moisturePct: null,
                    result: 'PASS',
                    retestOfId: null,
                    inspectorId: 1,
                    inspector: {
                        id: 1,
                        fullName: 'QA Lead',
                        email: 'qa@motofood.co.th',
                    },
                    retests: [],
                },
            ],
            options: {
                finishGoods: [
                    {
                        batchNo: 'BT-261210-02',
                        fgLotNo: 'FG-BT-261210-02',
                        endedAt: '2026-12-10T06:00:00.000Z',
                        oilKg: '400',
                    },
                ],
                consolidations: [],
                cracklingLots: [
                    {
                        ckLotNo: 'CK-261210-01',
                        collectedAt: '2026-12-10T07:00:00.000Z',
                        productSku: 'CRACKLING',
                        remainingKg: '200',
                    },
                ],
                specs: [
                    {
                        id: 1,
                        specCode: 'FG-OIL',
                        specVersion: 1,
                        stage: 'POST_PRODUCTION',
                        maxFfaPct: '0.50',
                        maxMcPct: '0.20',
                        maxMoisturePct: null,
                        active: true,
                    },
                ],
            },
        },
    }

    const summaryPayload = {
        ok: true,
        data: {
            kpis: {
                totalInspections: 1,
                passCount: 1,
                failCount: 0,
                passRatePct: 100,
                retestCount: 0,
                pendingQueueCount: 2,
                pendingPostConsolidationCount: 0,
                pendingCoaCount: 1,
                totalCoaCount: 1,
                avgFfaPct: 0.42,
                avgMcPct: 0.14,
                avgMoisturePct: null,
            },
            pendingQueue: {
                finishGoods: [
                    {
                        batchNo: 'BT-261210-02',
                        fgLotNo: 'FG-BT-261210-02',
                        startedAt: '2026-12-10T04:00:00.000Z',
                        endedAt: '2026-12-10T06:00:00.000Z',
                        oilKg: 400,
                        cracklingKg: 150,
                    },
                ],
                consolidations: [],
                cracklingLots: [
                    {
                        ckLotNo: 'CK-261210-01',
                        collectedAt: '2026-12-10T07:00:00.000Z',
                        productSku: 'CRACKLING',
                        productName: 'Beef Crackling',
                        remainingKg: 200,
                    },
                ],
            },
            consolidationAverages: [
                {
                    clLotNo: 'CL-261210-01',
                    consolidatedAt: '2026-12-10T08:00:00.000Z',
                    destTankCode: 'TANK-01',
                    outputKg: 1000,
                    remainingKg: 1000,
                    ffaPct: 0.48,
                    mcPct: 0.14,
                    specCode: 'FG-OIL',
                    specVersion: 1,
                    result: 'PASS',
                    sourceCount: 2,
                },
            ],
            pendingCoaDeliveries: [
                {
                    deliveryNo: 'DN-261210-02',
                    soNumber: 'SO-261210-02',
                    customerCode: 'CUS-001',
                    deliveryDate: '2026-12-10T10:00:00.000Z',
                    dispatchedAt: null,
                    vehicleNo: '70-5555',
                    customer: { code: 'CUS-001', name: 'Bangkok Oleo' },
                    items: [],
                },
            ],
            activeSpecs: [],
            weeklyTrends: [
                {
                    week: '2026-12-07',
                    avgFfaPct: 0.42,
                    avgMcPct: 0.14,
                    avgMoisturePct: null,
                    inspectionCount: 1,
                    passCount: 1,
                    failCount: 0,
                },
            ],
        },
    }

    const coaListPayload = {
        ok: true,
        data: {
            certificates: [
                {
                    coaNo: 'COA-261210-01',
                    issuedAt: '2026-12-10T11:00:00.000Z',
                    deliveryNo: 'DN-261210-01',
                    clLotNo: 'CL-261210-01',
                    ckLotNo: null,
                    customerCode: 'CUS-001',
                    productSku: 'TALLOW-A',
                    ffaPct: '0.42',
                    mcPct: '0.14',
                    moisturePct: null,
                    specCode: 'FG-OIL',
                    specVersion: 1,
                    status: 'ISSUED',
                    issuedBy: 1,
                    customer: { code: 'CUS-001', name: 'Bangkok Oleo' },
                    product: { sku: 'TALLOW-A', name: 'Beef Tallow A' },
                },
            ],
            options: {
                deliveries: [],
                consolidations: [],
                packages: [],
                cracklingLots: [],
                customers: [{ code: 'CUS-001', name: 'Bangkok Oleo' }],
                products: [{ sku: 'TALLOW-A', name: 'Beef Tallow A' }],
                specs: [],
            },
        },
    }

    const printPayload = {
        ok: true,
        data: {
            coaNo: 'COA-261210-01',
            issuedAt: '2026-12-10T11:00:00.000Z',
            status: 'ISSUED',
            company: {
                name: 'MOTO FOODS CO.,LTD.',
                subtitle: 'E-Mail : admin@moto-food.com',
                address:
                    '225/1 Moo 3 Nong Bua Sala, Mueang Nakhon Ratchasima, Nakhon Ratchasima 30000',
                email: 'admin@moto-food.com',
            },
            customer: {
                code: 'CUS-001',
                name: 'Bangkok Oleo',
                taxId: '0105559998881',
                contactName: 'Somchai',
                phone: '02-111-2222',
                email: null,
                address: 'Bangkok',
            },
            product: {
                sku: 'TALLOW-A',
                name: 'Beef Tallow (Regular grade)',
                description: null,
            },
            references: {
                deliveryNo: 'DN-261210-01',
                soNumber: 'SO-261210-01',
                customerPoRef: 'PO-9001',
                deliveryDate: '2026-12-10T10:00:00.000Z',
                dispatchedAt: '2026-12-10T10:30:00.000Z',
                vehicleNo: '70-1234',
                clLotNo: 'CL-261210-01',
                ckLotNo: null,
                packageNos: ['PKG-261210-01'],
                totalNetKg: 1000,
                mfgDate: '2026-12-08T10:00:00.000Z',
                bbfDate: '2027-06-08T10:00:00.000Z',
                testDate: '2026-12-10T11:00:00.000Z',
            },
            spec: {
                specCode: 'FG-OIL',
                specVersion: 1,
                stage: 'POST_PRODUCTION',
                maxFfaPct: 0.5,
                maxMcPct: 0.2,
                maxMoisturePct: null,
            },
            testRows: [
                {
                    parameter: 'Appearance',
                    method: 'Visual Inspection',
                    specLimit: 'Yellow to light yellow fat/oil',
                    result: 'Conforms',
                    unit: '-',
                    status: 'PASS',
                },
                {
                    parameter: 'Odor',
                    method: 'Organoleptic Inspection',
                    specLimit: 'Characteristic beef tallow odor',
                    result: 'Conforms',
                    unit: '-',
                    status: 'PASS',
                },
                {
                    parameter: 'Moisture',
                    method: 'AOCS Ca 2c-25 (Gravimetric)',
                    specLimit: '≤ 1.0',
                    result: '0.14',
                    unit: '%',
                    status: 'PASS',
                },
                {
                    parameter: 'Free fatty acid (as oleic acid)',
                    method: 'AOCS Ca 5a-40 (Titration)',
                    specLimit: '≤ 5.0',
                    result: '0.42',
                    unit: '%',
                    status: 'PASS',
                },
            ],
            overallResult: 'PASS',
            signOff: {
                issuedByName: 'QA Lead',
                issuedByEmail: 'qa@motofood.co.th',
                inspectorTitle: 'Issued / Tested By (QA Inspector)',
                approvedByName: '(Miss Phornthip Saetan)',
                qaManagerTitle: 'QA/QC Manager',
                signatureUrl: '/img/coa/signature-qa-manager.png',
            },
        },
    }

    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.startsWith('/api/qa/inspections?') && method === 'GET') {
            return new Response(JSON.stringify(inspectionsPayload), {
                status: 200,
            })
        }
        if (url === '/api/qa/summary' && method === 'GET') {
            return new Response(JSON.stringify(summaryPayload), { status: 200 })
        }
        if (url === '/api/qa/specs' && method === 'GET') {
            return new Response(
                JSON.stringify({
                    ok: true,
                    data: inspectionsPayload.data.options.specs,
                }),
                { status: 200 },
            )
        }
        if (url.startsWith('/api/qa/coa?') && method === 'GET') {
            return new Response(JSON.stringify(coaListPayload), { status: 200 })
        }
        if (url === '/api/qa/coa/COA-261210-01/print' && method === 'GET') {
            return new Response(JSON.stringify(printPayload), { status: 200 })
        }
        if (url === '/api/qa/inspections/1' && method === 'PATCH') {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'INVALID_TIMESTAMP_ORDER',
                        message:
                            options?.patchError ??
                            'retest.inspectedAt must be strictly after original.inspectedAt',
                    },
                }),
                { status: 400 },
            )
        }
        if (url === '/api/qa/inspections/1' && method === 'DELETE') {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'DOWNSTREAM_DEPENDENCY_EXISTS',
                        message:
                            options?.deleteError ??
                            'Cannot delete QA inspection #1 because 1 retest record(s) reference it',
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

describe('QaPage UI', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })
    afterEach(() => {
        cleanup()
    })

    it('renders Pending QA queue, opens Retest drawer, and prints A4 COA outside dialog-portal', async () => {
        vi.stubGlobal('fetch', buildFetchMock())

        render(
            <AuthProvider session={QA_SESSION}>
                <QaPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('FG-BT-261210-01')).toBeInTheDocument()
            expect(screen.getByText('FG-BT-261210-02')).toBeInTheDocument()
            expect(screen.getByText('CK-261210-01')).toBeInTheDocument()
            expect(screen.getByText('%MC')).toBeInTheDocument()
            expect(
                screen.getByTestId('cl-weighted-averages'),
            ).toHaveTextContent('CL-261210-01')
        })

        // Retest button opens drawer prefilled for FG-BT-261210-01
        fireEvent.click(
            screen.getByLabelText('Retest FG-BT-261210-01 (#1)'),
        )
        expect(
            await screen.findByText('Retest FG-BT-261210-01 (#1)'),
        ).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

        // Switch to Certificates (COA) tab and print A4 COA
        fireEvent.click(screen.getByText('Certificates (COA)'))
        await waitFor(() => {
            expect(screen.getByText('COA-261210-01')).toBeInTheDocument()
            expect(screen.getByText('DN-261210-02')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByLabelText('Print A4 COA COA-261210-01'))
        await waitFor(() => {
            expect(
                screen.getByText('CERTIFICATE OF ANALYSIS (COA)'),
            ).toBeInTheDocument()
            expect(screen.getByText('No. COA-261210-01')).toBeInTheDocument()
            expect(screen.getByText('MOTO FOODS CO.,LTD.')).toBeInTheDocument()
            expect(screen.getByText('Analytical results')).toBeInTheDocument()
            expect(
                screen.getByText('Free fatty acid (as oleic acid)'),
            ).toBeInTheDocument()
            expect(
                screen.getByText(
                    /The above product complies with the customer specification\./,
                ),
            ).toBeInTheDocument()
            expect(
                screen.getByText('(Miss Phornthip Saetan)'),
            ).toBeInTheDocument()
            expect(screen.getByText('QA/QC Manager')).toBeInTheDocument()
        })
    })

    it('renders PATCH error inside open drawer after AuditReasonDialog error, handles DELETE conflict, and hides writes for read-only role', async () => {
        vi.stubGlobal('fetch', buildFetchMock())

        const { unmount } = render(
            <AuthProvider session={QA_SESSION}>
                <QaPage />
            </AuthProvider>,
        )

        await waitFor(() => {
            expect(screen.getByText('FG-BT-261210-01')).toBeInTheDocument()
        })

        // Edit error surfaces inside open drawer
        fireEvent.click(screen.getByLabelText('Edit inspection #1'))
        expect(
            await screen.findByText('Edit Inspection #1'),
        ).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

        await waitFor(() => {
            expect(screen.getByLabelText('Audit reason')).toBeInTheDocument()
        })
        fireEvent.change(screen.getByLabelText('Audit reason'), {
            target: { value: 'Adjust timestamp' },
        })
        fireEvent.click(
            screen.getByRole('button', { name: 'Save Inspection' }),
        )

        await waitFor(() => {
            expect(screen.getByText('Edit Inspection #1')).toBeInTheDocument()
            expect(
                screen.getByText(
                    'retest.inspectedAt must be strictly after original.inspectedAt',
                ),
            ).toBeInTheDocument()
            expect(
                screen.queryByLabelText('Audit reason'),
            ).not.toBeInTheDocument()
        })

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

        // Delete conflict surfaces at page level
        fireEvent.click(screen.getByLabelText('Delete inspection #1'))
        await waitFor(() => {
            expect(screen.getByLabelText('Audit reason')).toBeInTheDocument()
        })
        fireEvent.change(screen.getByLabelText('Audit reason'), {
            target: { value: 'Remove inspection' },
        })
        fireEvent.click(
            screen.getByRole('button', { name: 'Delete Inspection' }),
        )

        await waitFor(() => {
            expect(
                screen.getByText(
                    'Cannot delete QA inspection #1 because 1 retest record(s) reference it',
                ),
            ).toBeInTheDocument()
        })

        unmount()

        render(
            <AuthProvider session={VIEWER_SESSION}>
                <QaPage />
            </AuthProvider>,
        )
        await waitFor(() => {
            expect(screen.getByText('FG-BT-261210-01')).toBeInTheDocument()
        })
        expect(
            screen.queryByRole('button', { name: /\+ Inspect/i }),
        ).not.toBeInTheDocument()
    })

    it('lists all unique CL lots from delivery items on buildCoaPrintPayload, CoaPrintModal, and CoaTab', () => {
        const mockCoa = {
            coaNo: 'COA-261215-01',
            issuedAt: new Date('2026-12-15T05:00:00.000Z'),
            deliveryNo: 'DN-261215-01',
            clLotNo: 'CL-261210-01',
            ckLotNo: null,
            customerCode: 'CUS-001',
            productSku: 'TALLOW-A',
            ffaPct: '0.45',
            mcPct: '0.15',
            moisturePct: null,
            specCode: 'FG-OIL',
            specVersion: 1,
            status: 'ISSUED',
            issuedBy: 1,
            customer: {
                code: 'CUS-001',
                name: 'Bangkok Oleo',
                taxId: null,
                contactName: null,
                phone: null,
                email: null,
                address: 'Bangkok',
            },
            product: {
                sku: 'TALLOW-A',
                name: 'Beef Tallow (Regular grade)',
                description: null,
            },
            spec: {
                specCode: 'FG-OIL',
                specVersion: 1,
                stage: 'POST_CONSOLIDATION',
                maxFfaPct: '5.00',
                maxMcPct: '1.00',
                maxMoisturePct: null,
            },
            issuer: {
                id: 1,
                fullName: 'QA Lead',
                email: 'qa@motofood.co.th',
            },
            consolidation: {
                clLotNo: 'CL-261210-01',
                consolidatedAt: new Date('2026-12-10T04:00:00.000Z'),
                outputKg: '1000.000',
            },
            cracklingLot: null,
            delivery: {
                deliveryNo: 'DN-261215-01',
                soNumber: 'SO-261215-01',
                deliveryDate: new Date('2026-12-15T00:00:00.000Z'),
                dispatchedAt: new Date('2026-12-15T04:00:00.000Z'),
                vehicleNo: '70-1234',
                salesOrder: {
                    customerPoRef: 'PO-123',
                    lines: [],
                },
                items: [
                    {
                        id: 1,
                        packageNo: 'PK-01',
                        ckLotNo: null,
                        kg: '500.000',
                        packaging: {
                            packageNo: 'PK-01',
                            clLotNo: 'CL-261210-01',
                            netKg: '500.000',
                            consolidation: {
                                sources: [
                                    { lotNo: 'FG-BT-261210-01' },
                                    { lotNo: 'FG-BT-261210-02' },
                                ],
                            },
                        },
                        cracklingLot: null,
                    },
                    {
                        id: 2,
                        packageNo: 'PK-02',
                        ckLotNo: null,
                        kg: '300.000',
                        packaging: {
                            packageNo: 'PK-02',
                            clLotNo: 'CL-261211-01',
                            netKg: '300.000',
                            consolidation: {
                                sources: [{ lotNo: 'FG-BT-261211-01' }],
                            },
                        },
                        cracklingLot: null,
                    },
                    {
                        id: 3,
                        packageNo: 'PK-03',
                        ckLotNo: null,
                        kg: '200.000',
                        packaging: {
                            packageNo: 'PK-03',
                            clLotNo: 'CL-261210-01',
                            netKg: '200.000',
                            consolidation: {
                                sources: [
                                    { lotNo: 'FG-BT-261210-01' },
                                    { lotNo: 'FG-BT-261210-02' },
                                ],
                            },
                        },
                        cracklingLot: null,
                    },
                ],
            },
        }

        const payload = buildCoaPrintPayload(
            mockCoa as unknown as Parameters<typeof buildCoaPrintPayload>[0],
        )

        expect(payload.references.clLotNos).toEqual([
            'CL-261210-01',
            'CL-261211-01',
        ])
        expect(payload.references.batchNos).toEqual([
            'BT-261210-01',
            'BT-261210-02',
            'BT-261211-01',
        ])
        expect(payload.references.ckLotNos).toEqual([])
        expect(payload.references.totalNetKg).toBe(1000)

        const { unmount } = render(
            <CoaPrintModal coa={payload} onClose={vi.fn()} />,
        )
        expect(
            screen.getByText('BT-261210-01, BT-261210-02, BT-261211-01'),
        ).toBeInTheDocument()
        unmount()

        render(
            <CoaTab
                canWrite={false}
                certificates={[
                    {
                        coaNo: 'COA-261215-01',
                        issuedAt: '2026-12-15T05:00:00.000Z',
                        deliveryNo: 'DN-261215-01',
                        clLotNo: 'CL-261210-01',
                        ckLotNo: null,
                        customerCode: 'CUS-001',
                        productSku: 'TALLOW-A',
                        ffaPct: '0.45',
                        mcPct: '0.15',
                        moisturePct: null,
                        specCode: 'FG-OIL',
                        specVersion: 1,
                        status: 'ISSUED',
                        issuedBy: 1,
                        customer: { code: 'CUS-001', name: 'Bangkok Oleo' },
                        product: {
                            sku: 'TALLOW-A',
                            name: 'Beef Tallow (Regular grade)',
                        },
                        delivery: {
                            deliveryNo: 'DN-261215-01',
                            soNumber: 'SO-261215-01',
                            customerCode: 'CUS-001',
                            deliveryDate: '2026-12-15T00:00:00.000Z',
                            dispatchedAt: '2026-12-15T04:00:00.000Z',
                            vehicleNo: '70-1234',
                            items: [
                                {
                                    id: 1,
                                    packageNo: 'PK-01',
                                    ckLotNo: null,
                                    kg: '500.000',
                                    packaging: {
                                        packageNo: 'PK-01',
                                        clLotNo: 'CL-261210-01',
                                        netKg: '500.000',
                                    },
                                    cracklingLot: null,
                                },
                                {
                                    id: 2,
                                    packageNo: 'PK-02',
                                    ckLotNo: null,
                                    kg: '300.000',
                                    packaging: {
                                        packageNo: 'PK-02',
                                        clLotNo: 'CL-261211-01',
                                        netKg: '300.000',
                                    },
                                    cracklingLot: null,
                                },
                            ],
                        },
                    },
                ]}
                pendingCoaDeliveries={[]}
                options={{
                    deliveries: [],
                    consolidations: [],
                    packages: [],
                    cracklingLots: [],
                    customers: [],
                    products: [],
                    specs: [],
                }}
                onDataChanged={vi.fn()}
                onActionMessage={vi.fn()}
                onPageError={vi.fn()}
                onPrintCoa={vi.fn()}
                onOpenAuditDialog={vi.fn()}
                onCloseAuditDialog={vi.fn()}
                onSetAuditSubmitting={vi.fn()}
            />,
        )

        expect(
            screen.getByText('CL: CL-261210-01, CL-261211-01'),
        ).toBeInTheDocument()
    })
})
