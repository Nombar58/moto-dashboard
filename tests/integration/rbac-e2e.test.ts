import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import {
    getSharedIntegrationPrisma,
    resetSharedIntegrationHarness,
    type SeededUserRecord,
} from './helpers/in-memory-prisma'
import { middleware } from '@/middleware'
import { resolveActiveSession } from '@/lib/auth/session'
import { GET as listUsersGet } from '@/app/api/users/route'
import { POST as resetUserPasswordPost } from '@/app/api/users/[id]/reset-password/route'
import { GET as execDashboardGet } from '@/app/api/dashboards/executive/route'
import { GET as deptDashboardGet } from '@/app/api/dashboards/department/[dept]/route'
import { GET as plansGet } from '@/app/api/production-plan/plans/route'
import { GET as salesOrdersGet } from '@/app/api/purchase/sales-orders/route'
import { GET as receivingsGet } from '@/app/api/store/receivings/route'
import { GET as batchesGet } from '@/app/api/production/batches/route'
import { GET as qaInspectionsGet } from '@/app/api/qa/inspections/route'
import { GET as historyReplayGet } from '@/app/api/import-export/history-replay/route'
import { GET as traceBackwardGet } from '@/app/api/traceability/backward/[deliveryNo]/route'
import { GET as traceForwardGet } from '@/app/api/traceability/forward/[lotNo]/route'

vi.mock('@/lib/db', async () => {
    const { getSharedIntegrationPrisma } = await import('./helpers/in-memory-prisma')
    return { prisma: getSharedIntegrationPrisma() }
})

function makeRequest(
    urlPath: string,
    cookie?: string,
    init?: { method?: string; headers?: HeadersInit; body?: string },
): NextRequest {
    const headers = new Headers(init?.headers)
    if (cookie) {
        headers.set('cookie', cookie)
    }
    return new NextRequest(new URL(urlPath, 'http://localhost:3000'), {
        method: init?.method,
        body: init?.body,
        headers,
    })
}

