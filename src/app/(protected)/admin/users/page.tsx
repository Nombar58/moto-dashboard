'use client'

import { useCallback, useEffect, useMemo, useState, useContext } from 'react'
import type { Role } from '@prisma/client'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiUsersThreeDuotone,
    PiUserPlusDuotone,
    PiArrowsClockwiseDuotone,
    PiPencilSimpleDuotone,
    PiTrashDuotone,
    PiKeyDuotone,
    PiCopyDuotone,
    PiCheckDuotone,
    PiUserDuotone,
    PiShieldWarningDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Avatar from '@/components/ui/Avatar'
import Badge from '@/components/ui/Badge'
import Button from '@/components/ui/Button'
import Card from '@/components/ui/Card'
import Dialog from '@/components/ui/Dialog'
import Input from '@/components/ui/Input'
import Tag from '@/components/ui/Tag'
import { Form, FormItem } from '@/components/ui/Form'
import {
    ErpDataTable,
    IconActionButton,
    StatusPill,
    CrudSlideDrawer,
    AuditReasonDialog,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'

const ROLES: Role[] = [
    'SUPER_ADMIN',
    'EXECUTIVE',
    'PLANNER',
    'PURCHASE',
    'STORE',
    'PRODUCTION',
    'QA',
]

const DEFAULT_DEPT_BY_ROLE: Record<Role, string> = {
    SUPER_ADMIN: 'ALL',
    EXECUTIVE: 'EXECUTIVE',
    PLANNER: 'PLANNING',
    PURCHASE: 'PURCHASE',
    STORE: 'STORE',
    PRODUCTION: 'PRODUCTION',
    QA: 'QA',
}

interface AdminUserRow {
    id: number
    email: string
    fullName: string
    phone: string | null
    avatarUrl: string | null
    role: Role
    department: string
    status: 'ACTIVE' | 'INACTIVE' | 'DELETED'
    mustChangePassword: boolean
    lastLoginAt: string | null
}

interface ResetRequestItem {
    id: number
    userId: number
    requestedEmail: string
    status: 'PENDING' | 'COMPLETED' | 'REJECTED'
    createdAt: string
    user: {
        id: number
        email: string
        fullName: string
        role: Role
        department: string
        status: string
    }
}

interface OneTimePasswordModalState {
    userEmail: string
    fullName: string
    tempPassword: string
}

function formatDateTime(value: string | null): string {
    if (!value) {
        return '—'
    }
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) {
        return '—'
    }
    return parsed.toISOString().slice(0, 16).replace('T', ' ')
}

