import { AuditAction, Prisma } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import { BadRequestError, NotFoundError } from '@/lib/api/response'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    assertTimestampChain,
    DomainError,
    issueRmStrictFifoTx,
    round3,
} from '@/lib/domain/fifo'

export const RECEIVING_INCLUDE = {
    rawMaterial: {
        select: { sku: true, name: true, category: true },
    },
    suppliers: {
        orderBy: { id: 'asc' },
        include: {
            supplier: {
                select: {
                    code: true,
                    name: true,
                    province: true,
                    contactName: true,
                    phone: true,
                },
            },
        },
    },
    coldPutAways: {
        orderBy: [{ at: 'asc' }, { id: 'asc' }],
        include: {
            cabinet: {
                select: { code: true, name: true, room: true },
            },
        },
    },
    _count: {
        select: {
            requisitionIssues: true,
            requisitionReturns: true,
        },
    },
} satisfies Prisma.ReceivingInclude

export const REQUISITION_INCLUDE = {
    rawMaterial: {
        select: { sku: true, name: true, category: true },
    },
    issues: {
        orderBy: [{ round: 'asc' }, { id: 'asc' }],
        include: {
            cabinet: {
                select: { code: true, name: true, room: true },
            },
            receiving: {
                select: {
                    lotNo: true,
                    receivingNo: true,
                    receivedAt: true,
                    suppliers: {
                        orderBy: { id: 'asc' },
                        include: {
                            supplier: {
                                select: { code: true, name: true },
                            },
                        },
                    },
                },
            },
        },
    },
    returns: {
        orderBy: [{ at: 'asc' }, { id: 'asc' }],
        include: {
            cabinet: {
                select: { code: true, name: true, room: true },
            },
            receiving: {
                select: {
                    lotNo: true,
                    receivingNo: true,
                    receivedAt: true,
                    suppliers: {
                        orderBy: { id: 'asc' },
                        include: {
                            supplier: {
                                select: { code: true, name: true },
                            },
                        },
                    },
                },
            },
        },
    },
    batch: {
        select: {
            batchNo: true,
            startedAt: true,
            endedAt: true,
        },
    },
} satisfies Prisma.RequisitionInclude

export const CLOSED_PARTIAL_NOTE_TAG = '[CLOSED_PARTIAL]'

export type RequisitionFulfillmentStatus =
    | 'FULFILLED'
    | 'CLOSED_PARTIAL'
    | 'PENDING'

export interface RequisitionFulfillmentSummary {
    requestedKg: number
    issuedKg: number
    returnedKg: number
    netIssuedKg: number
    shortfallKg: number
    isFulfilled: boolean
    isProductionStarted: boolean
    isManuallyClosed: boolean
    isClosedPartial: boolean
    isClosed: boolean
    pendingKg: number
    status: RequisitionFulfillmentStatus
}

export function computeRequisitionFulfillment(params: {
    requestedKg: number
    issuedKg: number
    returnedKg: number
    note?: string | null
    batchStartedAt?: Date | string | null
    batchEndedAt?: Date | string | null
}): RequisitionFulfillmentSummary {
    const requestedKg = round3(params.requestedKg)
    const issuedKg = round3(params.issuedKg)
    const returnedKg = round3(params.returnedKg)
    const netIssuedKg = round3(issuedKg - returnedKg)
    const shortfallKg = Math.max(0, round3(requestedKg - netIssuedKg))
    const isFulfilled = shortfallKg <= 0.001
    const isProductionStarted = Boolean(
        params.batchStartedAt || params.batchEndedAt,
    )
    const isManuallyClosed = Boolean(
        params.note?.includes(CLOSED_PARTIAL_NOTE_TAG),
    )
    const isClosedPartial =
        !isFulfilled &&
        netIssuedKg > 0 &&
        (isProductionStarted || isManuallyClosed)
    const isClosed = isFulfilled || isClosedPartial
    const pendingKg = isClosed ? 0 : shortfallKg
    const status: RequisitionFulfillmentStatus = isFulfilled
        ? 'FULFILLED'
        : isClosedPartial
          ? 'CLOSED_PARTIAL'
          : 'PENDING'

    return {
        requestedKg,
        issuedKg,
        returnedKg,
        netIssuedKg,
        shortfallKg,
        isFulfilled,
        isProductionStarted,
        isManuallyClosed,
        isClosedPartial,
        isClosed,
        pendingKg,
        status,
    }
}

/**
 * Verifies that `rawMaterialSku` and every `supplierCode` exist in Master Data.
 */
export async function assertReceivingRefsTx(
    tx: DbTx,
    refs: {
        rawMaterialSku?: string
        supplierCodes?: string[]
    },
): Promise<void> {
    if (refs.rawMaterialSku) {
        const rm = await tx.rawMaterial.findUnique({
            where: { sku: refs.rawMaterialSku },
            select: { sku: true },
        })
        if (!rm) {
            throw new BadRequestError(
                `Raw material SKU ${refs.rawMaterialSku} not found`,
                'RAW_MATERIAL_NOT_FOUND',
                { rawMaterialSku: refs.rawMaterialSku },
            )
        }
    }

    const uniqueSuppliers = Array.from(
        new Set((refs.supplierCodes ?? []).filter(Boolean)),
    )
    if (uniqueSuppliers.length > 0) {
        const found = await tx.supplier.findMany({
            where: { code: { in: uniqueSuppliers } },
            select: { code: true },
        })
        const foundSet = new Set(found.map((s) => s.code))
        const missing = uniqueSuppliers.filter((code) => !foundSet.has(code))
        if (missing.length > 0) {
            throw new BadRequestError(
                `Supplier code(s) not found: ${missing.join(', ')}`,
                'SUPPLIER_NOT_FOUND',
                { missing },
            )
        }
    }
}

