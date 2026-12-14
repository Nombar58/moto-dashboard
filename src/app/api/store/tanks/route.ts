import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    ConflictError,
    handleApiError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { round3 } from '@/lib/domain/fifo'
import { CreateTankSchema } from '@/lib/validators/store'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const tanks = await prisma.tank.findMany({
            orderBy: { code: 'asc' },
        })

        return apiOk({
            tanks: tanks.map((tank) => ({
                ...tank,
                capacityKg: round3(Number(tank.capacityKg)),
            })),
        })
    } catch (error) {
        return handleApiError(error)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const body = CreateTankSchema.parse(await parseJsonBody(req))
        const ipAddress = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            const existing = await tx.tank.findUnique({
                where: { code: body.code },
                select: { code: true },
            })
            if (existing) {
                throw new ConflictError(
                    `Tank ${body.code} already exists`,
                    'DUPLICATE_TANK',
                    { code: body.code },
                )
            }

            const tank = await tx.tank.create({
                data: {
                    code: body.code,
                    name: body.name,
                    capacityKg: round3(body.capacityKg),
                    active: body.active,
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Tank',
                entityId: tank.code,
                after: {
                    code: tank.code,
                    name: tank.name,
                    capacityKg: Number(tank.capacityKg),
                    active: tank.active,
                },
                ipAddress,
            })

            return {
                ...tank,
                capacityKg: round3(Number(tank.capacityKg)),
            }
        })

        return apiOk({ tank: created }, undefined, 201)
    } catch (error) {
        return handleApiError(error)
    }
}
