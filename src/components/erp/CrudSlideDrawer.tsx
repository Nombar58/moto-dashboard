'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Drawer from '@/components/ui/Drawer'
import Button from '@/components/ui/Button'

export interface CrudSlideDrawerProps {
    open: boolean
    title: string
    icon?: ReactNode
    onClose: () => void
    onSubmit: () => void
    submitting?: boolean
    isDirty?: boolean
    submitLabel?: string
    cancelLabel?: string
    width?: number
    children: ReactNode
}

/**
 * Slide-over CRUD drawer keeping underlying table context visible.
 * Supports Cmd/Ctrl+Enter quick submit and an optional unsaved-changes guard when isDirty is true.
 */
export function CrudSlideDrawer({
    open,
    title,
    icon,
    onClose,
    onSubmit,
    submitting = false,
    isDirty = false,
    submitLabel = 'Save',
    cancelLabel = 'Cancel',
    width = 520,
    children,
}: CrudSlideDrawerProps) {
    const [confirmingDiscard, setConfirmingDiscard] = useState(false)

    useEffect(() => {
        if (!open || !isDirty) {
            setConfirmingDiscard(false)
        }
    }, [open, isDirty])

    const handleRequestClose = useCallback(() => {
        if (submitting) {
            return
        }
        if (isDirty && !confirmingDiscard) {
            setConfirmingDiscard(true)
            return
        }
        setConfirmingDiscard(false)
        onClose()
    }, [confirmingDiscard, isDirty, onClose, submitting])

    useEffect(() => {
        if (!open) {
            return
        }
        const onKeyDown = (e: KeyboardEvent) => {
            if (
                (e.metaKey || e.ctrlKey) &&
                e.key === 'Enter' &&
                !submitting
            ) {
                e.preventDefault()
                onSubmit()
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [open, onSubmit, submitting])

    return (
        <Drawer
            isOpen={open}
            width={width}
            onClose={handleRequestClose}
            onRequestClose={handleRequestClose}
            title={
                <span className="inline-flex items-center gap-2 text-base font-bold text-gray-900 dark:text-gray-100">
                    {icon && (
                        <span
                            aria-hidden="true"
                            className="inline-flex text-xl text-primary"
                        >
                            {icon}
                        </span>
                    )}
                    <span>{title}</span>
                </span>
            }
            footer={
                <div className="w-full space-y-2.5">
                    {confirmingDiscard && (
                        <div
                            role="alert"
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-subtle px-3 py-2 text-xs text-warning"
                        >
                            <span className="font-semibold text-gray-900 dark:text-gray-100">
                                มีการแก้ไขที่ยังไม่บันทึก
                                ต้องการปิดหน้าต่างหรือไม่?
                            </span>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="default"
                                    onClick={() => setConfirmingDiscard(false)}
                                >
                                    อยู่ต่อ
                                </Button>
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="solid"
                                    onClick={() => {
                                        setConfirmingDiscard(false)
                                        onClose()
                                    }}
                                >
                                    ปิดโดยไม่บันทึก
                                </Button>
                            </div>
                        </div>
                    )}
                    <div className="flex w-full items-center justify-end gap-2.5">
                        <Button
                            type="button"
                            variant="default"
                            disabled={submitting}
                            aria-disabled={submitting || undefined}
                            className="flex-1 sm:flex-none min-h-11 sm:min-h-0 touch-manipulation"
                            onClick={handleRequestClose}
                        >
                            {cancelLabel}
                        </Button>
                        <Button
                            type="button"
                            variant="solid"
                            aria-label={submitLabel}
                            disabled={submitting}
                            aria-disabled={submitting || undefined}
                            loading={submitting}
                            className="flex-1 sm:flex-none min-h-11 sm:min-h-0 touch-manipulation"
                            onClick={onSubmit}
                        >
                            <span>{submitLabel}</span>
                            <kbd
                                aria-hidden="true"
                                className="ml-1.5 hidden rounded border border-current/25 px-1 py-0.5 font-mono text-[10px] opacity-80 sm:inline"
                            >
                                ⌘↵
                            </kbd>
                        </Button>
                    </div>
                </div>
            }
        >
            {children}
        </Drawer>
    )
}

export default CrudSlideDrawer
