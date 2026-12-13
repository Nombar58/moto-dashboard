'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
    PiFactoryDuotone,
    PiEnvelopeDuotone,
    PiLockKeyDuotone,
    PiSignInDuotone,
    PiKeyDuotone,
    PiPaperPlaneTiltDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Dialog from '@/components/ui/Dialog'
import Input from '@/components/ui/Input'
import { Form, FormItem } from '@/components/ui/Form'
import PasswordInput from '@/components/shared/PasswordInput'
import SessionContext, {
    type ClientSession,
} from '@/components/auth/AuthProvider/SessionContext'
import { useContext } from 'react'

function toClientSession(user: Record<string, unknown>): ClientSession | null {
    const userId = user.userId ?? user.id
    if (typeof userId !== 'number' || typeof user.email !== 'string') {
        return null
    }
    return {
        userId,
        email: user.email,
        fullName:
            typeof user.fullName === 'string' ? user.fullName : user.email,
        role: user.role as ClientSession['role'],
        department:
            typeof user.department === 'string' ? user.department : 'ALL',
        mustChangePassword: Boolean(user.mustChangePassword),
        tokenVersion:
            typeof user.tokenVersion === 'number'
                ? user.tokenVersion
                : undefined,
        avatarUrl:
            typeof user.avatarUrl === 'string' ? user.avatarUrl : null,
    }
}

