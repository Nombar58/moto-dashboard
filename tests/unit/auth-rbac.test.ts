import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Role } from '@prisma/client'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

const { mockFindUnique } = vi.hoisted(() => ({
    mockFindUnique: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
    prisma: {
        user: {
            findUnique: mockFindUnique,
        },
    },
}))

import {
    hashPassword,
    verifyPassword,
    generateTempPassword,
    validateNewPassword,
} from '@/lib/auth/password'
import {
    AUTH_COOKIE_NAME,
    signSessionJwt,
    verifySessionJwt,
    type SessionPayload,
} from '@/lib/auth/jwt'
import {
    checkRateLimit,
    recordLoginFailure,
    clearRateLimit,
    buildLoginRateLimitKey,
} from '@/lib/auth/rate-limit'
import {
    hasPermission,
    requirePermission,
    canAccessPath,
    getDefaultRouteForRole,
    type ErpResource,
    type PermissionAction,
} from '@/lib/auth/rbac'
import {
    resolveActiveSession,
    requireActiveSession,
    type ActiveSession,
} from '@/lib/auth/session'
import {
    apiOk,
    apiError,
    handleApiError,
    ForbiddenError,
    UnauthorizedError,
} from '@/lib/api/response'

describe('Auth Password Policy & Bcrypt Crypto', () => {
    it('hashes and verifies passwords using bcrypt cost 12', async () => {
        const hash = await hashPassword('MotoFood#2026')
        expect(hash).toMatch(/^\$2[aby]\$12\$/)
        expect(await verifyPassword('MotoFood#2026', hash)).toBe(true)
        expect(await verifyPassword('WrongPass#2026', hash)).toBe(false)
    })

    it('generates 12-char CSPRNG temporary password containing upper, lower, digit, and symbol', () => {
        const pw1 = generateTempPassword(12)
        const pw2 = generateTempPassword()

        expect(pw1).toHaveLength(12)
        expect(pw2).toHaveLength(12)
        expect(pw1).not.toBe(pw2)

        for (const pw of [pw1, pw2]) {
            expect(pw).toMatch(/[A-Z]/)
            expect(pw).toMatch(/[a-z]/)
            expect(pw).toMatch(/[0-9]/)
            expect(pw).toMatch(/[^A-Za-z0-9]/)
        }
    })

    it('validates new password policy and rejects weak or reused passwords', () => {
        expect(validateNewPassword('Ab1cdef').valid).toBe(false)
        expect(validateNewPassword('lowercase1').valid).toBe(false)
        expect(validateNewPassword('UPPERCASE1').valid).toBe(false)
        expect(validateNewPassword('NoDigitsHere').valid).toBe(false)
        expect(validateNewPassword('TempPass1', 'TempPass1').valid).toBe(false)

        expect(validateNewPassword('NewStrong1', 'TempPass1')).toEqual({
            valid: true,
        })
        expect(validateNewPassword('NewStrong!1', 'TempPass#1')).toEqual({
            valid: true,
        })
    })
})

describe('JWT Session Sign & Verify', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
    })

    afterEach(() => {
        process.env.JWT_SECRET = originalSecret
    })

    it('uses mf_session cookie name and round-trips SessionPayload', async () => {
        expect(AUTH_COOKIE_NAME).toBe('mf_session')

        const payload: SessionPayload = {
            userId: 42,
            email: 'qa@motofood.co.th',
            fullName: 'Somchai QA',
            role: 'QA',
            department: 'QA',
            mustChangePassword: false,
            tokenVersion: 3,
        }

        const token = await signSessionJwt(payload)
        expect(typeof token).toBe('string')
        expect(token.split('.')).toHaveLength(3)

        const decoded = await verifySessionJwt(token)
        expect(decoded).toEqual(payload)
    })

    it('returns null for tampered, malformed, or expired JWTs', async () => {
        const payload: SessionPayload = {
            userId: 1,
            email: 'admin@motofood.co.th',
            fullName: 'Super Admin',
            role: 'SUPER_ADMIN',
            department: 'ALL',
            mustChangePassword: true,
            tokenVersion: 1,
        }

        const token = await signSessionJwt(payload)
        const parts = token.split('.')
        const tampered = `${parts[0]}.${parts[1]}.invalid_signature`

        expect(await verifySessionJwt(tampered)).toBeNull()
        expect(await verifySessionJwt('not-a-jwt')).toBeNull()
        expect(await verifySessionJwt('')).toBeNull()

        const expiredToken = await signSessionJwt(payload, '0s')
        await new Promise((r) => setTimeout(r, 20))
        expect(await verifySessionJwt(expiredToken)).toBeNull()
    })
})

