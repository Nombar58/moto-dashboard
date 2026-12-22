'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { PiCaretDownBold, PiCaretRightBold } from 'react-icons/pi'
import Dropdown from '@/components/ui/Dropdown'
import Tooltip from '@/components/ui/Tooltip'
import AuthorityCheck from '@/components/shared/AuthorityCheck'
import navigationIcon from '@/configs/navigation-icon.config'
import { NAV_ITEM_TYPE_COLLAPSE } from '@/constants/navigation.constant'
import classNames from '@/utils/classNames'
import type { NavigationTree } from '@/@types/navigation'

export interface ZenithSidebarNavProps {
    navigationTree: NavigationTree[]
    collapsed?: boolean
    currentPath: string
    userAuthority?: string[]
    badgeCounts?: Record<string, number>
    onNavigate?: () => void
}

const SECTION_DEFINITIONS: ReadonlyArray<{
    id: string
    label: string
    keys: ReadonlyArray<string>
}> = [
    {
        id: 'overview',
        label: 'OVERVIEW',
        keys: ['executiveDashboard', 'deptDashboard'],
    },
    {
        id: 'operations',
        label: 'OPERATIONS',
        keys: [
            'productionPlan',
            'purchase',
            'store',
            'production',
            'qa',
            'calibration',
        ],
    },
    {
        id: 'system',
        label: 'SYSTEM',
        keys: ['traceability', 'adminUsers', 'profile'],
    },
]

