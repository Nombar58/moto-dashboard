'use client'

import { useState, type KeyboardEvent } from 'react'
import { useRouter } from 'next/navigation'
import { PiMagnifyingGlassDuotone } from 'react-icons/pi'
import Input from '@/components/ui/Input'

export interface GlobalTraceSearchProps {
    placeholder?: string
    className?: string
}

/**
 * Topbar trace search bar jumping directly to /traceability?q=<lot> on Enter.
 */
export function GlobalTraceSearch({
    placeholder = 'Trace DN- / SO- / CL- / BT- / RM-',
    className,
}: GlobalTraceSearchProps) {
    const router = useRouter()
    const [query, setQuery] = useState('')

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== 'Enter') {
            return
        }
        const trimmed = query.trim()
        if (!trimmed) {
            return
        }
        router.push(`/traceability?q=${encodeURIComponent(trimmed)}`)
    }

    return (
        <div
            className={
                className ?? 'w-full max-w-[230px] sm:max-w-xs md:w-80'
            }
        >
            <Input
                type="search"
                role="searchbox"
                size="sm"
                value={query}
                placeholder={placeholder}
                aria-label="Global lot traceability search"
                className="font-mono text-xs"
                prefix={
                    <PiMagnifyingGlassDuotone
                        aria-hidden="true"
                        className="text-base text-gray-400"
                    />
                }
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                suffix={
                    <button
                        type="button"
                        aria-label="Open command palette"
                        onClick={() =>
                            window.dispatchEvent(
                                new Event('mf:open-command-palette'),
                            )
                        }
                        className="hidden cursor-pointer items-center rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gray-500 transition-colors hover:border-primary hover:text-primary dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 sm:inline-flex"
                    >
                        ⌘K
                    </button>
                }
            />
        </div>
    )
}

export default GlobalTraceSearch
