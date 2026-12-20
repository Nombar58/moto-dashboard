import { useState } from 'react'
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiEyeDuotone,
    PiFactoryDuotone,
    PiPencilSimpleDuotone,
} from 'react-icons/pi'
import {
    IconActionButton,
    StatusPill,
    KpiMetricCard,
    ErpDataTable,
    CrudSlideDrawer,
    AuditReasonDialog,
    GlobalTraceSearch,
    PrintA4Frame,
    FormalA4DocumentSheet,
} from '@/components/erp'
import ThemeContext from '@/components/template/Theme/ThemeContext'
import ThemeModeToggle from '@/components/template/ThemeModeToggle'
import { themeConfig } from '@/configs/theme.config'
import type { Theme } from '@/@types/theme'

const pushMock = vi.fn()

vi.mock('next/navigation', () => ({
    useRouter: () => ({
        push: pushMock,
    }),
}))

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

describe('ERP Icon-First Component Kit', () => {
    beforeEach(() => {
        pushMock.mockReset()
    })

    afterEach(() => {
        cleanup()
    })

    describe('IconActionButton', () => {
        it('renders accessible icon-only button with aria-label, svg icon, cursor-pointer, and zero emojis', () => {
            const onClick = vi.fn()
            render(
                <IconActionButton
                    icon={<PiEyeDuotone />}
                    label="View Batch"
                    onClick={onClick}
                />,
            )

            const btn = screen.getByRole('button', { name: 'View Batch' })
            expect(btn).toBeInTheDocument()
            expect(btn).toHaveAttribute('aria-label', 'View Batch')
            expect(btn.className).toContain('cursor-pointer')
            expect(btn.className).toContain('h-9')
            expect(btn.className).toContain('w-9')

            const svg = btn.querySelector('svg')
            expect(svg).not.toBeNull()
            expect(btn.textContent ?? '').not.toMatch(EMOJI_REGEX)

            fireEvent.click(btn)
            expect(onClick).toHaveBeenCalledTimes(1)
        })

        it('supports 44x44 touch size and blocks click when disabled', () => {
            const onClick = vi.fn()
            render(
                <IconActionButton
                    icon={<PiPencilSimpleDuotone />}
                    label="Edit Lot"
                    size="touch"
                    tone="danger"
                    disabled
                    onClick={onClick}
                />,
            )

            const btn = screen.getByRole('button', { name: 'Edit Lot' })
            expect(btn).toHaveAttribute('aria-disabled', 'true')
            expect(btn.className).toContain('h-11')
            expect(btn.className).toContain('w-11')

            fireEvent.click(btn)
            expect(onClick).not.toHaveBeenCalled()
        })

        it('uses dark:hover:text-gray-950 on primary tone for dark mode contrast', () => {
            render(
                <IconActionButton
                    icon={<PiEyeDuotone />}
                    label="Inspect Lot"
                    tone="primary"
                />,
            )

            const btn = screen.getByRole('button', { name: 'Inspect Lot' })
            expect(btn.className).toContain('dark:hover:text-gray-950')
        })
    })

    describe('StatusPill', () => {
        it('renders compact status pill with Phosphor SVG icon and no multi-sentence prose or emojis', () => {
            const statuses = [
                'PASS',
                'FAIL',
                'PENDING',
                'FIFO',
                'BACKDATED',
                'OVERDUE',
                'ACTIVE',
                'INACTIVE',
            ] as const

            render(
                <div>
                    {statuses.map((status) => (
                        <StatusPill key={status} status={status} />
                    ))}
                    <StatusPill status="FIFO" code="CS-001" />
                </div>,
            )

            for (const status of statuses) {
                const pills = screen.getAllByText(status)
                expect(pills.length).toBeGreaterThan(0)
                const pillEl = pills[0].closest('[data-testid="status-pill"]')
                expect(pillEl).not.toBeNull()
                expect(pillEl?.querySelector('svg')).not.toBeNull()
                const text = pillEl?.textContent?.trim() ?? ''
                expect(text).not.toMatch(EMOJI_REGEX)
                expect(text.split(/\s+/).length).toBeLessThanOrEqual(2)
                expect(text).not.toContain('.')
            }

            expect(screen.getByText('CS-001')).toBeInTheDocument()

            const inactivePill = screen
                .getByText('INACTIVE')
                .closest('[data-testid="status-pill"]')
            expect(inactivePill?.className).toContain('dark:bg-gray-700/80')
            expect(inactivePill?.className).toContain('dark:text-gray-300')
        })
    })

    describe('KpiMetricCard', () => {
        it('renders icon, compact label, and tabular-nums numeric value without emojis', () => {
            const { container } = render(
                <KpiMetricCard
                    icon={<PiFactoryDuotone />}
                    label="Oil Yield"
                    value="69.79"
                    unit="%"
                    deltaPct={2.4}
                    tone="success"
                />,
            )

            expect(screen.getByText('Oil Yield')).toBeInTheDocument()
            const metric = screen.getByText('69.79')
            expect(metric.className).toContain('tabular-nums')
            expect(screen.getByText('%')).toBeInTheDocument()
            expect(screen.getByText('+2.4%')).toBeInTheDocument()
            expect(container.querySelector('svg')).not.toBeNull()
            expect(container.textContent ?? '').not.toMatch(EMOJI_REGEX)
        })

        it('scales font fluidly and stacks long unit beneath long lot code values without mid-token wrapping', () => {
            render(
                <KpiMetricCard
                    icon={<PiFactoryDuotone />}
                    label="Head of FIFO"
                    value="RM-261208-05"
                    unit="356 kg · CS-002 · Z6"
                    tone="warning"
                />,
            )

            const valueEl = screen.getByText('RM-261208-05')
            const unitEl = screen.getByText('356 kg · CS-002 · Z6')

            expect(valueEl.className).toContain('whitespace-nowrap')
            expect(valueEl.className).toContain('text-[clamp(')
            expect(valueEl).toHaveAttribute('title', 'RM-261208-05')
            expect(unitEl.className).toContain('whitespace-nowrap')
            expect(unitEl).toHaveAttribute('title', '356 kg · CS-002 · Z6')
        })
    })

    describe('AuditReasonDialog', () => {
        it('blocks confirm when reason is empty or whitespace and submits trimmed reason when valid', () => {
            const onCancel = vi.fn()
            const onConfirm = vi.fn()

            render(
                <AuditReasonDialog
                    open
                    title="Confirm Edit"
                    onCancel={onCancel}
                    onConfirm={onConfirm}
                />,
            )

            const confirmBtn = screen.getByRole('button', { name: /confirm/i })
            expect(confirmBtn).toHaveAttribute('aria-disabled', 'true')
            fireEvent.click(confirmBtn)
            expect(onConfirm).not.toHaveBeenCalled()

            const input = screen.getByRole('textbox')
            fireEvent.change(input, { target: { value: '   ' } })
            expect(confirmBtn).toHaveAttribute('aria-disabled', 'true')
            fireEvent.click(confirmBtn)
            expect(onConfirm).not.toHaveBeenCalled()

            fireEvent.change(input, { target: { value: '  Weight scale recalibration  ' } })
            expect(confirmBtn).not.toHaveAttribute('aria-disabled', 'true')
            fireEvent.click(confirmBtn)
            expect(onConfirm).toHaveBeenCalledWith('Weight scale recalibration')

            const cancelBtn = screen.getByRole('button', { name: /cancel/i })
            fireEvent.click(cancelBtn)
            expect(onCancel).toHaveBeenCalledTimes(1)
        })
    })

    describe('ErpDataTable', () => {
        it('renders data rows, filters via search input, and triggers onRowClick', () => {
            type Row = { lotNo: string; kg: number }
            const data: Row[] = [
                { lotNo: 'RM-261213-001', kg: 520.5 },
                { lotNo: 'RM-261213-002', kg: 310.0 },
            ]
            const columns: ColumnDef<Row>[] = [
                { accessorKey: 'lotNo', header: 'Lot' },
                { accessorKey: 'kg', header: 'Weight' },
            ]
            const onRowClick = vi.fn()

            render(
                <ErpDataTable
                    data={data}
                    columns={columns}
                    searchPlaceholder="Search lot..."
                    toolbarActions={<button type="button">+ RCV</button>}
                    onRowClick={onRowClick}
                />,
            )

            expect(screen.getByText('RM-261213-001')).toBeInTheDocument()
            expect(screen.getByText('RM-261213-002')).toBeInTheDocument()
            expect(screen.getByText('+ RCV')).toBeInTheDocument()

            const searchInput = screen.getByPlaceholderText('Search lot...')
            fireEvent.change(searchInput, { target: { value: '002' } })
            expect(screen.queryByText('RM-261213-001')).not.toBeInTheDocument()
            expect(screen.getByText('RM-261213-002')).toBeInTheDocument()

            fireEvent.click(screen.getByText('RM-261213-002'))
            expect(onRowClick).toHaveBeenCalledWith(data[1])
        })

        it('clamps pageIndex back to page 1 when data shrinks below current page', () => {
            type Row = { lotNo: string }
            const columns: ColumnDef<Row>[] = [
                { accessorKey: 'lotNo', header: 'Lot' },
            ]
            const initialData: Row[] = [
                { lotNo: 'RM-001' },
                { lotNo: 'RM-002' },
                { lotNo: 'RM-003' },
                { lotNo: 'RM-004' },
            ]

            const { rerender } = render(
                <ErpDataTable data={initialData} columns={columns} pageSize={2} />,
            )

            expect(screen.getByText('RM-001')).toBeInTheDocument()
            expect(screen.queryByText('RM-003')).not.toBeInTheDocument()

            fireEvent.click(screen.getByText('2'))
            expect(screen.getByText('RM-003')).toBeInTheDocument()
            expect(screen.queryByText('RM-001')).not.toBeInTheDocument()

            rerender(
                <ErpDataTable
                    data={[{ lotNo: 'RM-001' }]}
                    columns={columns}
                    pageSize={2}
                />,
            )

            expect(screen.getByText('RM-001')).toBeInTheDocument()
            expect(screen.queryByText('No records')).not.toBeInTheDocument()
        })
    })

    describe('CrudSlideDrawer', () => {
        it('renders title, icon, body, and fires submit and close handlers', () => {
            const onClose = vi.fn()
            const onSubmit = vi.fn()

            render(
                <CrudSlideDrawer
                    open
                    title="New Batch"
                    icon={<PiFactoryDuotone />}
                    onClose={onClose}
                    onSubmit={onSubmit}
                >
                    <div>Batch Form Fields</div>
                </CrudSlideDrawer>,
            )

            expect(screen.getByText('New Batch')).toBeInTheDocument()
            expect(screen.getByText('Batch Form Fields')).toBeInTheDocument()

            fireEvent.click(screen.getByRole('button', { name: /save/i }))
            expect(onSubmit).toHaveBeenCalledTimes(1)

            fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
            expect(onClose).toHaveBeenCalledTimes(1)
        })
    })

    describe('GlobalTraceSearch', () => {
        it('navigates to /traceability?q=<lot> when pressing Enter', () => {
            render(<GlobalTraceSearch />)
            const input = screen.getByRole('searchbox')
            fireEvent.change(input, { target: { value: 'BT-261213-01' } })
            fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })

            expect(pushMock).toHaveBeenCalledWith('/traceability?q=BT-261213-01')
        })
    })

    describe('PrintA4Frame', () => {
        it('renders document title and printable children inside A4 frame with Angsana New print font classes', () => {
            const { container } = render(
                <PrintA4Frame docTitle="COA-261213-01">
                    <div>Certificate Body</div>
                </PrintA4Frame>,
            )

            expect(screen.getByText('COA-261213-01')).toBeInTheDocument()
            expect(screen.getByText('Certificate Body')).toBeInTheDocument()
            const frame = container.querySelector('.print-a4-frame')
            expect(frame).not.toBeNull()
            expect(frame).toHaveClass('print-doc-font', 'font-print')
        })
    })

    describe('FormalA4DocumentSheet', () => {
        it('applies print-doc-font and font-print to A4 sheet while keeping non-printable toolbar separate', () => {
            const { container } = render(
                <FormalA4DocumentSheet
                    previewTitle="SO Print Preview · SO-261216-01"
                    docTitle="SALES ORDER CONFIRMATION (SO)"
                    docNo="SO-261216-01"
                    onClose={() => undefined}
                >
                    <div>Document Body</div>
                </FormalA4DocumentSheet>,
            )

            const sheet = container.querySelector('.print-a4-frame')
            const toolbar = container.querySelector('.no-print')
            expect(sheet).not.toBeNull()
            expect(sheet).toHaveClass('print-doc-font', 'font-print')
            expect(toolbar).not.toBeNull()
            expect(sheet?.contains(toolbar)).toBe(false)
        })
    })

    describe('ThemeModeToggle', () => {
        function StatefulThemeHarness() {
            const [theme, setThemeState] = useState<Theme>({ ...themeConfig })
            return (
                <ThemeContext.Provider
                    value={{
                        theme,
                        setTheme: (payload) => {
                            setThemeState((prev) =>
                                typeof payload === 'function'
                                    ? payload(prev)
                                    : payload,
                            )
                        },
                    }}
                >
                    <ThemeModeToggle hoverable={false} />
                </ThemeContext.Provider>
            )
        }

        it('toggles light -> dark -> light and updates root classes, CSS vars, and colorScheme', () => {
            document.documentElement.className = 'light'
            document.documentElement.style.cssText = ''

            render(<StatefulThemeHarness />)

            const toDarkBtn = screen.getByRole('button', {
                name: 'Switch to Dark Mode',
            })
            expect(toDarkBtn).toHaveAttribute('aria-pressed', 'false')

            fireEvent.click(toDarkBtn)

            expect(document.documentElement.classList.contains('dark')).toBe(
                true,
            )
            expect(document.documentElement.classList.contains('light')).toBe(
                false,
            )
            expect(
                document.documentElement.style.getPropertyValue('--primary'),
            ).toBe('#38BDF8')
            expect(document.documentElement.style.colorScheme).toBe('dark')

            const toLightBtn = screen.getByRole('button', {
                name: 'Switch to Light Mode',
            })
            expect(toLightBtn).toHaveAttribute('aria-pressed', 'true')

            fireEvent.click(toLightBtn)

            expect(document.documentElement.classList.contains('light')).toBe(
                true,
            )
            expect(document.documentElement.classList.contains('dark')).toBe(
                false,
            )
            expect(
                document.documentElement.style.getPropertyValue('--primary'),
            ).toBe('#004369')
            expect(document.documentElement.style.colorScheme).toBe('light')
        })
    })
})
