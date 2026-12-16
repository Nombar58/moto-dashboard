'use client'

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
    type ReactNode,
} from 'react'
import { useRouter } from 'next/navigation'
import {
    PiArrowRightDuotone,
    PiBuildingsDuotone,
    PiCalendarCheckDuotone,
    PiCertificateDuotone,
    PiChartBarDuotone,
    PiCylinderDuotone,
    PiFactoryDuotone,
    PiFlaskDuotone,
    PiGaugeDuotone,
    PiMagnifyingGlassDuotone,
    PiPackageDuotone,
    PiPathDuotone,
    PiQueueDuotone,
    PiShoppingCartSimpleDuotone,
    PiSnowflakeDuotone,
    PiTruckDuotone,
    PiUserCircleGearDuotone,
    PiUsersDuotone,
} from 'react-icons/pi'
import { canAccessPath } from '@/lib/auth/rbac'
import useCurrentSession from '@/utils/hooks/useCurrentSession'
import { navigateWithTab } from '@/utils/hooks/useUrlTabState'

export const OPEN_COMMAND_PALETTE_EVENT = 'mf:open-command-palette'

interface CommandEntry {
    id: string
    label: string
    group: string
    keywords: string
    href: string
    icon: ReactNode
}

interface TraceMatchItem {
    code: string
    stage: string
    label: string
    recommendedDirection: string
    subtitle?: string
}

