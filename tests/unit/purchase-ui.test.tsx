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
import PurchasePage from '@/app/(protected)/purchase/page'

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

const PURCHASE_SESSION: ClientSession = {
    userId: 2,
    email: 'purchase@motofood.co.th',
    fullName: 'Purchase User',
    role: 'PURCHASE',
    department: 'PURCHASE',
    mustChangePassword: false,
}

const EXECUTIVE_SESSION: ClientSession = {
    userId: 3,
    email: 'exec@motofood.co.th',
    fullName: 'Executive User',
    role: 'EXECUTIVE',
    department: 'EXECUTIVE',
    mustChangePassword: false,
}

function makePurchaseFetchMock(options?: {
    patchSoError?: string
    patchCustomerError?: string
    postCustomerZodDetail?: string
    includeOverDeliveredSo?: boolean
}) {
    const customersPayload = {
        ok: true,
        data: [
            {
                code: 'CUS-001',
                name: 'Siam Food Oils Co., Ltd.',
                taxId: '0105559001122',
                contactName: 'Somchai K.',
                phone: '02-111-2233',
                email: 'somchai@siamfood.co.th',
                address: '88 Rama IV, Bangkok',
                status: 'ACTIVE',
                _count: { salesOrders: 1, deliveries: 0 },
            },
        ],
    }

    const suppliersPayload = {
        ok: true,
        data: [
            {
                code: 'TH-MYC',
                name: 'MYC Slaughterhouse',
                taxId: '0105551009988',
                contactName: 'Anan P.',
                phone: '081-222-3344',
                email: 'anan@myc.co.th',
                address: 'Nakhon Pathom',
                province: 'Nakhon Pathom',
                buyerName: 'Kanya',
                status: 'ACTIVE',
                aliases: 'MYC North, MYC South',
                aliasList: ['MYC North', 'MYC South'],
                _count: { receivingSuppliers: 0, rmProcurementPlans: 0 },
            },
        ],
    }

    const salesOrdersPayload = {
        ok: true,
        data: [
            {
                soNumber: 'SO-261214-01',
                customerCode: 'CUS-001',
                orderDate: '2026-12-14T00:00:00.000Z',
                targetDeliveryDate: '2026-12-22T00:00:00.000Z',
                customerPoRef: 'PO-SF-88',
                status: 'PARTIAL',
                customer: customersPayload.data[0],
                lines: [
                    {
                        id: 1,
                        productSku: 'TALLOW',
                        kg: 5000,
                        unitPrice: 35,
                        product: { sku: 'TALLOW', name: 'Refined Beef Tallow' },
                    },
                    {
                        id: 2,
                        productSku: 'CRACKLING',
                        kg: 1000,
                        unitPrice: 15,
                        product: { sku: 'CRACKLING', name: 'Beef Crackling' },
                    },
                ],
                orderedKg: 6000,
                deliveredKg: 2500,
                varianceKg: 3500,
                totalAmount: 190000,
                _count: { deliveries: 1, planItems: 0 },
            },
            ...(options?.includeOverDeliveredSo
                ? [
                      {
                          soNumber: 'SO-261215-02',
                          customerCode: 'CUS-001',
                          orderDate: '2026-12-15T00:00:00.000Z',
                          targetDeliveryDate: '2026-12-23T00:00:00.000Z',
                          customerPoRef: 'PO-OVER-99',
                          status: 'DELIVERED',
                          customer: customersPayload.data[0],
                          lines: [
                              {
                                  id: 3,
                                  productSku: 'TALLOW',
                                  kg: 1000,
                                  unitPrice: 35,
                                  product: {
                                      sku: 'TALLOW',
                                      name: 'Refined Beef Tallow',
                                  },
                              },
                          ],
                          orderedKg: 1000,
                          deliveredKg: 1500,
                          varianceKg: -500,
                          totalAmount: 35000,
                          _count: { deliveries: 1, planItems: 0 },
                      },
                  ]
                : []),
        ],
    }

    const productsPayload = {
        ok: true,
        data: [
            { sku: 'TALLOW', name: 'Refined Beef Tallow' },
            { sku: 'TALLOW-PREMIUM', name: 'Premium Beef Tallow' },
            { sku: 'TALLOW-IND', name: 'Industrial Tallow' },
            { sku: 'CRACKLING', name: 'Beef Crackling' },
        ],
    }

    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.startsWith('/api/purchase/sales-orders/') && method === 'PATCH') {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'CONFLICT',
                        message:
                            options?.patchSoError ??
                            'Sales Order update rejected',
                    },
                }),
                { status: 409 },
            )
        }
        if (url.startsWith('/api/purchase/sales-orders')) {
            return new Response(JSON.stringify(salesOrdersPayload), {
                status: 200,
            })
        }
        if (url.startsWith('/api/purchase/customers/') && method === 'PATCH') {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'VALIDATION_ERROR',
                        message:
                            options?.patchCustomerError ??
                            'Customer update failed',
                    },
                }),
                { status: 400 },
            )
        }
        if (
            url.startsWith('/api/purchase/customers') &&
            method === 'POST' &&
            options?.postCustomerZodDetail
        ) {
            return new Response(
                JSON.stringify({
                    ok: false,
                    error: {
                        code: 'VALIDATION_ERROR',
                        message: 'Validation failed',
                        details: [{ message: options.postCustomerZodDetail }],
                    },
                }),
                { status: 400 },
            )
        }
        if (url.startsWith('/api/purchase/customers')) {
            return new Response(JSON.stringify(customersPayload), {
                status: 200,
            })
        }
        if (url.startsWith('/api/purchase/suppliers')) {
            return new Response(JSON.stringify(suppliersPayload), {
                status: 200,
            })
        }
        if (url.startsWith('/api/purchase/products')) {
            return new Response(JSON.stringify(productsPayload), {
                status: 200,
            })
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 })
    })
}

