import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
    render,
    screen,
    fireEvent,
    waitFor,
    cleanup,
    within,
    act,
} from '@testing-library/react'
import React from 'react'
import type { ColumnDef } from '@tanstack/react-table'

const pushMock = vi.fn()

vi.mock('next/navigation', () => ({
    useRouter: () => ({
        push: pushMock,
    }),
    usePathname: () => '/store',
}))

import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import WorkflowActionBanner from '@/components/erp/WorkflowActionBanner'
import ErpDataTable from '@/components/erp/ErpDataTable'
import CrudSlideDrawer from '@/components/erp/CrudSlideDrawer'
import { InspectionsTab } from '@/app/(protected)/qa/_components/InspectionsTab'
import PendingWorkBell from '@/components/template/PendingWorkBell'
import CommandPalette from '@/components/template/CommandPalette'
import ZenithSidebarNav from '@/components/template/ZenithSidebarNav'
import SideNav from '@/components/template/SideNav'
import NavigationProvider from '@/components/template/Navigation/NavigationProvider'
import { getNavigationForRole } from '@/server/actions/navigation/getNavigation'
import { useUrlTabState, URL_TAB_CHANGE_EVENT } from '@/utils/hooks/useUrlTabState'
import { notifyPendingWorkUpdated } from '@/utils/pendingWork'

const STORE_SESSION: ClientSession = {
    userId: 10,
    email: 'store@motofood.co.th',
    fullName: 'Somchai Store',
    role: 'STORE',
    department: 'STORE',
    mustChangePassword: false,
}

const VALID_TABS = ['receiving', 'cold-storage', 'packaging'] as const
type SampleTab = (typeof VALID_TABS)[number]

function TabHarness() {
    const [tab, setTab] = useUrlTabState<SampleTab>(VALID_TABS, 'receiving')
    return (
        <div>
            <span data-testid="active-tab">{tab}</span>
            <button type="button" onClick={() => setTab('packaging')}>
                Switch Packaging
            </button>
        </div>
    )
}