describe('Login Rate Limiter', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-12-13T08:00:00.000Z'))
    })

    afterEach(() => {
        clearRateLimit(buildLoginRateLimitKey('10.0.0.1', 'user@motofood.co.th'))
        clearRateLimit(buildLoginRateLimitKey('10.0.0.2', 'other@motofood.co.th'))
        vi.useRealTimers()
    })

    it('allows 5 attempts, locks on the 6th attempt within 15m, and unlocks after 15m or clear', () => {
        const key = buildLoginRateLimitKey('10.0.0.1', 'User@MotoFood.co.th')
        const otherKey = buildLoginRateLimitKey('10.0.0.2', 'other@motofood.co.th')

        for (let i = 0; i < 5; i++) {
            expect(checkRateLimit(key).allowed).toBe(true)
            recordLoginFailure(key)
        }

        // 6th attempt is locked
        const locked = checkRateLimit(key)
        expect(locked.allowed).toBe(false)
        expect(locked.retryAfterSec).toBeGreaterThan(0)
        expect(locked.retryAfterSec).toBeLessThanOrEqual(15 * 60)

        // Independent key remains unaffected
        expect(checkRateLimit(otherKey).allowed).toBe(true)

        // Still locked at 14m59s
        vi.advanceTimersByTime(14 * 60 * 1000 + 59 * 1000)
        expect(checkRateLimit(key).allowed).toBe(false)

        // Unlocks after 15m passes
        vi.advanceTimersByTime(2000)
        expect(checkRateLimit(key).allowed).toBe(true)

        // clearRateLimit resets active lockout immediately
        for (let i = 0; i < 6; i++) {
            recordLoginFailure(key)
        }
        expect(checkRateLimit(key).allowed).toBe(false)
        clearRateLimit(key)
        expect(checkRateLimit(key).allowed).toBe(true)
    })
})

