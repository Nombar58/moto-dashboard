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
import {
    PiMagnifyingGlassDuotone,
    PiSquaresFourDuotone,
    PiTableDuotone,
} from 'react-icons/pi'
import Table from '@/components/ui/Table'
import Input from '@/components/ui/Input'
import Pagination from '@/components/ui/Pagination'
import useIsMobileViewport from '@/utils/hooks/useIsMobileViewport'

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
    const isMobile = useIsMobileViewport()
    const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'table'>(
        'cards',
    )
    const showMobileCards = isMobile && mobileViewMode === 'cards'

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
                'w-full min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800',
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
                {(isMobile || toolbarActions) && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        {isMobile && (
                            <div
                                role="group"
                                aria-label="Table view mode"
                                className="inline-flex items-center rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-900"
                            >
                                <button
                                    type="button"
                                    aria-pressed={mobileViewMode === 'cards'}
                                    onClick={() => setMobileViewMode('cards')}
                                    className={classNames(
                                        'inline-flex min-h-9 cursor-pointer touch-manipulation items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors',
                                        mobileViewMode === 'cards'
                                            ? 'bg-white text-primary shadow-sm dark:bg-gray-800'
                                            : 'text-gray-500 hover:text-gray-900 dark:text-gray-400',
                                    )}
                                >
                                    <PiSquaresFourDuotone
                                        aria-hidden="true"
                                        className="text-base"
                                    />
                                    <span>Cards</span>
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={mobileViewMode === 'table'}
                                    onClick={() => setMobileViewMode('table')}
                                    className={classNames(
                                        'inline-flex min-h-9 cursor-pointer touch-manipulation items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors',
                                        mobileViewMode === 'table'
                                            ? 'bg-white text-primary shadow-sm dark:bg-gray-800'
                                            : 'text-gray-500 hover:text-gray-900 dark:text-gray-400',
                                    )}
                                >
                                    <PiTableDuotone
                                        aria-hidden="true"
                                        className="text-base"
                                    />
                                    <span>Table</span>
                                </button>
                            </div>
                        )}
                        {toolbarActions}
                    </div>
                )}
            </div>

            {showMobileCards ? (
                <div
                    data-testid="erp-mobile-cards"
                    className="space-y-2.5 p-3"
                >
                    {rows.length === 0 ? (
                        <div className="py-8 text-center text-sm text-gray-400">
                            {emptyLabel}
                        </div>
                    ) : (
                        rows.map((row) => {
                            const visibleCells = row.getVisibleCells()
                            const getLabel = (
                                cell: (typeof visibleCells)[number],
                            ) => {
                                const h = cell.column.columnDef.header
                                return typeof h === 'string'
                                    ? h
                                    : cell.column.id
                            }
                            const actionsCell = visibleCells.find(
                                (cell) =>
                                    cell.column.id === 'actions' ||
                                    /^actions?$/i.test(getLabel(cell)),
                            )
                            const dataCells = visibleCells.filter(
                                (cell) => cell !== actionsCell,
                            )
                            const primaryCell = dataCells[0] ?? null
                            const statusCell =
                                dataCells
                                    .slice(1)
                                    .find((cell) =>
                                        /status|result|state/i.test(
                                            `${cell.column.id} ${getLabel(cell)}`,
                                        ),
                                    ) ?? null
                            const detailCells = dataCells.filter(
                                (cell) =>
                                    cell !== primaryCell &&
                                    cell !== statusCell,
                            )

                            return (
                                <div
                                    key={row.id}
                                    onClick={
                                        onRowClick
                                            ? () => onRowClick(row.original)
                                            : undefined
                                    }
                                    className={classNames(
                                        'rounded-xl border border-gray-200 bg-white p-3.5 dark:border-gray-700 dark:bg-gray-800/70',
                                        onRowClick &&
                                            'cursor-pointer active:bg-gray-50 dark:active:bg-gray-800',
                                    )}
                                >
                                    {(primaryCell || statusCell) && (
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                {primaryCell &&
                                                    flexRender(
                                                        primaryCell.column
                                                            .columnDef.cell,
                                                        primaryCell.getContext(),
                                                    )}
                                            </div>
                                            {statusCell && (
                                                <div className="shrink-0">
                                                    {flexRender(
                                                        statusCell.column
                                                            .columnDef.cell,
                                                        statusCell.getContext(),
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {detailCells.length > 0 && (
                                        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-gray-100 pt-2.5 dark:border-gray-700/80">
                                            {detailCells.map((cell) => (
                                                <div
                                                    key={cell.id}
                                                    className="min-w-0"
                                                >
                                                    <div className="truncate text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                                                        {getLabel(cell)}
                                                    </div>
                                                    <div className="mt-0.5 min-w-0 break-words text-xs">
                                                        {flexRender(
                                                            cell.column
                                                                .columnDef.cell,
                                                            cell.getContext(),
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {actionsCell && (
                                        <div
                                            className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-2.5 dark:border-gray-700/80"
                                            onClick={(e) =>
                                                e.stopPropagation()
                                            }
                                        >
                                            {flexRender(
                                                actionsCell.column.columnDef
                                                    .cell,
                                                actionsCell.getContext(),
                                            )}
                                        </div>
                                    )}
                                </div>
                            )
                        })
                    )}
                </div>
            ) : (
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
                                                    header.column.columnDef
                                                        .header,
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
                                        onRowClick
                                            ? 'cursor-pointer'
                                            : undefined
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
            )}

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
