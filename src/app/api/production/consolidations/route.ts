import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { assertTankCapacityTx, round3 } from '@/lib/domain/fifo'
import {
    assertActiveTankTx,
    CONSOLIDATION_INCLUDE,
    validateConsolidationSourcesTx,
} from '@/lib/domain/production'
import { nextDocumentNo } from '@/lib/domain/sequence'
import {
    CreateConsolidationSchema,
    ListConsolidationsQuerySchema,
} from '@/lib/validators/production'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'read')

        const url = new URL(req.url)
        const query = ListConsolidationsQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            destTankCode: url.searchParams.get('destTankCode') || undefined,
            onlyRemaining: url.searchParams.get('onlyRemaining') || undefined,
            search: url.searchParams.get('search') || undefined,
        })
        const includeOptions =
            url.searchParams.get('includeOptions') === '1' ||
            url.searchParams.get('includeOptions') === 'true'

        const where: Prisma.ConsolidationWhereInput = {}
        if (query.destTankCode) {
            where.destTankCode = query.destTankCode
        }
        if (query.onlyRemaining) {
            where.remainingKg = { gt: 0 }
        }
        if (query.search) {
            where.OR = [
                { clLotNo: { contains: query.search } },
                { destTankCode: { contains: query.search } },
                { destTank: { name: { contains: query.search } } },
                {
                    sources: {
                        some: { lotNo: { contains: query.search } },
                    },
                },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [rows, total] = await Promise.all([
            prisma.consolidation.findMany({
                where,
                include: CONSOLIDATION_INCLUDE,
                orderBy: [{ consolidatedAt: 'desc' }, { clLotNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.consolidation.count({ where }),
        ])

        const meta = {
            page: query.page,
            pageSize: query.pageSize,
            total,
        }

        if (!includeOptions) {
            return apiOk(rows, meta)
        }

        const [tanks, allPutAways] = await Promise.all([
            prisma.tank.findMany({ orderBy: { code: 'asc' } }),
            prisma.tankPutAway.findMany({
                include: {
                    tank: { select: { code: true, name: true } },
                    consolidationSource: { select: { clLotNo: true } },
                },
                orderBy: [{ at: 'desc' }, { lotNo: 'desc' }],
            }),
        ])

        const availablePutAways = allPutAways.filter(
            (tpa) => !tpa.consolidationSource,
        )

        return apiOk(
            {
                consolidations: rows,
                options: {
                    tanks,
                    availablePutAways,
                },
            },
            meta,
        )
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateConsolidationSchema.parse(raw)
        const ip = getClientIp(req)
        const outputKg = round3(parsed.outputKg)

        const created = await prisma.$transaction(async (tx) => {
            await assertActiveTankTx(
                tx,
                parsed.destTankCode,
                'receive consolidated oil',
            )

            const { resolvedSources, affectedTankCodes } =
                await validateConsolidationSourcesTx(tx, {
                    consolidatedAt: parsed.consolidatedAt,
                    outputKg,
                    sources: parsed.sources,
                })

            const clLotNo = await nextDocumentNo(
                tx,
                'CL',
                parsed.consolidatedAt,
            )

            await tx.consolidation.create({
                data: {
                    clLotNo,
                    consolidatedAt: parsed.consolidatedAt,
                    destTankCode: parsed.destTankCode,
                    outputKg,
                    remainingKg: outputKg,
                },
            })

            await tx.consolidationSource.createMany({
                data: resolvedSources.map((src) => ({
                    clLotNo,
                    lotNo: src.lotNo,
                    tankCode: src.tankCode,
                    kg: src.kg,
                })),
            })

            const tanksToVerify = Array.from(
                new Set([parsed.destTankCode, ...affectedTankCodes]),
            ).sort()
            for (const tankCode of tanksToVerify) {
                await assertTankCapacityTx(tx, tankCode)
            }

            const saved = await tx.consolidation.findUnique({
                where: { clLotNo },
                include: CONSOLIDATION_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Consolidation',
                entityId: clLotNo,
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