describe('7-Role RBAC Permission Matrix', () => {
    const ALL_RESOURCES: ErpResource[] = [
        'exec_dashboard',
        'dept_dashboard',
        'production_plan',
        'purchase',
        'store',
        'production',
        'qa',
        'calibration',
        'traceability',
        'admin_users',
        'profile',
        'import_export',
    ]

    const EXPECTED_MATRIX: Record<
        Role,
        Record<ErpResource, PermissionAction[]>
    > = {
        SUPER_ADMIN: {
            exec_dashboard: ['read', 'export'],
            dept_dashboard: ['read', 'export'],
            production_plan: ['read', 'write', 'export'],
            purchase: ['read', 'write', 'export'],
            store: ['read', 'write', 'export'],
            production: ['read', 'write', 'export'],
            qa: ['read', 'write', 'export'],
            calibration: ['read', 'write', 'export'],
            traceability: ['read', 'export'],
            admin_users: ['read', 'write'],
            profile: ['read', 'write'],
            import_export: ['read', 'write', 'export'],
        },
        EXECUTIVE: {
            exec_dashboard: ['read', 'export'],
            dept_dashboard: ['read', 'export'],
            production_plan: ['read', 'export'],
            purchase: ['read', 'export'],
            store: ['read', 'export'],
            production: ['read', 'export'],
            qa: ['read', 'export'],
            calibration: ['read', 'export'],
            traceability: ['read', 'export'],
            admin_users: [],
            profile: ['read', 'write'],
            import_export: ['read', 'export'],
        },
        PLANNER: {
            exec_dashboard: ['read'],
            dept_dashboard: ['read'],
            production_plan: ['read', 'write', 'export'],
            purchase: ['read'],
            store: ['read'],
            production: ['read'],
            qa: ['read'],
            calibration: ['read'],
            traceability: ['read', 'export'],
            admin_users: [],
            profile: ['read', 'write'],
            import_export: [],
        },
        PURCHASE: {
            exec_dashboard: [],
            dept_dashboard: ['read'],
            production_plan: ['read'],
            purchase: ['read', 'write', 'export'],
            store: ['read'],
            production: [],
            qa: [],
            calibration: ['read'],
            traceability: ['read'],
            admin_users: [],
            profile: ['read', 'write'],
            import_export: [],
        },
        STORE: {
            exec_dashboard: [],
            dept_dashboard: ['read'],
            production_plan: ['read'],
            purchase: ['read'],
            store: ['read', 'write', 'export'],
            production: ['read'],
            qa: ['read'],
            calibration: ['read'],
            traceability: ['read', 'export'],
            admin_users: [],
            profile: ['read', 'write'],
            import_export: [],
        },
        PRODUCTION: {
            exec_dashboard: [],
            dept_dashboard: ['read'],
            production_plan: ['read'],
            purchase: [],
            store: ['read'],
            production: ['read', 'write', 'export'],
            qa: ['read'],
            calibration: ['read', 'write', 'export'],
            traceability: ['read', 'export'],
            admin_users: [],
            profile: ['read', 'write'],
            import_export: [],
        },
        QA: {
            exec_dashboard: [],
            dept_dashboard: ['read'],
            production_plan: [],
            purchase: [],
            store: ['read'],
            production: ['read'],
            qa: ['read', 'write', 'export'],
            calibration: ['read', 'write', 'export'],
            traceability: ['read', 'export'],
            admin_users: [],
            profile: ['read', 'write'],
            import_export: [],
        },
    }

    it('enforces the exact SPEC §2.2 7-role permission matrix', () => {
        const actions: PermissionAction[] = ['read', 'write', 'export']

        for (const [role, resourceMap] of Object.entries(EXPECTED_MATRIX) as Array<
            [Role, Record<ErpResource, PermissionAction[]>]
        >) {
            for (const resource of ALL_RESOURCES) {
                for (const action of actions) {
                    const expected = resourceMap[resource].includes(action)
                    expect(hasPermission(role, resource, action)).toBe(expected)
                }
            }
        }
    })

    it('requirePermission enforces role access and throws ForbiddenError on denial', () => {
        const makeSession = (
            role: Role,
            mustChangePassword = false,
        ): ActiveSession => ({
            userId: 1,
            email: `${role.toLowerCase()}@motofood.co.th`,
            fullName: role,
            role,
            department: role === 'SUPER_ADMIN' ? 'ALL' : role,
            mustChangePassword,
            tokenVersion: 1,
        })

        expect(() =>
            requirePermission(makeSession('QA'), 'qa', 'write'),
        ).not.toThrow()
        expect(() =>
            requirePermission(makeSession('QA'), 'calibration', 'write'),
        ).not.toThrow()
        expect(() =>
            requirePermission(makeSession('PRODUCTION'), 'calibration', 'write'),
        ).not.toThrow()
        expect(() =>
            requirePermission(makeSession('SUPER_ADMIN'), 'calibration', 'write'),
        ).not.toThrow()
        expect(() =>
            requirePermission(makeSession('STORE'), 'calibration', 'write'),
        ).toThrow(ForbiddenError)
        expect(() =>
            requirePermission(makeSession('EXECUTIVE'), 'calibration', 'write'),
        ).toThrow(ForbiddenError)
        expect(() =>
            requirePermission(makeSession('PURCHASE'), 'calibration', 'write'),
        ).toThrow(ForbiddenError)
        expect(() =>
            requirePermission(makeSession('PLANNER'), 'calibration', 'write'),
        ).toThrow(ForbiddenError)
        expect(() =>
            requirePermission(makeSession('QA'), 'store', 'read'),
        ).not.toThrow()
        expect(() =>
            requirePermission(makeSession('SUPER_ADMIN'), 'admin_users', 'write'),
        ).not.toThrow()

        expect(() =>
            requirePermission(makeSession('PURCHASE'), 'production', 'read'),
        ).toThrow(ForbiddenError)
        expect(() =>
            requirePermission(makeSession('PURCHASE'), 'qa', 'read'),
        ).toThrow(ForbiddenError)
        expect(() =>
            requirePermission(makeSession('PURCHASE'), 'admin_users', 'read'),
        ).toThrow(ForbiddenError)
        expect(() =>
            requirePermission(makeSession('EXECUTIVE'), 'store', 'write'),
        ).toThrow(ForbiddenError)

        // Users with mustChangePassword=true cannot access operational resources
        expect(() =>
            requirePermission(makeSession('QA', true), 'qa', 'read'),
        ).toThrow(ForbiddenError)
    })

    it('resolves default route and enforces path/department access per role', () => {
        expect(getDefaultRouteForRole('SUPER_ADMIN', 'ALL')).toBe(
            '/dashboard/executive',
        )
        expect(getDefaultRouteForRole('EXECUTIVE', 'EXECUTIVE')).toBe(
            '/dashboard/executive',
        )
        expect(getDefaultRouteForRole('PLANNER', 'PLANNING')).toBe(
            '/dashboard/departments/planning',
        )
        expect(getDefaultRouteForRole('PURCHASE', 'PURCHASE')).toBe(
            '/dashboard/departments/purchase',
        )
        expect(getDefaultRouteForRole('STORE', 'STORE')).toBe(
            '/dashboard/departments/store',
        )
        expect(getDefaultRouteForRole('PRODUCTION', 'PRODUCTION')).toBe(
            '/dashboard/departments/production',
        )
        expect(getDefaultRouteForRole('QA', 'QA')).toBe(
            '/dashboard/departments/qa',
        )

        expect(canAccessPath('SUPER_ADMIN', '/admin/users')).toBe(true)
        expect(canAccessPath('EXECUTIVE', '/admin/users')).toBe(false)
        expect(canAccessPath('PURCHASE', '/production')).toBe(false)
        expect(canAccessPath('PURCHASE', '/qa')).toBe(false)
        expect(canAccessPath('QA', '/qa')).toBe(true)
        expect(canAccessPath('QA', '/store')).toBe(true)
        expect(canAccessPath('QA', '/purchase')).toBe(false)
        expect(canAccessPath('PURCHASE', '/calibration')).toBe(true)
        expect(canAccessPath('STORE', '/calibration')).toBe(true)
        expect(canAccessPath('PRODUCTION', '/calibration')).toBe(true)
        expect(canAccessPath('QA', '/calibration')).toBe(true)
        expect(canAccessPath('PLANNER', '/calibration')).toBe(true)
        expect(canAccessPath('EXECUTIVE', '/calibration')).toBe(true)
        expect(canAccessPath('SUPER_ADMIN', '/calibration')).toBe(true)

        // Department dashboard scoping
        expect(
            canAccessPath('SUPER_ADMIN', '/dashboard/departments/store', 'ALL'),
        ).toBe(true)
        expect(
            canAccessPath('EXECUTIVE', '/dashboard/departments/qa', 'EXECUTIVE'),
        ).toBe(true)
        expect(
            canAccessPath('STORE', '/dashboard/departments/store', 'STORE'),
        ).toBe(true)
        expect(
            canAccessPath('STORE', '/dashboard/departments/qa', 'STORE'),
        ).toBe(false)
        expect(
            canAccessPath(
                'PLANNER',
                '/dashboard/departments/planning',
                'PLANNING',
            ),
        ).toBe(true)
    })
})