describe('Integration: 7-Role RBAC, must_change_password Trap & token_version Kickout', () => {
    let users: Record<Role, SeededUserRecord>
    let signCookieForUser: Awaited<ReturnType<typeof resetSharedIntegrationHarness>>['signCookieForUser']

    beforeEach(async () => {
        const ctx = await resetSharedIntegrationHarness()
        users = ctx.users
        signCookieForUser = ctx.signCookieForUser
    })

    it('grants each of the 7 roles access to their permitted API handlers', async () => {
        const adminCookie = await signCookieForUser(users.SUPER_ADMIN)
        const execCookie = await signCookieForUser(users.EXECUTIVE)
        const plannerCookie = await signCookieForUser(users.PLANNER)
        const purchaseCookie = await signCookieForUser(users.PURCHASE)
        const storeCookie = await signCookieForUser(users.STORE)
        const prodCookie = await signCookieForUser(users.PRODUCTION)
        const qaCookie = await signCookieForUser(users.QA)

        const checks: Array<{ name: string; res: Response }> = [
            {
                name: 'SUPER_ADMIN /api/users',
                res: await listUsersGet(makeRequest('/api/users', adminCookie)),
            },
            {
                name: 'SUPER_ADMIN /api/import-export/history-replay',
                res: await historyReplayGet(
                    makeRequest('/api/import-export/history-replay', adminCookie),
                ),
            },
            {
                name: 'EXECUTIVE /api/dashboards/executive',
                res: await execDashboardGet(
                    makeRequest('/api/dashboards/executive', execCookie),
                ),
            },
            {
                name: 'EXECUTIVE /api/dashboards/department/store',
                res: await deptDashboardGet(
                    makeRequest('/api/dashboards/department/store', execCookie),
                    { params: Promise.resolve({ dept: 'store' }) },
                ),
            },
            {
                name: 'PLANNER /api/production-plan/plans',
                res: await plansGet(
                    makeRequest('/api/production-plan/plans', plannerCookie),
                ),
            },
            {
                name: 'PLANNER /api/dashboards/department/planning',
                res: await deptDashboardGet(
                    makeRequest('/api/dashboards/department/planning', plannerCookie),
                    { params: Promise.resolve({ dept: 'planning' }) },
                ),
            },
            {
                name: 'PURCHASE /api/purchase/sales-orders',
                res: await salesOrdersGet(
                    makeRequest('/api/purchase/sales-orders', purchaseCookie),
                ),
            },
            {
                name: 'PURCHASE /api/dashboards/department/purchase',
                res: await deptDashboardGet(
                    makeRequest('/api/dashboards/department/purchase', purchaseCookie),
                    { params: Promise.resolve({ dept: 'purchase' }) },
                ),
            },
            {
                name: 'STORE /api/store/receivings',
                res: await receivingsGet(
                    makeRequest('/api/store/receivings', storeCookie),
                ),
            },
            {
                name: 'STORE /api/dashboards/department/store',
                res: await deptDashboardGet(
                    makeRequest('/api/dashboards/department/store', storeCookie),
                    { params: Promise.resolve({ dept: 'store' }) },
                ),
            },
            {
                name: 'PRODUCTION /api/production/batches',
                res: await batchesGet(
                    makeRequest('/api/production/batches', prodCookie),
                ),
            },
            {
                name: 'PRODUCTION /api/dashboards/department/production',
                res: await deptDashboardGet(
                    makeRequest('/api/dashboards/department/production', prodCookie),
                    { params: Promise.resolve({ dept: 'production' }) },
                ),
            },
            {
                name: 'QA /api/qa/inspections',
                res: await qaInspectionsGet(
                    makeRequest('/api/qa/inspections', qaCookie),
                ),
            },
            {
                name: 'QA /api/dashboards/department/qa',
                res: await deptDashboardGet(
                    makeRequest('/api/dashboards/department/qa', qaCookie),
                    { params: Promise.resolve({ dept: 'qa' }) },
                ),
            },
        ]

        for (const check of checks) {
            expect(check.res.status, check.name).toBe(200)
        }
    })

    it('enforces 403 isolation across PURCHASE, cross-dept dashboards, and /api/users/*', async () => {
        const prisma = getSharedIntegrationPrisma()
        const purchaseCookie = await signCookieForUser(users.PURCHASE)
        const storeCookie = await signCookieForUser(users.STORE)
        const qaCookie = await signCookieForUser(users.QA)
        const prodCookie = await signCookieForUser(users.PRODUCTION)

        // PURCHASE denied production, qa, executive dashboard
        expect(
            (await batchesGet(makeRequest('/api/production/batches', purchaseCookie))).status,
        ).toBe(403)
        expect(
            (await qaInspectionsGet(makeRequest('/api/qa/inspections', purchaseCookie))).status,
        ).toBe(403)
        expect(
            (await execDashboardGet(makeRequest('/api/dashboards/executive', purchaseCookie))).status,
        ).toBe(403)

        // PURCHASE denied internal production/QA keys in traceability, and DN trace is scoped RM_SO_ONLY
        const sampleBatch = await prisma.batch.findFirst({ orderBy: { batchNo: 'asc' } })
        expect(sampleBatch).not.toBeNull()
        const forbiddenTrace = await traceBackwardGet(
            makeRequest(`/api/traceability/backward/${sampleBatch!.batchNo}`, purchaseCookie),
            { params: Promise.resolve({ deliveryNo: sampleBatch!.batchNo }) },
        )
        expect(forbiddenTrace.status).toBe(403)

        const sampleDn = await prisma.delivery.findFirst({
            where: { soNumber: { not: null } },
            orderBy: { deliveryNo: 'asc' },
        })
        expect(sampleDn).not.toBeNull()
        const scopedDnRes = await traceBackwardGet(
            makeRequest(`/api/traceability/backward/${sampleDn!.deliveryNo}`, purchaseCookie),
            { params: Promise.resolve({ deliveryNo: sampleDn!.deliveryNo }) },
        )
        expect(scopedDnRes.status).toBe(200)
        const scopedBody = await scopedDnRes.json()
        expect(scopedBody.data.scopeMode).toBe('RM_SO_ONLY')
        expect(
            scopedBody.data.nodes.every((n: { stage: string }) =>
                ['SUPPLIER', 'RECEIVING', 'SALES_ORDER', 'CUSTOMER'].includes(n.stage),
            ),
        ).toBe(true)

        const forwardSupplierRes = await traceForwardGet(
            makeRequest('/api/traceability/forward/TH-MCY', purchaseCookie),
            { params: Promise.resolve({ lotNo: 'TH-MCY' }) },
        )
        expect(forwardSupplierRes.status).toBe(200)
        const forwardSupplierBody = await forwardSupplierRes.json()
        expect(forwardSupplierBody.data.scopeMode).toBe('RM_SO_ONLY')

        // Cross-department dashboard isolation
        expect(
            (
                await deptDashboardGet(
                    makeRequest('/api/dashboards/department/qa', storeCookie),
                    { params: Promise.resolve({ dept: 'qa' }) },
                )
            ).status,
        ).toBe(403)
        expect(
            (
                await deptDashboardGet(
                    makeRequest('/api/dashboards/department/purchase', qaCookie),
                    { params: Promise.resolve({ dept: 'purchase' }) },
                )
            ).status,
        ).toBe(403)
        expect(
            (
                await deptDashboardGet(
                    makeRequest('/api/dashboards/department/store', prodCookie),
                    { params: Promise.resolve({ dept: 'store' }) },
                )
            ).status,
        ).toBe(403)

        // All 6 non-SUPER_ADMIN roles denied /api/users
        for (const role of [
            Role.EXECUTIVE,
            Role.PLANNER,
            Role.PURCHASE,
            Role.STORE,
            Role.PRODUCTION,
            Role.QA,
        ]) {
            const cookie = await signCookieForUser(users[role])
            const res = await listUsersGet(makeRequest('/api/users', cookie))
            expect(res.status, `Non-SUPER_ADMIN ${role} /api/users`).toBe(403)
        }
    })

    it('enforces must_change_password trap in both middleware and API requirePermission', async () => {
        const prisma = getSharedIntegrationPrisma()
        await prisma.user.update({
            where: { id: users.STORE.id },
            data: { mustChangePassword: true },
        })

        const trappedCookie = await signCookieForUser(users.STORE, {
            mustChangePassword: true,
        })

        // Middleware traps page routes to /change-password
        const pageRes = await middleware(makeRequest('/store', trappedCookie))
        expect(pageRes.status).toBe(307)
        expect(pageRes.headers.get('location')).toContain('/change-password')

        // Middleware traps protected API routes with 403 PASSWORD_CHANGE_REQUIRED
        const mwApiRes = await middleware(
            makeRequest('/api/store/receivings', trappedCookie),
        )
        expect(mwApiRes.status).toBe(403)
        const mwApiBody = await mwApiRes.json()
        expect(mwApiBody.error.code).toBe('PASSWORD_CHANGE_REQUIRED')

        // Middleware allows /change-password and /api/auth/change-password
        const allowedPage = await middleware(
            makeRequest('/change-password', trappedCookie),
        )
        expect(allowedPage.status).toBe(200)

        // API route requirePermission also blocks even if middleware were bypassed
        const directApiRes = await receivingsGet(
            makeRequest('/api/store/receivings', trappedCookie),
        )
        expect(directApiRes.status).toBe(403)
    })

    it('revokes old JWT immediately when SUPER_ADMIN resets user password (token_version += 1)', async () => {
        const prisma = getSharedIntegrationPrisma()
        const adminCookie = await signCookieForUser(users.SUPER_ADMIN)
        const storeOldCookie = await signCookieForUser(users.STORE)
        const storeOldToken = storeOldCookie.replace('mf_session=', '')

        // Old token works before reset
        expect(await resolveActiveSession(storeOldToken)).not.toBeNull()
        const beforeRes = await receivingsGet(
            makeRequest('/api/store/receivings', storeOldCookie),
        )
        expect(beforeRes.status).toBe(200)

        // Admin resets STORE user password
        const resetRes = await resetUserPasswordPost(
            makeRequest(`/api/users/${users.STORE.id}/reset-password`, adminCookie, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ reason: 'E2E security kickout test' }),
            }),
            { params: Promise.resolve({ id: String(users.STORE.id) }) },
        )
        expect(resetRes.status).toBe(200)
        const resetBody = await resetRes.json()
        expect(resetBody.data.user.tokenVersion).toBe(2)
        expect(resetBody.data.user.mustChangePassword).toBe(true)
        expect(typeof resetBody.data.tempPassword).toBe('string')

        // Old JWT now fails resolveActiveSession & protected API returns 401
        expect(await resolveActiveSession(storeOldToken)).toBeNull()
        const afterRes = await receivingsGet(
            makeRequest('/api/store/receivings', storeOldCookie),
        )
        expect(afterRes.status).toBe(401)

        const updatedUser = await prisma.user.findUniqueOrThrow({
            where: { id: users.STORE.id },
        })
        expect(updatedUser.tokenVersion).toBe(2)
        expect(updatedUser.mustChangePassword).toBe(true)
    })
})
