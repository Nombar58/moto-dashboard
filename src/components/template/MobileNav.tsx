'use client'

import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import Drawer from '@/components/ui/Drawer'
import Logo from '@/components/template/Logo'
import NavToggle from '@/components/shared/NavToggle'
import ZenithSidebarNav from '@/components/template/ZenithSidebarNav'
import ZenithSidebarFooter from '@/components/template/ZenithSidebarFooter'
import { DIR_RTL } from '@/constants/theme.constant'
import useNavigation from '@/utils/hooks/useNavigation'
import useTheme from '@/utils/hooks/useTheme'
import useCurrentSession from '@/utils/hooks/useCurrentSession'

const MobileNav = () => {
    const [isOpen, setIsOpen] = useState(false)

    const handleOpenDrawer = () => {
        setIsOpen(true)
    }

    const handleDrawerClose = () => {
        setIsOpen(false)
    }

    useEffect(() => {
        const onOpenMobileNav = () => setIsOpen(true)
        window.addEventListener('mf:open-mobile-nav', onOpenMobileNav)
        return () => {
            window.removeEventListener('mf:open-mobile-nav', onOpenMobileNav)
        }
    }, [])

    const pathname = usePathname() || ''
    const direction = useTheme((state) => state.direction)
    const { session } = useCurrentSession()
    const { navigationTree } = useNavigation()

    return (
        <>
            <button
                type="button"
                aria-label="Open navigation menu"
                aria-expanded={isOpen}
                onClick={handleOpenDrawer}
                className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-lg text-2xl text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700 lg:hidden"
            >
                <NavToggle toggled={isOpen} />
            </button>
            <Drawer
                title={<Logo type="full" logoWidth={34} logoHeight={34} />}
                isOpen={isOpen}
                bodyClass="p-0"
                width={280}
                placement={direction === DIR_RTL ? 'right' : 'left'}
                onClose={handleDrawerClose}
                onRequestClose={handleDrawerClose}
            >
                <div className="flex h-full flex-col bg-[#FAFAFA] dark:bg-[#11141C]">
                    <div className="flex-1 overflow-y-auto px-3 py-3">
                        <ZenithSidebarNav
                            navigationTree={navigationTree}
                            currentPath={pathname}
                            userAuthority={session?.role ? [session.role] : []}
                            onNavigate={handleDrawerClose}
                        />
                    </div>
                    <ZenithSidebarFooter onNavigate={handleDrawerClose} />
                </div>
            </Drawer>
        </>
    )
}

export default MobileNav
