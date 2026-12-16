'use client'

import type { ReactNode } from 'react'
import classNames from 'classnames'
import {
    PiCheckCircleDuotone,
    PiXCircleDuotone,
    PiClockDuotone,
    PiQueueDuotone,
    PiClockCounterClockwiseDuotone,
    PiWarningCircleDuotone,
    PiMinusCircleDuotone,
} from 'react-icons/pi'
import Tag from '@/components/ui/Tag'

export type StatusPillType =
    | 'PASS'
    | 'FAIL'
    | 'PENDING'
    | 'FIFO'
    | 'BACKDATED'
    | 'OVERDUE'
    | 'ACTIVE'
    | 'INACTIVE'

export interface StatusPillProps {
    status: StatusPillType
    code?: string
    className?: string
}

const STATUS_CONFIG: Record<
    StatusPillType,
    { icon: ReactNode; className: string }
> = {
    PASS: {
        icon: <PiCheckCircleDuotone />,
        className: 'bg-success-subtle text-success border-success/20',
    },
    FAIL: {
        icon: <PiXCircleDuotone />,
        className: 'bg-error-subtle text-error border-error/20',
    },
    PENDING: {
        icon: <PiClockDuotone />,
        className: 'bg-warning-subtle text-warning border-warning/20',
    },
    FIFO: {
        icon: <PiQueueDuotone />,
        className: 'bg-primary-subtle text-primary border-primary/20',
    },
    BACKDATED: {
        icon: <PiClockCounterClockwiseDuotone />,
        className: 'bg-warning-subtle text-warning border-warning/20',
    },
    OVERDUE: {
        icon: <PiWarningCircleDuotone />,
        className: 'bg-error-subtle text-error border-error/20',
    },
    ACTIVE: {
        icon: <PiCheckCircleDuotone />,
        className: 'bg-success-subtle text-success border-success/20',
    },
    INACTIVE: {
        icon: <PiMinusCircleDuotone />,
        className:
            'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-700/80 dark:text-gray-300 dark:border-gray-600',
    },
}

/**
 * Compact status badge pairing a Phosphor Duotone icon with a 1-word status or lot code.
 */
export function StatusPill({ status, code, className }: StatusPillProps) {
    const config = STATUS_CONFIG[status]

    return (
        <Tag
            data-testid="status-pill"
            className={classNames(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide',
                config.className,
                className,
            )}
        >
            <span
                aria-hidden="true"
                className="inline-flex items-center text-sm"
            >
                {config.icon}
            </span>
            <span className={code ? 'font-mono tabular-nums' : undefined}>
                {code ?? status}
            </span>
        </Tag>
    )
}

export default StatusPill
