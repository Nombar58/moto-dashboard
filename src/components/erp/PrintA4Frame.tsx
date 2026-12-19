'use client'

import type { ReactNode } from 'react'
import classNames from 'classnames'
import { PiPrinterDuotone } from 'react-icons/pi'
import IconActionButton from './IconActionButton'

export interface PrintA4FrameProps {
    docTitle: string
    subtitle?: string
    actions?: ReactNode
    children: ReactNode
    className?: string
}

/**
 * A4 printable document wrapper for SO, Delivery Note (DN), and COA documents.
 */
export function PrintA4Frame({
    docTitle,
    subtitle,
    actions,
    children,
    className,
}: PrintA4FrameProps) {
    const handlePrint = () => {
        if (
            typeof document !== 'undefined' &&
            document.activeElement instanceof HTMLElement
        ) {
            document.activeElement.blur()
        }
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
            window.print()
        }
    }

    return (
        <div
            className={classNames(
                'print-a4-frame print-doc-font font-print mx-auto w-full max-w-[210mm] rounded-xl border border-gray-200 bg-white p-4 text-gray-900 sm:p-6 print:border-0 print:p-0',
                className,
            )}
        >
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
                <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src="/img/logo/moto-logo.png"
                        alt="MOTO Factory Management"
                        className="h-10 w-10 shrink-0 rounded-none bg-white object-contain"
                    />
                    <div>
                        <h3 className="text-xl font-bold tracking-tight text-gray-900">
                            {docTitle}
                        </h3>
                        {subtitle && (
                            <div className="mt-0.5 text-xs font-medium text-gray-500">
                                {subtitle}
                            </div>
                        )}
                    </div>
                </div>
                <div className="no-print flex items-center gap-2">
                    {actions}
                    <IconActionButton
                        icon={<PiPrinterDuotone />}
                        label="Print A4"
                        tone="primary"
                        onClick={handlePrint}
                    />
                </div>
            </div>
            <div>{children}</div>
        </div>
    )
}

export default PrintA4Frame
