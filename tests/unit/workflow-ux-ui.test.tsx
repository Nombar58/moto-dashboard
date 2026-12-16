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
    usePathname: () => '/store',
}))

import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import WorkflowActionBanner from '@/components/erp/WorkflowActionBanner'
import PendingWorkBell from '@/components/template/PendingWorkBell'
import CommandPalette from '@/components/template/CommandPalette'
import { useUrlTabState, URL_TAB_CHANGE_EVENT } from '@/utils/hooks/useUrlTabState'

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
