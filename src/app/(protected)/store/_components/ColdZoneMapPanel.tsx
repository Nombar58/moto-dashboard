'use client'

import {
    PiMapPinDuotone,
    PiPlusCircleDuotone,
    PiQueueDuotone,
    PiWarningCircleDuotone,
} from 'react-icons/pi'
import { StatusPill } from '@/components/erp'
import { formatKg } from './store-utils'

export interface ColdZoneLotItem {
    lotNo: string
    rawMaterialSku: string
    rawMaterialName: string
    receivedAt: string
    kg: number
    isHeadOfFifo: boolean
}

export interface ColdZoneSummary {
    zoneCode: string
    storedKg: number
    activeLotCount: number
    headOfFifoLotNo: string | null
    lots: ColdZoneLotItem[]
}

export interface ColdCabinetZoneMapModel {
    code: string
    name: string
    room: string
    status: string
    zoneCount: number
    occupiedZoneCount: number
    unassignedZoneKg: number
    storedKg: number
    headOfFifoLotNo: string | null
    headOfFifoZoneCode: string | null
    zones: ColdZoneSummary[]
}

export interface ColdZoneMapPanelProps {
    cabinet: ColdCabinetZoneMapModel
    allCabinets?: ColdCabinetZoneMapModel[]
    cabinetLocked?: boolean
    selectedZoneCode: string | null
    canWrite: boolean
    hasUnstoredLots: boolean
    onSwitchCabinet?: (cabinetCode: string) => void
    onSelectZone: (zoneCode: string | null) => void
    onQuickPutAway?: (cabinetCode: string, zoneCode: string) => void
}

