'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
    PiArrowsClockwiseDuotone,
    PiArrowSquareOutDuotone,
    PiChartBarDuotone,
    PiLockKeyDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import { GlobalTraceSearch, IconActionButton } from '@/components/erp'
import useCurrentSession from '@/utils/hooks/useCurrentSession'
import { canAccessDepartment, getDefaultRouteForRole } from '@/lib/auth/rbac'
import type {
    DepartmentDashboardDto,
    DepartmentSlug,
} from '@/lib/domain/dashboards'
import {
    DEPARTMENT_LIST,
    DEPARTMENT_META_BY_SLUG,
    extractErrorMessage,
    isDepartmentSlug,
} from './_components/dept-utils'
import { PurchaseDeptView } from './_components/PurchaseDeptView'
import { PlanningDeptView } from './_components/PlanningDeptView'
import { StoreDeptView } from './_components/StoreDeptView'
import { ProductionDeptView } from './_components/ProductionDeptView'
import { QaDeptView } from './_components/QaDeptView'

function resolveOwnDeptSlug(
    role: Parameters<typeof getDefaultRouteForRole>[0],
    department: string,
): DepartmentSlug {
    const route = getDefaultRouteForRole(role, department)
    const parts = route.split('/').filter(Boolean)
    const candidate = parts[parts.length - 1] ?? ''
    return isDepartmentSlug(candidate) ? candidate : 'production'
}

