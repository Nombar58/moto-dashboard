'use client'

import { useState, useEffect, type ReactNode } from 'react'
import classNames from 'classnames'
import {
    useReactTable,
    getCoreRowModel,
    getFilteredRowModel,
    getSortedRowModel,
    flexRender,
    type ColumnDef,
    type SortingState,
} from '@tanstack/react-table'
import { PiMagnifyingGlassDuotone } from 'react-icons/pi'
import Table from '@/components/ui/Table'
import Input from '@/components/ui/Input'
import Pagination from '@/components/ui/Pagination'

const { THead, TBody, Tr, Th, Td, Sorter } = Table

export interface ErpDataTableProps<T> {
    data: T[]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    columns: ColumnDef<T, any>[]
    searchPlaceholder?: string
    toolbarActions?: ReactNode
    onRowClick?: (row: T) => void
    pageSize?: number
    emptyLabel?: string
    className?: string
}

/**
 * Dense ERP data table wrapping @tanstack/react-table with Ecme Table, search, sorting, and pagination.
 */
export function ErpDataTable<T>({
    data,
    columns,
    searchPlaceholder = 'Search...',
    toolbarActions,
    onRowClick,
    pageSize = 20,
    emptyLabel = 'No records',
    className,
}: ErpDataTableProps<T>) {
    const [sorting, setSorting] = useState<SortingState>([])
    const [globalFilter, setGlobalFilter] = useState('')
    const [pageIndex, setPageIndex] = useState(0)

    const table = useReactTable({
        data,
        columns,
        state: {
            sorting,
            globalFilter,
        },
        onSortingChange: setSorting,
        onGlobalFilterChange: (val: string) => {
            setGlobalFilter(val)
            setPageIndex(0)
        },
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getSortedRowModel: getSortedRowModel(),
    })

    const prePaginationRows = table.getPrePaginationRowModel().rows
    const filteredTotal = prePaginationRows.length
    const safePageIndex = Math.min(
        pageIndex,
        Math.max(0, Math.ceil(filteredTotal / pageSize) - 1),
    )

    useEffect(() => {
        if (safePageIndex !== pageIndex) {
            setPageIndex(safePageIndex)
        }
    }, [safePageIndex, pageIndex])

    const rows = prePaginationRows.slice(
        safePageIndex * pageSize,
        (safePageIndex + 1) * pageSize,
    )

    return (
        <div
            className={classNames(
                'rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800',
                className,
            )}
        >
            <div className="erp-table-toolbar flex flex-col items-stretch gap-2.5 border-b border-gray-200 p-3 dark:border-gray-700 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="w-full sm:max-w-xs">
                    <Input
                        size="sm"
                        value={globalFilter}
                        placeholder={searchPlaceholder}
                        prefix={
                            <PiMagnifyingGlassDuotone
                                aria-hidden="true"
                                className="text-base text-gray-400"
                            />
                        }
                        onChange={(e) => {
                            setGlobalFilter(e.target.value)
                            setPageIndex(0)
                        }}
                    />
                </div>
                {toolbarActions && (
                    <div className="flex flex-wrap items-center gap-2">
                        {toolbarActions}
                    </div>
                )}
            </div>

            <Table compact hoverable>
                <THead>
                    {table.getHeaderGroups().map((headerGroup) => (
                        <Tr key={headerGroup.id}>
                            {headerGroup.headers.map((header) => {
                                const canSort = header.column.getCanSort()
                                const sortDir = header.column.getIsSorted()
                                return (
                                    <Th key={header.id}>
                                        {header.isPlaceholder ? null : canSort ? (
                                            <button
                                                type="button"
                                                className="inline-flex cursor-pointer items-center gap-1 font-semibold uppercase tracking-wider"
                                                onClick={header.column.getToggleSortingHandler()}
                                            >
                                                {flexRender(
                                                    header.column.columnDef
                                                        .header,
                                                    header.getContext(),
                                                )}
                                                <Sorter sort={sortDir} />
                                            </button>
                                        ) : (
                                            flexRender(
                                                header.column.columnDef.header,
                                                header.getContext(),
                                            )
                                        )}
                                    </Th>
                                )
                            })}
                        </Tr>
                    ))}
                </THead>
                <TBody>
                    {rows.length === 0 ? (
                        <Tr>
                            <Td
                                colSpan={columns.length}
                                className="py-8 text-center text-sm text-gray-400"
                            >
                                {emptyLabel}
                            </Td>
                        </Tr>
                    ) : (
                        rows.map((row) => (
                            <Tr
                                key={row.id}
                                className={
                                    onRowClick ? 'cursor-pointer' : undefined
                                }
                                onClick={
                                    onRowClick
                                        ? () => onRowClick(row.original)
                                        : undefined
                                }
                            >
                                {row.getVisibleCells().map((cell) => (
                                    <Td key={cell.id}>
                                        {flexRender(
                                            cell.column.columnDef.cell,
                                            cell.getContext(),
                                        )}
                                    </Td>
                                ))}
                            </Tr>
                        ))
                    )}
                </TBody>
            </Table>

            {filteredTotal > pageSize && (
                <div className="erp-table-pagination flex flex-col items-center justify-between gap-2 border-t border-gray-200 px-3 py-2.5 dark:border-gray-700 sm:flex-row sm:justify-end sm:px-4">
                    <Pagination
                        displayTotal
                        total={filteredTotal}
                        pageSize={pageSize}
                        currentPage={safePageIndex + 1}
                        onChange={(nextPage) => setPageIndex(nextPage - 1)}
                    />
                </div>
            )}
        </div>
    )
}

export default ErpDataTable