/**
 * Validates `netKg = round3(grossKg - tareKg) > 0` and
 * `Math.abs(round3(sum(suppliers.billedKg)) - netKg) <= 0.001`.
 */
export function assertReceivingWeights(
    grossKg: number,
    tareKg: number,
    suppliers: ReadonlyArray<{ billedKg: number | unknown }>,
): number {
    const netKg = round3(grossKg - tareKg)
    if (!Number.isFinite(netKg) || netKg <= 0) {
        throw new BadRequestError(
            'Net weight (grossKg - tareKg) must be greater than 0',
            'INVALID_QUANTITY',
            { grossKg, tareKg, netKg },
        )
    }

    const suppliersTotalKg = round3(
        suppliers.reduce((sum, item) => sum + round3(Number(item.billedKg)), 0),
    )

    if (Math.abs(suppliersTotalKg - netKg) > 0.001) {
        throw new BadRequestError(
            `Sum of supplier billedKg (${suppliersTotalKg} kg) must equal netKg (${netKg} kg)`,
            'SUPPLIER_WEIGHT_MISMATCH',
            { suppliersTotalKg, netKg },
        )
    }

    return netKg
}

/**
 * Executes a strict-FIFO requisition issue inside `tx`, enforcing
 * `issuedAt >= requisition.requestedAt`, computing default `round` and
 * optional default `kg`, calling `issueRmStrictFifoTx`, and writing a `CREATE` audit log.
 */
export async function executeRequisitionIssueTx(
    tx: DbTx,
    params: {
        requisitionNo: string
        issuedAt: Date
        kg?: number
        round?: number
        selectedLotNo?: string
        userId: number
        ipAddress: string
    },
) {
    const requisition = await tx.requisition.findUnique({
        where: { requisitionNo: params.requisitionNo },
        include: {
            issues: { select: { round: true, kg: true } },
            returns: { select: { kg: true } },
            batch: {
                select: {
                    batchNo: true,
                    startedAt: true,
                    endedAt: true,
                },
            },
        },
    })

    if (!requisition) {
        throw new NotFoundError(
            `Requisition ${params.requisitionNo} not found`,
            { requisitionNo: params.requisitionNo },
        )
    }

    assertTimestampChain([
        {
            label: `issuedAt >= requisition.requestedAt (${params.requisitionNo})`,
            before: requisition.requestedAt,
            after: params.issuedAt,
        },
    ])

    const maxRound = requisition.issues.reduce(
        (max, issue) => (issue.round > max ? issue.round : max),
        0,
    )
    const startRound = params.round ?? maxRound + 1

    const issuedSoFar = round3(
        requisition.issues.reduce((sum, i) => sum + Number(i.kg), 0),
    )
    const returnedSoFar = round3(
        requisition.returns.reduce((sum, r) => sum + Number(r.kg), 0),
    )
    const fulfillment = computeRequisitionFulfillment({
        requestedKg: Number(requisition.kg),
        issuedKg: issuedSoFar,
        returnedKg: returnedSoFar,
        note: requisition.note,
        batchStartedAt: requisition.batch?.startedAt,
        batchEndedAt: requisition.batch?.endedAt,
    })

    if (fulfillment.isClosedPartial) {
        throw new DomainError(
            409,
            'REQUISITION_ALREADY_CLOSED',
            `Requisition ${params.requisitionNo} is already closed for production`,
            {
                requisitionNo: params.requisitionNo,
                netIssuedKg: fulfillment.netIssuedKg,
                shortfallKg: fulfillment.shortfallKg,
            },
        )
    }

    const pendingKg = fulfillment.pendingKg

    const requestedKg =
        params.kg !== undefined ? round3(params.kg) : pendingKg

    if (requestedKg <= 0) {
        throw new DomainError(
            409,
            'REQUISITION_ALREADY_FULFILLED',
            `Requisition ${params.requisitionNo} has no remaining quantity to issue`,
            {
                requisitionNo: params.requisitionNo,
                requestedKg: Number(requisition.kg),
                netIssuedKg: round3(issuedSoFar - returnedSoFar),
            },
        )
    }

    const allocations = await issueRmStrictFifoTx(tx, {
        requisitionNo: params.requisitionNo,
        round: startRound,
        issuedAt: params.issuedAt,
        rawMaterialSku: requisition.rawMaterialSku,
        requestedKg,
        selectedLotNo: params.selectedLotNo,
    })

    await writeAuditLog(tx, {
        userId: params.userId,
        action: AuditAction.CREATE,
        entityType: 'RequisitionIssue',
        entityId: `${params.requisitionNo}#R${startRound}`,
        after: {
            requisitionNo: params.requisitionNo,
            issuedAt: params.issuedAt,
            requestedKg,
            allocations,
        },
        ipAddress: params.ipAddress,
    })

    return {
        requisitionNo: params.requisitionNo,
        rawMaterialSku: requisition.rawMaterialSku,
        issuedAt: params.issuedAt,
        requestedKg,
        allocations,
    }
}
