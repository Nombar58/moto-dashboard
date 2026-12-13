import { Mulish, Noto_Sans_Thai, Source_Code_Pro } from 'next/font/google'
import { auth } from '@/auth'
import AuthProvider from '@/components/auth/AuthProvider'
import ThemeProvider from '@/components/template/Theme/ThemeProvider'
import pageMetaConfig from '@/configs/page-meta.config'
import NavigationProvider from '@/components/template/Navigation/NavigationProvider'
import { getNavigation } from '@/server/actions/navigation/getNavigation'
import { getTheme } from '@/server/actions/theme'
import type { ReactNode } from 'react'
import '@/assets/styles/app.css'

const mulish = Mulish({
    subsets: ['latin'],
    weight: ['600', '700'],
    variable: '--font-mulish',
    display: 'swap',
})

const notoSansThai = Noto_Sans_Thai({
    subsets: ['thai', 'latin'],
    weight: ['400', '500', '600', '700'],
    variable: '--font-noto-sans-thai',
    display: 'swap',
})

const sourceCodePro = Source_Code_Pro({
    subsets: ['latin'],
    weight: ['500', '600'],
    variable: '--font-source-code-pro',
    display: 'swap',
})

export const metadata = {
    ...pageMetaConfig,
}

export default async function RootLayout({
    children,
}: Readonly<{
    children: ReactNode
}>) {
    const session = await auth()

    const navigationTree = await getNavigation()

    const theme = await getTheme()

    return (
        <AuthProvider session={session}>
            <html
                className={`${theme.mode === 'dark' ? 'dark' : 'light'} ${mulish.variable} ${notoSansThai.variable} ${sourceCodePro.variable}`}
                dir={theme.direction}
                suppressHydrationWarning
            >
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
