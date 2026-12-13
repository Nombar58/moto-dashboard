import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { AuditAction } from '@prisma/client'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const { mockPrisma, mockTx } = vi.hoisted(() => {
    const tx = {
        user: {
            findUnique: vi.fn(),
            update: vi.fn(),
            create: vi.fn(),
            count: vi.fn(),
        },
        passwordResetRequest: {
            updateMany: vi.fn(),
        },
        auditLog: {
            create: vi.fn(),
        },
    }

    const prismaClient = {
        user: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
            update: vi.fn(),
            create: vi.fn(),
        },
        passwordResetRequest: {
            create: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
        },
        auditLog: {
            create: vi.fn(),
        },
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
            cb(tx),
        ),
    }

    return { mockPrisma: prismaClient, mockTx: tx }
})

vi.mock('@/lib/db', () => ({
    prisma: mockPrisma,
}))

import { middleware } from '@/middleware'
import { POST as loginPost } from '@/app/api/auth/login/route'
import { POST as logoutPost } from '@/app/api/auth/logout/route'
import { GET as meGet } from '@/app/api/auth/me/route'
import { POST as changePasswordPost } from '@/app/api/auth/change-password/route'
import { POST as requestResetPost } from '@/app/api/auth/request-reset/route'
import { GET as profileGet, PATCH as profilePatch } from '@/app/api/profile/route'
import { GET as usersGet, POST as usersPost } from '@/app/api/users/route'
import { PATCH as userPatch, DELETE as userDelete } from '@/app/api/users/[id]/route'
import { POST as resetUserPasswordPost } from '@/app/api/users/[id]/reset-password/route'
import { GET as resetRequestsGet } from '@/app/api/users/reset-requests/route'
import {
    AUTH_COOKIE_NAME,
    signSessionJwt,
    verifySessionJwt,
    type SessionPayload,
} from '@/lib/auth/jwt'
import { hashPassword, verifyPassword } from '@/lib/auth/password'
import { buildLoginRateLimitKey, clearRateLimit } from '@/lib/auth/rate-limit'

function makeNextRequest(
    url: string,
    init?: {
        method?: string
        body?: unknown
        token?: string
        headers?: Record<string, string>
    },
): NextRequest {
    const headers = new Headers(init?.headers)
    if (init?.token) {
        headers.set('cookie', `${AUTH_COOKIE_NAME}=${init.token}`)
    }
    if (init?.body !== undefined && !headers.has('content-type')) {
        headers.set('content-type', 'application/json')
    }
    return new NextRequest(url, {
        method: init?.method ?? 'GET',
        headers,
        body:
            init?.body === undefined
                ? undefined
                : typeof init.body === 'string'
                  ? init.body
                  : JSON.stringify(init.body),
    })
}

interface TestUserRecord {
    id: number
    email: string
    passwordHash: string
    fullName: string
    phone: string | null
    avatarUrl: string | null
    role: string
    department: string
    status: string
    mustChangePassword: boolean
    tokenVersion: number
    lastLoginAt: Date | null
    createdBy: number | null
    createdAt: Date
    updatedAt: Date
    deletedAt: Date | null
}

function makeUserRecord(
    overrides: Partial<TestUserRecord> = {},
): TestUserRecord {
    return {
        id: 10,
        email: 'store@motofood.co.th',
        passwordHash: '$2b$12$placeholderhashvalueplaceholderhashvalue123456',
        fullName: 'Somchai Store',
        phone: '0812345678',
        avatarUrl: null,
        role: 'STORE',
        department: 'STORE',
        status: 'ACTIVE',
        mustChangePassword: false,
        tokenVersion: 1,
        lastLoginAt: null,
        createdBy: 1,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        deletedAt: null,
        ...overrides,
    }
}

function stripPasswordHash(user: TestUserRecord) {
    const { passwordHash: _omit, ...safe } = user
    void _omit
    return safe
}