describe('Phase 2 Workflow UX Components', () => {
    beforeEach(() => {
        pushMock.mockReset()
        window.history.replaceState(null, '', '/store')
    })

    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
    })

    describe('useUrlTabState', () => {
        it('initializes from ?tab= query, updates URL on change, and reacts to mf:url-tab-change', async () => {
            window.history.replaceState(null, '', '/store?tab=cold-storage')

            render(<TabHarness />)

            await waitFor(() => {
                expect(screen.getByTestId('active-tab')).toHaveTextContent(
                    'cold-storage',
                )
            })

            fireEvent.click(
                screen.getByRole('button', { name: 'Switch Packaging' }),
            )
            expect(screen.getByTestId('active-tab')).toHaveTextContent(
                'packaging',
            )
            expect(window.location.search).toBe('?tab=packaging')

            window.dispatchEvent(
                new CustomEvent(URL_TAB_CHANGE_EVENT, {
                    detail: { href: '/store?tab=receiving' },
                }),
            )
            await waitFor(() => {
                expect(screen.getByTestId('active-tab')).toHaveTextContent(
                    'receiving',
                )
            })
        })
    })

    describe('WorkflowActionBanner', () => {
        it('renders message, runs button callbacks, renders link actions, and dismisses cleanly', () => {
            const onColdClick = vi.fn()
            const onDismiss = vi.fn()

            render(
                <WorkflowActionBanner
                    message="Created RCV-261216-01 (RM-261216-01)"
                    actions={[
                        {
                            label: 'จัดเก็บเข้าห้องเย็น',
                            tone: 'primary',
                            onClick: onColdClick,
                        },
                        {
                            label: 'ไปหน้า QA',
                            href: '/qa?tab=inspections',
                        },
                    ]}
                    onDismiss={onDismiss}
                />,
            )

            expect(
                screen.getByText('Created RCV-261216-01 (RM-261216-01)'),
            ).toBeInTheDocument()

            fireEvent.click(
                screen.getByRole('button', { name: 'จัดเก็บเข้าห้องเย็น' }),
            )
            expect(onColdClick).toHaveBeenCalledTimes(1)

            const qaLink = screen.getByRole('link', { name: 'ไปหน้า QA' })
            expect(qaLink).toHaveAttribute('href', '/qa?tab=inspections')

            fireEvent.click(
                screen.getByRole('button', { name: 'Dismiss message' }),
            )
            expect(onDismiss).toHaveBeenCalledTimes(1)
        })
    })

    describe('PendingWorkBell', () => {
        it('fetches role pending work items, shows badge count, and navigates on click', async () => {
            const fetchMock = vi.fn().mockResolvedValue({
                ok: true,
                json: async () => ({
                    ok: true,
                    data: {
                        totalCount: 4,
                        items: [
                            {
                                id: 'pending-requisitions',
                                label: 'ใบเบิก RM รอจ่าย (FIFO)',
                                count: 2,
                                href: '/store?tab=issues-returns',
                                tone: 'warning',
                            },
                            {
                                id: 'unputaway-rm',
                                label: 'วัตถุดิบรอจัดเก็บห้องเย็น',
                                count: 2,
                                href: '/store?tab=cold-storage',
                                tone: 'primary',
                            },
                        ],
                    },
                }),
            })
            vi.stubGlobal('fetch', fetchMock)

            render(
                <AuthProvider session={STORE_SESSION}>
                    <PendingWorkBell hoverable={false} />
                </AuthProvider>,
            )

            expect(
                await screen.findByTestId('pending-work-badge'),
            ).toHaveTextContent('4')

            fireEvent.click(
                screen.getByRole('button', {
                    name: /pending work notifications/i,
                }),
            )

            expect(
                await screen.findByText('ใบเบิก RM รอจ่าย (FIFO)'),
            ).toBeInTheDocument()

            fireEvent.click(screen.getByText('ใบเบิก RM รอจ่าย (FIFO)'))
            expect(window.location.search).toBe('?tab=issues-returns')
        })

        it('clears badge immediately on notifyPendingWorkUpdated and re-fetches on bell open without page refresh', async () => {
            const fetchMock = vi
                .fn()
                .mockResolvedValueOnce({
                    ok: true,
                    json: async () => ({
                        ok: true,
                        data: {
                            totalCount: 1,
                            items: [
                                {
                                    id: 'pending-requisitions',
                                    label: 'ใบเบิก RM รอจ่าย (FIFO)',
                                    count: 1,
                                    href: '/store?tab=issues-returns',
                                    tone: 'warning',
                                },
                            ],
                        },
                    }),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: async () => ({
                        ok: true,
                        data: {
                            totalCount: 0,
                            items: [],
                        },
                    }),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: async () => ({
                        ok: true,
                        data: {
                            totalCount: 0,
                            items: [],
                        },
                    }),
                })
            vi.stubGlobal('fetch', fetchMock)

            render(
                <AuthProvider session={STORE_SESSION}>
                    <PendingWorkBell hoverable={false} />
                </AuthProvider>,
            )

            expect(
                await screen.findByTestId('pending-work-badge'),
            ).toHaveTextContent('1')

            act(() => {
                notifyPendingWorkUpdated()
            })

            await waitFor(() => {
                expect(
                    screen.queryByTestId('pending-work-badge'),
                ).not.toBeInTheDocument()
            })

            fireEvent.click(
                screen.getByRole('button', {
                    name: /pending work notifications/i,
                }),
            )

            expect(
                await screen.findByText('ไม่มีงานค้างเร่งด่วน'),
            ).toBeInTheDocument()
            expect(fetchMock).toHaveBeenCalledTimes(3)
        })
    })

    describe('CommandPalette', () => {
        it('opens on Ctrl+K, filters by RBAC role, fetches lot matches, and navigates on selection', async () => {
            const fetchMock = vi.fn().mockResolvedValue({
                ok: true,
                json: async () => ({
                    ok: true,
                    data: {
                        matches: [
                            {
                                code: 'CL-261216-01',
                                stage: 'CONSOLIDATION',
                                label: 'Consolidation Lot CL-261216-01',
                                recommendedDirection: 'BACKWARD',
                                subtitle: 'Remaining 500 kg',
                            },
                        ],
                    },
                }),
            })
            vi.stubGlobal('fetch', fetchMock)

            render(
                <AuthProvider session={STORE_SESSION}>
                    <CommandPalette />
                </AuthProvider>,
            )

            fireEvent.keyDown(window, { key: 'k', ctrlKey: true })

            const input = await screen.findByRole('textbox', {
                name: /search commands or lots/i,
            })

            // STORE role should not see Users & Access Control
            expect(
                screen.queryByText('Users & Access Control'),
            ).not.toBeInTheDocument()

            fireEvent.change(input, { target: { value: 'CL-26' } })

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/traceability/search?q=CL-26',
                    { cache: 'no-store' },
                )
            })

            const lotMatch = await screen.findByText('CL-261216-01')
            fireEvent.click(lotMatch)

            expect(pushMock).toHaveBeenCalledWith(
                '/traceability?q=CL-261216-01',
            )
        })
    })
})

