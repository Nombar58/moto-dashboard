import type { ReactNode } from 'react'
import {
    PiCalendarCheckDuotone,
    PiFactoryDuotone,
    PiFlaskDuotone,
    PiShoppingCartSimpleDuotone,
    PiWarehouseDuotone,
} from 'react-icons/pi'
import type { DepartmentSlug } from '@/lib/domain/dashboards'

export interface DepartmentMeta {
    slug: DepartmentSlug
    label: string
    title: string
    moduleHref: string
    ctaLabel: string
    icon: ReactNode
}

export const DEPARTMENT_LIST: ReadonlyArray<DepartmentMeta> = [
    {
        slug: 'purchase',
        label: 'Purchase',
        title: 'Purchase Cockpit',
        moduleHref: '/purchase',
        ctaLabel: 'Open Purchase',
        icon: <PiShoppingCartSimpleDuotone />,
    },
    {
        slug: 'planning',
        label: 'Planning',
        title: 'Production Plan & MRP',
        moduleHref: '/production-plan',
        ctaLabel: 'Open MRP Plan',
        icon: <PiCalendarCheckDuotone />,
    },
    {
        slug: 'store',
        label: 'Store',
        title: 'Store & Cold Chain',
        moduleHref: '/store',
        ctaLabel: 'Open Store',
        icon: <PiWarehouseDuotone />,
    },
    {
        slug: 'production',
        label: 'Production',
        title: 'Production Operations',
        moduleHref: '/production',
        ctaLabel: 'Open Production',
        icon: <PiFactoryDuotone />,
    },
    {
        slug: 'qa',
        label: 'QA',
        title: 'QA & COA Control',
        moduleHref: '/qa',
        ctaLabel: 'Open QA',
        icon: <PiFlaskDuotone />,
    },
]

export const DEPARTMENT_META_BY_SLUG: Record<DepartmentSlug, DepartmentMeta> = {
    purchase: DEPARTMENT_LIST[0],
    planning: DEPARTMENT_LIST[1],
    store: DEPARTMENT_LIST[2],
    production: DEPARTMENT_LIST[3],
    qa: DEPARTMENT_LIST[4],
}

export function isDepartmentSlug(value: string): value is DepartmentSlug {
    return value in DEPARTMENT_META_BY_SLUG
}

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000

export function formatBangkokDate(iso: string | null | undefined): string {
    if (!iso) return '—'
    const parsed = new Date(iso)
    if (Number.isNaN(parsed.getTime())) return '—'
    const shifted = new Date(parsed.getTime() + BANGKOK_OFFSET_MS)
    return shifted.toISOString().slice(0, 10)
}

export function formatBangkokDateTime(iso: string | null | undefined): string {
    if (!iso) return '—'
    const parsed = new Date(iso)
    if (Number.isNaN(parsed.getTime())) return '—'
    const shifted = new Date(parsed.getTime() + BANGKOK_OFFSET_MS)
    return `${shifted.toISOString().slice(0, 10)} ${shifted.toISOString().slice(11, 16)}`
}

export function extractErrorMessage(
    payload: unknown,
    fallback: string,
): string {
    if (
        payload &&
        typeof payload === 'object' &&
        'error' in payload &&
        payload.error &&
        typeof payload.error === 'object' &&
        'message' in payload.error &&
        typeof payload.error.message === 'string'
    ) {
        return payload.error.message
    }
    return fallback
}