export function ColdZoneMapPanel({
    cabinet,
    allCabinets = [],
    cabinetLocked = false,
    selectedZoneCode,
    canWrite,
    hasUnstoredLots,
    onSwitchCabinet,
    onSelectZone,
    onQuickPutAway,
}: ColdZoneMapPanelProps) {
    const zones = cabinet.zones ?? []
    const isUnassignedSelected = selectedZoneCode === 'UNASSIGNED'

    return (
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-lg text-primary"
                    >
                        <PiMapPinDuotone />
                    </span>
                    <div>
                        <h3 className="font-mono text-sm font-bold text-gray-900 dark:text-gray-100">
                            {cabinet.code} Zone Map ({cabinet.occupiedZoneCount}/
                            {cabinet.zoneCount} Zones)
                        </h3>
                        <p className="text-xs text-gray-500">
                            คลิกที่ Zone เพื่อกรองรายการ RM Lot และตำแหน่งคิว FIFO
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {!cabinetLocked &&
                        allCabinets.length > 1 &&
                        onSwitchCabinet && (
                            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-900">
                                {allCabinets.map((cab) => {
                                    const active = cab.code === cabinet.code
                                    return (
                                        <button
                                            key={cab.code}
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() =>
                                                onSwitchCabinet(cab.code)
                                            }
                                            className={`cursor-pointer rounded-md px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
                                                active
                                                    ? 'bg-primary text-white shadow-sm'
                                                    : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-gray-100'
                                            }`}
                                        >
                                            {cab.code} ({cab.zoneCount})
                                        </button>
                                    )
                                })}
                            </div>
                        )}

                    {cabinet.unassignedZoneKg > 0 && (
                        <button
                            type="button"
                            aria-pressed={isUnassignedSelected}
                            onClick={() =>
                                onSelectZone(
                                    isUnassignedSelected ? null : 'UNASSIGNED',
                                )
                            }
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
                                isUnassignedSelected
                                    ? 'border-warning bg-warning-subtle text-warning ring-2 ring-warning/25'
                                    : 'border-warning/40 bg-warning-subtle/60 text-warning hover:bg-warning-subtle'
                            }`}
                        >
                            <PiWarningCircleDuotone aria-hidden="true" />
                            ยังไม่ระบุ Zone ({formatKg(cabinet.unassignedZoneKg)}{' '}
                            kg)
                        </button>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                {zones.map((zone) => {
                    const isSelected = selectedZoneCode === zone.zoneCode
                    const hasFifoHead = Boolean(zone.headOfFifoLotNo)
                    const isEmpty = zone.storedKg <= 0
                    const visibleLots = zone.lots.slice(0, 2)
                    const extraLotCount = Math.max(
                        0,
                        zone.lots.length - visibleLots.length,
                    )

                    return (
                        <div
                            key={zone.zoneCode}
                            role="button"
                            tabIndex={0}
                            aria-pressed={isSelected}
                            onClick={() =>
                                onSelectZone(isSelected ? null : zone.zoneCode)
                            }
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    onSelectZone(
                                        isSelected ? null : zone.zoneCode,
                                    )
                                }
                            }}
                            className={`flex min-h-[108px] cursor-pointer flex-col justify-between rounded-xl border p-2.5 text-left transition-all ${
                                isSelected
                                    ? 'border-primary bg-primary-subtle/25 ring-2 ring-primary/30 dark:bg-primary-subtle/15'
                                    : hasFifoHead
                                      ? 'border-warning/60 bg-warning-subtle/20 hover:border-warning dark:bg-warning-subtle/10'
                                      : isEmpty
                                        ? 'border-dashed border-gray-200 bg-gray-50/60 hover:border-primary/40 dark:border-gray-700 dark:bg-gray-900/30'
                                        : 'border-gray-200 bg-white hover:border-primary/50 dark:border-gray-700 dark:bg-gray-900/60'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-1">
                                <span
                                    className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-xs font-bold ${
                                        isSelected
                                            ? 'bg-primary text-white'
                                            : hasFifoHead
                                              ? 'bg-warning-subtle text-warning'
                                              : isEmpty
                                                ? 'bg-gray-200/70 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                                                : 'bg-primary-subtle text-primary'
                                    }`}
                                >
                                    {zone.zoneCode}
                                </span>

                                <div className="flex items-center gap-1">
                                    {hasFifoHead && (
                                        <span className="inline-flex items-center gap-0.5 rounded bg-warning-subtle px-1 py-0.5 font-mono text-[10px] font-bold text-warning">
                                            <PiQueueDuotone aria-hidden="true" />
                                            FIFO
                                        </span>
                                    )}
                                    {canWrite &&
                                        hasUnstoredLots &&
                                        onQuickPutAway && (
                                            <button
                                                type="button"
                                                aria-label={`Put away into ${cabinet.code} ${zone.zoneCode}`}
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    onQuickPutAway(
                                                        cabinet.code,
                                                        zone.zoneCode,
                                                    )
                                                }}
                                                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border border-gray-200 bg-white text-primary hover:border-primary hover:bg-primary-subtle dark:border-gray-600 dark:bg-gray-800"
                                            >
                                                <PiPlusCircleDuotone
                                                    aria-hidden="true"
                                                    className="text-sm"
                                                />
                                            </button>
                                        )}
                                </div>
                            </div>

                            {isEmpty ? (
                                <div className="my-2 text-center font-mono text-xs text-gray-400">
                                    ว่าง
                                </div>
                            ) : (
                                <div className="mt-2 space-y-1">
                                    <div className="font-mono text-sm font-bold tabular-nums text-gray-900 dark:text-gray-100">
                                        {formatKg(zone.storedKg)} kg
                                    </div>
                                    <div className="space-y-0.5">
                                        {visibleLots.map((lot) => (
                                            <div
                                                key={lot.lotNo}
                                                className="flex items-center justify-between gap-1 font-mono text-[10px] tabular-nums"
                                            >
                                                <span
                                                    className={`truncate ${
                                                        lot.isHeadOfFifo
                                                            ? 'font-bold text-warning'
                                                            : 'text-gray-600 dark:text-gray-300'
                                                    }`}
                                                >
                                                    {lot.lotNo}
                                                </span>
                                                <span className="shrink-0 text-gray-400">
                                                    {formatKg(lot.kg)}
                                                </span>
                                            </div>
                                        ))}
                                        {extraLotCount > 0 && (
                                            <div className="font-mono text-[10px] font-semibold text-primary">
                                                +{extraLotCount} lot(s)
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {hasFifoHead && (
                                <div className="mt-1.5 border-t border-warning/20 pt-1">
                                    <StatusPill
                                        status="FIFO"
                                        code={zone.headOfFifoLotNo ?? 'FIFO'}
                                    />
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