describe('Phase 3 Table & Form Ergonomics', () => {
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
    })

    describe('ErpDataTable Quick Filters & Skeleton', () => {
        interface SampleRow {
            id: string
            status: 'PASS' | 'FAIL'
        }
        const cols: ColumnDef<SampleRow, unknown>[] = [
            { accessorKey: 'id', header: 'Lot' },
            { accessorKey: 'status', header: 'Status' },
        ]

        it('filters rows with quick filter chips and resets back to all', () => {
            render(
                <ErpDataTable<SampleRow>
                    data={[
                        { id: 'LOT-1', status: 'PASS' },
                        { id: 'LOT-2', status: 'FAIL' },
                    ]}
                    columns={cols}
                    quickFilters={[
                        {
                            id: 'fail',
                            label: 'Only Fail',
                            predicate: (r) => r.status === 'FAIL',
                        },
                    ]}
                />,
            )

            expect(screen.getByText('LOT-1')).toBeInTheDocument()
            expect(screen.getByText('LOT-2')).toBeInTheDocument()

            const filterGroup = screen.getByRole('group', {
                name: 'Quick filters',
            })
            fireEvent.click(
                within(filterGroup).getByRole('button', { name: /Only Fail/ }),
            )

            expect(screen.queryByText('LOT-1')).not.toBeInTheDocument()
            expect(screen.getByText('LOT-2')).toBeInTheDocument()

            fireEvent.click(
                within(filterGroup).getByRole('button', { name: /ทั้งหมด/ }),
            )
            expect(screen.getByText('LOT-1')).toBeInTheDocument()
        })

        it('renders skeleton shimmer when loading and data is empty', () => {
            render(<ErpDataTable data={[]} columns={cols} loading />)
            expect(screen.getByTestId('erp-table-skeleton')).toBeInTheDocument()
        })
    })

    describe('CrudSlideDrawer Shortcuts & Unsaved Guard', () => {
        it('submits via Ctrl+Enter and guards closing when isDirty is true', () => {
            const onSubmit = vi.fn()
            const onClose = vi.fn()

            render(
                <CrudSlideDrawer
                    open
                    isDirty
                    title="Edit Lot"
                    submitLabel="Save Changes"
                    onClose={onClose}
                    onSubmit={onSubmit}
                >
                    <div>Body</div>
                </CrudSlideDrawer>,
            )

            fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
            expect(onSubmit).toHaveBeenCalledTimes(1)

            // Accessible name of submit button remains exact submitLabel
            expect(
                screen.getByRole('button', { name: 'Save Changes' }),
            ).toBeInTheDocument()

            // First Cancel reveals confirmation instead of immediate close
            fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
            expect(onClose).not.toHaveBeenCalled()
            expect(
                screen.getByText(
                    /มีการแก้ไขที่ยังไม่บันทึก ต้องการปิดหน้าต่างหรือไม่/,
                ),
            ).toBeInTheDocument()

            // Stay keeps drawer open
            fireEvent.click(screen.getByRole('button', { name: 'อยู่ต่อ' }))
            expect(onClose).not.toHaveBeenCalled()

            // Confirm discard closes
            fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
            fireEvent.click(
                screen.getByRole('button', { name: 'ปิดโดยไม่บันทึก' }),
            )
            expect(onClose).toHaveBeenCalledTimes(1)
        })
    })

    describe('InspectionsTab Live Spec Preview', () => {
        it('updates live QA spec status from PASS to FAIL in real time as metrics are entered', async () => {
            render(
                <InspectionsTab
                    canWrite
                    inspections={[]}
                    options={{
                        finishGoods: [
                            {
                                fgLotNo: 'FG-BT-261216-01',
                                batchNo: 'BT-261216-01',
                                oilKg: 700,
                                endedAt: '2026-12-16T04:00:00.000Z',
                            },
                        ],
                        consolidations: [],
                        cracklingLots: [],
                        specs: [
                            {
                                id: 1,
                                specCode: 'FG-OIL',
                                specVersion: 1,
                                stage: 'POST_PRODUCTION',
                                maxFfaPct: 5,
                                maxMcPct: 2,
                                maxMoisturePct: null,
                                active: true,
                            },
                        ],
                    }}
                    pendingFinishGoods={[]}
                    pendingConsolidations={[]}
                    consolidationAverages={[]}
                    pendingCracklingLots={[]}
                    onDataChanged={vi.fn()}
                    onActionMessage={vi.fn()}
                    onPageError={vi.fn()}
                    onOpenAuditDialog={vi.fn()}
                    onCloseAuditDialog={vi.fn()}
                    onSetAuditSubmitting={vi.fn()}
                />,
            )

            fireEvent.click(screen.getByRole('button', { name: '+ Inspect' }))

            const preview = await screen.findByTestId('qa-live-spec-preview')
            expect(preview).toHaveTextContent('รอระบุค่า')

            const ffaInput = screen.getByPlaceholderText('e.g. 0.42')
            const mcInput = screen.getByPlaceholderText('e.g. 0.14')

            fireEvent.change(ffaInput, { target: { value: '0.42' } })
            fireEvent.change(mcInput, { target: { value: '0.14' } })
            expect(preview).toHaveTextContent('PASS')
            expect(preview).toHaveTextContent('%FFA 0.42% <= 5.00%')

            fireEvent.change(ffaInput, { target: { value: '5.50' } })
            expect(preview).toHaveTextContent('FAIL')
            expect(preview).toHaveTextContent('%FFA 5.50% > 5.00%')
        })
    })
})

