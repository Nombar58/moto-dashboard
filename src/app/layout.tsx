import { cookies } from 'next/headers'
import AuthProvider from '@/components/auth/AuthProvider'
import ThemeProvider from '@/components/template/Theme/ThemeProvider'
import pageMetaConfig from '@/configs/page-meta.config'
import NavigationProvider from '@/components/template/Navigation/NavigationProvider'
import { AUTH_COOKIE_NAME } from '@/lib/auth/jwt'
import { resolveActiveSession } from '@/lib/auth/session'
import { getNavigation } from '@/server/actions/navigation/getNavigation'
import { getTheme } from '@/server/actions/theme'
import type { ReactNode } from 'react'
import '@/assets/styles/app.css'

export const metadata = {
    ...pageMetaConfig,
}

export default async function RootLayout({
    children,
}: Readonly<{
    children: ReactNode
}>) {
    const cookieStore = await cookies()
    const token = cookieStore.get(AUTH_COOKIE_NAME)?.value
    const session = await resolveActiveSession(token)

    const navigationTree = await getNavigation(session)

    const theme = await getTheme()

    return (
        <AuthProvider session={session}>
            <html
                className={theme.mode === 'dark' ? 'dark' : 'light'}
                dir={theme.direction}
                suppressHydrationWarning
            >
                <head>
                    <link rel="preconnect" href="https://fonts.googleapis.com" />
                    <link
                        rel="preconnect"
                        href="https://fonts.gstatic.com"
                        crossOrigin="anonymous"
                    />
                    {/* eslint-disable-next-line @next/next/no-page-custom-font */}
                    <link
                        rel="stylesheet"
                        href="https://fonts.googleapis.com/css2?family=Mulish:wght@600;700&family=Noto+Sans+Thai:wght@400;500;600;700&family=Source+Code+Pro:wght@500;600&display=swap"
                    />
                </head>
                <body suppressHydrationWarning>
                    <ThemeProvider theme={theme}>
                        <NavigationProvider navigationTree={navigationTree}>
                            {children}
                        </NavigationProvider>
                    </ThemeProvider>
                </body>
            </html>
        </AuthProvider>
    )
}