describe('DB-backed Active Session Resolution', () => {
    const originalSecret = process.env.JWT_SECRET

    beforeEach(() => {
        process.env.JWT_SECRET =
            'test-jwt-secret-64-chars-0123456789abcdef0123456789abcdef0123'
        mockFindUnique.mockReset()
    })

    afterEach(() => {
        process.env.JWT_SECRET = originalSecret
    })

    it('returns ActiveSession when user is ACTIVE and tokenVersion matches', async () => {
        const token = await signSessionJwt({
            userId: 5,
            email: 'store@motofood.co.th',
            fullName: 'Store User',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: false,
            tokenVersion: 2,
        })

        mockFindUnique.mockResolvedValue({
            id: 5,
            email: 'store@motofood.co.th',
            fullName: 'Store User',
            role: 'STORE',
            department: 'STORE',
            status: 'ACTIVE',
            mustChangePassword: false,
            tokenVersion: 2,
            deletedAt: null,
        })

        const session = await resolveActiveSession(token)
        expect(session).toEqual({
            userId: 5,
            email: 'store@motofood.co.th',
            fullName: 'Store User',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: false,
            tokenVersion: 2,
        })
    })

    it('returns null when user.tokenVersion !== jwt.tokenVersion (session kicked)', async () => {
        const token = await signSessionJwt({
            userId: 5,
            email: 'store@motofood.co.th',
            fullName: 'Store User',
            role: 'STORE',
            department: 'STORE',
            mustChangePassword: false,
            tokenVersion: 1,
        })

        mockFindUnique.mockResolvedValue({
            id: 5,
            email: 'store@motofood.co.th',
            fullName: 'Store User',
            role: 'STORE',
            department: 'STORE',
            status: 'ACTIVE',
            mustChangePassword: true,
            tokenVersion: 2,
            deletedAt: null,
        })

        expect(await resolveActiveSession(token)).toBeNull()
    })

    it('returns null when user is INACTIVE or DELETED, and requireActiveSession throws UnauthorizedError', async () => {
        const token = await signSessionJwt({
            userId: 9,
            email: 'deleted@motofood.co.th',
            fullName: 'Deleted User',
            role: 'PURCHASE',
            department: 'PURCHASE',
            mustChangePassword: false,
            tokenVersion: 1,
        })

        mockFindUnique.mockResolvedValue({
            id: 9,
            email: 'deleted@motofood.co.th',
            fullName: 'Deleted User',
            role: 'PURCHASE',
            department: 'PURCHASE',
            status: 'DELETED',
            mustChangePassword: false,
            tokenVersion: 1,
            deletedAt: new Date(),
        })

        expect(await resolveActiveSession(token)).toBeNull()

        const req = new Request('http://localhost/api/store/receivings', {
            headers: {
                cookie: `${AUTH_COOKIE_NAME}=${token}`,
            },
        })
        await expect(requireActiveSession(req)).rejects.toThrow(
            UnauthorizedError,
        )
    })
})

