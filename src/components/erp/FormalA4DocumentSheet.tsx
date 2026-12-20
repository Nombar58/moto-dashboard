'use client'

import type { ReactNode } from 'react'
import { PiPrinterDuotone, PiXDuotone } from 'react-icons/pi'
import IconActionButton from './IconActionButton'

export interface CompanyLetterheadInfo {
    name: string
    address: string
    email?: string
    logoSrc?: string
}

export const MOTO_COMPANY_LETTERHEAD: Required<CompanyLetterheadInfo> = {
    name: 'MOTO FOODS CO.,LTD.',
    address:
        '225/1 Moo 3 Nong Bua Sala, Mueang Nakhon Ratchasima, Nakhon Ratchasima 30000',
    email: 'admin@moto-food.com',
    logoSrc: '/img/logo/moto-logo.png',
}

export interface FormalA4DocumentSheetProps {
    previewTitle: string
    toolbarStart?: ReactNode
    docTitle: string
    docNo: string
    formDocNo?: string
    company?: CompanyLetterheadInfo
    closeLabel?: string
    onClose: () => void
    children: ReactNode
}

/**
 * Unified formal A4 document wrapper matching MOTO FOODS CO.,LTD. letterhead (COA template).
 * Keeps screen toolbar non-printable and renders crisp black-on-white Angsana New A4 output.
 */
export function FormalA4DocumentSheet({
    previewTitle,
    toolbarStart,
    docTitle,
    docNo,
    formDocNo,
    company = MOTO_COMPANY_LETTERHEAD,
    closeLabel = 'Close Print Preview',
    onClose,
    children,
}: FormalA4DocumentSheetProps) {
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

    const logoSrc = company.logoSrc ?? MOTO_COMPANY_LETTERHEAD.logoSrc
    const email = company.email ?? MOTO_COMPANY_LETTERHEAD.email

    return (
        <>
            {/* Non-printable Screen Action Bar */}
            <div className="no-print mx-auto mb-3 flex w-full max-w-[210mm] flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-2.5 shadow-sm">
                <div className="min-w-0 flex-1">
                    {toolbarStart ?? (
                        <span className="font-mono text-xs font-semibold text-gray-700">
                            {previewTitle}
                        </span>
                    )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <IconActionButton
                        icon={<PiXDuotone />}
                        label={closeLabel}
                        tone="neutral"
                        onClick={onClose}
                    />
                    <IconActionButton
                        icon={<PiPrinterDuotone />}
                        label="Print A4"
                        tone="primary"
                        onClick={handlePrint}
                    />
                </div>
            </div>

            {/* A4 Printable Formal Letterhead Sheet */}
            <div className="print-a4-frame print-doc-font font-print mx-auto w-full max-w-[210mm] rounded-xl border border-gray-200 bg-white px-5 py-6 text-black sm:px-14 sm:py-10 print:rounded-none print:border-0 print:px-10 print:py-4">
                <header className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6 print:flex-row print:items-center print:gap-6">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={logoSrc}
                        alt={company.name}
                        className="h-20 w-20 shrink-0 bg-white object-contain"
                    />
                    <div className="text-[16px] leading-snug text-black">
                        <div className="text-[18px] font-bold tracking-wide">
                            {company.name}
                        </div>
                        <div className="mt-0.5">{company.address}</div>
                        <div className="mt-0.5">E-Mail : {email}</div>
                    </div>
                </header>

                <div className="mt-6 text-center text-[20px] font-bold tracking-wide">
                    {docTitle}
                </div>
                <div className="mt-2 text-right text-[16px] font-bold leading-snug">
                    {formDocNo && <div>Doc No. : {formDocNo}</div>}
                    <div>No. {docNo}</div>
                </div>

                {children}
            </div>
        </>
    )
}

export default FormalA4DocumentSheet