describe('Zenith Sidebar Design', () => {
    afterEach(() => {
        cleanup()
        vi.restoreAllMocks()
    })

    it('ZenithSidebarNav renders collapsible OVERVIEW/OPERATIONS/SYSTEM sections, active pill, and right-aligned count badge', () => {
        const adminNav = getNavigationForRole('SUPER_ADMIN', 'ALL')
        render(
            <ZenithSidebarNav
                navigationTree={adminNav}
                currentPath="/store"
                userAuthority={['SUPER_ADMIN']}
                badgeCounts={{ store: 7 }}
            />,
        )

        expect(screen.getByText('OVERVIEW')).toBeInTheDocument()
        expect(screen.getByText('OPERATIONS')).toBeInTheDocument()
        expect(screen.getByText('SYSTEM')).toBeInTheDocument()

        const storeBadge = screen.getByTestId('nav-badge-store')
        expect(storeBadge).toHaveTextContent('7')

        // Active Store nav link uses Zenith neutral elevated pill
        const storeLink = storeBadge.closest('a')
        expect(storeLink?.className).toContain('bg-gray-200/75')

        // Collapse OPERATIONS section toggles visibility of Operations links
        const opsHeaderBtn = screen.getByRole('button', { name: 'OPERATIONS' })
        expect(opsHeaderBtn).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(opsHeaderBtn)
        expect(opsHeaderBtn).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByTestId('nav-badge-store')).not.toBeInTheDocument()
    })

    it('SideNav renders floating circular collapse handle, Zenith footer initials, and pending badges', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                ok: true,
                data: {
                    totalCount: 5,
                    items: [
                        {
                            id: 'pending-requisitions',
                            label: 'Pending',
                            count: 5,
                            href: '/store?tab=issues-returns',
                            tone: 'warning',
                        },
                    ],
                },
            }),
        })
        vi.stubGlobal('fetch', fetchMock)

        const storeNav = getNavigationForRole('STORE', 'STORE')
        render(
            <AuthProvider session={STORE_SESSION}>
                <NavigationProvider navigationTree={storeNav}>
                    <SideNav />
                </NavigationProvider>
            </AuthProvider>,
        )

        expect(
            screen.getByRole('button', { name: 'Collapse sidebar' }),
        ).toBeInTheDocument()
        expect(screen.getByText('SS')).toBeInTheDocument()
        expect(screen.getByText('Somchai Store')).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Sidebar sign out' }),
        ).toBeInTheDocument()

        expect(await screen.findByTestId('nav-badge-store')).toHaveTextContent(
            '5',
        )
    })
})