export default function DepartmentDashboardPage() {
    const params = useParams<{ dept?: string | string[] }>()
    const router = useRouter()
    const { session } = useCurrentSession()

    const rawDept = Array.isArray(params?.dept)
        ? params.dept[0]
        : (params?.dept ?? '')
    const normalizedDept = rawDept.trim().toLowerCase()
    const validDept: DepartmentSlug | null = isDepartmentSlug(normalizedDept)
        ? normalizedDept
        : null

    const canSwitchAllDepts =
        session?.role === 'SUPER_ADMIN' || session?.role === 'EXECUTIVE'

    const visibleDepts = useMemo(() => {
        if (!session) return []
        if (canSwitchAllDepts) return DEPARTMENT_LIST
        return DEPARTMENT_LIST.filter((d) =>
            canAccessDepartment(session.role, d.slug, session.department),
        )
    }, [session, canSwitchAllDepts])

    const isAuthorized = useMemo(() => {
        if (!session || !validDept) return false
        return canAccessDepartment(session.role, validDept, session.department)
    }, [session, validDept])

    const [data, setData] = useState<DepartmentDashboardDto | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const abortControllerRef = useRef<AbortController | null>(null)
    const requestIdRef = useRef(0)

    useEffect(() => {
        return () => {
            requestIdRef.current += 1
            abortControllerRef.current?.abort()
        }
    }, [])

    const fetchDepartment = useCallback(async (targetDept: DepartmentSlug) => {
        const requestId = ++requestIdRef.current
        abortControllerRef.current?.abort()
        const controller = new AbortController()
        abortControllerRef.current = controller

        setLoading(true)
        setError(null)
        try {
            const res = await fetch(
                `/api/dashboards/department/${targetDept}`,
                { signal: controller.signal },
            )
            const json = await res.json()
            if (requestId !== requestIdRef.current) return
            if (!res.ok || !json?.ok) {
                setError(
                    extractErrorMessage(
                        json,
                        `Failed to load ${targetDept} dashboard`,
                    ),
                )
                return
            }
            setData(json.data as DepartmentDashboardDto)
        } catch (err) {
            if (
                requestId !== requestIdRef.current ||
                (err instanceof DOMException && err.name === 'AbortError')
            ) {
                return
            }
            setError(`Network error while loading ${targetDept} dashboard`)
        } finally {
            if (requestId === requestIdRef.current) {
                setLoading(false)
            }
        }
    }, [])

    useEffect(() => {
        if (!session || !validDept || !isAuthorized) {
            requestIdRef.current += 1
            abortControllerRef.current?.abort()
            setLoading(false)
            return
        }
        void fetchDepartment(validDept)
    }, [session, validDept, isAuthorized, fetchDepartment])

    const activeMeta = validDept ? DEPARTMENT_META_BY_SLUG[validDept] : null

    if (session && !validDept) {
        const fallbackSlug = resolveOwnDeptSlug(
            session.role,
            session.department,
        )
        const fallbackMeta = DEPARTMENT_META_BY_SLUG[fallbackSlug]
        return (
            <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4">
                <Alert showIcon type="danger">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <span>
                            Unknown department dashboard:{' '}
                            <strong className="font-mono">{rawDept}</strong>
                        </span>
                        <Link
                            href={`/dashboard/departments/${fallbackSlug}`}
                            className="font-semibold text-primary underline"
                        >
                            Go to {fallbackMeta.label} Dashboard
                        </Link>
                    </div>
                </Alert>
            </div>
        )
    }

    if (session && validDept && !isAuthorized) {
        const ownSlug = resolveOwnDeptSlug(session.role, session.department)
        const ownMeta = DEPARTMENT_META_BY_SLUG[ownSlug]
        return (
            <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4">
                <header className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-error-subtle text-2xl text-error"
                    >
                        <PiLockKeyDuotone />
                    </span>
                    <div>
                        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                            Department Access Restricted
                        </h1>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            403 — Role {session.role} is scoped to{' '}
                            {ownMeta.label}
                        </p>
                    </div>
                </header>

                <Alert showIcon type="danger">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <span>
                            403 Forbidden: You do not have permission to view
                            the {activeMeta?.label ?? validDept} department
                            dashboard.
                        </span>
                        <Link
                            href={`/dashboard/departments/${ownSlug}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-deep"
                        >
                            <span>Go to {ownMeta.label} Dashboard</span>
                        </Link>
                    </div>
                </Alert>
            </div>
        )
    }

    const activeData =
        data && validDept && data.department === validDept ? data : null

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4">
            {/* Header */}
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                    >
                        {activeMeta ? activeMeta.icon : <PiChartBarDuotone />}
                    </span>
                    <div>
                        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                            {activeMeta
                                ? activeMeta.title
                                : 'Department Dashboard'}
                        </h1>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            {canSwitchAllDepts
                                ? 'Cross-department operational cockpit'
                                : 'Department operational summary'}
                        </p>
                    </div>
                </div>

                <div className="no-print flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <GlobalTraceSearch className="w-full min-w-0 flex-1 sm:w-64 sm:flex-none" />
                    {activeMeta && (
                        <Link
                            href={activeMeta.moduleHref}
                            className="inline-flex min-h-11 sm:min-h-9 touch-manipulation items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white transition-colors hover:bg-primary-deep"
                        >
                            <PiArrowSquareOutDuotone
                                aria-hidden="true"
                                className="text-base"
                            />
                            <span>{activeMeta.ctaLabel}</span>
                        </Link>
                    )}
                    {validDept && (
                        <IconActionButton
                            icon={<PiArrowsClockwiseDuotone />}
                            label="Refresh department dashboard"
                            disabled={loading}
                            onClick={() => void fetchDepartment(validDept)}
                        />
                    )}
                </div>
            </header>

            {/* Role-Aware Department Switcher Pills */}
            {visibleDepts.length > 0 && (
                <nav
                    aria-label="Department Switcher"
                    className="no-print flex flex-nowrap items-center gap-2 overflow-x-auto rounded-xl border border-gray-200 bg-white px-3 py-2 [-webkit-overflow-scrolling:touch] dark:border-gray-700 dark:bg-gray-800 sm:flex-wrap sm:px-4 sm:py-2.5"
                >
                    {visibleDepts.map((dept) => {
                        const active = dept.slug === validDept
                        return (
                            <Button
                                key={dept.slug}
                                type="button"
                                size="xs"
                                variant={active ? 'solid' : 'default'}
                                aria-pressed={active}
                                className="shrink-0 whitespace-nowrap"
                                icon={
                                    <span
                                        aria-hidden="true"
                                        className="text-base"
                                    >
                                        {dept.icon}
                                    </span>
                                }
                                onClick={() => {
                                    if (!active) {
                                        router.push(
                                            `/dashboard/departments/${dept.slug}`,
                                        )
                                    }
                                }}
                            >
                                {dept.label}
                            </Button>
                        )
                    })}
                </nav>
            )}

            {error && (
                <Alert
                    showIcon
                    closable
                    type="danger"
                    onClose={() => setError(null)}
                >
                    {error}
                </Alert>
            )}

            {loading && !activeData && (
                <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800">
                    Loading department metrics...
                </div>
            )}

            {activeData?.department === 'purchase' && (
                <PurchaseDeptView data={activeData} />
            )}
            {activeData?.department === 'planning' && (
                <PlanningDeptView data={activeData} />
            )}
            {activeData?.department === 'store' && (
                <StoreDeptView data={activeData} />
            )}
            {activeData?.department === 'production' && (
                <ProductionDeptView data={activeData} />
            )}
            {activeData?.department === 'qa' && <QaDeptView data={activeData} />}
        </div>
    )
}
