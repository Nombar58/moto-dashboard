'use client'

import type { ReactNode } from 'react'
import Drawer from '@/components/ui/Drawer'
import Button from '@/components/ui/Button'

export interface CrudSlideDrawerProps {
    open: boolean
    title: string
    icon?: ReactNode
    onClose: () => void
    onSubmit: () => void
    submitting?: boolean
    submitLabel?: string
    cancelLabel?: string
    width?: number
    children: ReactNode
}

/**
 * Slide-over CRUD drawer keeping underlying table context visible.
 */
export function CrudSlideDrawer({
    open,
    title,
    icon,
    onClose,
    onSubmit,
    submitting = false,
    submitLabel = 'Save',
    cancelLabel = 'Cancel',
    width = 520,
    children,
}: CrudSlideDrawerProps) {
    return (
        <Drawer
            isOpen={open}
            width={width}
            onClose={onClose}
            onRequestClose={onClose}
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
                <div className="flex w-full items-center justify-end gap-2.5">
                    <Button
                        type="button"
                        variant="default"
                        disabled={submitting}
                        aria-disabled={submitting || undefined}
                        className="flex-1 sm:flex-none min-h-11 sm:min-h-0 touch-manipulation"
                        onClick={onClose}
                    >
                        {cancelLabel}
                    </Button>
                    <Button
                        type="button"
                        variant="solid"
                        disabled={submitting}
                        aria-disabled={submitting || undefined}
                        loading={submitting}
                        className="flex-1 sm:flex-none min-h-11 sm:min-h-0 touch-manipulation"
                        onClick={onSubmit}
                    >
                        {submitLabel}
                    </Button>
                </div>
            }
        >
            {children}
        </Drawer>
    )
}

export default CrudSlideDrawer