function isPathActive(currentPath: string, itemPath: string): boolean {
    if (!itemPath) {
        return false
    }
    return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`)
}

const ZenithSidebarNav = ({
    navigationTree,
    collapsed = false,
    currentPath,
    userAuthority = [],
    badgeCounts,
    onNavigate,
}: ZenithSidebarNavProps) => {
    const [collapsedSections, setCollapsedSections] = useState<
        Record<string, boolean>
    >({})
    const [manualCollapseState, setManualCollapseState] = useState<
        Record<string, boolean>
    >({})

    const sections = useMemo(() => {
        const knownKeys = new Set(SECTION_DEFINITIONS.flatMap((s) => s.keys))
        const grouped = SECTION_DEFINITIONS.map((sec) => ({
            id: sec.id,
            label: sec.label,
            items: navigationTree.filter((item) => sec.keys.includes(item.key)),
        })).filter((sec) => sec.items.length > 0)

        const extras = navigationTree.filter(
            (item) => !knownKeys.has(item.key),
        )
        if (extras.length > 0) {
            const sysSection = grouped.find((g) => g.id === 'system')
            if (sysSection) {
                sysSection.items = [...sysSection.items, ...extras]
            } else {
                grouped.push({
                    id: 'system',
                    label: 'SYSTEM',
                    items: extras,
                })
            }
        }
        return grouped
    }, [navigationTree])

    const toggleSection = (id: string) => {
        setCollapsedSections((prev) => ({
            ...prev,
            [id]: !prev[id],
        }))
    }

    const renderIcon = (iconKey: string) => {
        return navigationIcon[iconKey] ?? null
    }

    if (collapsed) {
        return (
            <nav aria-label="Sidebar navigation" className="space-y-1.5">
                {sections.map((section, sectionIdx) => (
                    <div
                        key={section.id}
                        className={classNames(
                            sectionIdx > 0 &&
                                'mt-2.5 border-t border-gray-200/70 pt-2.5 dark:border-gray-800/75',
                        )}
                    >
                        <ul className="space-y-1">
                            {section.items.map((item) => {
                                const hasSubMenu =
                                    item.type === NAV_ITEM_TYPE_COLLAPSE ||
                                    item.subMenu.length > 0
                                const childActive = item.subMenu.some((sub) =>
                                    isPathActive(currentPath, sub.path),
                                )
                                const active =
                                    isPathActive(currentPath, item.path) ||
                                    childActive

                                if (hasSubMenu) {
                                    return (
                                        <AuthorityCheck
                                            key={item.key}
                                            userAuthority={userAuthority}
                                            authority={item.authority}
                                        >
                                            <li className="flex justify-center">
                                                <Dropdown
                                                    trigger="hover"
                                                    placement="right-start"
                                                    renderTitle={
                                                        <button
                                                            type="button"
                                                            aria-label={
                                                                item.title
                                                            }
                                                            className={classNames(
                                                                'flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[18px] transition-colors',
                                                                active
                                                                    ? 'bg-gray-200/75 text-gray-950 dark:bg-gray-700/80 dark:text-white'
                                                                    : 'text-gray-600 hover:bg-gray-200/45 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-100',
                                                            )}
                                                        >
                                                            {renderIcon(
                                                                item.icon,
                                                            )}
                                                        </button>
                                                    }
                                                >
                                                    {item.subMenu.map((sub) => (
                                                        <Dropdown.Item
                                                            key={sub.key}
                                                            active={isPathActive(
                                                                currentPath,
                                                                sub.path,
                                                            )}
                                                        >
                                                            <Link
                                                                href={sub.path}
                                                                onClick={
                                                                    onNavigate
                                                                }
                                                                className="flex h-full w-full items-center gap-2 outline-hidden"
                                                            >
                                                                <span>
                                                                    {sub.title}
                                                                </span>
                                                            </Link>
                                                        </Dropdown.Item>
                                                    ))}
                                                </Dropdown>
                                            </li>
                                        </AuthorityCheck>
                                    )
                                }

                                return (
                                    <AuthorityCheck
                                        key={item.key}
                                        userAuthority={userAuthority}
                                        authority={item.authority}
                                    >
                                        <li className="flex justify-center">
                                            <Tooltip
                                                title={item.title}
                                                placement="right"
                                            >
                                                <Link
                                                    href={item.path}
                                                    aria-label={item.title}
                                                    onClick={onNavigate}
                                                    className={classNames(
                                                        'flex h-9 w-9 items-center justify-center rounded-lg text-[18px] transition-colors',
                                                        active
                                                            ? 'bg-gray-200/75 text-gray-950 dark:bg-gray-700/80 dark:text-white'
                                                            : 'text-gray-600 hover:bg-gray-200/45 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-100',
                                                    )}
                                                >
                                                    {renderIcon(item.icon)}
                                                </Link>
                                            </Tooltip>
                                        </li>
                                    </AuthorityCheck>
                                )
                            })}
                        </ul>
                    </div>
                ))}
            </nav>
        )
    }

    return (
        <nav aria-label="Sidebar navigation" className="space-y-1">
            {sections.map((section, sectionIdx) => {
                const isSectionCollapsed = Boolean(collapsedSections[section.id])

                return (
                    <div
                        key={section.id}
                        className={classNames(
                            sectionIdx > 0 &&
                                'mt-3 border-t border-gray-200/70 pt-3 dark:border-gray-800/75',
                        )}
                    >
                        <button
                            type="button"
                            aria-expanded={!isSectionCollapsed}
                            onClick={() => toggleSection(section.id)}
                            className="mb-1 flex w-full cursor-pointer items-center justify-between px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                        >
                            <span>{section.label}</span>
                            <PiCaretDownBold
                                aria-hidden="true"
                                className={classNames(
                                    'text-[10px] transition-transform duration-150',
                                    isSectionCollapsed && '-rotate-90',
                                )}
                            />
                        </button>

                        {!isSectionCollapsed && (
                            <ul className="space-y-0.5">
                                {section.items.map((item) => {
                                    const hasSubMenu =
                                        item.type === NAV_ITEM_TYPE_COLLAPSE ||
                                        item.subMenu.length > 0

                                    if (hasSubMenu) {
                                        const childActive = item.subMenu.some(
                                            (sub) =>
                                                isPathActive(
                                                    currentPath,
                                                    sub.path,
                                                ),
                                        )
                                        const defaultOpen =
                                            childActive ||
                                            item.subMenu.length === 1
                                        const isSubOpen =
                                            item.key in manualCollapseState
                                                ? manualCollapseState[item.key]
                                                : defaultOpen

                                        return (
                                            <AuthorityCheck
                                                key={item.key}
                                                userAuthority={userAuthority}
                                                authority={item.authority}
                                            >
                                                <li>
                                                    <button
                                                        type="button"
                                                        aria-expanded={
                                                            isSubOpen
                                                        }
                                                        onClick={() =>
                                                            setManualCollapseState(
                                                                (prev) => ({
                                                                    ...prev,
                                                                    [item.key]:
                                                                        !isSubOpen,
                                                                }),
                                                            )
                                                        }
                                                        className={classNames(
                                                            'flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 text-[13px] transition-colors',
                                                            childActive
                                                                ? 'bg-gray-200/75 font-semibold text-gray-950 dark:bg-gray-700/80 dark:text-white'
                                                                : 'font-medium text-gray-600 hover:bg-gray-200/45 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-100',
                                                        )}
                                                    >
                                                        <span className="flex min-w-0 items-center gap-2.5">
                                                            <span
                                                                aria-hidden="true"
                                                                className="shrink-0 text-[18px]"
                                                            >
                                                                {renderIcon(
                                                                    item.icon,
                                                                )}
                                                            </span>
                                                            <span className="truncate">
                                                                {item.title}
                                                            </span>
                                                        </span>
                                                        <PiCaretRightBold
                                                            aria-hidden="true"
                                                            className={classNames(
                                                                'shrink-0 text-[11px] text-gray-400 transition-transform duration-150',
                                                                isSubOpen &&
                                                                    'rotate-90',
                                                            )}
                                                        />
                                                    </button>

                                                    <div
                                                        className={classNames(
                                                            'grid transition-[grid-template-rows] duration-200 ease-in-out',
                                                            isSubOpen
                                                                ? 'grid-rows-[1fr]'
                                                                : 'grid-rows-[0fr]',
                                                        )}
                                                    >
                                                        <ul className="ml-4 overflow-hidden border-l border-gray-200/90 pl-2.5 dark:border-gray-800">
                                                            {item.subMenu.map(
                                                                (sub) => {
                                                                    const subActive =
                                                                        isPathActive(
                                                                            currentPath,
                                                                            sub.path,
                                                                        )
                                                                    return (
                                                                        <li
                                                                            key={
                                                                                sub.key
                                                                            }
                                                                            className="mt-0.5"
                                                                        >
                                                                            <Link
                                                                                href={
                                                                                    sub.path
                                                                                }
                                                                                onClick={
                                                                                    onNavigate
                                                                                }
                                                                                className={classNames(
                                                                                    'flex h-8 items-center rounded-lg px-2.5 text-[12.5px] transition-colors',
                                                                                    subActive
                                                                                        ? 'bg-gray-200/75 font-semibold text-gray-950 dark:bg-gray-700/80 dark:text-white'
                                                                                        : 'font-medium text-gray-600 hover:bg-gray-200/45 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-100',
                                                                                )}
                                                                            >
                                                                                <span className="truncate">
                                                                                    {
                                                                                        sub.title
                                                                                    }
                                                                                </span>
                                                                            </Link>
                                                                        </li>
                                                                    )
                                                                },
                                                            )}
                                                        </ul>
                                                    </div>
                                                </li>
                                            </AuthorityCheck>
                                        )
                                    }

                                    const active = isPathActive(
                                        currentPath,
                                        item.path,
                                    )
                                    const badgeCount =
                                        badgeCounts?.[item.key] ?? 0

                                    return (
                                        <AuthorityCheck
                                            key={item.key}
                                            userAuthority={userAuthority}
                                            authority={item.authority}
                                        >
                                            <li>
                                                <Link
                                                    href={item.path}
                                                    onClick={onNavigate}
                                                    className={classNames(
                                                        'flex h-9 items-center justify-between gap-2 rounded-lg px-2.5 text-[13px] transition-colors',
                                                        active
                                                            ? 'bg-gray-200/75 font-semibold text-gray-950 dark:bg-gray-700/80 dark:text-white'
                                                            : 'font-medium text-gray-600 hover:bg-gray-200/45 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-100',
                                                    )}
                                                >
                                                    <span className="flex min-w-0 items-center gap-2.5">
                                                        <span
                                                            aria-hidden="true"
                                                            className="shrink-0 text-[18px]"
                                                        >
                                                            {renderIcon(
                                                                item.icon,
                                                            )}
                                                        </span>
                                                        <span className="truncate">
                                                            {item.title}
                                                        </span>
                                                    </span>
                                                    {badgeCount > 0 && (
                                                        <span
                                                            data-testid={`nav-badge-${item.key}`}
                                                            className="shrink-0 rounded-full bg-gray-200/90 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-gray-700 dark:bg-gray-700/90 dark:text-gray-200"
                                                        >
                                                            {badgeCount}
                                                        </span>
                                                    )}
                                                </Link>
                                            </li>
                                        </AuthorityCheck>
                                    )
                                })}
                            </ul>
                        )}
                    </div>
                )
            })}
        </nav>
    )
}

export default ZenithSidebarNav