const STATIC_COMMANDS: CommandEntry[] = [
    {
        id: 'exec',
        label: 'Executive Cockpit',
        group: 'Dashboards',
        keywords: 'executive dashboard kpi overview',
        href: '/dashboard/executive',
        icon: <PiGaugeDuotone />,
    },
    {
        id: 'dept-purchase',
        label: 'Department: Purchase',
        group: 'Dashboards',
        keywords: 'department purchase dashboard',
        href: '/dashboard/departments/purchase',
        icon: <PiChartBarDuotone />,
    },
    {
        id: 'dept-planning',
        label: 'Department: Planning',
        group: 'Dashboards',
        keywords: 'department planning mrp dashboard',
        href: '/dashboard/departments/planning',
        icon: <PiChartBarDuotone />,
    },
    {
        id: 'dept-store',
        label: 'Department: Store',
        group: 'Dashboards',
        keywords: 'department store dashboard',
        href: '/dashboard/departments/store',
        icon: <PiChartBarDuotone />,
    },
    {
        id: 'dept-production',
        label: 'Department: Production',
        group: 'Dashboards',
        keywords: 'department production dashboard',
        href: '/dashboard/departments/production',
        icon: <PiChartBarDuotone />,
    },
    {
        id: 'dept-qa',
        label: 'Department: QA',
        group: 'Dashboards',
        keywords: 'department qa coa dashboard',
        href: '/dashboard/departments/qa',
        icon: <PiChartBarDuotone />,
    },
    {
        id: 'mrp-schedule',
        label: 'MRP Plan · Schedule & Items',
        group: 'Planning',
        keywords: 'mrp plan schedule daily planning วางแผน',
        href: '/production-plan?tab=schedule',
        icon: <PiCalendarCheckDuotone />,
    },
    {
        id: 'mrp-procurement',
        label: 'MRP Plan · RM Procurement',
        group: 'Planning',
        keywords: 'mrp procurement สั่งซื้อวัตถุดิบ',
        href: '/production-plan?tab=procurement',
        icon: <PiTruckDuotone />,
    },
    {
        id: 'purchase-so',
        label: 'Purchase · Sales Orders',
        group: 'Purchase',
        keywords: 'sales order so purchase ใบสั่งขาย',
        href: '/purchase?tab=sales-orders',
        icon: <PiShoppingCartSimpleDuotone />,
    },
    {
        id: 'purchase-customers',
        label: 'Purchase · Customers',
        group: 'Purchase',
        keywords: 'customers ลูกค้า',
        href: '/purchase?tab=customers',
        icon: <PiBuildingsDuotone />,
    },
    {
        id: 'purchase-suppliers',
        label: 'Purchase · Suppliers',
        group: 'Purchase',
        keywords: 'suppliers ผู้ขาย',
        href: '/purchase?tab=suppliers',
        icon: <PiTruckDuotone />,
    },
    {
        id: 'store-receiving',
        label: 'Store · RM Receiving (รับวัตถุดิบ)',
        group: 'Store',
        keywords: 'store receiving rcv rm รับวัตถุดิบ',
        href: '/store?tab=receiving',
        icon: <PiTruckDuotone />,
    },
    {
        id: 'store-cold',
        label: 'Store · Cold Storage (ห้องเย็น)',
        group: 'Store',
        keywords: 'store cold storage cabinet ห้องเย็น จัดเก็บ',
        href: '/store?tab=cold-storage',
        icon: <PiSnowflakeDuotone />,
    },
    {
        id: 'store-issues',
        label: 'Store · FIFO Issues & Returns (จ่ายเบิก RM)',
        group: 'Store',
        keywords: 'store requisition fifo issue return เบิก จ่าย คืน',
        href: '/store?tab=issues-returns',
        icon: <PiQueueDuotone />,
    },
    {
        id: 'store-tanks',
        label: 'Store · FG Tank Put-Away (ถังน้ำมัน)',
        group: 'Store',
        keywords: 'store tank put away ถังน้ำมัน',
        href: '/store?tab=tank-put-away',
        icon: <PiCylinderDuotone />,
    },
    {
        id: 'store-packaging',
        label: 'Store · Packaging (บรรจุภัณฑ์)',
        group: 'Store',
        keywords: 'store packaging drum ibc tank container บรรจุ',
        href: '/store?tab=packaging',
        icon: <PiPackageDuotone />,
    },
    {
        id: 'store-deliveries',
        label: 'Store · Deliveries (ใบส่งของ DN)',
        group: 'Store',
        keywords: 'store delivery note dn ส่งของ',
        href: '/store?tab=deliveries',
        icon: <PiTruckDuotone />,
    },
    {
        id: 'prod-batches',
        label: 'Production · Batches & RQ',
        group: 'Production',
        keywords: 'production batch rq ต้ม ผลิต',
        href: '/production?tab=batches',
        icon: <PiFactoryDuotone />,
    },
    {
        id: 'prod-fg',
        label: 'Production · Finish Goods & Crackling',
        group: 'Production',
        keywords: 'production finish goods crackling กากหมู น้ำมัน',
        href: '/production?tab=finish-goods-crackling',
        icon: <PiPackageDuotone />,
    },
    {
        id: 'prod-cl',
        label: 'Production · Consolidations (CL)',
        group: 'Production',
        keywords: 'production consolidation cl รวมล็อต',
        href: '/production?tab=consolidations',
        icon: <PiCylinderDuotone />,
    },
    {
        id: 'qa-inspections',
        label: 'QA · Inspections & Queue (ตรวจคุณภาพ)',
        group: 'QA & COA',
        keywords: 'qa inspection ffa mc moisture ตรวจคุณภาพ',
        href: '/qa?tab=inspections',
        icon: <PiFlaskDuotone />,
    },
    {
        id: 'qa-coa',
        label: 'QA · Certificates (ออกใบ COA)',
        group: 'QA & COA',
        keywords: 'qa coa certificate ใบรับรอง',
        href: '/qa?tab=coa',
        icon: <PiCertificateDuotone />,
    },
    {
        id: 'traceability',
        label: 'Traceability · Lot & Document Search',
        group: 'Traceability',
        keywords: 'traceability search backward forward ตรวจสอบย้อนกลับ',
        href: '/traceability',
        icon: <PiPathDuotone />,
    },
    {
        id: 'admin-users',
        label: 'Users & Access Control',
        group: 'System',
        keywords: 'users admin rbac password reset',
        href: '/admin/users',
        icon: <PiUsersDuotone />,
    },
    {
        id: 'profile',
        label: 'My Profile',
        group: 'System',
        keywords: 'profile password account',
        href: '/profile',
        icon: <PiUserCircleGearDuotone />,
    },
]

