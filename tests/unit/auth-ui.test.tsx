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

const {
    pushMock,
    replaceMock,
    refreshMock,
    redirectMock,
    cookiesGetMock,
    pathnameState,
    resolveActiveSessionMock,
} = vi.hoisted(() => ({
    pushMock: vi.fn(),
    replaceMock: vi.fn(),
    refreshMock: vi.fn(),
    redirectMock: vi.fn((url: string) => {
        throw new Error(`NEXT_REDIRECT:${url}`)
    }),
    cookiesGetMock: vi.fn(),
    pathnameState: { value: '/dashboard/executive' },
    resolveActiveSessionMock: vi.fn(),
}))

vi.mock('next/navigation', () => ({
    useRouter: () => ({
        push: pushMock,
        replace: replaceMock,
        refresh: refreshMock,
    }),
    usePathname: () => pathnameState.value,
    redirect: redirectMock,
}))

vi.mock('next/headers', () => ({
    cookies: async () => ({
        get: cookiesGetMock,
    }),
}))

vi.mock('next/link', () => ({
    default: ({
        href,
        children,
        ...rest
    }: {
        href: string
        children: React.ReactNode
        [key: string]: unknown
    }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}))

vi.mock('next/image', () => ({
    default: ({
        src,
        alt,
        className,
    }: {
        src: string
        alt: string
        className?: string
    }) => <img src={src} alt={alt} className={className} />,
}))

vi.mock('@/lib/auth/session', () => ({
    resolveActiveSession: resolveActiveSessionMock,
    getActiveSession: resolveActiveSessionMock,
}))

vi.mock('simplebar-react', () => ({
    default: ({ children }: { children: React.ReactNode }) => (
        <div>{children}</div>
    ),
}))

import LoginPage from '@/app/(auth-pages)/login/page'
import ChangePasswordPage from '@/app/change-password/page'
import ProfilePage from '@/app/(protected)/profile/page'
import AdminUsersPage from '@/app/(protected)/admin/users/page'
import ProtectedLayout from '@/app/(protected)/layout'
import AuthProvider, {
    type ClientSession,
} from '@/components/auth/AuthProvider'
import NavigationProvider from '@/components/template/Navigation/NavigationProvider'
import SideNav from '@/components/template/SideNav'
import Header from '@/components/template/Header'
import UserProfileDropdown from '@/components/template/UserProfileDropdown'
import { getNavigationForRole } from '@/server/actions/navigation/getNavigation'

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

const SUPER_ADMIN_SESSION: ClientSession = {
    userId: 1,
    email: 'admin@motofood.co.th',
    fullName: 'Super Admin',
    role: 'SUPER_ADMIN',
    department: 'ALL',
    mustChangePassword: false,
    tokenVersion: 1,
    avatarUrl: null,
}

const STORE_SESSION: ClientSession = {
    userId: 10,
    email: 'store@motofood.co.th',
    fullName: 'Somchai Store',
    role: 'STORE',
    department: 'STORE',
    mustChangePassword: false,
    tokenVersion: 1,
    avatarUrl: null,
}

describe('Wave 2 Task 3: Icon-First Auth, Profile, Admin Users & Role-Aware Shell', () => {
    const fetchMock = vi.fn()

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock)
        fetchMock.mockReset()
        pushMock.mockReset()
        replaceMock.mockReset()
        refreshMock.mockReset()
        redirectMock.mockClear()
        cookiesGetMock.mockReset()
        resolveActiveSessionMock.mockReset()
        pathnameState.value = '/dashboard/executive'
    })

    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    describe('Login Page (/login)', () => {
        it('renders Email + Password + Forgot Password trigger with NO Register/Sign-Up/OAuth buttons and zero emojis', () => {
            const { container } = render(
                <AuthProvider session={null}>
                    <LoginPage />
                </AuthProvider>,
            )

            expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
            expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument()
            expect(
                screen.getByRole('button', { name: /sign in/i }),
            ).toBeInTheDocument()
            expect(
                screen.getByRole('button', { name: /forgot password/i }),
            ).toBeInTheDocument()

            expect(screen.queryByText(/sign up/i)).not.toBeInTheDocument()
            expect(screen.queryByText(/register/i)).not.toBeInTheDocument()
            expect(screen.queryByText(/google/i)).not.toBeInTheDocument()
            expect(screen.queryByText(/github/i)).not.toBeInTheDocument()
            expect(container.textContent ?? '').not.toMatch(EMOJI_REGEX)
            expect(container.querySelector('svg')).not.toBeNull()
        })

        it('submits credentials to POST /api/auth/login and navigates to redirectTo', async () => {
            fetchMock.mockResolvedValueOnce(
                jsonResponse({
                    ok: true,
                    data: {
                        user: STORE_SESSION,
                        redirectTo: '/dashboard/departments/store',
                    },
                }),
            )

            render(
                <AuthProvider session={null}>
                    <LoginPage />
                </AuthProvider>,
            )

            fireEvent.change(screen.getByLabelText(/email/i), {
                target: { value: 'store@motofood.co.th' },
            })
            fireEvent.change(screen.getByLabelText(/^password$/i), {
                target: { value: 'StrongPass1' },
            })
            fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/auth/login',
                    expect.objectContaining({
                        method: 'POST',
                        body: JSON.stringify({
                            email: 'store@motofood.co.th',
                            password: 'StrongPass1',
                        }),
                    }),
                )
            })

            await waitFor(() => {
                expect(pushMock).toHaveBeenCalledWith(
                    '/dashboard/departments/store',
                )
            })
        })

        it('opens Forgot Password modal and submits POST /api/auth/request-reset', async () => {
            fetchMock.mockResolvedValueOnce(
                jsonResponse({
                    ok: true,
                    data: {
                        accepted: true,
                        message:
                            'If an active account matches that email, a reset request has been sent to the Super Admin.',
                    },
                }),
            )

            render(
                <AuthProvider session={null}>
                    <LoginPage />
                </AuthProvider>,
            )

            fireEvent.click(
                screen.getByRole('button', { name: /forgot password/i }),
            )

            const resetEmailInput = screen.getByLabelText(/account email/i)
            fireEvent.change(resetEmailInput, {
                target: { value: 'qa@motofood.co.th' },
            })
            fireEvent.click(
                screen.getByRole('button', { name: /send reset request/i }),
            )

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/auth/request-reset',
                    expect.objectContaining({
                        method: 'POST',
                        body: JSON.stringify({ email: 'qa@motofood.co.th' }),
                    }),
                )
            })

            expect(
                await screen.findByText(/reset request has been sent/i),
            ).toBeInTheDocument()
        })
    })

    describe('Forced Change Password Page (/change-password)', () => {
        it('submits current, new, and confirm passwords to POST /api/auth/change-password and redirects', async () => {
            fetchMock.mockResolvedValueOnce(
                jsonResponse({
                    ok: true,
                    data: {
                        user: STORE_SESSION,
                        redirectTo: '/dashboard/departments/store',
                    },
                }),
            )

            render(
                <AuthProvider
                    session={{ ...STORE_SESSION, mustChangePassword: true }}
                >
                    <ChangePasswordPage />
                </AuthProvider>,
            )

            fireEvent.change(
                screen.getByLabelText(/current \/ temporary password/i),
                {
                    target: { value: 'Temp#Pass123' },
                },
            )
            fireEvent.change(screen.getByLabelText(/^new password$/i), {
                target: { value: 'NewStrong123' },
            })
            fireEvent.change(screen.getByLabelText(/confirm new password/i), {
                target: { value: 'NewStrong123' },
            })
            fireEvent.click(
                screen.getByRole('button', { name: /update password/i }),
            )

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/auth/change-password',
                    expect.objectContaining({
                        method: 'POST',
                        body: JSON.stringify({
                            currentPassword: 'Temp#Pass123',
                            newPassword: 'NewStrong123',
                            confirmPassword: 'NewStrong123',
                        }),
                    }),
                )
            })

            await waitFor(() => {
                expect(pushMock).toHaveBeenCalledWith(
                    '/dashboard/departments/store',
                )
            })
        })
    })

    describe('Self-Service Profile Page (/profile)', () => {
        it('loads profile from GET /api/profile and submits only whitelisted fields via PATCH /api/profile', async () => {
            fetchMock
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: {
                            id: 10,
                            email: 'store@motofood.co.th',
                            fullName: 'Somchai Store',
                            phone: '0811112222',
                            avatarUrl: null,
                            role: 'STORE',
                            department: 'STORE',
                            status: 'ACTIVE',
                        },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: {
                            id: 10,
                            email: 'store@motofood.co.th',
                            fullName: 'Somchai Updated',
                            phone: '0899998888',
                            avatarUrl: 'https://cdn.example.com/a.png',
                            role: 'STORE',
                            department: 'STORE',
                            status: 'ACTIVE',
                        },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: {
                            user: {
                                ...STORE_SESSION,
                                fullName: 'Somchai Updated',
                                avatarUrl: 'https://cdn.example.com/a.png',
                            },
                            defaultRoute: '/dashboard/departments/store',
                        },
                    }),
                )

            render(
                <AuthProvider session={STORE_SESSION}>
                    <ProfilePage />
                </AuthProvider>,
            )

            const fullNameInput = await screen.findByLabelText(/full name/i)
            expect(fullNameInput).toHaveValue('Somchai Store')

            fireEvent.change(fullNameInput, {
                target: { value: 'Somchai Updated' },
            })
            fireEvent.change(screen.getByLabelText(/phone/i), {
                target: { value: '0899998888' },
            })
            fireEvent.change(screen.getByLabelText(/avatar url/i), {
                target: { value: 'https://cdn.example.com/a.png' },
            })

            fireEvent.click(
                screen.getByRole('button', { name: /save profile/i }),
            )

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/profile',
                    expect.objectContaining({
                        method: 'PATCH',
                        body: JSON.stringify({
                            fullName: 'Somchai Updated',
                            phone: '0899998888',
                            avatarUrl: 'https://cdn.example.com/a.png',
                        }),
                    }),
                )
            })

            expect(
                await screen.findByText(/profile updated/i),
            ).toBeInTheDocument()
        })
    })

    describe('Super Admin Users Console (/admin/users)', () => {
        const usersList = [
            {
                id: 1,
                email: 'admin@motofood.co.th',
                fullName: 'Super Admin',
                phone: null,
                avatarUrl: null,
                role: 'SUPER_ADMIN',
                department: 'ALL',
                status: 'ACTIVE',
                mustChangePassword: false,
                lastLoginAt: null,
            },
            {
                id: 10,
                email: 'store@motofood.co.th',
                fullName: 'Somchai Store',
                phone: '0812345678',
                avatarUrl: null,
                role: 'STORE',
                department: 'STORE',
                status: 'ACTIVE',
                mustChangePassword: false,
                lastLoginAt: '2026-12-12T10:00:00.000Z',
            },
        ]

        const pendingResets = [
            {
                id: 51,
                userId: 10,
                requestedEmail: 'store@motofood.co.th',
                status: 'PENDING',
                createdAt: '2026-12-13T01:00:00.000Z',
                user: {
                    id: 10,
                    email: 'store@motofood.co.th',
                    fullName: 'Somchai Store',
                    role: 'STORE',
                    department: 'STORE',
                    status: 'ACTIVE',
                },
            },
        ]

        it('renders icon-only action buttons, pending reset badge, and opens one-time Copy Temp Password modal after POST /api/users/[id]/reset-password', async () => {
            const writeTextMock = vi.fn().mockResolvedValue(undefined)
            Object.defineProperty(navigator, 'clipboard', {
                value: { writeText: writeTextMock },
                configurable: true,
            })

            fetchMock
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: usersList,
                        meta: { page: 1, pageSize: 100, total: 2 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: pendingResets,
                        meta: { page: 1, pageSize: 50, total: 1 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: {
                            user: { ...usersList[1], mustChangePassword: true },
                            tempPassword: 'Tmp!9Kx2Pq7Z',
                        },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: usersList,
                        meta: { page: 1, pageSize: 100, total: 2 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: [],
                        meta: { page: 1, pageSize: 50, total: 0 },
                    }),
                )

            const { container } = render(
                <AuthProvider session={SUPER_ADMIN_SESSION}>
                    <AdminUsersPage />
                </AuthProvider>,
            )

            expect(
                await screen.findAllByText('store@motofood.co.th'),
            ).not.toHaveLength(0)

            expect(
                screen.getByTestId('pending-reset-count'),
            ).toHaveTextContent('1')

            const resetButtons = screen.getAllByRole('button', {
                name: /generate temp password/i,
            })
            expect(resetButtons.length).toBeGreaterThan(0)
            fireEvent.click(resetButtons[0])

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/users/10/reset-password',
                    expect.objectContaining({ method: 'POST' }),
                )
            })

            expect(await screen.findByText('Tmp!9Kx2Pq7Z')).toBeInTheDocument()
            const copyBtn = screen.getByRole('button', {
                name: /copy temporary password/i,
            })
            expect(copyBtn.querySelector('svg')).not.toBeNull()
            fireEvent.click(copyBtn)
            expect(writeTextMock).toHaveBeenCalledWith('Tmp!9Kx2Pq7Z')

            await waitFor(() => {
                expect(
                    screen.queryByText('Pending Password Reset Requests'),
                ).not.toBeInTheDocument()
            })

            expect(container.textContent ?? '').not.toMatch(EMOJI_REGEX)
        })

        it('opens Create User drawer, submits POST /api/users, and displays one-time Temp Password modal', async () => {
            fetchMock
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: usersList,
                        meta: { page: 1, pageSize: 100, total: 2 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: [],
                        meta: { page: 1, pageSize: 50, total: 0 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse(
                        {
                            ok: true,
                            data: {
                                user: {
                                    ...usersList[1],
                                    id: 12,
                                    email: 'qa2@motofood.co.th',
                                    fullName: 'QA Staff',
                                    role: 'QA',
                                    department: 'QA',
                                },
                                tempPassword: 'New!Temp99Aa',
                            },
                        },
                        201,
                    ),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: usersList,
                        meta: { page: 1, pageSize: 100, total: 2 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: [],
                        meta: { page: 1, pageSize: 50, total: 0 },
                    }),
                )

            render(
                <AuthProvider session={SUPER_ADMIN_SESSION}>
                    <AdminUsersPage />
                </AuthProvider>,
            )

            await screen.findByText('store@motofood.co.th')

            fireEvent.click(screen.getByRole('button', { name: /\+ user/i }))
            fireEvent.change(screen.getByLabelText(/^email$/i), {
                target: { value: 'qa2@motofood.co.th' },
            })
            fireEvent.change(screen.getByLabelText(/full name/i), {
                target: { value: 'QA Staff' },
            })
            fireEvent.change(screen.getByLabelText(/^role$/i), {
                target: { value: 'QA' },
            })
            fireEvent.click(
                screen.getByRole('button', { name: /create user/i }),
            )

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/users',
                    expect.objectContaining({ method: 'POST' }),
                )
            })

            expect(await screen.findByText('New!Temp99Aa')).toBeInTheDocument()
        })

        it('requires AuditReasonDialog for soft deleting a user via DELETE /api/users/[id]', async () => {
            fetchMock
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: usersList,
                        meta: { page: 1, pageSize: 100, total: 2 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: [],
                        meta: { page: 1, pageSize: 50, total: 0 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: { ...usersList[1], status: 'DELETED' },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: [usersList[0]],
                        meta: { page: 1, pageSize: 100, total: 1 },
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse({
                        ok: true,
                        data: [],
                        meta: { page: 1, pageSize: 50, total: 0 },
                    }),
                )

            render(
                <AuthProvider session={SUPER_ADMIN_SESSION}>
                    <AdminUsersPage />
                </AuthProvider>,
            )

            await screen.findByText('store@motofood.co.th')

            const deleteButtons = screen.getAllByRole('button', {
                name: /soft delete user/i,
            })
            // Second row is Somchai Store (id: 10)
            fireEvent.click(deleteButtons[1])

            const reasonInput = await screen.findByLabelText(/audit reason/i)
            fireEvent.change(reasonInput, {
                target: { value: 'Employee resigned' },
            })
            fireEvent.click(screen.getByRole('button', { name: /confirm/i }))

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/users/10',
                    expect.objectContaining({
                        method: 'DELETE',
                        body: JSON.stringify({ reason: 'Employee resigned' }),
                    }),
                )
            })
        })
    })

    describe('RBAC Navigation, SideNav, Header & Protected Layout', () => {
        it('filters navigationTree by role and builds Department sub-menus', () => {
            const storeNav = getNavigationForRole('STORE', 'STORE')
            const storePaths = storeNav.map((n) => n.path)
            expect(storePaths).not.toContain('/admin/users')
            expect(storePaths).not.toContain('/dashboard/executive')
            expect(storePaths).toContain('/store')
            expect(storePaths).toContain('/profile')

            const storeDeptCollapse = storeNav.find(
                (n) => n.key === 'deptDashboard',
            )
            expect(storeDeptCollapse).toBeDefined()
            expect(storeDeptCollapse?.subMenu.map((s) => s.path)).toEqual([
                '/dashboard/departments/store',
            ])

            const adminNav = getNavigationForRole('SUPER_ADMIN', 'ALL')
            const adminPaths = adminNav.map((n) => n.path)
            expect(adminPaths).toContain('/admin/users')
            expect(adminPaths).toContain('/dashboard/executive')

            const adminDeptCollapse = adminNav.find(
                (n) => n.key === 'deptDashboard',
            )
            expect(adminDeptCollapse?.subMenu.map((s) => s.path)).toEqual([
                '/dashboard/departments/purchase',
                '/dashboard/departments/planning',
                '/dashboard/departments/store',
                '/dashboard/departments/production',
                '/dashboard/departments/qa',
            ])
        })

        it('SideNav hides /admin/users for non-SUPER_ADMIN roles and renders it for SUPER_ADMIN', () => {
            const storeNav = getNavigationForRole('STORE', 'STORE')
            const { rerender } = render(
                <AuthProvider session={STORE_SESSION}>
                    <NavigationProvider navigationTree={storeNav}>
                        <SideNav />
                    </NavigationProvider>
                </AuthProvider>,
            )

            expect(screen.queryByText('Users')).not.toBeInTheDocument()
            expect(screen.getAllByText('Store').length).toBeGreaterThanOrEqual(
                2,
            )

            const adminNav = getNavigationForRole('SUPER_ADMIN', 'ALL')
            rerender(
                <AuthProvider session={SUPER_ADMIN_SESSION}>
                    <NavigationProvider navigationTree={adminNav}>
                        <SideNav />
                    </NavigationProvider>
                </AuthProvider>,
            )

            expect(screen.getByText('Users')).toBeInTheDocument()
        })

        it('Header renders GlobalTraceSearch and Super Admin pending reset badge', async () => {
            fetchMock.mockResolvedValueOnce(
                jsonResponse({
                    ok: true,
                    data: [],
                    meta: { page: 1, pageSize: 1, total: 3 },
                }),
            )

            render(
                <AuthProvider session={SUPER_ADMIN_SESSION}>
                    <Header
                        headerEnd={<UserProfileDropdown hoverable={false} />}
                    />
                </AuthProvider>,
            )

            expect(
                screen.getByRole('searchbox', {
                    name: /global lot traceability search/i,
                }),
            ).toBeInTheDocument()

            expect(
                await screen.findByTestId('header-reset-badge'),
            ).toHaveTextContent('3')
        })

        it('UserProfileDropdown shows profile link and calls POST /api/auth/logout on Sign Out', async () => {
            fetchMock.mockResolvedValueOnce(
                jsonResponse({ ok: true, data: { loggedOut: true } }),
            )

            render(
                <AuthProvider session={STORE_SESSION}>
                    <UserProfileDropdown />
                </AuthProvider>,
            )

            fireEvent.click(screen.getByLabelText(/user profile menu/i))

            expect(await screen.findByText('Somchai Store')).toBeInTheDocument()
            const profileLink = screen.getByRole('link', { name: /profile/i })
            expect(profileLink).toHaveAttribute('href', '/profile')

            fireEvent.click(screen.getByText('Sign Out'))

            await waitFor(() => {
                expect(fetchMock).toHaveBeenCalledWith(
                    '/api/auth/logout',
                    expect.objectContaining({ method: 'POST' }),
                )
            })
            await waitFor(() => {
                expect(replaceMock).toHaveBeenCalledWith('/login')
            })
        })

        it('(protected)/layout.tsx redirects unauthenticated or mustChangePassword users and renders RBAC PostLoginLayout when active', async () => {
            cookiesGetMock.mockReturnValue(undefined)
            resolveActiveSessionMock.mockResolvedValueOnce(null)

            await expect(
                ProtectedLayout({ children: <div>Child</div> }),
            ).rejects.toThrow('NEXT_REDIRECT:/login')

            cookiesGetMock.mockReturnValue({ value: 'jwt-token' })
            resolveActiveSessionMock.mockResolvedValueOnce({
                ...STORE_SESSION,
                mustChangePassword: true,
            })

            await expect(
                ProtectedLayout({ children: <div>Child</div> }),
            ).rejects.toThrow('NEXT_REDIRECT:/change-password')

            resolveActiveSessionMock.mockResolvedValueOnce(STORE_SESSION)
            const tree = await ProtectedLayout({
                children: <div>Protected Content</div>,
            })
            const { container } = render(tree)
            expect(screen.getByText('Protected Content')).toBeInTheDocument()
            expect(container.querySelector('a[href="/admin/users"]')).toBeNull()
            expect(
                container.querySelector('a[href="/dashboard/departments/store"]'),
            ).not.toBeNull()
        })
    })
})
