import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import type { ColumnDef } from '@tanstack/react-table'
import { PiPencilSimpleDuotone } from 'react-icons/pi'
import React from 'react'

const { pathnameState, pushMock, replaceMock, refreshMock } = vi.hoisted(
    () => ({
        pathnameState: { value: '/store' },
        pushMock: vi.fn(),
        replaceMock: vi.fn(),
        refreshMock: vi.fn(),
    }),
)

vi.mock('next/navigation', () => ({
    usePathname: () => pathnameState.value,
    useRouter: () => ({
        push: pushMock,
        replace: replaceMock,
        refresh: refreshMock,
    }),
}))

vi.mock('next/image', () => ({
    default: ({
        src,
        alt,
        className,
    }: {
        src: string
        alt: string
        className?: string
    }) => <img src={src} alt={alt} className={className} />,
}))

vi.mock('next/link', () => ({
    default: ({
        href,
        children,
        ...rest
    }: {
        href: string
        children: React.ReactNode
        [key: string]: unknown
    }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}))

import Logo from '@/components/template/Logo'
import Header from '@/components/template/Header'
import MobileBottomNav from '@/components/template/MobileBottomNav'
import { PrintA4Frame } from '@/components/erp/PrintA4Frame'
import PageContainer from '@/components/template/PageContainer'
import { LayoutContext } from '@/utils/hooks/useLayout'
import { ErpDataTable, IconActionButton, StatusPill } from '@/components/erp'
import { RmReceivingTab } from '@/app/(protected)/store/_components/RmReceivingTab'
import type { ReceivingRow } from '@/app/(protected)/store/_components/store-utils'
import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import NavigationProvider from '@/components/template/Navigation/NavigationProvider'
import LoginPage from '@/app/(auth-pages)/login/page'
import { getNavigationForRole } from '@/server/actions/navigation/getNavigation'
import { APP_NAME } from '@/constants/app.constant'

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

const STORE_SESSION: ClientSession = {
    userId: 10,
    email: 'store@motofood.co.th',
    fullName: 'Somchai Store',
    role: 'STORE',
    department: 'STORE',
    mustChangePassword: false,
}

describe('MOTO Factory Management Branding, Left-Aligned Search & Mobile UX', () => {
    beforeEach(() => {
        pathnameState.value = '/store'
        pushMock.mockReset()
        replaceMock.mockReset()
        refreshMock.mockReset()
    })

    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    it('exports APP_NAME as MOTO Factory Management and renders stacked Logo in full mode vs emblem-only in streamline mode', () => {
        expect(APP_NAME).toBe('MOTO Factory Management')

        const { rerender } = render(<Logo type="full" />)
        const img = screen.getByAltText('MOTO Factory Management logo')
        expect(img).toHaveAttribute('src', '/img/logo/moto-logo.png')
        expect(screen.getByText('MOTO')).toBeInTheDocument()
        expect(screen.getByText('Factory Management')).toBeInTheDocument()

        rerender(<Logo type="streamline" />)
        expect(
            screen.getByAltText('MOTO Factory Management logo'),
        ).toBeInTheDocument()
        expect(screen.queryByText('Factory Management')).not.toBeInTheDocument()
    })

    it('renders GlobalTraceSearch inside header-action-start (left-aligned) rather than header-action-middle', () => {
        const { container } = render(
            <AuthProvider session={STORE_SESSION}>
                <Header
                    headerStart={
                        <button type="button" aria-label="Toggle nav">
                            Toggle
                        </button>
                    }
                    headerEnd={<span>User</span>}
                />
            </AuthProvider>,
        )

        const startSlot = container.querySelector('.header-action-start')
        expect(startSlot).not.toBeNull()
        const searchBox = screen.getByRole('searchbox', {
            name: /global lot traceability search/i,
        })
        expect(startSlot).toContainElement(searchBox)
        expect(container.querySelector('.header-action-middle')).toBeNull()
    })

    it('renders MobileBottomNav with <= 5 accessible items, active highlight, and menu drawer trigger event', async () => {
        const navTree = await getNavigationForRole('STORE')
        const dispatchSpy = vi.spyOn(window, 'dispatchEvent')

        const { container } = render(
            <AuthProvider session={STORE_SESSION}>
                <NavigationProvider navigationTree={navTree}>
                    <MobileBottomNav />
                </NavigationProvider>
            </AuthProvider>,
        )

        const nav = screen.getByRole('navigation', {
            name: /mobile navigation/i,
        })
        expect(nav).toBeInTheDocument()
        expect(nav.textContent ?? '').not.toMatch(EMOJI_REGEX)

        const links = container.querySelectorAll('nav a')
        const buttons = container.querySelectorAll('nav button')
        expect(links.length).toBeLessThanOrEqual(4)
        expect(links.length + buttons.length).toBeLessThanOrEqual(5)

        const storeLink = screen.getByRole('link', { name: /store/i })
        expect(storeLink).toHaveAttribute('aria-current', 'page')

        const menuBtn = screen.getByRole('button', {
            name: /open full navigation menu/i,
        })
        fireEvent.click(menuBtn)
        expect(dispatchSpy).toHaveBeenCalled()
        expect(dispatchSpy.mock.calls[0]?.[0]?.type).toBe('mf:open-mobile-nav')
        dispatchSpy.mockRestore()
    })

    it('includes MOTO logo inside PrintA4Frame header and LoginPage branding', () => {
        render(
            <PrintA4Frame docTitle="RCV-261214-01" subtitle="Receiving Slip">
                <div>Body</div>
            </PrintA4Frame>,
        )

        const printLogo = screen.getByAltText('MOTO Factory Management')
        expect(printLogo).toHaveAttribute('src', '/img/logo/moto-logo.png')

        cleanup()

        render(
            <AuthProvider session={null}>
                <LoginPage />
            </AuthProvider>,
        )

        expect(
            screen.getByAltText('MOTO Factory Management logo'),
        ).toHaveAttribute('src', '/img/logo/moto-logo.png')
        expect(screen.getByText('MOTO')).toBeInTheDocument()
        expect(screen.getByText('Factory Management')).toBeInTheDocument()
    })

    it('renders ErpDataTable as Mobile Cards by default on mobile (< 768px) and toggles to Table', () => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn((query: string) => ({
                matches: query === '(max-width: 767px)',
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                addListener: vi.fn(),
                removeListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        )

        interface SampleRow {
            code: string
            kg: number
            status: 'ACTIVE' | 'INACTIVE'
        }
        const onEdit = vi.fn()
        const onRowClick = vi.fn()
        const columns: ColumnDef<SampleRow>[] = [
            { header: 'Lot Code', accessorKey: 'code' },
            { header: 'Weight (kg)', accessorKey: 'kg' },
            {
                header: 'Status',
                id: 'status',
                cell: ({ row }) => <StatusPill status={row.original.status} />,
            },
            {
                header: 'Actions',
                id: 'actions',
                cell: ({ row }) => (
                    <IconActionButton
                        icon={<PiPencilSimpleDuotone />}
                        label={`Edit ${row.original.code}`}
                        onClick={() => onEdit(row.original.code)}
                    />
                ),
            },
        ]

        const sampleRows: SampleRow[] = [
            { code: 'BT-261215-01', kg: 1250, status: 'ACTIVE' },
        ]

        render(
            <ErpDataTable
                data={sampleRows}
                columns={columns}
                onRowClick={onRowClick}
            />,
        )

        const cardsContainer = screen.getByTestId('erp-mobile-cards')
        expect(cardsContainer).toBeInTheDocument()
        expect(screen.queryByRole('table')).not.toBeInTheDocument()
        expect(within(cardsContainer).getByText('BT-261215-01')).toBeInTheDocument()
        expect(within(cardsContainer).getByText('Weight (kg)')).toBeInTheDocument()
        expect(within(cardsContainer).getByText('1250')).toBeInTheDocument()

        // Action button click does not trigger row click
        fireEvent.click(
            screen.getByRole('button', { name: 'Edit BT-261215-01' }),
        )
        expect(onEdit).toHaveBeenCalledWith('BT-261215-01')
        expect(onRowClick).not.toHaveBeenCalled()

        // Switch to Table view
        fireEvent.click(screen.getByRole('button', { name: /table/i }))
        expect(screen.getByRole('table')).toBeInTheDocument()
        expect(screen.queryByTestId('erp-mobile-cards')).not.toBeInTheDocument()
    })

    it('renders RmReceivingTab as expandable RCV cards on mobile (< 768px)', () => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn((query: string) => ({
                matches: query === '(max-width: 767px)',
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                addListener: vi.fn(),
                removeListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        )

        const sampleReceivings: ReceivingRow[] = [
            {
                lotNo: 'RM-261215-01',
                receivingNo: 'RCV-261215-001',
                receivedAt: '2026-12-15T03:00:00.000Z',
                rawMaterialSku: 'BEEF-FAT',
                vehicleNo: '70-1234',
                grossKg: '1550.000',
                tareKg: '50.000',
                netKg: '1500.000',
                remainingKg: '1500.000',
                note: null,
                rawMaterial: {
                    sku: 'BEEF-FAT',
                    name: 'Beef Fat Raw',
                    category: 'FAT',
                },
                suppliers: [
                    {
                        id: 1,
                        lotNo: 'RM-261215-01',
                        supplierCode: 'TH-MYC',
                        billedKg: '1500.000',
                        unitPrice: '12.5000',
                        supplier: {
                            code: 'TH-MYC',
                            name: 'Mittraphap Abattoir',
                        },
                    },
                ],
                coldPutAways: [],
            },
        ]

        render(
            <RmReceivingTab
                receivings={sampleReceivings}
                loading={false}
                canWrite={true}
                headOfFifoSet={new Set(['RM-261215-01'])}
                onCreateRcv={vi.fn()}
                onEditLot={vi.fn()}
                onDeleteLot={vi.fn()}
                onPutAwayLot={vi.fn()}
                onPrintRcv={vi.fn()}
            />,
        )

        const rcvCards = screen.getByTestId('rcv-mobile-cards')
        expect(rcvCards).toBeInTheDocument()
        expect(screen.queryByRole('table')).not.toBeInTheDocument()
        expect(within(rcvCards).getByText('RCV-261215-001')).toBeInTheDocument()

        // Expand child RM lots
        fireEvent.click(
            screen.getByRole('button', {
                name: 'Toggle RM lots for RCV-261215-001',
            }),
        )
        const children = screen.getByTestId('rcv-children-RCV-261215-001')
        expect(within(children).getByText('RM-261215-01')).toBeInTheDocument()
    })

    it('enforces w-full and min-w-0 width bounds on PageContainer wrapper, main, and .page-container', () => {
        const { container } = render(
            <LayoutContext.Provider value={{ type: 'collapsibleSide' }}>
                <PageContainer footer={false}>
                    <div>Page body</div>
                </PageContainer>
            </LayoutContext.Provider>,
        )

        const mainEl = container.querySelector('main')
        const pageContainerEl = container.querySelector('.page-container')
        const outerWrapper = mainEl?.parentElement

        expect(outerWrapper).not.toBeNull()
        expect(outerWrapper?.className).toContain('w-full')
        expect(outerWrapper?.className).toContain('min-w-0')
        expect(mainEl?.className).toContain('w-full')
        expect(mainEl?.className).toContain('min-w-0')
        expect(pageContainerEl?.className).toContain('w-full')
        expect(pageContainerEl?.className).toContain('min-w-0')
    })
})