describe('Purchase Icon-First UI & A4 Printable SO', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })

    afterEach(() => {
        cleanup()
    })

    it('renders 4 KPI cards, 3 tabs, Phosphor icons without emojis, and switches tabs cleanly', async () => {
        global.fetch = makePurchaseFetchMock() as unknown as typeof fetch

        const { container } = render(
            <AuthProvider session={PURCHASE_SESSION}>
                <PurchasePage />
            </AuthProvider>,
        )

        expect(await screen.findByText('SO-261214-01')).toBeInTheDocument()
        expect(screen.getByText('Open SOs')).toBeInTheDocument()
        expect(screen.getByText('Ordered')).toBeInTheDocument()
        expect(screen.getByText('Delivered')).toBeInTheDocument()
        expect(screen.getByText('Variance')).toBeInTheDocument()
        expect(screen.getByText('6,000')).toBeInTheDocument()
        expect(screen.getByText('2,500')).toBeInTheDocument()
        expect(screen.getByText('3,500')).toBeInTheDocument()
        expect(container.textContent ?? '').not.toMatch(EMOJI_REGEX)

        // Switch to Customers tab
        fireEvent.click(screen.getByRole('tab', { name: /Customers/i }))
        expect(await screen.findByText('CUS-001')).toBeInTheDocument()
        expect(
            screen.getByText('Siam Food Oils Co., Ltd.'),
        ).toBeInTheDocument()

        // Switch to Suppliers tab
        fireEvent.click(screen.getByRole('tab', { name: /Suppliers/i }))
        expect(await screen.findByText('TH-MYC')).toBeInTheDocument()
        expect(screen.getByText('MYC North')).toBeInTheDocument()
        expect(screen.getByText('MYC South')).toBeInTheDocument()
    })

    it('opens A4 Print SO modal inside PrintA4Frame with fulfillment summary and closes cleanly', async () => {
        global.fetch = makePurchaseFetchMock() as unknown as typeof fetch

        const { container } = render(
            <AuthProvider session={PURCHASE_SESSION}>
                <PurchasePage />
            </AuthProvider>,
        )

        const printBtn = await screen.findByRole('button', { name: 'Print SO' })
        fireEvent.click(printBtn)

        expect(
            await screen.findByText('SALES ORDER CONFIRMATION (SO)'),
        ).toBeInTheDocument()
        expect(screen.getByText('No. SO-261214-01')).toBeInTheDocument()
        expect(screen.getByText('MOTO FOODS CO.,LTD.')).toBeInTheDocument()
        expect(container.querySelector('.print-a4-frame')).not.toBeNull()
        expect(screen.getByText('190,000.00 THB')).toBeInTheDocument()
        expect(screen.getByText('Prepared By (Purchase)')).toBeInTheDocument()
        expect(screen.queryByText(/Ordered:/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/Delivered:/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/Variance:/i)).not.toBeInTheDocument()

        fireEvent.click(
            screen.getByRole('button', { name: 'Close Print Preview' }),
        )
        await waitFor(() => {
            expect(
                screen.queryByText('SALES ORDER CONFIRMATION (SO)'),
            ).not.toBeInTheDocument()
        })
    })

    it('closes AuditReasonDialog and surfaces PATCH error inside open SO Edit Drawer', async () => {
        global.fetch = makePurchaseFetchMock({
            patchSoError: 'Cannot reduce SO below delivered quantity',
        }) as unknown as typeof fetch

        render(
            <AuthProvider session={PURCHASE_SESSION}>
                <PurchasePage />
            </AuthProvider>,
        )

        const editBtn = await screen.findByRole('button', { name: 'Edit SO' })
        fireEvent.click(editBtn)

        expect(
            await screen.findByText('Edit SO-261214-01'),
        ).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Review & Save' }))
        expect(
            await screen.findByText('Update SO-261214-01'),
        ).toBeInTheDocument()

        fireEvent.change(screen.getByLabelText('Audit reason'), {
            target: { value: 'Revised qty' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

        await waitFor(() => {
            expect(
                screen.queryByText('Update SO-261214-01'),
            ).not.toBeInTheDocument()
        })

        expect(
            await screen.findByText('Cannot reduce SO below delivered quantity'),
        ).toBeInTheDocument()
        expect(screen.getByText('Edit SO-261214-01')).toBeInTheDocument()
    })

    it('hides write actions for read-only EXECUTIVE role while preserving Print SO', async () => {
        global.fetch = makePurchaseFetchMock() as unknown as typeof fetch

        render(
            <AuthProvider session={EXECUTIVE_SESSION}>
                <PurchasePage />
            </AuthProvider>,
        )

        expect(await screen.findByText('SO-261214-01')).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Print SO' }),
        ).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: '+ SO' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Edit SO' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Delete SO' })).toBeNull()
    })

    it('filters tables by PO ref, customer name/taxId, and supplier alias, and renders over-delivery variance explicitly', async () => {
        global.fetch = makePurchaseFetchMock({
            includeOverDeliveredSo: true,
        }) as unknown as typeof fetch

        render(
            <AuthProvider session={PURCHASE_SESSION}>
                <PurchasePage />
            </AuthProvider>,
        )

        expect(await screen.findByText('SO-261214-01')).toBeInTheDocument()
        expect(screen.getByText('SO-261215-02')).toBeInTheDocument()
        expect(screen.getByText('+500 kg over')).toBeInTheDocument()

        // Search Sales Orders by PO ref
        const soSearch = screen.getByPlaceholderText('Search SO-, PO-, CUS-...')
        fireEvent.change(soSearch, { target: { value: 'PO-OVER-99' } })
        expect(screen.queryByText('SO-261214-01')).not.toBeInTheDocument()
        expect(screen.getByText('SO-261215-02')).toBeInTheDocument()

        // Search Sales Orders by customer name
        fireEvent.change(soSearch, { target: { value: 'Siam Food Oils' } })
        expect(screen.getByText('SO-261214-01')).toBeInTheDocument()

        // Switch to Customers and search by taxId
        fireEvent.click(screen.getByRole('tab', { name: /Customers/i }))
        const custSearch = await screen.findByPlaceholderText(
            'Search CUS-, name, tax ID...',
        )
        fireEvent.change(custSearch, { target: { value: '0105559001122' } })
        expect(screen.getByText('CUS-001')).toBeInTheDocument()
        fireEvent.change(custSearch, { target: { value: '9999999999999' } })
        expect(screen.queryByText('CUS-001')).not.toBeInTheDocument()

        // Switch to Suppliers and search by alias & buyerName
        fireEvent.click(screen.getByRole('tab', { name: /Suppliers/i }))
        const supSearch = await screen.findByPlaceholderText(
            'Search TH-, province, alias...',
        )
        fireEvent.change(supSearch, { target: { value: 'MYC South' } })
        expect(screen.getByText('TH-MYC')).toBeInTheDocument()
        fireEvent.change(supSearch, { target: { value: 'Kanya' } })
        expect(screen.getByText('TH-MYC')).toBeInTheDocument()
        fireEvent.change(supSearch, { target: { value: 'NO-MATCH-ALIAS' } })
        expect(screen.queryByText('TH-MYC')).not.toBeInTheDocument()
    })

    it('surfaces Zod details[0].message inside drawer instead of generic Validation failed', async () => {
        global.fetch = makePurchaseFetchMock({
            postCustomerZodDetail:
                'Customer code must match CUS-NNN (e.g. CUS-001)',
        }) as unknown as typeof fetch

        render(
            <AuthProvider session={PURCHASE_SESSION}>
                <PurchasePage />
            </AuthProvider>,
        )

        const addCustBtn = await screen.findByRole('button', {
            name: '+ Customer',
        })
        fireEvent.click(addCustBtn)

        expect(await screen.findByText('New Customer')).toBeInTheDocument()
        fireEvent.change(
            screen.getByPlaceholderText('Auto-generated if blank'),
            { target: { value: 'BAD-1' } },
        )
        fireEvent.change(
            screen.getByPlaceholderText('Customer company name'),
            { target: { value: 'Bad Customer' } },
        )
        fireEvent.click(
            screen.getByRole('button', { name: 'Create Customer' }),
        )

        expect(
            await screen.findByText(
                'Customer code must match CUS-NNN (e.g. CUS-001)',
            ),
        ).toBeInTheDocument()
        expect(screen.queryByText('Validation failed')).not.toBeInTheDocument()
    })
})
