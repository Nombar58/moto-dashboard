import { Prisma } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from '@/lib/api/response'
import {
    assertDeliverySingleType,
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'

export const TANK_PUT_AWAY_INCLUDE = {
    tank: {
        select: { code: true, name: true, capacityKg: true, active: true },
    },
    consolidationSource: {
        select: {
            id: true,
            clLotNo: true,
            tankCode: true,
            kg: true,
            consolidation: {
                select: {
                    clLotNo: true,
                    consolidatedAt: true,
                    destTankCode: true,
                },
            },
        },
    },
} satisfies Prisma.TankPutAwayInclude

export const PACKAGING_INCLUDE = {
    consolidation: {
        select: {
            clLotNo: true,
            consolidatedAt: true,
            destTankCode: true,
            outputKg: true,
            remainingKg: true,
        },
    },
    tank: {
        select: { code: true, name: true, capacityKg: true, active: true },
    },
    packagingType: {
        select: { code: true, name: true, unit: true, active: true },
    },
    deliveryItem: {
        select: {
            id: true,
            deliveryNo: true,
            kg: true,
            delivery: {
                select: {
                    deliveryNo: true,
                    customerCode: true,
                    deliveryDate: true,
                    dispatchedAt: true,
                },
            },
        },
    },
} satisfies Prisma.PackagingInclude

export const DELIVERY_INCLUDE = {
    customer: {
        select: {
            code: true,
            name: true,
            taxId: true,
            contactName: true,
            phone: true,
            email: true,
            address: true,
            status: true,
        },
    },
    salesOrder: {
        select: {
            soNumber: true,
            customerCode: true,
            orderDate: true,
            targetDeliveryDate: true,
            customerPoRef: true,
            status: true,
            lines: {
                orderBy: { id: 'asc' },
                include: {
                    product: { select: { sku: true, name: true } },
                },
            },
        },
    },
    items: {
        orderBy: { id: 'asc' },
        include: {
            packaging: {
                include: {
                    packagingType: {
                        select: { code: true, name: true, unit: true },
                    },
                    consolidation: {
                        select: {
                            clLotNo: true,
                            consolidatedAt: true,
                            destTankCode: true,
                        },
                    },
                    tank: {
                        select: { code: true, name: true },
                    },
                },
            },
            cracklingLot: {
                include: {
                    product: {
                        select: { sku: true, name: true },
                    },
                },
            },
        },
    },
    _count: {
        select: {
            coaCertificates: true,
        },
    },
} satisfies Prisma.DeliveryInclude

interface LockedCracklingLotRow {
    ck_lot_no: string
    collected_at: Date | string
    remaining_kg: number | string | { toString(): string }
}

/**
 * Validates that `lotNo` has the `FG-<batchNo>` prefix and resolves its `FinishGood` row.
 */
export async function resolveFinishGoodForLotTx(tx: DbTx, lotNo: string) {
    if (!lotNo.startsWith('FG-') || lotNo.length <= 3) {
        throw new BadRequestError(
            'Tank put-away lotNo must follow the FG-<batchNo> format',
            'INVALID_LOT_NO',
            { lotNo },
        )
    }

    const batchNo = lotNo.slice(3)
    const finishGood = await tx.finishGood.findUnique({
        where: { batchNo },
    })

    if (!finishGood) {
        throw new NotFoundError(
            `FinishGood record for batch ${batchNo} (${lotNo}) not found`,
            { lotNo, batchNo },
        )
    }

    return finishGood
}

/**
 * Generates the next unique 3-digit `PK-<clLotNo>-NNN` code within an active
 * transaction that already holds a lock on `consolidations` for `clLotNo`.
 */
export async function generateNextPackageNoTx(
    tx: DbTx,
    clLotNo: string,
): Promise<string> {
    const prefix = `PK-${clLotNo}-`
    const existing = await tx.packaging.findMany({
        where: { clLotNo },
        select: { packageNo: true },
    })

    let maxSeq = 0
    for (const row of existing) {
        if (row.packageNo.startsWith(prefix)) {
            const suffix = row.packageNo.slice(prefix.length)
            if (/^\d+$/.test(suffix)) {
                const parsedSeq = Number.parseInt(suffix, 10)
                if (parsedSeq > maxSeq) {
                    maxSeq = parsedSeq
                }
            }
        }
    }

    const nextSeq = maxSeq + 1
    return `${prefix}${String(nextSeq).padStart(3, '0')}`
}

/**
 * Verifies `customerCode` exists and, when `soNumber` is supplied, verifies
 * the `SalesOrder` exists and belongs to the same `customerCode`.
 */
export async function assertDeliveryHeaderRefsTx(
    tx: DbTx,
    params: {
        customerCode: string
        soNumber?: string | null
    },
): Promise<void> {
    const customer = await tx.customer.findUnique({
        where: { code: params.customerCode },
        select: { code: true },
    })
    if (!customer) {
        throw new NotFoundError(`Customer ${params.customerCode} not found`, {
            customerCode: params.customerCode,
        })
    }

    if (params.soNumber) {
        const so = await tx.salesOrder.findUnique({
            where: { soNumber: params.soNumber },
            select: { soNumber: true, customerCode: true },
        })
        if (!so) {
            throw new NotFoundError(
                `SalesOrder ${params.soNumber} not found`,
                { soNumber: params.soNumber },
            )
        }
        if (so.customerCode !== params.customerCode) {
            throw new DomainError(
                400,
                'CUSTOMER_MISMATCH',
                `Delivery customer (${params.customerCode}) does not match SalesOrder ${so.soNumber} customer (${so.customerCode})`,
                {
                    soNumber: so.soNumber,
                    soCustomerCode: so.customerCode,
                    deliveryCustomerCode: params.customerCode,
                },
            )
        }
    }
}

export interface NormalizedDeliveryItemData {
    packageNo: string | null
    ckLotNo: string | null
    kg: number
}

/**
 * Enforces Single-Type Item Rule, timestamp chains (`dispatchedAt >= packagedAt`
 * or `collectedAt`), unique/undelivered `Packaging`, and atomic `CracklingLot`
 * `FOR UPDATE` stock deduction.
 */
export async function validateAndAllocateDeliveryItemsTx(
    tx: DbTx,
    params: {
        items: ReadonlyArray<{
            packageNo?: string | null
            ckLotNo?: string | null
            kg?: number | null
        }>
        effectiveDispatchAt: Date
        currentDeliveryNo?: string
    },
): Promise<NormalizedDeliveryItemData[]> {
    const itemType = assertDeliverySingleType(
        params.items.map((item) => ({
            packageNo: item.packageNo,
            ckLotNo: item.ckLotNo,
        })),
    )

    if (itemType === 'PACKAGED_OIL') {
        const packageNos = params.items.map((item) => item.packageNo!.trim())
        const uniqueNos = new Set(packageNos)
        if (uniqueNos.size !== packageNos.length) {
            throw new BadRequestError(
                'Duplicate packageNo entries in delivery items',
                'DUPLICATE_PACKAGE',
                { packageNos },
            )
        }

        const packages = await tx.packaging.findMany({
            where: { packageNo: { in: packageNos } },
            include: {
                deliveryItem: { select: { id: true, deliveryNo: true } },
            },
        })
        const pkgMap = new Map(packages.map((p) => [p.packageNo, p]))

        const timestampChecks = []
        const normalized: NormalizedDeliveryItemData[] = []

        for (let i = 0; i < params.items.length; i++) {
            const packageNo = packageNos[i]
            const pkg = pkgMap.get(packageNo)
            if (!pkg) {
                throw new NotFoundError(`Package ${packageNo} not found`, {
                    packageNo,
                })
            }

            if (
                pkg.deliveryItem &&
                pkg.deliveryItem.deliveryNo !== params.currentDeliveryNo
            ) {
                throw new ConflictError(
                    `Package ${packageNo} is already assigned to delivery ${pkg.deliveryItem.deliveryNo}`,
                    'PACKAGE_ALREADY_DELIVERED',
                    {
                        packageNo,
                        deliveryNo: pkg.deliveryItem.deliveryNo,
                    },
                )
            }

            const pkgNetKg = round3(Number(pkg.netKg))
            const inputKg = params.items[i].kg
            if (
                inputKg !== undefined &&
                inputKg !== null &&
                Math.abs(round3(Number(inputKg)) - pkgNetKg) > 0.001
            ) {
                throw new BadRequestError(
                    `Package ${packageNo} delivery weight (${inputKg} kg) must match package netKg (${pkgNetKg} kg)`,
                    'INVALID_QUANTITY',
                    { packageNo, requestedKg: inputKg, netKg: pkgNetKg },
                )
            }

            timestampChecks.push({
                label: `dispatchedAt >= packagedAt (${packageNo})`,
                before: pkg.packagedAt,
                after: params.effectiveDispatchAt,
            })

            normalized.push({
                packageNo,
                ckLotNo: null,
                kg: pkgNetKg,
            })
        }

        assertTimestampChain(timestampChecks)
        return normalized
    }

    // CRACKLING branch
    const totalsByCkLot = new Map<string, number>()
    const normalized: NormalizedDeliveryItemData[] = []

    for (let i = 0; i < params.items.length; i++) {
        const ckLotNo = params.items[i].ckLotNo!.trim()
        const rawKg = params.items[i].kg
        const itemKg = rawKg !== undefined && rawKg !== null ? round3(Number(rawKg)) : 0
        if (!Number.isFinite(itemKg) || itemKg <= 0) {
            throw new BadRequestError(
                `Crackling delivery item ${ckLotNo} requires kg > 0`,
                'INVALID_QUANTITY',
                { index: i, ckLotNo, kg: rawKg },
            )
        }
        totalsByCkLot.set(
            ckLotNo,
            round3((totalsByCkLot.get(ckLotNo) ?? 0) + itemKg),
        )
        normalized.push({
            packageNo: null,
            ckLotNo,
            kg: itemKg,
        })
    }

    const sortedCkLots = Array.from(totalsByCkLot.keys()).sort()
    const timestampChecks = []

    for (const ckLotNo of sortedCkLots) {
        const neededKg = totalsByCkLot.get(ckLotNo)!
        const locked = await tx.$queryRaw<LockedCracklingLotRow[]>`
            SELECT ck_lot_no, collected_at, remaining_kg
            FROM crackling_lots
            WHERE ck_lot_no = ${ckLotNo}
            FOR UPDATE
        `
        if (locked.length === 0) {
            throw new NotFoundError(`Crackling lot ${ckLotNo} not found`, {
                ckLotNo,
            })
        }

        const collectedAt =
            locked[0].collected_at instanceof Date
                ? locked[0].collected_at
                : new Date(locked[0].collected_at)
        const remainingKg = round3(Number(locked[0].remaining_kg))

        timestampChecks.push({
            label: `dispatchedAt >= collectedAt (${ckLotNo})`,
            before: collectedAt,
            after: params.effectiveDispatchAt,
        })

        if (neededKg > remainingKg) {
            throw new DomainError(
                409,
                'INSUFFICIENT_STOCK',
                `Insufficient crackling stock in ${ckLotNo}: requested ${neededKg} kg, available ${remainingKg} kg`,
                {
                    ckLotNo,
                    requestedKg: neededKg,
                    availableKg: remainingKg,
                },
            )
        }

        await tx.cracklingLot.update({
            where: { ckLotNo },
            data: { remainingKg: round3(remainingKg - neededKg) },
        })
    }

    assertTimestampChain(timestampChecks)
    return normalized
}

/**
 * Restores `CracklingLot.remainingKg` under row lock (`FOR UPDATE`) when a
 * delivery containing crackling items is edited or deleted.
 */
export async function restoreCracklingItemsTx(
    tx: DbTx,
    items: ReadonlyArray<{ ckLotNo: string | null; kg: number | unknown }>,
): Promise<void> {
    const totalsByCkLot = new Map<string, number>()
    for (const item of items) {
        if (!item.ckLotNo) continue
        totalsByCkLot.set(
            item.ckLotNo,
            round3((totalsByCkLot.get(item.ckLotNo) ?? 0) + Number(item.kg)),
        )
    }

    const sortedCkLots = Array.from(totalsByCkLot.keys()).sort()
    for (const ckLotNo of sortedCkLots) {
        const restoreKg = totalsByCkLot.get(ckLotNo)!
        const locked = await tx.$queryRaw<LockedCracklingLotRow[]>`
            SELECT ck_lot_no, collected_at, remaining_kg
            FROM crackling_lots
            WHERE ck_lot_no = ${ckLotNo}
            FOR UPDATE
        `
        if (locked.length === 0) {
            throw new NotFoundError(`Crackling lot ${ckLotNo} not found`, {
                ckLotNo,
            })
        }
        const currentRemaining = round3(Number(locked[0].remaining_kg))
        await tx.cracklingLot.update({
            where: { ckLotNo },
            data: { remainingKg: round3(currentRemaining + restoreKg) },
        })
    }
}