describe('Next.js Edge Middleware (src/middleware.ts)', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
    })

    afterEach(() => {
        process.env.JWT_SECRET = originalSecret
    })

    it('keeps src/middleware.ts free of db, session, bcryptjs, and runtime @prisma/client imports', () => {
        const source = readFileSync(
            path.resolve(process.cwd(), 'src/middleware.ts'),
            'utf8',
        )
        expect(source).not.toMatch(/from\s+['"]@\/lib\/db['"]/)
        expect(source).not.toMatch(/from\s+['"]@\/lib\/auth\/session['"]/)
        expect(source).not.toMatch(/from\s+['"]bcryptjs['"]/)
        expect(source).not.toMatch(
            /import\s+(?!type\b).*from\s+['"]@prisma\/client['"]/,
        )
    })

    it('allows public paths without session cookie', async () => {
        for (const pathname of [
            '/login',
            '/api/auth/login',
            '/api/auth/logout',
            '/api/auth/request-reset',
        ]) {
            const res = await middleware(
                makeNextRequest(`http://localhost${pathname}`),
            )
            expect(res.status).toBe(200)
            expect(res.headers.get('location')).toBeNull()
        }
    })

    it('redirects unauthenticated page requests (/store) to /login and returns 401 JSON for /api/*', async () => {
        const pageRes = await middleware(makeNextRequest('http://localhost/store'))
        expect(pageRes.status).toBe(307)
        expect(new URL(pageRes.headers.get('location')!).pathname).toBe('/login')

        const apiRes = await middleware(
            makeNextRequest('http://localhost/api/store/receivings'),
        )
        expect(apiRes.status).toBe(401)
        const body = await apiRes.json()
        expect(body).toEqual({
            ok: false,
            error: {
                code: 'UNAUTHORIZED',
                message: expect.any(String),
            },
        })
    })

    it('redirects authenticated mustChangePassword=true on /store to /change-password and blocks non-auth /api/* with 403 PASSWORD_CHANGE_REQUIRED', async () => {
        const token = await signSessionJwt({
            userId: 10,
            email: 'store@motofood.co.th',
            fullName: 'Store User',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: true,
            tokenVersion: 1,
        })

        const storeRes = await middleware(
            makeNextRequest('http://localhost/store', { token }),
        )
        expect(storeRes.status).toBe(307)
        expect(new URL(storeRes.headers.get('location')!).pathname).toBe(
            '/change-password',
        )

        const apiRes = await middleware(
            makeNextRequest('http://localhost/api/store/receivings', { token }),
        )
        expect(apiRes.status).toBe(403)
        expect(await apiRes.json()).toEqual({
            ok: false,
            error: {
                code: 'PASSWORD_CHANGE_REQUIRED',
                message: expect.any(String),
            },
        })

        const changePwPageRes = await middleware(
            makeNextRequest('http://localhost/change-password', { token }),
        )
        expect(changePwPageRes.status).toBe(200)

        const changePwApiRes = await middleware(
            makeNextRequest('http://localhost/api/auth/change-password', {
                method: 'POST',
                token,
            }),
        )
        expect(changePwApiRes.status).toBe(200)
    })

    it('enforces RBAC by role on page and API routes and redirects / to role default route', async () => {
        const purchaseToken = await signSessionJwt({
            userId: 20,
            email: 'purchase@motofood.co.th',
            fullName: 'Purchase User',
            role: 'PURCHASE',
            department: 'PURCHASE',
            mustChangePassword: false,
            tokenVersion: 1,
        })

        const rootRes = await middleware(
            makeNextRequest('http://localhost/', { token: purchaseToken }),
        )
        expect(rootRes.status).toBe(307)
        expect(new URL(rootRes.headers.get('location')!).pathname).toBe(
            '/dashboard/departments/purchase',
        )

        const deniedPage = await middleware(
            makeNextRequest('http://localhost/production', {
                token: purchaseToken,
            }),
        )
        expect(deniedPage.status).toBe(307)
        expect(new URL(deniedPage.headers.get('location')!).pathname).toBe(
            '/dashboard/departments/purchase',
        )

        const deniedApi = await middleware(
            makeNextRequest('http://localhost/api/production/batches', {
                token: purchaseToken,
            }),
        )
        expect(deniedApi.status).toBe(403)
        expect(await deniedApi.json()).toEqual({
            ok: false,
            error: {
                code: 'FORBIDDEN',
                message: expect.any(String),
            },
        })

        const allowedPage = await middleware(
            makeNextRequest('http://localhost/purchase', {
                token: purchaseToken,
            }),
        )
        expect(allowedPage.status).toBe(200)
    })
})

describe('Auth API Routes (/api/auth/*)', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
        vi.clearAllMocks()
        clearRateLimit(
            buildLoginRateLimitKey('198.51.100.10', 'store@motofood.co.th'),
        )
        clearRateLimit(
            buildLoginRateLimitKey('198.51.100.11', 'brute@motofood.co.th'),
        )
    })

    afterEach(() => {
        process.env.JWT_SECRET = originalSecret
    })

    it('POST /api/auth/login authenticates, sets HttpOnly cookie, updates lastLoginAt, and writes LOGIN audit', async () => {
        const passwordHash = await hashPassword('MotoFood#2026')
        const userRecord = makeUserRecord({
            id: 10,
            email: 'store@motofood.co.th',
            passwordHash,
            mustChangePassword: false,
        })
        const updatedSafe = stripPasswordHash({
            ...userRecord,
            lastLoginAt: new Date('2026-12-13T01:40:00.000Z'),
        })

        mockPrisma.user.findUnique.mockResolvedValue(userRecord)
        mockTx.user.update.mockResolvedValue(updatedSafe)
        mockTx.auditLog.create.mockResolvedValue({ id: 1 })

        const res = await loginPost(
            makeNextRequest('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'x-forwarded-for': '198.51.100.10' },
                body: {
                    email: '  Store@MotoFood.co.th ',
                    password: 'MotoFood#2026',
                },
            }),
        )

        expect(res.status).toBe(200)
        const body = await res.json()
        expect(body.ok).toBe(true)
        expect(body.data.redirectTo).toBe('/dashboard/departments/store')
        expect(body.data.user.email).toBe('store@motofood.co.th')
        expect(body.data.user.passwordHash).toBeUndefined()

        const setCookie = res.headers.get('set-cookie') ?? ''
        expect(setCookie).toContain(`${AUTH_COOKIE_NAME}=`)
        expect(setCookie.toLowerCase()).toContain('httponly')
        expect(setCookie.toLowerCase()).toContain('samesite=lax')

        const tokenMatch = setCookie.match(
            new RegExp(`${AUTH_COOKIE_NAME}=([^;]+)`),
        )
        expect(tokenMatch).not.toBeNull()
        const jwtPayload = await verifySessionJwt(tokenMatch![1])
        expect(jwtPayload).toEqual({
            userId: 10,
            email: 'store@motofood.co.th',
            fullName: 'Somchai Store',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: false,
            tokenVersion: 1,
        })

        expect(mockTx.auditLog.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    userId: 10,
                    action: AuditAction.LOGIN,
                    entityType: 'User',
                    entityId: '10',
                    ipAddress: '198.51.100.10',
                }),
            }),
        )
    })

    it('POST /api/auth/login enforces rate limit (429) after 5 failed attempts', async () => {
        const passwordHash = await hashPassword('CorrectPass1')
        mockPrisma.user.findUnique.mockResolvedValue(
            makeUserRecord({
                email: 'brute@motofood.co.th',
                passwordHash,
            }),
        )

        for (let i = 0; i < 5; i++) {
            const failRes = await loginPost(
                makeNextRequest('http://localhost/api/auth/login', {
                    method: 'POST',
                    headers: { 'x-forwarded-for': '198.51.100.11' },
                    body: {
                        email: 'brute@motofood.co.th',
                        password: 'WrongPassword1',
                    },
                }),
            )
            expect(failRes.status).toBe(401)
        }

        const lockedRes = await loginPost(
            makeNextRequest('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'x-forwarded-for': '198.51.100.11' },
                body: {
                    email: 'brute@motofood.co.th',
                    password: 'CorrectPass1',
                },
            }),
        )
        expect(lockedRes.status).toBe(429)
        const body = await lockedRes.json()
        expect(body.ok).toBe(false)
        expect(body.error.code).toBe('RATE_LIMITED')
    })

    it('POST /api/auth/logout clears the session cookie', async () => {
        const res = await logoutPost()
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({
            ok: true,
            data: { loggedOut: true },
        })
        const setCookie = res.headers.get('set-cookie') ?? ''
        expect(setCookie).toContain(`${AUTH_COOKIE_NAME}=`)
        expect(setCookie.toLowerCase()).toContain('max-age=0')
    })

    it('GET /api/auth/me returns active user without passwordHash and rejects revoked tokenVersion', async () => {
        const token = await signSessionJwt({
            userId: 10,
            email: 'store@motofood.co.th',
            fullName: 'Somchai Store',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: true,
            tokenVersion: 1,
        })

        const user = makeUserRecord({ mustChangePassword: true, tokenVersion: 1 })
        mockPrisma.user.findUnique
            .mockResolvedValueOnce(user) // resolveActiveSession
            .mockResolvedValueOnce(stripPasswordHash(user)) // me query

        const okRes = await meGet(
            makeNextRequest('http://localhost/api/auth/me', { token }),
        )
        expect(okRes.status).toBe(200)
        const okBody = await okRes.json()
        expect(okBody.ok).toBe(true)
        expect(okBody.data.user.email).toBe('store@motofood.co.th')
        expect(okBody.data.user.passwordHash).toBeUndefined()
        expect(okBody.data.defaultRoute).toBe('/change-password')

        // Revoked tokenVersion -> 401
        mockPrisma.user.findUnique.mockResolvedValueOnce(
            makeUserRecord({ tokenVersion: 2 }),
        )
        const kickedRes = await meGet(
            makeNextRequest('http://localhost/api/auth/me', { token }),
        )
        expect(kickedRes.status).toBe(401)
    })

    it('POST /api/auth/change-password verifies current password, rejects reuse, hashes new password, clears mustChangePassword, increments tokenVersion, refreshes cookie, and logs CHANGE_PASSWORD', async () => {
        const currentHash = await hashPassword('TempPass#123')
        const user = makeUserRecord({
            id: 10,
            passwordHash: currentHash,
            mustChangePassword: true,
            tokenVersion: 1,
        })
        const token = await signSessionJwt({
            userId: 10,
            email: user.email,
            fullName: user.fullName,
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: true,
            tokenVersion: 1,
        })

        // Reuse rejected
        mockPrisma.user.findUnique.mockResolvedValue(user)
        const reuseRes = await changePasswordPost(
            makeNextRequest('http://localhost/api/auth/change-password', {
                method: 'POST',
                token,
                body: {
                    currentPassword: 'TempPass#123',
                    newPassword: 'TempPass#123',
                },
            }),
        )
        expect(reuseRes.status).toBe(400)

        // Wrong current password rejected
        const wrongCurrentRes = await changePasswordPost(
            makeNextRequest('http://localhost/api/auth/change-password', {
                method: 'POST',
                token,
                body: {
                    currentPassword: 'WrongTemp#999',
                    newPassword: 'NewStrong#999',
                },
            }),
        )
        expect(wrongCurrentRes.status).toBe(400)

        // Valid change succeeds
        const updatedSafe = stripPasswordHash({
            ...user,
            mustChangePassword: false,
            tokenVersion: 2,
        })
        mockTx.user.update.mockResolvedValue(updatedSafe)
        mockTx.auditLog.create.mockResolvedValue({ id: 2 })

        const okRes = await changePasswordPost(
            makeNextRequest('http://localhost/api/auth/change-password', {
                method: 'POST',
                token,
                body: {
                    currentPassword: 'TempPass#123',
                    newPassword: 'NewStrong#999',
                },
            }),
        )
        expect(okRes.status).toBe(200)
        const okBody = await okRes.json()
        expect(okBody.ok).toBe(true)
        expect(okBody.data.user.mustChangePassword).toBe(false)
        expect(okBody.data.user.tokenVersion).toBe(2)
        expect(okBody.data.redirectTo).toBe('/dashboard/departments/store')

        const updateArgs = mockTx.user.update.mock.calls[0][0]
        expect(updateArgs.data.mustChangePassword).toBe(false)
        expect(updateArgs.data.tokenVersion).toEqual({ increment: 1 })
        expect(
            await verifyPassword('NewStrong#999', updateArgs.data.passwordHash),
        ).toBe(true)

        const setCookie = okRes.headers.get('set-cookie') ?? ''
        const newJwtMatch = setCookie.match(
            new RegExp(`${AUTH_COOKIE_NAME}=([^;]+)`),
        )
        expect(newJwtMatch).not.toBeNull()
        const refreshed = await verifySessionJwt(newJwtMatch![1])
        expect(refreshed?.mustChangePassword).toBe(false)
        expect(refreshed?.tokenVersion).toBe(2)

        expect(mockTx.auditLog.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    userId: 10,
                    action: AuditAction.CHANGE_PASSWORD,
                    entityType: 'User',
                    entityId: '10',
                }),
            }),
        )
    })

    it('POST /api/auth/request-reset creates PENDING request for active user and returns generic 200 for unknown email', async () => {
        mockPrisma.user.findUnique.mockResolvedValueOnce(
            makeUserRecord({ id: 10, email: 'store@motofood.co.th' }),
        )
        mockPrisma.passwordResetRequest.create.mockResolvedValue({ id: 1 })

        const res1 = await requestResetPost(
            makeNextRequest('http://localhost/api/auth/request-reset', {
                method: 'POST',
                body: { email: 'Store@MotoFood.co.th' },
            }),
        )
        expect(res1.status).toBe(200)
        expect(mockPrisma.passwordResetRequest.create).toHaveBeenCalledWith({
            data: {
                userId: 10,
                requestedEmail: 'store@motofood.co.th',
                status: 'PENDING',
            },
        })

        mockPrisma.user.findUnique.mockResolvedValueOnce(null)
        const res2 = await requestResetPost(
            makeNextRequest('http://localhost/api/auth/request-reset', {
                method: 'POST',
                body: { email: 'nobody@motofood.co.th' },
            }),
        )
        expect(res2.status).toBe(200)
        expect(mockPrisma.passwordResetRequest.create).toHaveBeenCalledTimes(1)
    })
})

