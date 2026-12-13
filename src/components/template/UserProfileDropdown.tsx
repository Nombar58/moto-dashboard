'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
    PiUserDuotone,
    PiUserCircleGearDuotone,
    PiSignOutDuotone,
} from 'react-icons/pi'
import Avatar from '@/components/ui/Avatar'
import Dropdown from '@/components/ui/Dropdown'
import Tag from '@/components/ui/Tag'
import withHeaderItem from '@/utils/hoc/withHeaderItem'
import useCurrentSession from '@/utils/hooks/useCurrentSession'

import type { JSX } from 'react'

type DropdownList = {
    label: string
    path: string
    icon: JSX.Element
}

const dropdownItemList: DropdownList[] = [
    {
        label: 'Profile',
        path: '/profile',
        icon: <PiUserCircleGearDuotone aria-hidden="true" />,
    },
]

const _UserDropdown = () => {
    const router = useRouter()
    const { session, setSession } = useCurrentSession()

    const handleSignOut = async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' })
        } finally {
            setSession(null)
            router.replace('/login')
            router.refresh()
        }
    }

    const avatarProps = {
        ...(session?.avatarUrl
            ? { src: session.avatarUrl }
            : { icon: <PiUserDuotone aria-hidden="true" /> }),
    }

    return (
        <Dropdown
            className="flex"
            toggleClassName="flex items-center"
            renderTitle={
                <div
                    className="cursor-pointer flex items-center"
                    aria-label="User profile menu"
                >
                    <Avatar size={32} {...avatarProps} />
                </div>
            }
            placement="bottom-end"
        >
            <Dropdown.Item variant="header">
                <div className="py-2 px-3 flex items-center gap-3">
                    <Avatar {...avatarProps} />
                    <div className="min-w-0">
                        <div className="font-bold text-gray-900 dark:text-gray-100 truncate">
                            {session?.fullName || 'Anonymous'}
                        </div>
                        <div className="text-xs text-gray-500 truncate">
                            {session?.email || 'No email available'}
                        </div>
                        {session?.role && (
                            <Tag className="mt-1 text-[10px] font-mono">
                                {session.role}
                            </Tag>
                        )}
                    </div>
                </div>
            </Dropdown.Item>
            <Dropdown.Item variant="divider" />
            {dropdownItemList.map((item) => (
                <Dropdown.Item
                    key={item.label}
                    eventKey={item.label}
                    className="px-0"
                >
                    <Link
                        className="flex h-full w-full items-center px-2"
                        href={item.path}
                    >
                        <span className="flex gap-2 items-center w-full">
                            <span className="text-xl">{item.icon}</span>
                            <span>{item.label}</span>
                        </span>
                    </Link>
                </Dropdown.Item>
            ))}
            <Dropdown.Item
                eventKey="Sign Out"
                className="gap-2 cursor-pointer"
                onClick={handleSignOut}
            >
                <span className="text-xl">
                    <PiSignOutDuotone aria-hidden="true" />
                </span>
                <span>Sign Out</span>
            </Dropdown.Item>
        </Dropdown>
    )
}

const UserDropdown = withHeaderItem(_UserDropdown)

export default UserDropdown
