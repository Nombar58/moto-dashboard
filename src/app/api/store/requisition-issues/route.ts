import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import {
    getClientIp,
    parseJsonBody,
    parseOptionalJsonBody,
    parsePositiveIntParam,
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { DomainError, round3 } from '@/lib/domain/fifo'
import {
    computeRequisitionFulfillment,
    executeRequisitionIssueTx,
    REQUISITION_INCLUDE,
} from '@/lib/domain/store-rm'
import {
    CreateRequisitionIssueSchema,
    DeleteRequisitionIssueSchema,
} from '@/lib/validators/store'

interface LockedReceivingReversalRow {
    lot_no: string
    net_kg: number | string | { toString(): string }
    remaining_kg: number | string | { toString(): string }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const url = new URL(req.url)
        const requisitionNo =
            url.searchParams.get('requisitionNo')?.trim() || undefined

        const [requisitions, issues, returns] = await Promise.all([
            prisma.requisition.findMany({
                where: requisitionNo ? { requisitionNo } : undefined,
                include: REQUISITION_INCLUDE,
                orderBy: [{ requestedAt: 'desc' }, { requisitionNo: 'desc' }],
            }),
            prisma.requisitionIssue.findMany({
                where: requisitionNo ? { requisitionNo } : undefined,
                orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
                include: {
                    requisition: {
                        include: {
                            rawMaterial: { select: { sku: true, name: true } },
                        },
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
                    cabinet: {
                        select: { code: true, name: true, room: true },
                    },
                },
            }),
            prisma.requisitionReturn.findMany({
                where: requisitionNo ? { requisitionNo } : undefined,
                orderBy: [{ at: 'desc' }, { id: 'desc' }],
                include: {
                    requisition: {
                        include: {
                            rawMaterial: { select: { sku: true, name: true } },
                        },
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
                    cabinet: {
                        select: { code: true, name: true, room: true },
                    },
                },
            }),
        ])

        const enrichedRequisitions = requisitions.map((reqRow) => {
            const issuedKg = reqRow.issues.reduce(
                (sum, i) => sum + Number(i.kg),
                0,
            )
            const returnedKg = reqRow.returns.reduce(
                (sum, r) => sum + Number(r.kg),
                0,
            )
            const fulfillment = computeRequisitionFulfillment({
                requestedKg: Number(reqRow.kg),
                issuedKg,
                returnedKg,
                note: reqRow.note,
                batchStartedAt: reqRow.batch?.startedAt,
                batchEndedAt: reqRow.batch?.endedAt,
            })
            const nextRound =
                reqRow.issues.reduce(
                    (max, i) => (i.round > max ? i.round : max),
                    0,
                ) + 1

            return {
                ...reqRow,
                ...fulfillment,
                nextRound,
            }
        })

        return apiOk({
            requisitions: enrichedRequisitions,
            issues,
            returns,
        })
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateRequisitionIssueSchema.parse(raw)
        const ip = getClientIp(req)

        const result = await prisma.$transaction((tx) =>
            executeRequisitionIssueTx(tx, {
                requisitionNo: parsed.requisitionNo,
                issuedAt: parsed.issuedAt,
                kg: parsed.kg,
                round: parsed.round,
                selectedLotNo: parsed.selectedLotNo,
                userId: session.userId,
                ipAddress: ip,
            }),
        )

        return apiOk(result, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const url = new URL(req.url)
        const queryId = url.searchParams.get('id')
        const raw = await parseOptionalJsonBody(req)
        const parsedBody = DeleteRequisitionIssueSchema.parse(raw)
        const rawId =
            queryId !== null
                ? queryId
                : parsedBody.id !== undefined
                  ? String(parsedBody.id)
                  : ''

        if (!rawId) {
            throw new BadRequestError(
                'Requisition issue id is required',
                'INVALID_ID',
            )
        }
        const issueId = parsePositiveIntParam(rawId, 'requisition issue ID')
        const ip = getClientIp(req)

        const result = await prisma.$transaction(async (tx) => {
            const issue = await tx.requisitionIssue.findUnique({
                where: { id: issueId },
                include: {
                    requisition: {
                        include: {
                            batch: { select: { batchNo: true } },
                            returns: {
                                select: { id: true, lotNo: true, kg: true },
                            },
                        },
                    },
                },
            })

            if (!issue) {
                throw new NotFoundError(
                    `Requisition issue ${issueId} not found`,
                )
            }

            if (issue.requisition?.batch) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot reverse issue #${issueId} because Batch ${issue.requisition.batch.batchNo} references requisition ${issue.requisitionNo}`,
                    {
                        entityType: 'REQUISITION_ISSUE',
                        id: String(issueId),
                        dependencies: {
                            batchNo: issue.requisition.batch.batchNo,
                        },
                    },
                )
            }

            const sameLotIssues = await tx.requisitionIssue.findMany({
                where: {
                    requisitionNo: issue.requisitionNo,
                    lotNo: issue.lotNo,
                },
                select: { id: true, kg: true },
            })
            const issuedAfterDelete = round3(
                sameLotIssues
                    .filter((row) => row.id !== issueId)
                    .reduce((sum, row) => sum + Number(row.kg), 0),
            )
            const returnedForLot = round3(
                (issue.requisition?.returns ?? [])
                    .filter((ret) => ret.lotNo === issue.lotNo)
                    .reduce((sum, ret) => sum + Number(ret.kg), 0),
            )
            if (returnedForLot > issuedAfterDelete) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot reverse issue #${issueId} because ${returnedForLot} kg has already been returned for lot ${issue.lotNo}`,
                    {
                        entityType: 'REQUISITION_ISSUE',
                        id: String(issueId),
                        dependencies: {
                            returnedForLot,
                            issuedAfterDelete,
                        },
                    },
                )
            }

            const locked = await tx.$queryRaw<LockedReceivingReversalRow[]>`
                SELECT lot_no, net_kg, remaining_kg
                FROM receivings
                WHERE lot_no = ${issue.lotNo}
                FOR UPDATE
            `
            if (locked.length === 0) {
                throw new NotFoundError(`Receiving lot ${issue.lotNo} not found`)
            }

            const restoredKg = round3(Number(issue.kg))
            const netKg = round3(Number(locked[0].net_kg))
            const remainingAfterKg = Math.min(
                netKg,
                round3(Number(locked[0].remaining_kg) + restoredKg),
            )

            await tx.receiving.update({
                where: { lotNo: issue.lotNo },
                data: { remainingKg: remainingAfterKg },
            })

            await tx.requisitionIssue.delete({ where: { id: issueId } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'RequisitionIssue',
                entityId: String(issueId),
                before: issue,
                after: {
                    restoredLotNo: issue.lotNo,
                    restoredKg,
                    remainingAfterKg,
                },
                reason: parsedBody.reason,
                ipAddress: ip,
            })

            return {
                deleted: true,
                id: issueId,
                restoredLotNo: issue.lotNo,
                restoredKg,
                remainingAfterKg,
            }
        })

        return apiOk(result)
    } catch (err) {
        return handleApiError(err)
    }
}