describe('Profile API Routes (/api/profile)', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
        vi.clearAllMocks()
    })

    afterEach(() => {
        process.env.JWT_SECRET = originalSecret
    })

    it('PATCH /api/profile rejects role/department/status/mustChangePassword and updates only whitelisted fields', async () => {
        const payload: SessionPayload = {
            userId: 10,
            email: 'store@motofood.co.th',
            fullName: 'Somchai Store',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: false,
            tokenVersion: 1,
        }
        const token = await signSessionJwt(payload)
        const activeUser = makeUserRecord()

        mockPrisma.user.findUnique.mockResolvedValue(activeUser)

        const escalationRes = await profilePatch(
            makeNextRequest('http://localhost/api/profile', {
                method: 'PATCH',
                token,
                body: {
                    fullName: 'Hacked Admin',
                    role: 'SUPER_ADMIN',
                    status: 'INACTIVE',
                    department: 'ALL',
                },
            }),
        )
        expect(escalationRes.status).toBe(400)
        expect(mockTx.user.update).not.toHaveBeenCalled()

        const updatedUser = stripPasswordHash({
            ...activeUser,
            fullName: 'Somchai Updated',
            phone: '0899999999',
        })
        mockTx.user.findUnique.mockResolvedValue(stripPasswordHash(activeUser))
        mockTx.user.update.mockResolvedValue(updatedUser)
        mockTx.auditLog.create.mockResolvedValue({ id: 5 })

        const okRes = await profilePatch(
            makeNextRequest('http://localhost/api/profile', {
                method: 'PATCH',
                token,
                body: {
                    fullName: 'Somchai Updated',
                    phone: '0899999999',
                },
            }),
        )
        expect(okRes.status).toBe(200)
        const okBody = await okRes.json()
        expect(okBody.ok).toBe(true)
        expect(okBody.data.fullName).toBe('Somchai Updated')
        expect(mockTx.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 10 },
                data: {
                    fullName: 'Somchai Updated',
                    phone: '0899999999',
                },
            }),
        )
        expect(mockTx.auditLog.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    action: AuditAction.UPDATE,
                    entityType: 'User',
                    entityId: '10',
                }),
            }),
        )
    })

    it('GET /api/profile returns 403 when mustChangePassword=true and 200 otherwise', async () => {
        const mustChangeToken = await signSessionJwt({
            userId: 10,
            email: 'store@motofood.co.th',
            fullName: 'Somchai Store',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: true,
            tokenVersion: 1,
        })
        mockPrisma.user.findUnique.mockResolvedValue(
            makeUserRecord({ mustChangePassword: true }),
        )
        const blocked = await profileGet(
            makeNextRequest('http://localhost/api/profile', {
                token: mustChangeToken,
            }),
        )
        expect(blocked.status).toBe(403)

        const normalToken = await signSessionJwt({
            userId: 10,
            email: 'store@motofood.co.th',
            fullName: 'Somchai Store',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: false,
            tokenVersion: 1,
        })
        const activeUser = makeUserRecord()
        mockPrisma.user.findUnique
            .mockResolvedValueOnce(activeUser)
            .mockResolvedValueOnce(stripPasswordHash(activeUser))

        const okRes = await profileGet(
            makeNextRequest('http://localhost/api/profile', {
                token: normalToken,
            }),
        )
        expect(okRes.status).toBe(200)
        const body = await okRes.json()
        expect(body.ok).toBe(true)
        expect(body.data.email).toBe('store@motofood.co.th')
        expect(body.data.passwordHash).toBeUndefined()
    })
})

