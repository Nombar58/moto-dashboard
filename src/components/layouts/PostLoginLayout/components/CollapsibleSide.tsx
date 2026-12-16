'use client'

import SideNav from '@/components/template/SideNav'
import Header from '@/components/template/Header'
import MobileNav from '@/components/template/MobileNav'
import MobileBottomNav from '@/components/template/MobileBottomNav'
import SideNavToggle from '@/components/template/SideNavToggle'
import HeaderBreadcrumb from '@/components/template/HeaderBreadcrumb'
import PendingWorkBell from '@/components/template/PendingWorkBell'
import ThemeModeToggle from '@/components/template/ThemeModeToggle'
import CommandPalette from '@/components/template/CommandPalette'
import UserProfileDropdown from '@/components/template/UserProfileDropdown'
import LayoutBase from '@/components/template/LayoutBase'
import { LAYOUT_COLLAPSIBLE_SIDE } from '@/constants/theme.constant'
import type { CommonProps } from '@/@types/common'

const CollapsibleSide = ({ children }: CommonProps) => {
    return (
        <LayoutBase
            type={LAYOUT_COLLAPSIBLE_SIDE}
            className="app-layout-collapsible-side flex flex-auto flex-col"
        >
            <div className="flex min-w-0 flex-auto overflow-x-clip">
                <SideNav />
                <div className="relative flex min-h-screen w-full min-w-0 flex-auto flex-col">
                    <Header
                        className="border-b border-gray-200/80 dark:border-gray-800 shadow-none"
                        headerStart={
                            <>
                                <MobileNav />
                                <SideNavToggle />
                                <HeaderBreadcrumb />
                            </>
                        }
                        headerEnd={
                            <>
                                <PendingWorkBell hoverable={false} />
                                <ThemeModeToggle hoverable={false} />
                                <UserProfileDropdown hoverable={false} />
                            </>
                        }
                    />
                    <div className="flex h-full flex-auto flex-col pb-20 lg:pb-0">
                        {children}
                    </div>
                </div>
            </div>
            <MobileBottomNav />
            <CommandPalette />
        </LayoutBase>
    )
}

export default CollapsibleSide
