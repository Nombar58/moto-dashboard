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
} from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    assertNoDownstreamDependenciesTx,
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'
import {
    assertReceivingRefsTx,
    assertReceivingWeights,
    RECEIVING_INCLUDE,
} from '@/lib/domain/store-rm'
import {
    StoreAuditReasonBodySchema,
    UpdateReceivingSchema,
} from '@/lib/validators/store'

interface RouteContext {
    params: Promise<{ lotNo: string }>
}

interface LockedReceivingSummaryRow {
    lot_no: string
    gross_kg: number | string | { toString(): string }
    tare_kg: number | string | { toString(): string }
    net_kg: number | string | { toString(): string }
    remaining_kg: number | string | { toString(): string }
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const { lotNo } = await context.params
        const receiving = await prisma.receiving.findUnique({
            where: { lotNo },
            include: RECEIVING_INCLUDE,
        })

        if (!receiving) {
            throw new NotFoundError(`Receiving lot ${lotNo} not found`)
        }

        return apiOk(receiving)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const { lotNo } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdateReceivingSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const locked = await tx.$queryRaw<LockedReceivingSummaryRow[]>`
                SELECT lot_no, gross_kg, tare_kg, net_kg, remaining_kg
                FROM receivings
                WHERE lot_no = ${lotNo}
                FOR UPDATE
            `

            if (locked.length === 0) {
                throw new NotFoundError(`Receiving lot ${lotNo} not found`)
            }

            const existing = await tx.receiving.findUnique({
                where: { lotNo },
                include: RECEIVING_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Receiving lot ${lotNo} not found`)
            }

            await assertReceivingRefsTx(tx, {
                rawMaterialSku: parsed.rawMaterialSku,
                supplierCodes: parsed.suppliers?.map((s) => s.supplierCode),
            })

            const newGrossKg =
                parsed.grossKg !== undefined
                    ? round3(parsed.grossKg)
                    : round3(Number(locked[0].gross_kg))
            const newTareKg =
                parsed.tareKg !== undefined
                    ? round3(parsed.tareKg)
                    : round3(Number(locked[0].tare_kg))

            const suppliersForValidation =
                parsed.suppliers ??
                existing.suppliers.map((s) => ({
                    billedKg: Number(s.billedKg),
                }))

            const newNetKg = assertReceivingWeights(
                newGrossKg,
                newTareKg,
                suppliersForValidation,
            )

            const newReceivedAt = parsed.receivedAt ?? existing.receivedAt
            if (existing.coldPutAways.length > 0) {
                const earliestPutAway = existing.coldPutAways[0].at
                assertTimestampChain([
                    {
                        label: `coldPutAway.at >= receiving.receivedAt (${lotNo})`,
                        before: newReceivedAt,
                        after: earliestPutAway,
                    },
                ])

                const totalPutAwayKg = round3(
                    existing.coldPutAways.reduce(
                        (sum, pa) => sum + Number(pa.kg),
                        0,
                    ),
                )
                if (totalPutAwayKg > newNetKg) {
                    throw new DomainError(
                        409,
                        'PUT_AWAY_EXCEEDS_NET_KG',
                        `Existing cold put-away (${totalPutAwayKg} kg) exceeds updated netKg (${newNetKg} kg)`,
                        { lotNo, totalPutAwayKg, newNetKg },
                    )
                }
            }

            const [issues, returns] = await Promise.all([
                tx.requisitionIssue.findMany({
                    where: { lotNo },
                    orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
                    select: { kg: true, issuedAt: true },
                }),
                tx.requisitionReturn.findMany({
                    where: { lotNo },
                    select: { kg: true },
                }),
            ])

            if (
                parsed.rawMaterialSku !== undefined &&
                parsed.rawMaterialSku !== existing.rawMaterialSku &&
                (issues.length > 0 || returns.length > 0)
            ) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot change rawMaterialSku for ${lotNo} because requisition issues or returns already reference it`,
                    {
                        entityType: 'RECEIVING',
                        id: lotNo,
                        dependencies: {
                            requisitionIssues: issues.length,
                            requisitionReturns: returns.length,
                        },
                    },
                )
            }

            if (issues.length > 0) {
                const earliestIssuedAt = issues[0].issuedAt
                assertTimestampChain([
                    {
                        label: `requisitionIssue.issuedAt >= receiving.receivedAt (${lotNo})`,
                        before: newReceivedAt,
                        after: earliestIssuedAt,
                    },
                ])
            }

            const totalIssuedKg = round3(
                issues.reduce((sum, i) => sum + Number(i.kg), 0),
            )
            const totalReturnedKg = round3(
                returns.reduce((sum, r) => sum + Number(r.kg), 0),
            )
            const netIssuedKg = round3(totalIssuedKg - totalReturnedKg)

            if (newNetKg < netIssuedKg) {
                throw new DomainError(
                    409,
                    'INSUFFICIENT_STOCK',
                    `New netKg (${newNetKg} kg) cannot be less than net issued quantity (${netIssuedKg} kg)`,
                    { lotNo, newNetKg, netIssuedKg },
                )
            }

            const newRemainingKg = round3(newNetKg - netIssuedKg)

            if (parsed.suppliers !== undefined) {
                await tx.receivingSupplier.deleteMany({
                    where: { lotNo },
                })
                await tx.receivingSupplier.createMany({
                    data: parsed.suppliers.map((s) => ({
                        lotNo,
                        supplierCode: s.supplierCode,
                        billedKg: round3(s.billedKg),
                        unitPrice: s.unitPrice,
                    })),
                })
            }

            const saved = await tx.receiving.update({
                where: { lotNo },
                data: {
                    ...(parsed.receivedAt !== undefined
                        ? { receivedAt: parsed.receivedAt }
                        : {}),
                    ...(parsed.rawMaterialSku !== undefined
                        ? { rawMaterialSku: parsed.rawMaterialSku }
                        : {}),
                    ...(parsed.vehicleNo !== undefined
                        ? { vehicleNo: parsed.vehicleNo }
                        : {}),
                    grossKg: newGrossKg,
                    tareKg: newTareKg,
                    netKg: newNetKg,
                    remainingKg: newRemainingKg,
                    ...(parsed.note !== undefined ? { note: parsed.note } : {}),
                },
                include: RECEIVING_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Receiving',
                entityId: lotNo,
                before: existing,
                after: saved,
                reason: parsed.reason,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(updated)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const { lotNo } = await context.params
        const raw = await parseOptionalJsonBody(req)
        const { reason } = StoreAuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        if (!lotNo || !lotNo.trim()) {
            throw new BadRequestError('Lot number is required', 'INVALID_ID')
        }

        await prisma.$transaction(async (tx) => {
            const existing = await tx.receiving.findUnique({
                where: { lotNo },
                include: RECEIVING_INCLUDE,
            })

            if (!existing) {
                throw new NotFoundError(`Receiving lot ${lotNo} not found`)
            }

            await assertNoDownstreamDependenciesTx(tx, 'RECEIVING', lotNo)

            await tx.receivingSupplier.deleteMany({ where: { lotNo } })
            await tx.coldPutAway.deleteMany({ where: { lotNo } })
            await tx.receiving.delete({ where: { lotNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Receiving',
                entityId: lotNo,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, lotNo })
    } catch (err) {
        return handleApiError(err)
    }
}