describe('API Response Envelope Helpers', () => {
    it('formats apiOk, apiError, and handleApiError envelopes per SPEC §5', async () => {
        const okRes = apiOk({ id: 1 }, { page: 1, pageSize: 20, total: 1 })
        expect(okRes.status).toBe(200)
        expect(await okRes.json()).toEqual({
            ok: true,
            data: { id: 1 },
            meta: { page: 1, pageSize: 20, total: 1 },
        })

        const errRes = apiError('FIFO_VIOLATION', 'Must consume oldest lot', 409, {
            expectedLot: 'RM-261212-01',
        })
        expect(errRes.status).toBe(409)
        expect(await errRes.json()).toEqual({
            ok: false,
            error: {
                code: 'FIFO_VIOLATION',
                message: 'Must consume oldest lot',
                details: { expectedLot: 'RM-261212-01' },
            },
        })

        const forbiddenRes = handleApiError(new ForbiddenError('Denied'))
        expect(forbiddenRes.status).toBe(403)
        expect(await forbiddenRes.json()).toEqual({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Denied' },
        })

        const unauthRes = handleApiError(new UnauthorizedError('No session'))
        expect(unauthRes.status).toBe(401)
        expect(await unauthRes.json()).toEqual({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'No session' },
        })

        let zodErr: unknown
        try {
            z.object({ email: z.string().email() }).parse({ email: 'bad' })
        } catch (e) {
            zodErr = e
        }
        const validationRes = handleApiError(zodErr)
        expect(validationRes.status).toBe(400)
        const validationBody = await validationRes.json()
        expect(validationBody.ok).toBe(false)
        expect(validationBody.error.code).toBe('VALIDATION_ERROR')
        expect(Array.isArray(validationBody.error.details)).toBe(true)
    })
})

describe('Edge Middleware Import Safety', () => {
    it('keeps jwt.ts, rbac.ts, and api/response.ts free of db, bcryptjs, and runtime @prisma/client imports', () => {
        const edgeFiles = [
            'src/lib/auth/jwt.ts',
            'src/lib/auth/rbac.ts',
            'src/lib/api/response.ts',
        ]
        for (const relPath of edgeFiles) {
            const source = readFileSync(
                path.resolve(process.cwd(), relPath),
                'utf8',
            )
            expect(source).not.toMatch(/from\s+['"]@\/lib\/db['"]/)
            expect(source).not.toMatch(/from\s+['"]bcryptjs['"]/)
            expect(source).not.toMatch(/import\s+(?!type\b).*from\s+['"]@prisma\/client['"]/)
        }
    })
})