interface PaletteSelectable {
    key: string
    title: string
    subtitle: string
    badge: string
    href: string
    icon: ReactNode
}

const CommandPalette = () => {
    const router = useRouter()
    const { session } = useCurrentSession()
    const inputRef = useRef<HTMLInputElement>(null)

    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [traceMatches, setTraceMatches] = useState<TraceMatchItem[]>([])
    const [searchingTrace, setSearchingTrace] = useState(false)
    const [activeIndex, setActiveIndex] = useState(0)

    const closePalette = useCallback(() => {
        setOpen(false)
        setQuery('')
        setTraceMatches([])
        setActiveIndex(0)
    }, [])

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                setOpen((prev) => !prev)
            } else if (e.key === 'Escape') {
                closePalette()
            }
        }
        const onOpenEvent = () => {
            setOpen(true)
        }
        window.addEventListener('keydown', onKeyDown)
        window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent)
        return () => {
            window.removeEventListener('keydown', onKeyDown)
            window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent)
        }
    }, [closePalette])

    useEffect(() => {
        if (open) {
            const timer = setTimeout(() => {
                inputRef.current?.focus()
            }, 10)
            return () => clearTimeout(timer)
        }
    }, [open])

    useEffect(() => {
        const trimmed = query.trim()
        if (!open || trimmed.length < 2) {
            setTraceMatches([])
            setSearchingTrace(false)
            return
        }

        let cancelled = false
        setSearchingTrace(true)
        const timer = setTimeout(() => {
            void (async () => {
                try {
                    const res = await fetch(
                        `/api/traceability/search?q=${encodeURIComponent(trimmed)}`,
                        { cache: 'no-store' },
                    )
                    if (!res.ok || cancelled) {
                        return
                    }
                    const json = (await res.json()) as {
                        ok?: boolean
                        data?: { matches?: TraceMatchItem[] }
                    }
                    if (!cancelled && json?.ok && Array.isArray(json.data?.matches)) {
                        setTraceMatches(json.data.matches.slice(0, 6))
                    }
                } catch {
                    // Ignore transient network issues in command search
                } finally {
                    if (!cancelled) {
                        setSearchingTrace(false)
                    }
                }
            })()
        }, 180)

        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [open, query])

    const allowedCommands = useMemo(() => {
        if (!session?.role) {
            return STATIC_COMMANDS
        }
        return STATIC_COMMANDS.filter((cmd) =>
            canAccessPath(session.role, cmd.href, session.department),
        )
    }, [session])

    const filteredCommands = useMemo(() => {
        const needle = query.trim().toLowerCase()
        if (!needle) {
            return allowedCommands.slice(0, 8)
        }
        return allowedCommands
            .filter(
                (cmd) =>
                    cmd.label.toLowerCase().includes(needle) ||
                    cmd.group.toLowerCase().includes(needle) ||
                    cmd.keywords.toLowerCase().includes(needle),
            )
            .slice(0, 8)
    }, [allowedCommands, query])

    const items = useMemo<PaletteSelectable[]>(() => {
        const traceItems: PaletteSelectable[] = traceMatches.map((m) => ({
            key: `trace-${m.stage}-${m.code}`,
            title: m.code,
            subtitle: m.subtitle || m.label,
            badge: m.stage,
            href: `/traceability?q=${encodeURIComponent(m.code)}`,
            icon: <PiPathDuotone />,
        }))

        const navItems: PaletteSelectable[] = filteredCommands.map((cmd) => ({
            key: `cmd-${cmd.id}`,
            title: cmd.label,
            subtitle: cmd.href,
            badge: cmd.group,
            href: cmd.href,
            icon: cmd.icon,
        }))

        return [...traceItems, ...navItems]
    }, [traceMatches, filteredCommands])

    useEffect(() => {
        setActiveIndex(0)
    }, [items.length, query])

    const selectEntry = useCallback(
        (entry: PaletteSelectable) => {
            closePalette()
            navigateWithTab(router, entry.href)
        },
        [closePalette, router],
    )

    const handleInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActiveIndex((prev) =>
                items.length === 0 ? 0 : (prev + 1) % items.length,
            )
        } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActiveIndex((prev) =>
                items.length === 0
                    ? 0
                    : (prev - 1 + items.length) % items.length,
            )
        } else if (e.key === 'Enter' && items[activeIndex]) {
            e.preventDefault()
            selectEntry(items[activeIndex])
        } else if (e.key === 'Escape') {
            e.preventDefault()
            closePalette()
        }
    }

    if (!open) {
        return null
    }

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Global Command Palette"
            className="fixed inset-0 z-50 flex items-start justify-center bg-gray-950/60 p-4 pt-[12vh] backdrop-blur-xs"
            onClick={closePalette}
        >
            <div
                className="w-full max-w-xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-900"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center gap-2.5 border-b border-gray-200 px-4 py-3 dark:border-gray-800">
                    <PiMagnifyingGlassDuotone
                        aria-hidden="true"
                        className="shrink-0 text-xl text-primary"
                    />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        aria-label="Search commands or lots"
                        placeholder="พิมพ์ชื่อหน้า/ขั้นตอน หรือเลข Lot (RM-, BT-, CL-, SO-, DN-)..."
                        className="w-full bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none dark:text-gray-100"
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={handleInputKeyDown}
                    />
                    <kbd className="hidden rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 sm:inline">
                        ESC
                    </kbd>
                </div>

                <div className="max-h-[55vh] overflow-y-auto p-2">
                    {searchingTrace && (
                        <div className="px-3 py-1.5 text-xs text-gray-400">
                            กำลังค้นหา Lot / Document...
                        </div>
                    )}

                    {items.length === 0 ? (
                        <div className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
                            ไม่พบหน้าหรือเลข Lot ที่ตรงกับ &ldquo;{query}&rdquo;
                        </div>
                    ) : (
                        <div role="listbox" className="space-y-1">
                            {items.map((item, idx) => {
                                const isActive = idx === activeIndex
                                return (
                                    <button
                                        key={item.key}
                                        type="button"
                                        role="option"
                                        aria-selected={isActive}
                                        onClick={() => selectEntry(item)}
                                        onMouseEnter={() => setActiveIndex(idx)}
                                        className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                                            isActive
                                                ? 'bg-primary-subtle text-primary'
                                                : 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800/80'
                                        }`}
                                    >
                                        <span className="flex min-w-0 items-center gap-3">
                                            <span
                                                aria-hidden="true"
                                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-lg text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                                            >
                                                {item.icon}
                                            </span>
                                            <span className="min-w-0">
                                                <span className="block truncate text-xs font-bold">
                                                    {item.title}
                                                </span>
                                                <span className="block truncate font-mono text-[11px] text-gray-500 dark:text-gray-400">
                                                    {item.subtitle}
                                                </span>
                                            </span>
                                        </span>
                                        <span className="flex shrink-0 items-center gap-2">
                                            <span className="rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
                                                {item.badge}
                                            </span>
                                            <PiArrowRightDuotone
                                                aria-hidden="true"
                                                className="text-sm opacity-70"
                                            />
                                        </span>
                                    </button>
                                )
                            })}
                        </div>
                    )}
                </div>

                <div className="flex items-center justify-between border-t border-gray-100 px-4 py-2 text-[11px] text-gray-400 dark:border-gray-800">
                    <span>↑↓ เลือก • Enter เปิดทันที</span>
                    <span>⌘K / Ctrl+K เพื่อเปิด-ปิด</span>
                </div>
            </div>
        </div>
    )
}

export default CommandPalette
