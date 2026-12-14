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
import { assertTimestampChain, DomainError } from '@/lib/domain/fifo'
import {
    assertDeliveryHeaderRefsTx,
    DELIVERY_INCLUDE,
    restoreCracklingItemsTx,
    validateAndAllocateDeliveryItemsTx,
} from '@/lib/domain/store-fg'
import {
    StoreAuditReasonBodySchema,
    UpdateDeliverySchema,
} from '@/lib/validators/store'

interface RouteContext {
    params: Promise<{ deliveryNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const { deliveryNo } = await context.params
        const delivery = await prisma.delivery.findUnique({
            where: { deliveryNo },
            include: DELIVERY_INCLUDE,
        })

        if (!delivery) {
            throw new NotFoundError(`Delivery ${deliveryNo} not found`)
        }

        return apiOk(delivery)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const { deliveryNo } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdateDeliverySchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.delivery.findUnique({
                where: { deliveryNo },
                include: DELIVERY_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Delivery ${deliveryNo} not found`)
            }

            const nextCustomerCode =
                parsed.customerCode ?? existing.customerCode
            const nextSoNumber =
                parsed.soNumber !== undefined
                    ? parsed.soNumber
                    : existing.soNumber

            await assertDeliveryHeaderRefsTx(tx, {
                customerCode: nextCustomerCode,
                soNumber: nextSoNumber,
            })

            const nextDeliveryDate =
                parsed.deliveryDate ?? existing.deliveryDate
            const nextDispatchedAt =
                parsed.dispatchedAt !== undefined
                    ? parsed.dispatchedAt
                    : existing.dispatchedAt
            const effectiveDispatchAt = nextDispatchedAt ?? nextDeliveryDate

            if (parsed.items !== undefined) {
                await restoreCracklingItemsTx(tx, existing.items)
                await tx.deliveryItem.deleteMany({ where: { deliveryNo } })

                const normalizedItems =
                    await validateAndAllocateDeliveryItemsTx(tx, {
                        items: parsed.items,
                        effectiveDispatchAt,
                        currentDeliveryNo: deliveryNo,
                    })

                await tx.deliveryItem.createMany({
                    data: normalizedItems.map((item) => ({
                        deliveryNo,
                        packageNo: item.packageNo,
                        ckLotNo: item.ckLotNo,
                        kg: item.kg,
                    })),
                })
            } else {
                const timestampChecks = []
                for (const item of existing.items) {
                    if (item.packageNo && item.packaging) {
                        timestampChecks.push({
                            label: `dispatchedAt >= packagedAt (${item.packageNo})`,
                            before: item.packaging.packagedAt,
                            after: effectiveDispatchAt,
                        })
                    } else if (item.ckLotNo && item.cracklingLot) {
                        timestampChecks.push({
                            label: `dispatchedAt >= collectedAt (${item.ckLotNo})`,
                            before: item.cracklingLot.collectedAt,
                            after: effectiveDispatchAt,
                        })
                    }
                }
                if (timestampChecks.length > 0) {
                    assertTimestampChain(timestampChecks)
                }
            }

            const saved = await tx.delivery.update({
                where: { deliveryNo },
                data: {
                    ...(parsed.soNumber !== undefined
                        ? { soNumber: parsed.soNumber }
                        : {}),
                    ...(parsed.customerCode !== undefined
                        ? { customerCode: parsed.customerCode }
                        : {}),
                    ...(parsed.deliveryDate !== undefined
                        ? { deliveryDate: parsed.deliveryDate }
                        : {}),
                    ...(parsed.dispatchedAt !== undefined
                        ? { dispatchedAt: parsed.dispatchedAt }
                        : {}),
                    ...(parsed.vehicleNo !== undefined
                        ? { vehicleNo: parsed.vehicleNo }
                        : {}),
                },
                include: DELIVERY_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Delivery',
                entityId: deliveryNo,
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

        const { deliveryNo } = await context.params
        if (!deliveryNo || !deliveryNo.trim()) {
            throw new BadRequestError(
                'Delivery number is required',
                'INVALID_ID',
            )
        }

        const raw = await parseOptionalJsonBody(req)
        const { reason } = StoreAuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.delivery.findUnique({
                where: { deliveryNo },
                include: DELIVERY_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Delivery ${deliveryNo} not found`)
            }

            const coaCount = existing._count?.coaCertificates ?? 0
            if (coaCount > 0) {
                throw new DomainError(
                    409,
                    'DOWNSTREAM_DEPENDENCY_EXISTS',
                    `Cannot delete Delivery ${deliveryNo} because ${coaCount} COA certificate(s) reference it`,
                    {
                        entityType: 'DELIVERY',
                        id: deliveryNo,
                        dependencies: { coaCertificates: coaCount },
                    },
                )
            }

            await restoreCracklingItemsTx(tx, existing.items)
            await tx.deliveryItem.deleteMany({ where: { deliveryNo } })
            await tx.delivery.delete({ where: { deliveryNo } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Delivery',
                entityId: deliveryNo,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, deliveryNo })
    } catch (err) {
        return handleApiError(err)
    }
}
