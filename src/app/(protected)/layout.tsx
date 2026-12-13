import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import AuthProvider from '@/components/auth/AuthProvider'
import PostLoginLayout from '@/components/layouts/PostLoginLayout'
import NavigationProvider from '@/components/template/Navigation/NavigationProvider'
import { AUTH_COOKIE_NAME } from '@/lib/auth/jwt'
import { resolveActiveSession } from '@/lib/auth/session'
import { getNavigationForRole } from '@/server/actions/navigation/getNavigation'

const Layout = async ({ children }: { children: ReactNode }) => {
    const cookieStore = await cookies()
    const token = cookieStore.get(AUTH_COOKIE_NAME)?.value
    const session = await resolveActiveSession(token)

    if (!session) {
        redirect('/login')
    }

    if (session.mustChangePassword) {
        redirect('/change-password')
    }

    const navigationTree = getNavigationForRole(
        session.role,
        session.department,
    )

    return (
        <AuthProvider session={session}>
            <NavigationProvider navigationTree={navigationTree}>
                <PostLoginLayout>{children}</PostLoginLayout>
            </NavigationProvider>
        </AuthProvider>
    )
}

export default Layout
