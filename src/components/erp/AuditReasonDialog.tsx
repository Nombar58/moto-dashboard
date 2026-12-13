'use client'

import { useState, useEffect } from 'react'
import { PiNotePencilDuotone } from 'react-icons/pi'
import Dialog from '@/components/ui/Dialog'
import Input from '@/components/ui/Input'
import Button from '@/components/ui/Button'

export interface AuditReasonDialogProps {
    open: boolean
    title: string
    onCancel: () => void
    onConfirm: (reason: string) => void
    confirmLabel?: string
    cancelLabel?: string
    placeholder?: string
    submitting?: boolean
}

/**
 * Mandatory audit-reason confirmation dialog for Edit and Delete actions.
 */
export function AuditReasonDialog({
    open,
    title,
    onCancel,
    onConfirm,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    placeholder = 'Enter audit reason...',
    submitting = false,
}: AuditReasonDialogProps) {
    const [reason, setReason] = useState('')

    useEffect(() => {
        if (!open) {
            setReason('')
        }
    }, [open])

    const trimmedReason = reason.trim()
    const canConfirm = trimmedReason.length > 0 && !submitting

    const handleConfirm = () => {
        if (!canConfirm) {
            return
        }
        onConfirm(trimmedReason)
    }

    return (
        <Dialog
            isOpen={open}
            width={440}
            onClose={onCancel}
            onRequestClose={onCancel}
        >
            <div className="space-y-4">
                <div className="flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-xl text-primary"
                    >
                        <PiNotePencilDuotone />
                    </span>
                    <h5 className="text-base font-bold text-gray-900 dark:text-gray-100">
                        {title}
                    </h5>
                </div>

                <Input
                    textArea
                    rows={3}
                    value={reason}
                    placeholder={placeholder}
                    aria-label="Audit reason"
                    onChange={(e) => setReason(e.target.value)}
                />

                <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                        type="button"
                        variant="default"
                        disabled={submitting}
                        aria-disabled={submitting || undefined}
                        onClick={onCancel}
                    >
                        {cancelLabel}
                    </Button>
                    <Button
                        type="button"
                        variant="solid"
                        disabled={!canConfirm}
                        aria-disabled={!canConfirm || undefined}
                        loading={submitting}
                        onClick={handleConfirm}
                    >
                        {confirmLabel}
                    </Button>
                </div>
            </div>
        </Dialog>
    )
}

export default AuditReasonDialog
