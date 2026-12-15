'use client'

import { useEffect, useState, useContext, type FormEvent } from 'react'
import {
    PiUserCircleGearDuotone,
    PiUserDuotone,
    PiPhoneDuotone,
    PiImageDuotone,
    PiLockKeyDuotone,
    PiFloppyDiskDuotone,
    PiCheckCircleDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Avatar from '@/components/ui/Avatar'
import Button from '@/components/ui/Button'
import Card from '@/components/ui/Card'
import Input from '@/components/ui/Input'
import Tag from '@/components/ui/Tag'
import { Form, FormItem } from '@/components/ui/Form'
import PasswordInput from '@/components/shared/PasswordInput'
import StatusPill from '@/components/erp/StatusPill'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'

interface ProfileData {
    id: number
    email: string
    fullName: string
    phone: string | null
    avatarUrl: string | null
    role: string
    department: string
    status: string
}

export default function ProfilePage() {
    const { session, refreshSession } = useContext(SessionContext)

    const [profile, setProfile] = useState<ProfileData | null>(null)
    const [fullName, setFullName] = useState(session?.fullName ?? '')
    const [phone, setPhone] = useState('')
    const [avatarUrl, setAvatarUrl] = useState(session?.avatarUrl ?? '')

    const [savingProfile, setSavingProfile] = useState(false)
    const [profileError, setProfileError] = useState<string | null>(null)
    const [profileSuccess, setProfileSuccess] = useState<string | null>(null)

    const [currentPassword, setCurrentPassword] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [savingPassword, setSavingPassword] = useState(false)
    const [passwordError, setPasswordError] = useState<string | null>(null)
    const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null)

    useEffect(() => {
        let active = true
        const loadProfile = async () => {
            try {
                const res = await fetch('/api/profile', { cache: 'no-store' })
                if (!res.ok) {
                    return
                }
                const json = (await res.json()) as {
                    ok?: boolean
                    data?: ProfileData
                }
                if (active && json.ok && json.data) {
                    setProfile(json.data)
                    setFullName(json.data.fullName)
                    setPhone(json.data.phone ?? '')
                    setAvatarUrl(json.data.avatarUrl ?? '')
                }
            } catch {
                // Keep session fallback values
            }
        }
        void loadProfile()
        return () => {
            active = false
        }
    }, [])

    const handleSaveProfile = async (e: FormEvent) => {
        e.preventDefault()
        setProfileError(null)
        setProfileSuccess(null)

        const trimmedName = fullName.trim()
        if (!trimmedName) {
            setProfileError('Full name is required')
            return
        }

        setSavingProfile(true)
        try {
            const res = await fetch('/api/profile', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fullName: trimmedName,
                    phone: phone.trim() || null,
                    avatarUrl: avatarUrl.trim() || null,
                }),
            })

            const json = (await res.json()) as {
                ok?: boolean
                data?: ProfileData
                error?: { message?: string }
            }

            if (!res.ok || !json.ok || !json.data) {
                setProfileError(
                    json.error?.message ?? 'Unable to update profile',
                )
                return
            }

            setProfile(json.data)
            setFullName(json.data.fullName)
            setPhone(json.data.phone ?? '')
            setAvatarUrl(json.data.avatarUrl ?? '')
            await refreshSession()
            setProfileSuccess('Profile updated successfully.')
        } catch {
            setProfileError('Unable to update profile')
        } finally {
            setSavingProfile(false)
        }
    }

    const handleChangePassword = async (e: FormEvent) => {
        e.preventDefault()
        setPasswordError(null)
        setPasswordSuccess(null)

        if (!currentPassword || !newPassword || !confirmPassword) {
            setPasswordError('Please fill in all password fields')
            return
        }
        if (newPassword.length < 8) {
            setPasswordError('Password must be at least 8 characters long')
            return
        }
        if (
            !/[A-Z]/.test(newPassword) ||
            !/[a-z]/.test(newPassword) ||
            !/[0-9]/.test(newPassword)
        ) {
            setPasswordError(
                'Password must contain uppercase, lowercase, and a number',
            )
            return
        }
        if (newPassword !== confirmPassword) {
            setPasswordError('New password and confirmation do not match')
            return
        }

        setSavingPassword(true)
        try {
            const res = await fetch('/api/auth/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    currentPassword,
                    newPassword,
                    confirmPassword,
                }),
            })

            const json = (await res.json()) as {
                ok?: boolean
                error?: { message?: string }
            }

            if (!res.ok || !json.ok) {
                setPasswordError(
                    json.error?.message ?? 'Unable to change password',
                )
                return
            }

            setCurrentPassword('')
            setNewPassword('')
            setConfirmPassword('')
            await refreshSession()
            setPasswordSuccess('Password updated successfully.')
        } catch {
            setPasswordError('Unable to change password')
        } finally {
            setSavingPassword(false)
        }
    }

    const displayRole = profile?.role ?? session?.role ?? 'USER'
    const displayDept = profile?.department ?? session?.department ?? '—'
    const displayEmail = profile?.email ?? session?.email ?? '—'

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                    >
                        <PiUserCircleGearDuotone />
                    </span>
                    <div>
                        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                            My Profile
                        </h1>
                        <p className="text-xs text-gray-500">
                            Manage personal contact information and account password
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <Tag className="font-mono text-xs">{displayRole}</Tag>
                    <Tag className="font-mono text-xs">{displayDept}</Tag>
                    <StatusPill
                        status={
                            profile?.status === 'INACTIVE'
                                ? 'INACTIVE'
                                : 'ACTIVE'
                        }
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Card className="border border-gray-200 dark:border-gray-700">
                    <div className="mb-5 flex items-center gap-4 border-b border-gray-200 pb-4 dark:border-gray-700">
                        <Avatar
                            size={56}
                            src={avatarUrl || undefined}
                            icon={<PiUserDuotone aria-hidden="true" />}
                        />
                        <div className="min-w-0">
                            <h2 className="truncate text-base font-bold text-gray-900 dark:text-gray-100">
                                {fullName || 'User'}
                            </h2>
                            <p className="truncate font-mono text-xs text-gray-500">
                                {displayEmail}
                            </p>
                        </div>
                    </div>

                    {profileError && (
                        <Alert showIcon type="danger" className="mb-4">
                            <span>{profileError}</span>
                        </Alert>
                    )}

                    {profileSuccess && (
                        <Alert showIcon type="success" className="mb-4">
                            <span>{profileSuccess}</span>
                        </Alert>
                    )}

                    <Form onSubmit={handleSaveProfile}>
                        <FormItem label="Full Name" htmlFor="profile-fullname">
                            <Input
                                id="profile-fullname"
                                value={fullName}
                                placeholder="Full name"
                                prefix={
                                    <PiUserDuotone
                                        aria-hidden="true"
                                        className="text-lg text-gray-400"
                                    />
                                }
                                onChange={(e) => setFullName(e.target.value)}
                            />
                        </FormItem>

                        <FormItem label="Phone" htmlFor="profile-phone">
                            <Input
                                id="profile-phone"
                                value={phone}
                                placeholder="08x-xxx-xxxx"
                                prefix={
                                    <PiPhoneDuotone
                                        aria-hidden="true"
                                        className="text-lg text-gray-400"
                                    />
                                }
                                onChange={(e) => setPhone(e.target.value)}
                            />
                        </FormItem>

                        <FormItem
                            label="Avatar URL"
                            htmlFor="profile-avatar-url"
                        >
                            <Input
                                id="profile-avatar-url"
                                value={avatarUrl}
                                placeholder="https://..."
                                prefix={
                                    <PiImageDuotone
                                        aria-hidden="true"
                                        className="text-lg text-gray-400"
                                    />
                                }
                                onChange={(e) => setAvatarUrl(e.target.value)}
                            />
                        </FormItem>

                        <Button
                            type="submit"
                            variant="solid"
                            loading={savingProfile}
                            disabled={savingProfile}
                            icon={<PiFloppyDiskDuotone aria-hidden="true" />}
                        >
                            Save Profile
                        </Button>
                    </Form>
                </Card>

                <Card className="border border-gray-200 dark:border-gray-700">
                    <div className="mb-5 flex items-center gap-2.5 border-b border-gray-200 pb-4 dark:border-gray-700">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiLockKeyDuotone />
                        </span>
                        <div>
                            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">
                                Change Password
                            </h2>
                            <p className="text-xs text-gray-500">
                                Rotate your personal login credentials
                            </p>
                        </div>
                    </div>

                    {passwordError && (
                        <Alert showIcon type="danger" className="mb-4">
                            <span>{passwordError}</span>
                        </Alert>
                    )}

                    {passwordSuccess && (
                        <Alert showIcon type="success" className="mb-4">
                            <span>{passwordSuccess}</span>
                        </Alert>
                    )}

                    <Form onSubmit={handleChangePassword}>
                        <FormItem
                            label="Current Password"
                            htmlFor="profile-current-password"
                        >
                            <PasswordInput
                                id="profile-current-password"
                                autoComplete="current-password"
                                value={currentPassword}
                                placeholder="Current password"
                                onChange={(e) =>
                                    setCurrentPassword(e.target.value)
                                }
                            />
                        </FormItem>

                        <FormItem
                            label="New Password"
                            htmlFor="profile-new-password"
                        >
                            <PasswordInput
                                id="profile-new-password"
                                autoComplete="new-password"
                                value={newPassword}
                                placeholder="Min 8 chars, upper, lower, number"
                                onChange={(e) => setNewPassword(e.target.value)}
                            />
                        </FormItem>

                        <FormItem
                            label="Confirm New Password"
                            htmlFor="profile-confirm-password"
                        >
                            <PasswordInput
                                id="profile-confirm-password"
                                autoComplete="new-password"
                                value={confirmPassword}
                                placeholder="Confirm new password"
                                onChange={(e) =>
                                    setConfirmPassword(e.target.value)
                                }
                            />
                        </FormItem>

                        <Button
                            type="submit"
                            variant="solid"
                            loading={savingPassword}
                            disabled={savingPassword}
                            icon={<PiCheckCircleDuotone aria-hidden="true" />}
                        >
                            Update Password
                        </Button>
                    </Form>
                </Card>
            </div>
        </div>
    )
}
