'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import classNames from 'classnames'
import {
    PiCaretDownDuotone,
    PiCaretRightDuotone,
    PiMagnifyingGlassDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiPrinterDuotone,
    PiSnowflakeDuotone,
    PiTrashDuotone,
} from 'react-icons/pi'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Pagination from '@/components/ui/Pagination'
import Table from '@/components/ui/Table'
import Tag from '@/components/ui/Tag'
import { IconActionButton, StatusPill } from '@/components/erp'
import {
    formatDateIsoDisplay,
    formatKg,
    formatThb,
    groupReceivingsByRcv,
    round3,
    type ReceivingRow,
} from './store-utils'

const { THead, TBody, Tr, Th, Td } = Table

export interface RmReceivingTabProps {
    receivings: ReceivingRow[]
    loading: boolean
    canWrite: boolean
    headOfFifoSet: Set<string>
    onCreateRcv: () => void
    onEditLot: (rec: ReceivingRow) => void
    onDeleteLot: (rec: ReceivingRow) => void
    onPutAwayLot: (lot: {
        lotNo: string
        unstoredKg: number
        netKg: string | number
        receivedAt: string
    }) => void
    onPrintRcv: (receivingNo?: string) => void
}

const PAGE_SIZE = 20

export function RmReceivingTab({
    receivings,
    loading,
    canWrite,
    headOfFifoSet,
    onCreateRcv,
    onEditLot,
    onDeleteLot,
    onPutAwayLot,
    onPrintRcv,
}: RmReceivingTabProps) {
    const [searchQuery, setSearchQuery] = useState('')
    const [pageIndex, setPageIndex] = useState(0)
    const [expandedRcvs, setExpandedRcvs] = useState<Record<string, boolean>>({})

    const rcvGroups = useMemo(
        () => groupReceivingsByRcv(receivings),
        [receivings],
    )

    const filteredGroups = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase()
        if (!needle) {
            return rcvGroups
        }
        return rcvGroups.filter((group) => {
            if (group.receivingNo.toLowerCase().includes(needle)) return true
            if (
                formatDateIsoDisplay(group.receivedAt)
                    .toLowerCase()
                    .includes(needle)
            )
                return true
            if ((group.vehicleNo ?? '').toLowerCase().includes(needle))
                return true
            if (
                group.suppliersSummary.some(
                    (s) =>
                        s.supplierCode.toLowerCase().includes(needle) ||
                        s.supplierName.toLowerCase().includes(needle),
                )
            ) {
                return true
            }
            return group.lots.some(
                (lot) =>
                    lot.lotNo.toLowerCase().includes(needle) ||
                    lot.rawMaterialSku.toLowerCase().includes(needle) ||
                    (lot.rawMaterial?.name ?? '')
                        .toLowerCase()
                        .includes(needle) ||
                    (lot.note ?? '').toLowerCase().includes(needle),
            )
        })
    }, [rcvGroups, searchQuery])

    const safePageIndex = Math.min(
        pageIndex,
        Math.max(0, Math.ceil(filteredGroups.length / PAGE_SIZE) - 1),
    )

    useEffect(() => {
        if (safePageIndex !== pageIndex) {
            setPageIndex(safePageIndex)
        }
    }, [safePageIndex, pageIndex])

    const pageGroups = useMemo(
        () =>
            filteredGroups.slice(
                safePageIndex * PAGE_SIZE,
                (safePageIndex + 1) * PAGE_SIZE,
            ),
        [filteredGroups, safePageIndex],
    )

    const searchMatchesChildLot = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase()
        if (!needle) return new Set<string>()
        const matched = new Set<string>()
        for (const group of filteredGroups) {
            if (
                group.lots.some((lot) =>
                    lot.lotNo.toLowerCase().includes(needle),
                )
            ) {
                matched.add(group.receivingNo)
            }
        }
        return matched
    }, [filteredGroups, searchQuery])

    const toggleExpand = (receivingNo: string) => {
        setExpandedRcvs((prev) => ({
            ...prev,
            [receivingNo]: !prev[receivingNo],
        }))
    }

    return (
        <div className="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-3 dark:border-gray-700">
                <div className="w-full max-w-sm">
                    <Input
                        size="sm"
                        value={searchQuery}
                        placeholder="Search RCV no, RM lot, date, vehicle, supplier..."
                        prefix={
                            <PiMagnifyingGlassDuotone
                                aria-hidden="true"
                                className="text-base text-gray-400"
                            />
                        }
                        onChange={(e) => {
                            setSearchQuery(e.target.value)
                            setPageIndex(0)
                        }}
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant="default"
                        disabled={rcvGroups.length === 0}
                        icon={<PiPrinterDuotone aria-hidden="true" />}
                        onClick={() => onPrintRcv()}
                    >
                        ปริ้นท์ใบรับวัตถุดิบ
                    </Button>
                    {canWrite && (
                        <Button
                            size="sm"
                            variant="solid"
                            icon={<PiPlusCircleDuotone aria-hidden="true" />}
                            onClick={onCreateRcv}
                        >
                            + RCV
                        </Button>
                    )}
                </div>
            </div>

            {/* RCV Master Table */}
            <Table compact hoverable>
                <THead>
                    <Tr>
                        <Th>RCV No.</Th>
                        <Th>Received At</Th>
                        <Th>RM Lots</Th>
                        <Th>Suppliers</Th>
                        <Th>Net / Remaining</Th>
                        <Th>Cold / FIFO</Th>
                        <Th>Actions</Th>
                    </Tr>
                </THead>
                <TBody>
                    {pageGroups.length === 0 ? (
                        <Tr>
                            <Td
                                colSpan={7}
                                className="py-8 text-center text-sm text-gray-400"
                            >
                                {loading
                                    ? 'Loading receivings...'
                                    : 'No RM receivings found'}
                            </Td>
                        </Tr>
                    ) : (
                        pageGroups.map((group) => {
                            const isExpanded =
                                expandedRcvs[group.receivingNo] ??
                                searchMatchesChildLot.has(group.receivingNo)
                            const hasHeadFifo = group.lots.some((lot) =>
                                headOfFifoSet.has(lot.lotNo),
                            )

                            return (
                                <Fragment key={group.receivingNo}>
                                    <Tr
                                        className={classNames(
                                            'cursor-pointer',
                                            isExpanded &&
                                                'bg-primary-subtle/20 dark:bg-primary-subtle/10',
                                        )}
                                        onClick={() =>
                                            toggleExpand(group.receivingNo)
                                        }
                                    >
                                        <Td>
                                            <div className="flex items-start gap-2">
                                                <button
                                                    type="button"
                                                    aria-label={`Toggle RM lots for ${group.receivingNo}`}
                                                    aria-expanded={isExpanded}
                                                    className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-gray-200 bg-gray-50 text-gray-600 hover:border-primary hover:text-primary dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                                                    onClick={(e) => {
                                                        e.stopPropagation()
                                                        toggleExpand(
                                                            group.receivingNo,
                                                        )
                                                    }}
                                                >
                                                    {isExpanded ? (
                                                        <PiCaretDownDuotone aria-hidden="true" />
                                                    ) : (
                                                        <PiCaretRightDuotone aria-hidden="true" />
                                                    )}
                                                </button>
                                                <div className="space-y-0.5">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="font-mono text-xs font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                                            {group.receivingNo}
                                                        </span>
                                                        <Tag className="border-primary/20 bg-primary-subtle font-mono text-[10px] font-semibold tabular-nums text-primary">
                                                            {group.lotCount} RM
                                                        </Tag>
                                                    </div>
                                                    {group.vehicleNo && (
                                                        <div className="font-mono text-[11px] tabular-nums text-gray-500">
                                                            {group.vehicleNo}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </Td>

                                        <Td>
                                            <span className="font-mono text-xs tabular-nums text-gray-700 dark:text-gray-300">
                                                {formatDateIsoDisplay(
                                                    group.receivedAt,
                                                )}
                                            </span>
                                        </Td>

                                        <Td>
                                            <div className="space-y-1">
                                                <div className="flex flex-wrap gap-1">
                                                    {group.lots.map((lot) => (
                                                        <Tag
                                                            key={lot.lotNo}
                                                            className="font-mono text-[11px] font-semibold tabular-nums text-gray-800 dark:text-gray-100"
                                                        >
                                                            {lot.lotNo}
                                                        </Tag>
                                                    ))}
                                                </div>
                                                <div className="font-mono text-[11px] text-gray-500">
                                                    {group.rawMaterialSkus.join(
                                                        ', ',
                                                    )}
                                                </div>
                                            </div>
                                        </Td>

                                        <Td>
                                            <div className="flex flex-wrap gap-1">
                                                {group.suppliersSummary.map(
                                                    (sup) => (
                                                        <Tag
                                                            key={
                                                                sup.supplierCode
                                                            }
                                                            className="font-mono text-xs tabular-nums"
                                                        >
                                                            {sup.supplierCode}:{' '}
                                                            {formatKg(
                                                                sup.billedKg,
                                                            )}{' '}
                                                            kg
                                                        </Tag>
                                                    ),
                                                )}
                                            </div>
                                        </Td>

                                        <Td>
                                            <div className="font-mono text-xs tabular-nums">
                                                <div className="font-semibold text-gray-900 dark:text-gray-100">
                                                    {formatKg(
                                                        group.totalRemainingKg,
                                                    )}{' '}
                                                    /{' '}
                                                    {formatKg(group.totalNetKg)}{' '}
                                                    kg
                                                </div>
                                                <div className="text-gray-500">
                                                    G{' '}
                                                    {formatKg(
                                                        group.totalGrossKg,
                                                    )}{' '}
                                                    • T{' '}
                                                    {formatKg(
                                                        group.totalTareKg,
                                                    )}
                                                </div>
                                            </div>
                                        </Td>

                                        <Td>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {hasHeadFifo ? (
                                                    <StatusPill
                                                        status="FIFO"
                                                        code="FIFO"
                                                    />
                                                ) : group.totalRemainingKg >
                                                  0 ? (
                                                    <StatusPill
                                                        status="ACTIVE"
                                                        code="IN_STOCK"
                                                    />
                                                ) : (
                                                    <StatusPill
                                                        status="INACTIVE"
                                                        code="DEPLETED"
                                                    />
                                                )}
                                                {group.cabinetCodes.map(
                                                    (code) => (
                                                        <Tag
                                                            key={code}
                                                            className="inline-flex items-center gap-1 font-mono text-xs"
                                                        >
                                                            <PiSnowflakeDuotone aria-hidden="true" />
                                                            {code}
                                                        </Tag>
                                                    ),
                                                )}
                                                {group.totalUnstoredKg > 0 && (
                                                    <StatusPill
                                                        status="PENDING"
                                                        code={`UNSTORED ${formatKg(group.totalUnstoredKg)}`}
                                                    />
                                                )}
                                            </div>
                                        </Td>

                                        <Td>
                                            <div
                                                className="flex items-center gap-2"
                                                onClick={(e) =>
                                                    e.stopPropagation()
                                                }
                                            >
                                                <IconActionButton
                                                    icon={<PiPrinterDuotone />}
                                                    label={`Print ใบรับวัตถุดิบ ${group.receivingNo}`}
                                                    tone="primary"
                                                    onClick={() =>
                                                        onPrintRcv(
                                                            group.receivingNo,
                                                        )
                                                    }
                                                />
                                            </div>
                                        </Td>
                                    </Tr>

                                    {/* Nested RM Lots Sub-Table inside this RCV */}
                                    {isExpanded && (
                                        <Tr
                                            data-testid={`rcv-children-${group.receivingNo}`}
                                        >
                                            <Td
                                                colSpan={7}
                                                className="bg-gray-50/90 px-4 py-3 dark:bg-gray-900/50"
                                            >
                                                <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2 text-xs dark:border-gray-700 dark:bg-gray-900/70">
                                                        <span className="font-mono font-bold text-primary">
                                                            {group.receivingNo}{' '}
                                                            · RM Lots Detail (
                                                            {group.lotCount})
                                                        </span>
                                                        <span className="font-mono tabular-nums text-gray-600 dark:text-gray-300">
                                                            Total Value:{' '}
                                                            {formatThb(
                                                                group.totalValueThb,
                                                            )}{' '}
                                                            THB
                                                        </span>
                                                    </div>

                                                    <Table compact>
                                                        <THead>
                                                            <Tr>
                                                                <Th>
                                                                    RM Lot No.
                                                                </Th>
                                                                <Th>
                                                                    Raw Material
                                                                </Th>
                                                                <Th>Suppliers</Th>
                                                                <Th>
                                                                    Net /
                                                                    Remaining
                                                                </Th>
                                                                <Th>
                                                                    Cold / FIFO
                                                                </Th>
                                                                <Th>Actions</Th>
                                                            </Tr>
                                                        </THead>
                                                        <TBody>
                                                            {group.lots.map(
                                                                (rec) => {
                                                                    const isHead =
                                                                        headOfFifoSet.has(
                                                                            rec.lotNo,
                                                                        )
                                                                    const remaining =
                                                                        Number(
                                                                            rec.remainingKg,
                                                                        )
                                                                    const putAwayKg =
                                                                        round3(
                                                                            rec.coldPutAways.reduce(
                                                                                (
                                                                                    sum,
                                                                                    pa,
                                                                                ) =>
                                                                                    sum +
                                                                                    Number(
                                                                                        pa.kg,
                                                                                    ),
                                                                                0,
                                                                            ),
                                                                        )
                                                                    const unstored =
                                                                        Math.max(
                                                                            0,
                                                                            round3(
                                                                                Number(
                                                                                    rec.netKg,
                                                                                ) -
                                                                                    putAwayKg,
                                                                            ),
                                                                        )
                                                                    const cabCodes =
                                                                        Array.from(
                                                                            new Set(
                                                                                rec.coldPutAways.map(
                                                                                    (
                                                                                        pa,
                                                                                    ) =>
                                                                                        pa.cabinetCode,
                                                                                ),
                                                                            ),
                                                                        )

                                                                    return (
                                                                        <Tr
                                                                            key={
                                                                                rec.lotNo
                                                                            }
                                                                        >
                                                                            <Td>
                                                                                <div className="font-mono text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                                                                                    {
                                                                                        rec.lotNo
                                                                                    }
                                                                                </div>
                                                                                {rec.note && (
                                                                                    <div className="max-w-[180px] truncate text-[11px] text-gray-500">
                                                                                        {
                                                                                            rec.note
                                                                                        }
                                                                                    </div>
                                                                                )}
                                                                            </Td>
                                                                            <Td>
                                                                                <div className="font-mono text-xs font-semibold">
                                                                                    {
                                                                                        rec.rawMaterialSku
                                                                                    }
                                                                                </div>
                                                                                <div className="text-[11px] text-gray-500">
                                                                                    {rec
                                                                                        .rawMaterial
                                                                                        ?.name ??
                                                                                        '—'}
                                                                                </div>
                                                                            </Td>
                                                                            <Td>
                                                                                <div className="flex flex-wrap gap-1">
                                                                                    {rec.suppliers.map(
                                                                                        (
                                                                                            s,
                                                                                        ) => (
                                                                                            <Tag
                                                                                                key={
                                                                                                    s.id
                                                                                                }
                                                                                                className="font-mono text-[11px] tabular-nums"
                                                                                            >
                                                                                                {
                                                                                                    s.supplierCode
                                                                                                }
                                                                                                :{' '}
                                                                                                {formatKg(
                                                                                                    s.billedKg,
                                                                                                )}{' '}
                                                                                                kg
                                                                                            </Tag>
                                                                                        ),
                                                                                    )}
                                                                                </div>
                                                                            </Td>
                                                                            <Td>
                                                                                <div className="font-mono text-xs tabular-nums">
                                                                                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                                                                                        {formatKg(
                                                                                            rec.remainingKg,
                                                                                        )}{' '}
                                                                                        /{' '}
                                                                                        {formatKg(
                                                                                            rec.netKg,
                                                                                        )}{' '}
                                                                                        kg
                                                                                    </span>
                                                                                    <div className="text-[11px] text-gray-500">
                                                                                        G{' '}
                                                                                        {formatKg(
                                                                                            rec.grossKg,
                                                                                        )}{' '}
                                                                                        •
                                                                                        T{' '}
                                                                                        {formatKg(
                                                                                            rec.tareKg,
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            </Td>
                                                                            <Td>
                                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                                    {isHead ? (
                                                                                        <StatusPill
                                                                                            status="FIFO"
                                                                                            code="FIFO"
                                                                                        />
                                                                                    ) : remaining >
                                                                                      0 ? (
                                                                                        <StatusPill
                                                                                            status="ACTIVE"
                                                                                            code="IN_STOCK"
                                                                                        />
                                                                                    ) : (
                                                                                        <StatusPill
                                                                                            status="INACTIVE"
                                                                                            code="DEPLETED"
                                                                                        />
                                                                                    )}
                                                                                    {cabCodes.map(
                                                                                        (
                                                                                            code,
                                                                                        ) => (
                                                                                            <Tag
                                                                                                key={
                                                                                                    code
                                                                                                }
                                                                                                className="inline-flex items-center gap-1 font-mono text-[11px]"
                                                                                            >
                                                                                                <PiSnowflakeDuotone aria-hidden="true" />
                                                                                                {
                                                                                                    code
                                                                                                }
                                                                                            </Tag>
                                                                                        ),
                                                                                    )}
                                                                                    {unstored >
                                                                                        0 && (
                                                                                        <StatusPill
                                                                                            status="PENDING"
                                                                                            code={`UNSTORED ${formatKg(unstored)}`}
                                                                                        />
                                                                                    )}
                                                                                </div>
                                                                            </Td>
                                                                            <Td>
                                                                                {canWrite ? (
                                                                                    <div className="flex items-center gap-1.5">
                                                                                        {unstored >
                                                                                            0 && (
                                                                                            <IconActionButton
                                                                                                icon={
                                                                                                    <PiSnowflakeDuotone />
                                                                                                }
                                                                                                label={`Cold put-away ${rec.lotNo}`}
                                                                                                tone="primary"
                                                                                                onClick={() =>
                                                                                                    onPutAwayLot(
                                                                                                        {
                                                                                                            lotNo: rec.lotNo,
                                                                                                            unstoredKg:
                                                                                                                unstored,
                                                                                                            netKg: rec.netKg,
                                                                                                            receivedAt:
                                                                                                                rec.receivedAt,
                                                                                                        },
                                                                                                    )
                                                                                                }
                                                                                            />
                                                                                        )}
                                                                                        <IconActionButton
                                                                                            icon={
                                                                                                <PiPencilSimpleDuotone />
                                                                                            }
                                                                                            label={`Edit ${rec.lotNo}`}
                                                                                            onClick={() =>
                                                                                                onEditLot(
                                                                                                    rec,
                                                                                                )
                                                                                            }
                                                                                        />
                                                                                        <IconActionButton
                                                                                            icon={
                                                                                                <PiTrashDuotone />
                                                                                            }
                                                                                            label={`Delete ${rec.lotNo}`}
                                                                                            tone="danger"
                                                                                            onClick={() =>
                                                                                                onDeleteLot(
                                                                                                    rec,
                                                                                                )
                                                                                            }
                                                                                        />
                                                                                    </div>
                                                                                ) : (
                                                                                    <span className="text-xs text-gray-400">
                                                                                        Read
                                                                                    </span>
                                                                                )}
                                                                            </Td>
                                                                        </Tr>
                                                                    )
                                                                },
                                                            )}
                                                        </TBody>
                                                    </Table>
                                                </div>
                                            </Td>
                                        </Tr>
                                    )}
                                </Fragment>
                            )
                        })
                    )}
                </TBody>
            </Table>

            {filteredGroups.length > PAGE_SIZE && (
                <div className="flex items-center justify-end border-t border-gray-200 px-4 py-2.5 dark:border-gray-700">
                    <Pagination
                        displayTotal
                        total={filteredGroups.length}
                        pageSize={PAGE_SIZE}
                        currentPage={safePageIndex + 1}
                        onChange={(nextPage) => setPageIndex(nextPage - 1)}
                    />
                </div>
            )}
        </div>
    )
}