export default function AdminUsersPage() {
    const { session } = useContext(SessionContext)

    const [users, setUsers] = useState<AdminUserRow[]>([])
    const [pendingResets, setPendingResets] = useState<ResetRequestItem[]>([])
    const [loading, setLoading] = useState(false)
    const [pageError, setPageError] = useState<string | null>(null)
    const [roleFilter, setRoleFilter] = useState<string>('ALL')

    // Create Drawer
    const [createOpen, setCreateOpen] = useState(false)
    const [createSubmitting, setCreateSubmitting] = useState(false)
    const [createError, setCreateError] = useState<string | null>(null)
    const [createEmail, setCreateEmail] = useState('')
    const [createFullName, setCreateFullName] = useState('')
    const [createPhone, setCreatePhone] = useState('')
    const [createRole, setCreateRole] = useState<Role>('STORE')
    const [createDepartment, setCreateDepartment] = useState('STORE')
    const [createPassword, setCreatePassword] = useState('')

    // Edit Drawer
    const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null)
    const [editSubmitting, setEditSubmitting] = useState(false)
    const [editError, setEditError] = useState<string | null>(null)
    const [editFullName, setEditFullName] = useState('')
    const [editPhone, setEditPhone] = useState('')
    const [editRole, setEditRole] = useState<Role>('STORE')
    const [editDepartment, setEditDepartment] = useState('')
    const [editStatus, setEditStatus] = useState<'ACTIVE' | 'INACTIVE'>(
        'ACTIVE',
    )
    const [editReason, setEditReason] = useState('')

    // Soft Delete Audit Dialog
    const [deletingUser, setDeletingUser] = useState<AdminUserRow | null>(null)
    const [deleteSubmitting, setDeleteSubmitting] = useState(false)

    // One-time Temp Password Modal
    const [oneTimeModal, setOneTimeModal] =
        useState<OneTimePasswordModalState | null>(null)
    const [copied, setCopied] = useState(false)

    const loadData = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
            const [usersRes, resetsRes] = await Promise.all([
                fetch('/api/users?pageSize=100', { cache: 'no-store' }),
                fetch('/api/users/reset-requests?status=PENDING&pageSize=50', {
                    cache: 'no-store',
                }),
            ])

            const usersJson = (await usersRes.json()) as {
                ok?: boolean
                data?: AdminUserRow[]
                error?: { message?: string }
            }
            const resetsJson = (await resetsRes.json()) as {
                ok?: boolean
                data?: ResetRequestItem[]
                error?: { message?: string }
            }

            if (!usersRes.ok || !usersJson.ok) {
                setPageError(
                    usersJson.error?.message ?? 'Unable to load users list',
                )
            } else {
                setUsers(usersJson.data ?? [])
            }

            if (resetsRes.ok && resetsJson.ok) {
                setPendingResets(resetsJson.data ?? [])
            }
        } catch {
            setPageError('Unable to reach user management API')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void loadData()
    }, [loadData])

    const notifyHeaderResetBadge = () => {
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('mf:reset-requests-updated'))
        }
    }

    const handleOpenCreate = () => {
        setCreateEmail('')
        setCreateFullName('')
        setCreatePhone('')
        setCreateRole('STORE')
        setCreateDepartment('STORE')
        setCreatePassword('')
        setCreateError(null)
        setCreateOpen(true)
    }

    const handleCreateUser = async () => {
        setCreateError(null)
        if (!createEmail.trim() || !createFullName.trim()) {
            setCreateError('Email and full name are required')
            return
        }

        setCreateSubmitting(true)
        try {
            const payload: Record<string, unknown> = {
                email: createEmail.trim().toLowerCase(),
                fullName: createFullName.trim(),
                phone: createPhone.trim() || null,
                role: createRole,
                department:
                    createDepartment.trim() || DEFAULT_DEPT_BY_ROLE[createRole],
            }
            if (createPassword.trim()) {
                payload.password = createPassword.trim()
            }

            const res = await fetch('/api/users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })

            const json = (await res.json()) as {
                ok?: boolean
                data?: { user: AdminUserRow; tempPassword?: string }
                error?: { message?: string }
            }

            if (!res.ok || !json.ok || !json.data) {
                setCreateError(json.error?.message ?? 'Unable to create user')
                return
            }

            setCreateOpen(false)
            if (json.data.tempPassword) {
                setCopied(false)
                setOneTimeModal({
                    userEmail: json.data.user.email,
                    fullName: json.data.user.fullName,
                    tempPassword: json.data.tempPassword,
                })
            }
            await loadData()
        } catch {
            setCreateError('Unable to create user')
        } finally {
            setCreateSubmitting(false)
        }
    }

    const handleOpenEdit = useCallback((user: AdminUserRow) => {
        setEditingUser(user)
        setEditFullName(user.fullName)
        setEditPhone(user.phone ?? '')
        setEditRole(user.role)
        setEditDepartment(user.department)
        setEditStatus(user.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE')
        setEditReason('')
        setEditError(null)
    }, [])

    const handleSaveEdit = async () => {
        if (!editingUser) {
            return
        }
        setEditError(null)
        if (!editFullName.trim()) {
            setEditError('Full name is required')
            return
        }

        setEditSubmitting(true)
        try {
            const res = await fetch(`/api/users/${editingUser.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fullName: editFullName.trim(),
                    phone: editPhone.trim() || null,
                    role: editRole,
                    department: editDepartment.trim() || editingUser.department,
                    status: editStatus,
                    ...(editReason.trim() ? { reason: editReason.trim() } : {}),
                }),
            })

            const json = (await res.json()) as {
                ok?: boolean
                error?: { message?: string }
            }

            if (!res.ok || !json.ok) {
                setEditError(json.error?.message ?? 'Unable to update user')
                return
            }

            setEditingUser(null)
            await loadData()
        } catch {
            setEditError('Unable to update user')
        } finally {
            setEditSubmitting(false)
        }
    }

    const handleConfirmSoftDelete = async (reason: string) => {
        if (!deletingUser) {
            return
        }
        setDeleteSubmitting(true)
        setPageError(null)
        try {
            const res = await fetch(`/api/users/${deletingUser.id}`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason }),
            })
            const json = (await res.json()) as {
                ok?: boolean
                error?: { message?: string }
            }
            if (!res.ok || !json.ok) {
                setPageError(json.error?.message ?? 'Unable to delete user')
                return
            }
            setDeletingUser(null)
            await loadData()
            notifyHeaderResetBadge()
        } catch {
            setPageError('Unable to delete user')
        } finally {
            setDeleteSubmitting(false)
        }
    }

    const handleGenerateTempPassword = useCallback(
        async (target: { id: number; email: string; fullName: string }) => {
            setPageError(null)
            try {
                const res = await fetch(
                    `/api/users/${target.id}/reset-password`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            reason: 'Super Admin password reset',
                        }),
                    },
                )
                const json = (await res.json()) as {
                    ok?: boolean
                    data?: { user: AdminUserRow; tempPassword: string }
                    error?: { message?: string }
                }

                if (!res.ok || !json.ok || !json.data?.tempPassword) {
                    setPageError(
                        json.error?.message ??
                            'Unable to generate temporary password',
                    )
                    return
                }

                setCopied(false)
                setOneTimeModal({
                    userEmail: json.data.user.email,
                    fullName: json.data.user.fullName,
                    tempPassword: json.data.tempPassword,
                })
                await loadData()
                notifyHeaderResetBadge()
            } catch {
                setPageError('Unable to generate temporary password')
            }
        },
        [loadData],
    )

    const handleCopyTempPassword = async () => {
        if (!oneTimeModal) {
            return
        }
        try {
            await navigator.clipboard?.writeText(oneTimeModal.tempPassword)
            setCopied(true)
        } catch {
            setCopied(false)
        }
    }

    const handleCloseTempModal = () => {
        setOneTimeModal(null)
        setCopied(false)
    }

    const filteredUsers = useMemo(() => {
        if (roleFilter === 'ALL') {
            return users
        }
        return users.filter((u) => u.role === roleFilter)
    }, [users, roleFilter])

    const columns = useMemo<ColumnDef<AdminUserRow>[]>(
        () => [
            {
                accessorKey: 'fullName',
                header: 'User',
                cell: ({ row }) => {
                    const user = row.original
                    return (
                        <div className="flex items-center gap-2.5">
                            <Avatar
                                size={32}
                                src={user.avatarUrl ?? undefined}
                                icon={<PiUserDuotone aria-hidden="true" />}
                            />
                            <div className="min-w-0">
                                <div className="truncate font-semibold text-gray-900 dark:text-gray-100">
                                    {user.fullName}
                                </div>
                                <div className="truncate font-mono text-xs text-gray-500">
                                    {user.email}
                                </div>
                            </div>
                        </div>
                    )
                },
            },
            {
                accessorKey: 'role',
                header: 'Role',
                cell: ({ row }) => (
                    <Tag className="font-mono text-xs">{row.original.role}</Tag>
                ),
            },
            {
                accessorKey: 'department',
                header: 'Department',
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-gray-700 dark:text-gray-300">
                        {row.original.department}
                    </span>
                ),
            },
            {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => (
                    <div className="flex items-center gap-1.5">
                        <StatusPill
                            status={
                                row.original.status === 'ACTIVE'
                                    ? 'ACTIVE'
                                    : 'INACTIVE'
                            }
                        />
                        {row.original.mustChangePassword && (
                            <StatusPill status="PENDING" code="PW_RESET" />
                        )}
                    </div>
                ),
            },
            {
                accessorKey: 'lastLoginAt',
                header: 'Last Login',
                cell: ({ row }) => (
                    <span className="font-mono text-xs tabular-nums text-gray-500">
                        {formatDateTime(row.original.lastLoginAt)}
                    </span>
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const user = row.original
                    const isSelf = user.id === session?.userId
                    return (
                        <div className="flex items-center gap-2">
                            <IconActionButton
                                icon={<PiPencilSimpleDuotone />}
                                label="Edit user"
                                tone="neutral"
                                onClick={() => handleOpenEdit(user)}
                            />
                            <IconActionButton
                                icon={<PiKeyDuotone />}
                                label="Generate temp password"
                                tone="warning"
                                onClick={() =>
                                    void handleGenerateTempPassword(user)
                                }
                            />
                            <IconActionButton
                                icon={<PiTrashDuotone />}
                                label="Soft delete user"
                                tone="danger"
                                disabled={isSelf}
                                onClick={() => setDeletingUser(user)}
                            />
                        </div>
                    )
                },
            },
        ],
        [session?.userId, handleOpenEdit, handleGenerateTempPassword],
    )

    if (session && session.role !== 'SUPER_ADMIN') {
        return (
            <Alert showIcon type="danger">
                <span>
                    Only Super Admin users can access User Management.
                </span>
            </Alert>
        )
    }

    return (
        <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                    >
                        <PiUsersThreeDuotone />
                    </span>
                    <div>
                        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
                            User Management
                        </h1>
                        <p className="text-xs text-gray-500">
                            Super Admin account provisioning, RBAC roles, and password resets
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <div className="inline-flex items-center gap-2 rounded-lg border border-warning/30 bg-warning-subtle px-3 py-1.5 text-xs font-semibold text-warning">
                        <PiKeyDuotone aria-hidden="true" className="text-base" />
                        <span>Pending Resets</span>
                        <Badge
                            data-testid="pending-reset-count"
                            content={pendingResets.length}
                            innerClass="bg-warning text-white"
                        />
                    </div>

                    <IconActionButton
                        icon={<PiArrowsClockwiseDuotone />}
                        label="Refresh users"
                        tone="neutral"
                        disabled={loading}
                        onClick={() => void loadData()}
                    />

                    <Button
                        type="button"
                        variant="solid"
                        size="sm"
                        icon={<PiUserPlusDuotone aria-hidden="true" />}
                        onClick={handleOpenCreate}
                    >
                        + User
                    </Button>
                </div>
            </div>

            {pageError && (
                <Alert showIcon type="danger">
                    <span>{pageError}</span>
                </Alert>
            )}

            {pendingResets.length > 0 && (
                <Card className="border border-warning/30 bg-warning-subtle/30">
                    <div className="mb-3 flex items-center gap-2">
                        <PiKeyDuotone
                            aria-hidden="true"
                            className="text-lg text-warning"
                        />
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                            Pending Password Reset Requests
                        </h2>
                    </div>
                    <div className="divide-y divide-gray-200 dark:divide-gray-700">
                        {pendingResets.map((req) => (
                            <div
                                key={req.id}
                                className="flex flex-wrap items-center justify-between gap-3 py-2"
                            >
                                <div className="flex items-center gap-3">
                                    <div>
                                        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                                            {req.user.fullName}
                                        </span>
                                        <span className="ml-2 font-mono text-xs text-gray-500">
                                            {req.user.email}
                                        </span>
                                    </div>
                                    <Tag className="font-mono text-xs">
                                        {req.user.role}
                                    </Tag>
                                    <span className="font-mono text-xs tabular-nums text-gray-400">
                                        {formatDateTime(req.createdAt)}
                                    </span>
                                </div>
                                <IconActionButton
                                    icon={<PiKeyDuotone />}
                                    label="Generate temp password"
                                    tone="warning"
                                    onClick={() =>
                                        void handleGenerateTempPassword(
                                            req.user,
                                        )
                                    }
                                />
                            </div>
                        ))}
                    </div>
                </Card>
            )}

            <ErpDataTable
                data={filteredUsers}
                columns={columns}
                searchPlaceholder="Search user name or email..."
                emptyLabel={loading ? 'Loading users...' : 'No users found'}
                toolbarActions={
                    <select
                        aria-label="Filter by role"
                        className="input input-sm h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium dark:border-gray-700 dark:bg-gray-800"
                        value={roleFilter}
                        onChange={(e) => setRoleFilter(e.target.value)}
                    >
                        <option value="ALL">All Roles</option>
                        {ROLES.map((role) => (
                            <option key={role} value={role}>
                                {role}
                            </option>
                        ))}
                    </select>
                }
            />

            <CrudSlideDrawer
                open={createOpen}
                title="Create User"
                icon={<PiUserPlusDuotone />}
                submitLabel="Create User"
                submitting={createSubmitting}
                onClose={() => setCreateOpen(false)}
                onSubmit={() => void handleCreateUser()}
            >
                <div className="space-y-4">
                    {createError && (
                        <Alert showIcon type="danger">
                            <span>{createError}</span>
                        </Alert>
                    )}

                    <Form onSubmit={(e) => e.preventDefault()}>
                        <FormItem label="Email" htmlFor="create-user-email">
                            <Input
                                id="create-user-email"
                                type="email"
                                placeholder="staff@motofood.co.th"
                                value={createEmail}
                                onChange={(e) => setCreateEmail(e.target.value)}
                            />
                        </FormItem>

                        <FormItem
                            label="Full Name"
                            htmlFor="create-user-fullname"
                        >
                            <Input
                                id="create-user-fullname"
                                placeholder="Full name"
                                value={createFullName}
                                onChange={(e) =>
                                    setCreateFullName(e.target.value)
                                }
                            />
                        </FormItem>

                        <FormItem label="Phone" htmlFor="create-user-phone">
                            <Input
                                id="create-user-phone"
                                placeholder="08x-xxx-xxxx"
                                value={createPhone}
                                onChange={(e) => setCreatePhone(e.target.value)}
                            />
                        </FormItem>

                        <FormItem label="Role" htmlFor="create-user-role">
                            <select
                                id="create-user-role"
                                className="input input-md h-11 w-full rounded-xl border border-gray-200 bg-gray-100 px-3 text-sm dark:border-gray-700 dark:bg-gray-700"
                                value={createRole}
                                onChange={(e) => {
                                    const nextRole = e.target.value as Role
                                    setCreateRole(nextRole)
                                    setCreateDepartment(
                                        DEFAULT_DEPT_BY_ROLE[nextRole],
                                    )
                                }}
                            >
                                {ROLES.map((role) => (
                                    <option key={role} value={role}>
                                        {role}
                                    </option>
                                ))}
                            </select>
                        </FormItem>

                        <FormItem
                            label="Department"
                            htmlFor="create-user-department"
                        >
                            <Input
                                id="create-user-department"
                                value={createDepartment}
                                onChange={(e) =>
                                    setCreateDepartment(e.target.value)
                                }
                            />
                        </FormItem>

                        <FormItem
                            label="Initial Password (optional)"
                            htmlFor="create-user-password"
                        >
                            <Input
                                id="create-user-password"
                                type="text"
                                placeholder="Leave blank to auto-generate 12-char password"
                                value={createPassword}
                                onChange={(e) =>
                                    setCreatePassword(e.target.value)
                                }
                            />
                        </FormItem>
                    </Form>
                </div>
            </CrudSlideDrawer>

            <CrudSlideDrawer
                open={Boolean(editingUser)}
                title={`Edit User${editingUser ? ` — ${editingUser.email}` : ''}`}
                icon={<PiPencilSimpleDuotone />}
                submitLabel="Save Changes"
                submitting={editSubmitting}
                onClose={() => setEditingUser(null)}
                onSubmit={() => void handleSaveEdit()}
            >
                <div className="space-y-4">
                    {editError && (
                        <Alert showIcon type="danger">
                            <span>{editError}</span>
                        </Alert>
                    )}

                    <Form onSubmit={(e) => e.preventDefault()}>
                        <FormItem
                            label="Full Name"
                            htmlFor="edit-user-fullname"
                        >
                            <Input
                                id="edit-user-fullname"
                                value={editFullName}
                                onChange={(e) =>
                                    setEditFullName(e.target.value)
                                }
                            />
                        </FormItem>

                        <FormItem label="Phone" htmlFor="edit-user-phone">
                            <Input
                                id="edit-user-phone"
                                value={editPhone}
                                onChange={(e) => setEditPhone(e.target.value)}
                            />
                        </FormItem>

                        <FormItem label="Role" htmlFor="edit-user-role">
                            <select
                                id="edit-user-role"
                                className="input input-md h-11 w-full rounded-xl border border-gray-200 bg-gray-100 px-3 text-sm dark:border-gray-700 dark:bg-gray-700"
                                value={editRole}
                                onChange={(e) => {
                                    const nextRole = e.target.value as Role
                                    setEditRole(nextRole)
                                    setEditDepartment(
                                        DEFAULT_DEPT_BY_ROLE[nextRole],
                                    )
                                }}
                            >
                                {ROLES.map((role) => (
                                    <option key={role} value={role}>
                                        {role}
                                    </option>
                                ))}
                            </select>
                        </FormItem>

                        <FormItem
                            label="Department"
                            htmlFor="edit-user-department"
                        >
                            <Input
                                id="edit-user-department"
                                value={editDepartment}
                                onChange={(e) =>
                                    setEditDepartment(e.target.value)
                                }
                            />
                        </FormItem>

                        <FormItem label="Status" htmlFor="edit-user-status">
                            <select
                                id="edit-user-status"
                                className="input input-md h-11 w-full rounded-xl border border-gray-200 bg-gray-100 px-3 text-sm dark:border-gray-700 dark:bg-gray-700"
                                value={editStatus}
                                onChange={(e) =>
                                    setEditStatus(
                                        e.target.value as 'ACTIVE' | 'INACTIVE',
                                    )
                                }
                            >
                                <option value="ACTIVE">ACTIVE</option>
                                <option value="INACTIVE">INACTIVE</option>
                            </select>
                        </FormItem>

                        <FormItem
                            label="Audit Reason"
                            htmlFor="edit-user-reason"
                        >
                            <Input
                                id="edit-user-reason"
                                placeholder="Reason for user update..."
                                value={editReason}
                                onChange={(e) => setEditReason(e.target.value)}
                            />
                        </FormItem>
                    </Form>
                </div>
            </CrudSlideDrawer>

            <AuditReasonDialog
                open={Boolean(deletingUser)}
                title={`Soft Delete User${deletingUser ? ` — ${deletingUser.fullName}` : ''}`}
                confirmLabel="Confirm Delete"
                submitting={deleteSubmitting}
                onCancel={() => setDeletingUser(null)}
                onConfirm={(reason) => void handleConfirmSoftDelete(reason)}
            />

            <Dialog
                isOpen={Boolean(oneTimeModal)}
                width={460}
                onClose={handleCloseTempModal}
                onRequestClose={handleCloseTempModal}
            >
                {oneTimeModal && (
                    <div className="space-y-4">
                        <div className="flex items-center gap-2.5">
                            <span
                                aria-hidden="true"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-warning-subtle text-xl text-warning"
                            >
                                <PiShieldWarningDuotone />
                            </span>
                            <div>
                                <h5 className="text-base font-bold text-gray-900 dark:text-gray-100">
                                    One-Time Temporary Password
                                </h5>
                                <p className="font-mono text-xs text-gray-500">
                                    {oneTimeModal.fullName} ({oneTimeModal.userEmail})
                                </p>
                            </div>
                        </div>

                        <Alert showIcon type="warning">
                            <span className="text-xs">
                                Shown once only. Copy and deliver securely; the user must change it on next sign-in.
                            </span>
                        </Alert>

                        <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 dark:border-gray-700 dark:bg-gray-800">
                            <code className="font-mono text-base font-bold tracking-wider tabular-nums text-gray-900 dark:text-gray-100">
                                {oneTimeModal.tempPassword}
                            </code>
                            <IconActionButton
                                icon={
                                    copied ? (
                                        <PiCheckDuotone />
                                    ) : (
                                        <PiCopyDuotone />
                                    )
                                }
                                label="Copy temporary password"
                                tone={copied ? 'success' : 'primary'}
                                onClick={() => void handleCopyTempPassword()}
                            />
                        </div>

                        <div className="flex justify-end">
                            <Button
                                type="button"
                                variant="solid"
                                onClick={handleCloseTempModal}
                            >
                                Done
                            </Button>
                        </div>
                    </div>
                )}
            </Dialog>
        </div>
    )
}
