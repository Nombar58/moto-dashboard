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
    assertTankCapacityTx,
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'
import {
    assertActiveTankTx,
    assertConsolidationDeletableTx,
    CONSOLIDATION_INCLUDE,
    validateConsolidationSourcesTx,
} from '@/lib/domain/production'
import {
    ProductionAuditReasonBodySchema,
    UpdateConsolidationSchema,
} from '@/lib/validators/production'

interface RouteContext {
    params: Promise<{ clLotNo: string }>
}

export async function GET(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'read')

        const { clLotNo } = await context.params
        const consolidation = await prisma.consolidation.findUnique({
            where: { clLotNo },
            include: CONSOLIDATION_INCLUDE,
        })

        if (!consolidation) {
            throw new NotFoundError(`Consolidation ${clLotNo} not found`)
        }

        return apiOk(consolidation)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function PATCH(req: Request, context: RouteContext) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'production', 'write')

        const { clLotNo } = await context.params
        const raw = await parseJsonBody(req)
        const parsed = UpdateConsolidationSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.consolidation.findUnique({
                where: { clLotNo },
                include: CONSOLIDATION_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Consolidation ${clLotNo} not found`)
            }

            const hasPackaging = existing.packaging.length > 0
            const nextConsolidatedAt =
                parsed.consolidatedAt ?? existing.consolidatedAt
            const nextDestTankCode =
                parsed.destTankCode ?? existing.destTankCode
            const nextOutputKg =
                parsed.outputKg !== undefined
                    ? round3(parsed.outputKg)
                    : round3(Number(existing.outputKg))

            if (hasPackaging) {
                if (
                    nextDestTankCode !== existing.destTankCode ||
                    parsed.sources !== undefined
                ) {
                    throw new DomainError(
                        409,
                        'DOWNSTREAM_DEPENDENCY_EXISTS',
                        `Cannot change destination tank or sources for ${clLotNo} because Packaging records already reference it`,
                        {
                            entityType: 'CONSOLIDATION',
                            id: clLotNo,
                            dependencies: {
                                packaging: existing.packaging.length,
                            },
                        },
                    )
                }
            }

            if (nextDestTankCode !== existing.destTankCode) {
                await assertActiveTankTx(
                    tx,
                    nextDestTankCode,
                    'receive consolidated oil',
                )
            }

            const packagedKg = round3(
                Math.max(
                    0,
                    Number(existing.outputKg) - Number(existing.remainingKg),
                ),
            )
            if (nextOutputKg < packagedKg - 0.001) {
                throw new DomainError(
                    409,
                    'INSUFFICIENT_STOCK',
                    `Cannot reduce outputKg (${nextOutputKg} kg) below already packaged weight (${packagedKg} kg)`,
                    { nextOutputKg, packagedKg },
                )
            }

            const sourcesToValidate = parsed.sources
                ? parsed.sources
                : existing.sources.map((s) => ({
                      lotNo: s.lotNo,
                      kg: Number(s.kg),
                  }))

            const { resolvedSources, affectedTankCodes } =
                await validateConsolidationSourcesTx(tx, {
                    consolidatedAt: nextConsolidatedAt,
                    outputKg: nextOutputKg,
                    sources: sourcesToValidate,
                    excludeClLotNo: clLotNo,
                })

            const qaList = await tx.qaInspection.findMany({
                where: { lotNo: clLotNo },
                select: { inspectedAt: true },
            })

            const downstreamChecks = []
            for (const pkg of existing.packaging) {
                downstreamChecks.push({
                    label: `packaging.packagedAt >= consolidatedAt (${pkg.packageNo})`,
                    before: nextConsolidatedAt,
                    after: pkg.packagedAt,
                })
            }
            for (const qa of qaList) {
                downstreamChecks.push({
                    label: `qaInspection.inspectedAt >= consolidatedAt (${clLotNo})`,
                    before: nextConsolidatedAt,
                    after: qa.inspectedAt,
                })
            }
            if (downstreamChecks.length > 0) {
                assertTimestampChain(downstreamChecks)
            }

            const oldTankCodes = [
                existing.destTankCode,
                ...existing.sources.map((s) => s.tankCode),
            ]

            if (parsed.sources) {
                await tx.consolidationSource.deleteMany({
                    where: { clLotNo },
                })
                await tx.consolidationSource.createMany({
                    data: resolvedSources.map((src) => ({
                        clLotNo,
                        lotNo: src.lotNo,
                        tankCode: src.tankCode,
                        kg: src.kg,
                    })),
                })
            }

            const nextRemainingKg = round3(nextOutputKg - packagedKg)

            await tx.consolidation.update({
                where: { clLotNo },
                data: {
                    consolidatedAt: nextConsolidatedAt,
                    destTankCode: nextDestTankCode,
                    outputKg: nextOutputKg,
                    remainingKg: nextRemainingKg,
                },
            })

            const tanksToVerify = Array.from(
                new Set([
                    nextDestTankCode,
                    ...affectedTankCodes,
                    ...oldTankCodes,
                ]),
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
                action: AuditAction.UPDATE,
                entityType: 'Consolidation',
                entityId: clLotNo,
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
        requirePermission(session, 'production', 'write')

        const { clLotNo } = await context.params
        if (!clLotNo || !clLotNo.trim()) {
            throw new BadRequestError(
                'Consolidation clLotNo is required',
                'INVALID_ID',
            )
        }

        const raw = await parseOptionalJsonBody(req)
        const { reason } = ProductionAuditReasonBodySchema.parse(raw)
        const ip = getClientIp(req)

        await prisma.$transaction(async (tx) => {
            const existing = await tx.consolidation.findUnique({
                where: { clLotNo },
                include: CONSOLIDATION_INCLUDE,
            })
            if (!existing) {
                throw new NotFoundError(`Consolidation ${clLotNo} not found`)
            }

            await assertConsolidationDeletableTx(tx, clLotNo)

            const affectedTanks = Array.from(
                new Set([
                    existing.destTankCode,
                    ...existing.sources.map((s) => s.tankCode),
                ]),
            ).sort()

            await tx.consolidation.delete({ where: { clLotNo } })

            for (const tankCode of affectedTanks) {
                await assertTankCapacityTx(tx, tankCode)
            }

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.DELETE,
                entityType: 'Consolidation',
                entityId: clLotNo,
                before: existing,
                reason,
                ipAddress: ip,
            })
        })

        return apiOk({ deleted: true, clLotNo })
    } catch (err) {
        return handleApiError(err)
    }
}
