'use client'

import { useState, useContext, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
    PiShieldCheckDuotone,
    PiLockKeyDuotone,
    PiSignOutDuotone,
    PiCheckCircleDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Card from '@/components/ui/Card'
import { Form, FormItem } from '@/components/ui/Form'
import PasswordInput from '@/components/shared/PasswordInput'
import Logo from '@/components/template/Logo'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'

function checkPasswordPolicy(
    newPassword: string,
    currentPassword: string,
    confirmPassword: string,
): string | null {
    if (newPassword.length < 8) {
        return 'Password must be at least 8 characters long'
    }
    if (!/[A-Z]/.test(newPassword)) {
        return 'Password must contain at least one uppercase letter'
    }
    if (!/[a-z]/.test(newPassword)) {
        return 'Password must contain at least one lowercase letter'
    }
    if (!/[0-9]/.test(newPassword)) {
        return 'Password must contain at least one number'
    }
    if (newPassword === currentPassword) {
        return 'New password must be different from your current or temporary password'
    }
    if (newPassword !== confirmPassword) {
        return 'New password and confirmation do not match'
    }
    return null
}

export default function ChangePasswordPage() {
    const router = useRouter()
    const { session, setSession } = useContext(SessionContext)

    const [currentPassword, setCurrentPassword] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [errorMessage, setErrorMessage] = useState<string | null>(null)

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        setErrorMessage(null)

        if (!currentPassword || !newPassword || !confirmPassword) {
            setErrorMessage('Please fill in all password fields')
            return
        }

        const validationError = checkPasswordPolicy(
            newPassword,
            currentPassword,
            confirmPassword,
        )
        if (validationError) {
            setErrorMessage(validationError)
            return
        }

        setSubmitting(true)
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
                data?: {
                    user?: {
                        id?: number
                        userId?: number
                        email: string
                        fullName: string
                        role: NonNullable<typeof session>['role']
                        department: string
                        mustChangePassword: boolean
                        tokenVersion?: number
                        avatarUrl?: string | null
                    }
                    redirectTo?: string
                }
                error?: { message?: string }
            }

            if (!res.ok || !json.ok || !json.data) {
                setErrorMessage(
                    json.error?.message ?? 'Unable to update password',
                )
                return
            }

            if (json.data.user) {
                setSession({
                    userId: json.data.user.userId ?? json.data.user.id ?? 0,
                    email: json.data.user.email,
                    fullName: json.data.user.fullName,
                    role: json.data.user.role,
                    department: json.data.user.department,
                    mustChangePassword: false,
                    tokenVersion: json.data.user.tokenVersion,
                    avatarUrl: json.data.user.avatarUrl ?? null,
                })
            }

            router.push(json.data.redirectTo || '/dashboard/executive')
            router.refresh()
        } catch {
            setErrorMessage('Unable to reach password update service')
        } finally {
            setSubmitting(false)
        }
    }

    const handleSignOut = async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' })
        } finally {
            setSession(null)
            router.replace('/login')
            router.refresh()
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-gray-100 p-4 dark:bg-gray-900 sm:p-6">
            <Card className="w-full max-w-md border border-gray-200 dark:border-gray-700">
                <div className="mb-5 border-b border-gray-100 pb-4 dark:border-gray-800">
                    <Logo type="full" logoWidth={40} logoHeight={40} />
                </div>
                <div className="mb-6 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-warning-subtle text-2xl text-warning"
                        >
                            <PiShieldCheckDuotone />
                        </span>
                        <div>
                            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                                Password Change Required
                            </h2>
                            <p className="text-xs text-gray-500">
                                {session?.email ?? 'Set your personal password to continue'}
                            </p>
                        </div>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        variant="plain"
                        icon={<PiSignOutDuotone aria-hidden="true" />}
                        onClick={handleSignOut}
                    >
                        Sign Out
                    </Button>
                </div>

                <Alert showIcon type="info" className="mb-4">
                    <span className="text-xs">
                        Minimum 8 characters with uppercase, lowercase, and at least one number. Cannot reuse your temporary password.
                    </span>
                </Alert>

                {errorMessage && (
                    <Alert showIcon type="danger" className="mb-4">
                        <span>{errorMessage}</span>
                    </Alert>
                )}

                <Form onSubmit={handleSubmit}>
                    <FormItem
                        label="Current / Temporary Password"
                        htmlFor="cp-current-password"
                    >
                        <PasswordInput
                            id="cp-current-password"
                            autoComplete="current-password"
                            placeholder="Enter current or temporary password"
                            value={currentPassword}
                            prefix={
                                <PiLockKeyDuotone
                                    aria-hidden="true"
                                    className="text-lg text-gray-400"
                                />
                            }
                            onChange={(e) => setCurrentPassword(e.target.value)}
                        />
                    </FormItem>

                    <FormItem label="New Password" htmlFor="cp-new-password">
                        <PasswordInput
                            id="cp-new-password"
                            autoComplete="new-password"
                            placeholder="At least 8 characters"
                            value={newPassword}
                            prefix={
                                <PiLockKeyDuotone
                                    aria-hidden="true"
                                    className="text-lg text-gray-400"
                                />
                            }
                            onChange={(e) => setNewPassword(e.target.value)}
                        />
                    </FormItem>

                    <FormItem
                        label="Confirm New Password"
                        htmlFor="cp-confirm-password"
                    >
                        <PasswordInput
                            id="cp-confirm-password"
                            autoComplete="new-password"
                            placeholder="Re-enter new password"
                            value={confirmPassword}
                            prefix={
                                <PiLockKeyDuotone
                                    aria-hidden="true"
                                    className="text-lg text-gray-400"
                                />
                            }
                            onChange={(e) => setConfirmPassword(e.target.value)}
                        />
                    </FormItem>

                    <Button
                        block
                        type="submit"
                        variant="solid"
                        loading={submitting}
                        disabled={submitting}
                        icon={<PiCheckCircleDuotone aria-hidden="true" />}
                    >
                        {submitting ? 'Updating...' : 'Update Password'}
                    </Button>
                </Form>
            </Card>
        </div>
    )
}