describe('User Admin API Routes (/api/users/*)', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
        vi.clearAllMocks()
    })

    afterEach(() => {
        process.env.JWT_SECRET = originalSecret
    })

    async function mockAdminSession(adminId = 1) {
        const admin = makeUserRecord({
            id: adminId,
            email: 'admin@motofood.co.th',
            fullName: 'Super Admin',
            role: 'SUPER_ADMIN',
            department: 'ALL',
            tokenVersion: 1,
        })
        const token = await signSessionJwt({
            userId: admin.id,
            email: admin.email,
            fullName: admin.fullName,
            role: 'SUPER_ADMIN',
            department: 'ALL',
            mustChangePassword: false,
            tokenVersion: 1,
        })
        mockPrisma.user.findUnique.mockResolvedValueOnce(admin)
        return { admin, token }
    }

    it('rejects non-SUPER_ADMIN roles with 403 FORBIDDEN across /api/users/*', async () => {
        const execToken = await signSessionJwt({
            userId: 2,
            email: 'exec@motofood.co.th',
            fullName: 'Executive',
            role: 'EXECUTIVE',
            department: 'EXECUTIVE',
            mustChangePassword: false,
            tokenVersion: 1,
        })
        mockPrisma.user.findUnique.mockResolvedValue(
            makeUserRecord({
                id: 2,
                email: 'exec@motofood.co.th',
                role: 'EXECUTIVE',
                department: 'EXECUTIVE',
            }),
        )

        const listRes = await usersGet(
            makeNextRequest('http://localhost/api/users', { token: execToken }),
        )
        expect(listRes.status).toBe(403)

        const createRes = await usersPost(
            makeNextRequest('http://localhost/api/users', {
                method: 'POST',
                token: execToken,
                body: {
                    email: 'new@motofood.co.th',
                    fullName: 'New User',
                    role: 'QA',
                },
            }),
        )
        expect(createRes.status).toBe(403)

        const resetReqRes = await resetRequestsGet(
            makeNextRequest('http://localhost/api/users/reset-requests', {
                token: execToken,
            }),
        )
        expect(resetReqRes.status).toBe(403)
    })

    it('POST /api/users creates user with mustChangePassword=true, 12-char tempPassword, and CREATE audit log', async () => {
        const { token } = await mockAdminSession(1)
        mockPrisma.user.findUnique.mockResolvedValueOnce(null) // duplicate check

        const createdUser = stripPasswordHash(
            makeUserRecord({
                id: 33,
                email: 'qa.new@motofood.co.th',
                fullName: 'New QA',
                role: 'QA',
                department: 'QA',
                mustChangePassword: true,
                tokenVersion: 1,
                createdBy: 1,
            }),
        )
        mockTx.user.create.mockResolvedValue(createdUser)
        mockTx.auditLog.create.mockResolvedValue({ id: 10 })

        const res = await usersPost(
            makeNextRequest('http://localhost/api/users', {
                method: 'POST',
                token,
                body: {
                    email: 'QA.New@MotoFood.co.th',
                    fullName: 'New QA',
                    role: 'QA',
                },
            }),
        )

        expect(res.status).toBe(201)
        const body = await res.json()
        expect(body.ok).toBe(true)
        expect(body.data.user.email).toBe('qa.new@motofood.co.th')
        expect(body.data.user.mustChangePassword).toBe(true)
        expect(body.data.tempPassword).toHaveLength(12)

        const createArgs = mockTx.user.create.mock.calls[0][0]
        expect(createArgs.data.mustChangePassword).toBe(true)
        expect(createArgs.data.department).toBe('QA')
        expect(
            await verifyPassword(
                body.data.tempPassword,
                createArgs.data.passwordHash,
            ),
        ).toBe(true)
    })

    it('DELETE /api/users/[id] rejects self-deletion (400), rejects last SUPER_ADMIN (409), and soft-deletes otherwise', async () => {
        // 1. Self-deletion -> 400
        const { token: t1 } = await mockAdminSession(1)
        const selfRes = await userDelete(
            makeNextRequest('http://localhost/api/users/1', {
                method: 'DELETE',
                token: t1,
            }),
            { params: Promise.resolve({ id: '1' }) },
        )
        expect(selfRes.status).toBe(400)
        expect(mockTx.user.update).not.toHaveBeenCalled()

        // 2. Deleting last active SUPER_ADMIN -> 409
        const { token: t2 } = await mockAdminSession(1)
        mockTx.user.findUnique.mockResolvedValueOnce(
            stripPasswordHash(
                makeUserRecord({
                    id: 2,
                    email: 'admin2@motofood.co.th',
                    role: 'SUPER_ADMIN',
                    department: 'ALL',
                }),
            ),
        )
        mockTx.user.count.mockResolvedValueOnce(0)
        const lastAdminRes = await userDelete(
            makeNextRequest('http://localhost/api/users/2', {
                method: 'DELETE',
                token: t2,
            }),
            { params: Promise.resolve({ id: '2' }) },
        )
        expect(lastAdminRes.status).toBe(409)
        expect(mockTx.user.update).not.toHaveBeenCalled()

        // 3. Soft-delete non-last user -> 200
        const { token: t3 } = await mockAdminSession(1)
        const target = stripPasswordHash(
            makeUserRecord({
                id: 15,
                email: 'qa@motofood.co.th',
                role: 'QA',
                department: 'QA',
            }),
        )
        mockTx.user.findUnique.mockResolvedValueOnce(target)
        mockTx.user.update.mockResolvedValueOnce({
            ...target,
            status: 'DELETED',
            deletedAt: new Date('2026-12-13T02:00:00.000Z'),
            tokenVersion: 2,
        })
        mockTx.auditLog.create.mockResolvedValueOnce({ id: 20 })

        const okRes = await userDelete(
            makeNextRequest('http://localhost/api/users/15', {
                method: 'DELETE',
                token: t3,
                body: { reason: 'Employee resigned' },
            }),
            { params: Promise.resolve({ id: '15' }) },
        )
        expect(okRes.status).toBe(200)
        const okBody = await okRes.json()
        expect(okBody.ok).toBe(true)
        expect(okBody.data.status).toBe('DELETED')
        expect(okBody.data.deletedAt).toBeTruthy()
        expect(mockTx.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 15 },
                data: expect.objectContaining({
                    status: 'DELETED',
                    deletedAt: expect.any(Date),
                    tokenVersion: { increment: 1 },
                }),
            }),
        )
        expect(mockTx.auditLog.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    action: AuditAction.DELETE,
                    entityType: 'User',
                    entityId: '15',
                    reason: 'Employee resigned',
                }),
            }),
        )
    })

    it('POST /api/users/[id]/reset-password returns 12-char tempPassword once, hashes cost 12, sets mustChangePassword=true, increments tokenVersion, completes PENDING reset requests, and writes RESET_PASSWORD audit', async () => {
        const { token } = await mockAdminSession(1)
        const target = stripPasswordHash(
            makeUserRecord({
                id: 10,
                mustChangePassword: false,
                tokenVersion: 3,
            }),
        )
        mockPrisma.user.findUnique.mockResolvedValueOnce(target)
        mockTx.user.update.mockResolvedValueOnce({
            ...target,
            mustChangePassword: true,
            tokenVersion: 4,
        })
        mockTx.passwordResetRequest.updateMany.mockResolvedValueOnce({
            count: 1,
        })
        mockTx.auditLog.create.mockResolvedValueOnce({ id: 30 })

        const res = await resetUserPasswordPost(
            makeNextRequest('http://localhost/api/users/10/reset-password', {
                method: 'POST',
                token,
                body: { reason: 'User forgot password' },
            }),
            { params: Promise.resolve({ id: '10' }) },
        )

        expect(res.status).toBe(200)
        const body = await res.json()
        expect(body.ok).toBe(true)
        expect(body.data.tempPassword).toHaveLength(12)
        expect(body.data.user.mustChangePassword).toBe(true)
        expect(body.data.user.tokenVersion).toBe(4)

        const updateArgs = mockTx.user.update.mock.calls[0][0]
        expect(updateArgs.data.passwordHash).toMatch(/^\$2[aby]\$12\$/)
        expect(
            await verifyPassword(
                body.data.tempPassword,
                updateArgs.data.passwordHash,
            ),
        ).toBe(true)
        expect(updateArgs.data.mustChangePassword).toBe(true)
        expect(updateArgs.data.tokenVersion).toEqual({ increment: 1 })

        expect(mockTx.passwordResetRequest.updateMany).toHaveBeenCalledWith({
            where: { userId: 10, status: 'PENDING' },
            data: {
                status: 'COMPLETED',
                resolvedBy: 1,
                resolvedAt: expect.any(Date),
            },
        })

        expect(mockTx.auditLog.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    userId: 1,
                    action: AuditAction.RESET_PASSWORD,
                    entityType: 'User',
                    entityId: '10',
                }),
            }),
        )
    })

    it('PATCH /api/users/[id] updates role/status and guards against demoting/deactivating last SUPER_ADMIN', async () => {
        const { token: t1 } = await mockAdminSession(1)
        const targetAdmin = stripPasswordHash(
            makeUserRecord({
                id: 2,
                email: 'admin2@motofood.co.th',
                role: 'SUPER_ADMIN',
                department: 'ALL',
            }),
        )
        mockTx.user.findUnique.mockResolvedValueOnce(targetAdmin)
        mockTx.user.count.mockResolvedValueOnce(0)

        const conflictRes = await userPatch(
            makeNextRequest('http://localhost/api/users/2', {
                method: 'PATCH',
                token: t1,
                body: { role: 'EXECUTIVE' },
            }),
            { params: Promise.resolve({ id: '2' }) },
        )
        expect(conflictRes.status).toBe(409)

        const { token: t2 } = await mockAdminSession(1)
        const storeTarget = stripPasswordHash(makeUserRecord({ id: 10 }))
        mockTx.user.findUnique.mockResolvedValueOnce(storeTarget)
        mockTx.user.update.mockResolvedValueOnce({
            ...storeTarget,
            role: 'QA',
            department: 'QA',
            tokenVersion: 2,
        })
        mockTx.auditLog.create.mockResolvedValueOnce({ id: 31 })

        const okRes = await userPatch(
            makeNextRequest('http://localhost/api/users/10', {
                method: 'PATCH',
                token: t2,
                body: { role: 'QA', department: 'QA' },
            }),
            { params: Promise.resolve({ id: '10' }) },
        )
        expect(okRes.status).toBe(200)
        const okBody = await okRes.json()
        expect(okBody.ok).toBe(true)
        expect(okBody.data.role).toBe('QA')
    })

    it('GET /api/users and GET /api/users/reset-requests return paginated lists for SUPER_ADMIN', async () => {
        const { token: t1 } = await mockAdminSession(1)
        mockPrisma.user.findMany.mockResolvedValueOnce([
            stripPasswordHash(makeUserRecord({ id: 10 })),
        ])
        mockPrisma.user.count.mockResolvedValueOnce(1)

        const usersRes = await usersGet(
            makeNextRequest('http://localhost/api/users?page=1&pageSize=20', {
                token: t1,
            }),
        )
        expect(usersRes.status).toBe(200)
        const usersBody = await usersRes.json()
        expect(usersBody.ok).toBe(true)
        expect(usersBody.data).toHaveLength(1)
        expect(usersBody.meta).toEqual({ page: 1, pageSize: 20, total: 1 })

        const { token: t2 } = await mockAdminSession(1)
        mockPrisma.passwordResetRequest.findMany.mockResolvedValueOnce([
            {
                id: 1,
                userId: 10,
                requestedEmail: 'store@motofood.co.th',
                status: 'PENDING',
                resolvedBy: null,
                resolvedAt: null,
                createdAt: new Date('2026-12-13T01:00:00.000Z'),
                user: {
                    id: 10,
                    email: 'store@motofood.co.th',
                    fullName: 'Somchai Store',
                    role: 'STORE',
                    department: 'STORE',
                    status: 'ACTIVE',
                },
                resolver: null,
            },
        ])
        mockPrisma.passwordResetRequest.count.mockResolvedValueOnce(1)

        const reqsRes = await resetRequestsGet(
            makeNextRequest(
                'http://localhost/api/users/reset-requests?status=PENDING',
                { token: t2 },
            ),
        )
        expect(reqsRes.status).toBe(200)
        const reqsBody = await reqsRes.json()
        expect(reqsBody.ok).toBe(true)
        expect(reqsBody.data).toHaveLength(1)
        expect(reqsBody.meta).toEqual({ page: 1, pageSize: 20, total: 1 })
    })
})
