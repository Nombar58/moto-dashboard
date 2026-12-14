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
    allocateOilFifoTx,
    assertNoDownstreamDependenciesTx,
    assertTankCapacityTx,
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'
import {
    generateNextPackageNoTx,
    PACKAGING_INCLUDE,
} from '@/lib/domain/store-fg'
import {
    CreatePackagingSchema,
    DeletePackagingSchema,
    UpdatePackagingSchema,
} from '@/lib/validators/store'

interface LockedConsolidationBalanceRow {
    cl_lot_no: string
    output_kg: number | string | { toString(): string }
    remaining_kg: number | string | { toString(): string }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const url = new URL(req.url)
        const clLotNo = url.searchParams.get('clLotNo')?.trim() || undefined
        const tankCode = url.searchParams.get('tankCode')?.trim() || undefined

        const [packaging, consolidations, packagingTypes, tanks] =
            await Promise.all([
                prisma.packaging.findMany({
                    where: {
                        ...(clLotNo ? { clLotNo } : {}),
                        ...(tankCode ? { tankCode } : {}),
                    },
                    include: PACKAGING_INCLUDE,
                    orderBy: [{ packagedAt: 'desc' }, { packageNo: 'desc' }],
                }),
                prisma.consolidation.findMany({
                    orderBy: [{ consolidatedAt: 'asc' }, { clLotNo: 'asc' }],
                    include: {
                        destTank: {
                            select: {
                                code: true,
                                name: true,
                                capacityKg: true,
                                active: true,
                            },
                        },
                        sources: {
                            select: {
                                id: true,
                                lotNo: true,
                                tankCode: true,
                                kg: true,
                            },
                        },
                        packaging: {
                            select: {
                                packageNo: true,
                                packagingTypeCode: true,
                                containerNo: true,
                                tareKg: true,
                                netKg: true,
                            },
                        },
                    },
                }),
                prisma.packagingType.findMany({
                    orderBy: { code: 'asc' },
                }),
                prisma.tank.findMany({
                    orderBy: { code: 'asc' },
                }),
            ])

        let headClLotNo: string | null = null
        for (const cl of consolidations) {
            if (Number(cl.remainingKg) > 0) {
                headClLotNo = cl.clLotNo
                break
            }
        }

        const enrichedConsolidations = consolidations.map((cl) => ({
            ...cl,
            isHeadOfFifo: cl.clLotNo === headClLotNo,
        }))

