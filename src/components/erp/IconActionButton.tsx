'use client'

import type { MouseEvent, ReactNode } from 'react'
import classNames from 'classnames'
import Button from '@/components/ui/Button'
import Tooltip from '@/components/ui/Tooltip'

export type IconActionTone =
    | 'neutral'
    | 'primary'
    | 'danger'
    | 'success'
    | 'warning'

export interface IconActionButtonProps {
    icon: ReactNode
    label: string
    onClick?: (e: MouseEvent<HTMLButtonElement>) => void
    tone?: IconActionTone
    disabled?: boolean
    size?: 'default' | 'touch'
    type?: 'button' | 'submit' | 'reset'
    className?: string
}

const TONE_CLASSES: Record<IconActionTone, string> = {
    neutral:
        'border-gray-200 bg-white text-gray-600 hover:border-primary hover:text-primary hover:bg-primary-subtle dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:border-primary dark:hover:text-primary',
    primary:
        'border-primary/20 bg-primary-subtle text-primary hover:bg-primary hover:text-white dark:hover:text-gray-950',
    danger:
        'border-error/20 bg-error-subtle/60 text-error hover:bg-error hover:text-white dark:hover:text-gray-950',
    success:
        'border-success/20 bg-success-subtle text-success hover:bg-success hover:text-white dark:hover:text-gray-950',
    warning:
        'border-warning/20 bg-warning-subtle text-warning hover:bg-warning hover:text-white dark:hover:text-gray-950',
}

const SIZE_CONFIG: Record<'default' | 'touch', { cls: string }> = {
    default: {
        cls: 'h-11 w-11 sm:h-9 sm:w-9 p-0 text-lg touch-manipulation',
    },
    touch: { cls: 'h-11 w-11 p-0 text-xl touch-manipulation' },
}

/**
 * Icon-only action button with mandatory accessible label, Phosphor icon, and tooltip.
 */
export function IconActionButton({
    icon,
    label,
    onClick,
    tone = 'neutral',
    disabled = false,
    size = 'default',
    type = 'button',
    className,
}: IconActionButtonProps) {
    const { cls } = SIZE_CONFIG[size]

    return (
        <Tooltip title={label}>
            <Button
                type={type}
                variant="plain"
                size="xs"
                disabled={disabled}
                aria-disabled={disabled || undefined}
                aria-label={label}
                onClick={onClick}
                className={classNames(
                    'inline-flex items-center justify-center rounded-lg border transition-colors duration-100',
                    !disabled && 'cursor-pointer',
                    cls,
                    TONE_CLASSES[tone],
                    className,
                )}
                icon={
                    <span
                        aria-hidden="true"
                        className="inline-flex items-center justify-center"
                    >
                        {icon}
                    </span>
                }
            />
        </Tooltip>
    )
}

export default IconActionButton