export default function LoginPage() {
    const router = useRouter()
    const { setSession } = useContext(SessionContext)

    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [errorMessage, setErrorMessage] = useState<string | null>(null)

    const [resetOpen, setResetOpen] = useState(false)
    const [resetEmail, setResetEmail] = useState('')
    const [resetSubmitting, setResetSubmitting] = useState(false)
    const [resetError, setResetError] = useState<string | null>(null)
    const [resetSuccess, setResetSuccess] = useState<string | null>(null)

    const handleLogin = async (e: FormEvent) => {
        e.preventDefault()
        setErrorMessage(null)

        const trimmedEmail = email.trim().toLowerCase()
        if (!trimmedEmail || !password) {
            setErrorMessage('Please enter both email and password')
            return
        }

        setSubmitting(true)
        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: trimmedEmail,
                    password,
                }),
            })

            const json = (await res.json()) as {
                ok?: boolean
                data?: {
                    user?: Record<string, unknown>
                    redirectTo?: string
                }
                error?: { message?: string }
            }

            if (!res.ok || !json.ok || !json.data) {
                setErrorMessage(
                    json.error?.message ?? 'Invalid email or password',
                )
                return
            }

            const mapped = json.data.user
                ? toClientSession(json.data.user)
                : null
            if (mapped) {
                setSession(mapped)
            }

            router.push(json.data.redirectTo || '/dashboard/executive')
            router.refresh()
        } catch {
            setErrorMessage('Unable to connect to authentication service')
        } finally {
            setSubmitting(false)
        }
    }

    const handleOpenReset = () => {
        setResetEmail(email.trim())
        setResetError(null)
        setResetSuccess(null)
        setResetOpen(true)
    }

    const handleCloseReset = () => {
        setResetOpen(false)
        setResetError(null)
        setResetSuccess(null)
    }

    const handleRequestReset = async (e: FormEvent) => {
        e.preventDefault()
        setResetError(null)
        setResetSuccess(null)

        const trimmed = resetEmail.trim().toLowerCase()
        if (!trimmed) {
            setResetError('Please enter your account email')
            return
        }

        setResetSubmitting(true)
        try {
            const res = await fetch('/api/auth/request-reset', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: trimmed }),
            })
            const json = (await res.json()) as {
                ok?: boolean
                data?: { message?: string }
                error?: { message?: string }
            }

            if (!res.ok || !json.ok) {
                setResetError(
                    json.error?.message ?? 'Unable to submit reset request',
                )
                return
            }

            setResetSuccess(
                json.data?.message ??
                    'If an active account matches that email, a reset request has been sent to the Super Admin.',
            )
        } catch {
            setResetError('Unable to submit reset request')
        } finally {
            setResetSubmitting(false)
        }
    }

    return (
        <div className="w-full">
            <div className="mb-8 flex items-center gap-3">
                <span
                    aria-hidden="true"
                    className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-2xl text-white"
                >
                    <PiFactoryDuotone />
                </span>
                <div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                        Moto-Food ERP
                    </h2>
                    <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
                        TallowOps FIFO Traceability
                    </p>
                </div>
            </div>

            <div className="mb-6">
                <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                    Sign In
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                    Enter your assigned company email and password.
                </p>
            </div>

            {errorMessage && (
                <Alert showIcon type="danger" className="mb-4">
                    <span>{errorMessage}</span>
                </Alert>
            )}

            <Form onSubmit={handleLogin}>
                <FormItem label="Email" htmlFor="login-email">
                    <Input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        placeholder="name@motofood.co.th"
                        value={email}
                        prefix={
                            <PiEnvelopeDuotone
                                aria-hidden="true"
                                className="text-lg text-gray-400"
                            />
                        }
                        onChange={(e) => setEmail(e.target.value)}
                    />
                </FormItem>

                <FormItem label="Password" htmlFor="login-password">
                    <PasswordInput
                        id="login-password"
                        autoComplete="current-password"
                        placeholder="Enter password"
                        value={password}
                        prefix={
                            <PiLockKeyDuotone
                                aria-hidden="true"
                                className="text-lg text-gray-400"
                            />
                        }
                        onChange={(e) => setPassword(e.target.value)}
                    />
                </FormItem>

                <div className="mb-5 flex items-center justify-end">
                    <button
                        type="button"
                        className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary-deep hover:underline"
                        onClick={handleOpenReset}
                    >
                        <PiKeyDuotone aria-hidden="true" className="text-base" />
                        <span>Forgot password?</span>
                    </button>
                </div>

                <Button
                    block
                    type="submit"
                    variant="solid"
                    loading={submitting}
                    disabled={submitting}
                    icon={<PiSignInDuotone aria-hidden="true" />}
                >
                    {submitting ? 'Signing in...' : 'Sign In'}
                </Button>
            </Form>

            <Dialog
                isOpen={resetOpen}
                width={440}
                onClose={handleCloseReset}
                onRequestClose={handleCloseReset}
            >
                <div className="space-y-4">
                    <div className="flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                        >
                            <PiKeyDuotone />
                        </span>
                        <div>
                            <h5 className="text-base font-bold text-gray-900 dark:text-gray-100">
                                Request Password Reset
                            </h5>
                            <p className="text-xs text-gray-500">
                                Super Admin will generate a one-time temporary password.
                            </p>
                        </div>
                    </div>

                    {resetError && (
                        <Alert showIcon type="danger">
                            <span>{resetError}</span>
                        </Alert>
                    )}

                    {resetSuccess && (
                        <Alert showIcon type="success">
                            <span>{resetSuccess}</span>
                        </Alert>
                    )}

                    <Form onSubmit={handleRequestReset}>
                        <FormItem
                            label="Account Email"
                            htmlFor="reset-request-email"
                        >
                            <Input
                                id="reset-request-email"
                                type="email"
                                placeholder="name@motofood.co.th"
                                value={resetEmail}
                                prefix={
                                    <PiEnvelopeDuotone
                                        aria-hidden="true"
                                        className="text-lg text-gray-400"
                                    />
                                }
                                onChange={(e) => setResetEmail(e.target.value)}
                            />
                        </FormItem>

                        <div className="flex items-center justify-end gap-2 pt-2">
                            <Button
                                type="button"
                                variant="default"
                                onClick={handleCloseReset}
                            >
                                Close
                            </Button>
                            <Button
                                type="submit"
                                variant="solid"
                                loading={resetSubmitting}
                                disabled={resetSubmitting}
                                icon={
                                    <PiPaperPlaneTiltDuotone aria-hidden="true" />
                                }
                            >
                                Send Reset Request
                            </Button>
                        </div>
                    </Form>
                </div>
            </Dialog>
        </div>
    )
}
