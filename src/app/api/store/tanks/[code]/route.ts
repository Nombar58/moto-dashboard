import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ConflictError,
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
import { assertTankCapacityTx, round3 } from '@/lib/domain/fifo'
import {
    StoreAuditReasonBodySchema,
    UpdateTankSchema,
} from '@/lib/validators/store'

interface RouteContext {
    params: Promise<{ code: string }>
}

function normalizeTankCode(rawCode: string): string {
    return decodeURIComponent(rawCode).trim().toUpperCase()
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const { code: rawCode } = await context.params
        const code = normalizeTankCode(rawCode)
        if (!code) {
            throw new BadRequestError('Tank code is required')
        }

        const body = UpdateTankSchema.parse(await parseJsonBody(req))
        if (
            body.name === undefined &&
            body.capacityKg === undefined &&
            body.active === undefined
        ) {
            throw new BadRequestError(
                'Provide at least one field to update (name, capacityKg, active)',
            )
        }

        const ipAddress = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.tank.findUnique({
                where: { code },
            })
            if (!existing) {
                throw new NotFoundError(`Tank ${code} not found`, { code })
            }

            if (body.active === false) {
                const [putAways, sources, consolidations, packaging] =
                    await Promise.all([
                        tx.tankPutAway.findMany({
                            where: { tankCode: code },
                            select: { kg: true },
                        }),
                        tx.consolidationSource.findMany({
                            where: { tankCode: code },
                            select: { kg: true },
                        }),
                        tx.consolidation.findMany({
                            where: { destTankCode: code },
                            select: { outputKg: true },
                        }),
                        tx.packaging.findMany({
                            where: { tankCode: code },
                            select: { netKg: true },
                        }),
                    ])
                const putAwaySum = putAways.reduce(
                    (sum, row) => sum + Number(row.kg),
                    0,
                )
                const sourceSum = sources.reduce(
                    (sum, row) => sum + Number(row.kg),
                    0,
                )
                const consolidationSum = consolidations.reduce(
                    (sum, row) => sum + Number(row.outputKg),
                    0,
                )
                const packagingSum = packaging.reduce(
                    (sum, row) => sum + Number(row.netKg),
                    0,
                )
                const currentKg = round3(
                    putAwaySum - sourceSum + consolidationSum - packagingSum,
                )
                if (currentKg > 0) {
                    throw new ConflictError(
                        `Cannot deactivate tank ${code} while it still holds ${currentKg} kg`,
                        'TANK_HAS_STOCK',
                        { code, currentKg },
                    )
                }
            }

            const tank = await tx.tank.update({
                where: { code },
                data: {
                    ...(body.name !== undefined ? { name: body.name } : {}),
                    ...(body.capacityKg !== undefined
                        ? { capacityKg: round3(body.capacityKg) }
                        : {}),
                    ...(body.active !== undefined
                        ? { active: body.active }
                        : {}),
                },
            })

            if (body.capacityKg !== undefined) {
                await assertTankCapacityTx(tx, code)
            }

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'Tank',
                entityId: code,
                before: {
                    code: existing.code,
                    name: existing.name,
                    capacityKg: Number(existing.capacityKg),
                    active: existing.active,
                },
                after: {
                    code: tank.code,
                    name: tank.name,
                    capacityKg: Number(tank.capacityKg),
                    active: tank.active,
                },
                reason: body.reason,
                ipAddress,
            })

            return {
                ...tank,
                capacityKg: round3(Number(tank.capacityKg)),
            }
        })

        return apiOk({ tank: updated })
    } catch (error) {
        return handleApiError(error)
    }
}

export async function DELETE(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const { code: rawCode } = await context.params
        const code = normalizeTankCode(rawCode)
        if (!code) {
            throw new BadRequestError('Tank code is required')
        }

        const rawBody = await parseOptionalJsonBody(req)
        const body = StoreAuditReasonBodySchema.parse(rawBody ?? {})
        const ipAddress = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.tank.findUnique({
                where: { code },
                include: {
                    _count: {
                        select: {
                            batches: true,
                            tankPutAways: true,
                            consolidations: true,
                            consolidationSources: true,
                            packaging: true,
                        },
                    },
                },
            })
            if (!existing) {
                throw new NotFoundError(`Tank ${code} not found`, { code })
            }

            const totalRefs =
                existing._count.batches +
                existing._count.tankPutAways +
                existing._count.consolidations +
                existing._count.consolidationSources +
                existing._count.packaging

            if (totalRefs > 0) {
                throw new ConflictError(
                    `Cannot delete tank ${code} because it is referenced by ${totalRefs} existing production or store record(s). Set it inactive instead.`,
                    'TANK_IN_USE',
                    { code, references: existing._count },
                )
            }

            await tx.tank.delete({ where: { code } })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Tank',
                entityId: code,
                before: {
                    code: existing.code,
                    name: existing.name,
                    capacityKg: Number(existing.capacityKg),
                    active: existing.active,
                },
                reason: body.reason,
                ipAddress,
            })
        })

        return apiOk({ deletedCode: code })
    } catch (error) {
        return handleApiError(error)
    }
}