        return apiOk({
            packaging,
            consolidations: enrichedConsolidations,
            headClLotNo,
            packagingTypes,
            tanks,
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
        const parsed = CreatePackagingSchema.parse(raw)
        const ip = getClientIp(req)

        const grossKg = round3(parsed.grossKg)
        const tareKg = round3(parsed.tareKg)
        const netKg = round3(grossKg - tareKg)

        if (!Number.isFinite(netKg) || netKg <= 0) {
            throw new BadRequestError(
                'Net weight (grossKg - tareKg) must be greater than 0',
                'INVALID_QUANTITY',
                { grossKg, tareKg, netKg },
            )
        }

        const created = await prisma.$transaction(async (tx) => {
            const pkgType = await tx.packagingType.findUnique({
                where: { code: parsed.packagingTypeCode },
            })
            if (!pkgType) {
                throw new NotFoundError(
                    `Packaging type ${parsed.packagingTypeCode} not found`,
                )
            }
            if (!pkgType.active) {
                throw new BadRequestError(
                    `Packaging type ${parsed.packagingTypeCode} is inactive`,
                    'PACKAGING_TYPE_INACTIVE',
                    { packagingTypeCode: parsed.packagingTypeCode },
                )
            }

            const allocation = await allocateOilFifoTx(tx, {
                clLotNo: parsed.clLotNo,
                requestedKg: netKg,
                packagedAt: parsed.packagedAt,
            })

            const packageNo = await generateNextPackageNoTx(
                tx,
                allocation.clLotNo,
            )

            const saved = await tx.packaging.create({
                data: {
                    packageNo,
                    packagedAt: parsed.packagedAt,
                    clLotNo: allocation.clLotNo,
                    tankCode: allocation.tankCode,
                    packagingTypeCode: parsed.packagingTypeCode,
                    containerNo: parsed.containerNo ?? null,
                    grossKg,
                    tareKg,
                    netKg,
                },
                include: PACKAGING_INCLUDE,
            })

            await assertTankCapacityTx(tx, allocation.tankCode)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Packaging',
                entityId: packageNo,
                after: saved,
                ipAddress: ip,
            })

            return saved
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const raw = await parseJsonBody(req)
        const parsed = UpdatePackagingSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.packaging.findUnique({
                where: { packageNo: parsed.packageNo },
                include: PACKAGING_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Package ${parsed.packageNo} not found`)
            }

            const newGrossKg =
                parsed.grossKg !== undefined
                    ? round3(parsed.grossKg)
                    : round3(Number(existing.grossKg))
            const newTareKg =
                parsed.tareKg !== undefined
                    ? round3(parsed.tareKg)
                    : round3(Number(existing.tareKg))
            const newNetKg = round3(newGrossKg - newTareKg)

            if (!Number.isFinite(newNetKg) || newNetKg <= 0) {
                throw new BadRequestError(
                    'Net weight (grossKg - tareKg) must be greater than 0',
                    'INVALID_QUANTITY',
                    { grossKg: newGrossKg, tareKg: newTareKg, netKg: newNetKg },
                )
            }

            const oldNetKg = round3(Number(existing.netKg))
            const weightChanged = Math.abs(newNetKg - oldNetKg) > 0.001
            const clLotChanged =
                parsed.clLotNo !== undefined &&
                parsed.clLotNo !== existing.clLotNo
            const typeChanged =
                parsed.packagingTypeCode !== undefined &&
                parsed.packagingTypeCode !== existing.packagingTypeCode

            if (existing.deliveryItem) {
                if (weightChanged || clLotChanged || typeChanged) {
                    throw new DomainError(
                        409,
                        'DOWNSTREAM_DEPENDENCY_EXISTS',
                        `Cannot modify consolidation lot, packaging type, or weight of ${parsed.packageNo} because Delivery ${existing.deliveryItem.deliveryNo} references it`,
                        {
                            entityType: 'PACKAGING',
                            id: parsed.packageNo,
                            dependencies: {
                                deliveryNo: existing.deliveryItem.deliveryNo,
                            },
                        },
                    )
                }

                const nextPackagedAt = parsed.packagedAt ?? existing.packagedAt
                const dispatchRef =
                    existing.deliveryItem.delivery?.dispatchedAt ??
                    existing.deliveryItem.delivery?.deliveryDate
                if (dispatchRef) {
                    assertTimestampChain([
                        {
                            label: `dispatchedAt >= packagedAt (${parsed.packageNo})`,
                            before: nextPackagedAt,
                            after: dispatchRef,
                        },
                    ])
                }
            }

            if (clLotChanged) {
                throw new BadRequestError(
                    `Cannot change consolidation lot on existing package ${parsed.packageNo}; delete and re-create under Strict Oil FIFO`,
                    'IMMUTABLE_CONSOLIDATION_LOT',
                    {
                        packageNo: parsed.packageNo,
                        currentClLotNo: existing.clLotNo,
                        requestedClLotNo: parsed.clLotNo,
                    },
                )
            }

            if (typeChanged && parsed.packagingTypeCode) {
                const pkgType = await tx.packagingType.findUnique({
                    where: { code: parsed.packagingTypeCode },
                })
                if (!pkgType) {
                    throw new NotFoundError(
                        `Packaging type ${parsed.packagingTypeCode} not found`,
                    )
                }
                if (!pkgType.active) {
                    throw new BadRequestError(
                        `Packaging type ${parsed.packagingTypeCode} is inactive`,
                        'PACKAGING_TYPE_INACTIVE',
                    )
                }
            }

            const nextPackagedAt = parsed.packagedAt ?? existing.packagedAt
            assertTimestampChain([
                {
                    label: `packagedAt >= consolidatedAt (${existing.clLotNo})`,
                    before: existing.consolidation.consolidatedAt,
                    after: nextPackagedAt,
                },
            ])

            if (weightChanged) {
                const lockedCl = await tx.$queryRaw<
                    LockedConsolidationBalanceRow[]
                >`
                    SELECT cl_lot_no, output_kg, remaining_kg
                    FROM consolidations
                    WHERE cl_lot_no = ${existing.clLotNo}
                    FOR UPDATE
                `
                if (lockedCl.length === 0) {
                    throw new NotFoundError(
                        `Consolidation ${existing.clLotNo} not found`,
                    )
                }

                const outputKg = round3(Number(lockedCl[0].output_kg))
                const currentRemaining = round3(Number(lockedCl[0].remaining_kg))
                const deltaKg = round3(newNetKg - oldNetKg)

                if (deltaKg > currentRemaining) {
                    throw new DomainError(
                        409,
                        'INSUFFICIENT_STOCK',
                        `Cannot increase package weight by ${deltaKg} kg; consolidation ${existing.clLotNo} only has ${currentRemaining} kg remaining`,
                        {
                            clLotNo: existing.clLotNo,
                            deltaKg,
                            availableKg: currentRemaining,
                        },
                    )
                }

                const nextRemaining = Math.min(
                    outputKg,
                    round3(currentRemaining - deltaKg),
                )
                await tx.consolidation.update({
                    where: { clLotNo: existing.clLotNo },
                    data: { remainingKg: nextRemaining },
                })
            }

            const saved = await tx.packaging.update({
                where: { packageNo: parsed.packageNo },
                data: {
                    ...(parsed.packagedAt !== undefined
                        ? { packagedAt: parsed.packagedAt }
                        : {}),
                    ...(parsed.packagingTypeCode !== undefined
                        ? { packagingTypeCode: parsed.packagingTypeCode }
                        : {}),
                    ...(parsed.containerNo !== undefined
                        ? { containerNo: parsed.containerNo }
                        : {}),
                    grossKg: newGrossKg,
                    tareKg: newTareKg,
                    netKg: newNetKg,
                },
                include: PACKAGING_INCLUDE,
            })

            await assertTankCapacityTx(tx, existing.tankCode)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Packaging',
                entityId: parsed.packageNo,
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

export async function DELETE(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const url = new URL(req.url)
        const queryPackageNo = url.searchParams.get('packageNo')?.trim()
        const raw = await parseOptionalJsonBody(req)
        const parsed = DeletePackagingSchema.parse(raw)
        const packageNo = queryPackageNo || parsed.packageNo

        if (!packageNo) {
            throw new BadRequestError(
                'Package number is required',
                'INVALID_ID',
            )
        }

        const ip = getClientIp(req)

        const result = await prisma.$transaction(async (tx) => {
            const existing = await tx.packaging.findUnique({
                where: { packageNo },
                include: PACKAGING_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Package ${packageNo} not found`)
            }

            await assertNoDownstreamDependenciesTx(tx, 'PACKAGING', packageNo)

            const lockedCl = await tx.$queryRaw<
                LockedConsolidationBalanceRow[]
            >`
                SELECT cl_lot_no, output_kg, remaining_kg
                FROM consolidations
                WHERE cl_lot_no = ${existing.clLotNo}
                FOR UPDATE
            `
            if (lockedCl.length === 0) {
                throw new NotFoundError(
                    `Consolidation ${existing.clLotNo} not found`,
                )
            }

            const restoredKg = round3(Number(existing.netKg))
            const outputKg = round3(Number(lockedCl[0].output_kg))
            const remainingAfterKg = Math.min(
                outputKg,
                round3(Number(lockedCl[0].remaining_kg) + restoredKg),
            )

            await tx.consolidation.update({
                where: { clLotNo: existing.clLotNo },
                data: { remainingKg: remainingAfterKg },
            })

            await tx.packaging.delete({ where: { packageNo } })
            await assertTankCapacityTx(tx, existing.tankCode)

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Packaging',
                entityId: packageNo,
                before: existing,
                after: {
                    restoredClLotNo: existing.clLotNo,
                    restoredKg,
                    remainingAfterKg,
                },
                reason: parsed.reason,
                ipAddress: ip,
            })

            return {
                deleted: true,
                packageNo,
                restoredClLotNo: existing.clLotNo,
                restoredKg,
                remainingAfterKg,
            }
        })

        return apiOk(result)
    } catch (err) {
        return handleApiError(err)
    }
}
