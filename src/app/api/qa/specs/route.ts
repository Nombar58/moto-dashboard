import { AuditAction, QaStage } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    ConflictError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { round2 } from '@/lib/domain/coa'
import { evaluateQaInspectionResult } from '@/lib/domain/qa'
import { CreateQaSpecSchema, UpdateQaSpecSchema } from '@/lib/validators/qa'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'read')

        const url = new URL(req.url)
        const activeOnly =
            url.searchParams.get('activeOnly') === '1' ||
            url.searchParams.get('activeOnly') === 'true'

        const specs = await prisma.qaSpec.findMany({
            where: activeOnly ? { active: true } : undefined,
            orderBy: [{ specCode: 'asc' }, { specVersion: 'desc' }],
        })

        return apiOk(specs)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateQaSpecSchema.parse(raw)
        const ip = getClientIp(req)

        const created = await prisma.$transaction(async (tx) => {
            const existingForCode = await tx.qaSpec.findMany({
                where: { specCode: parsed.specCode },
                orderBy: { specVersion: 'desc' },
            })

            const nextVersion =
                parsed.specVersion ??
                (existingForCode[0] ? existingForCode[0].specVersion + 1 : 1)

            if (existingForCode.some((s) => s.specVersion === nextVersion)) {
                throw new ConflictError(
                    `QA spec ${parsed.specCode} v${nextVersion} already exists`,
                    'CONFLICT',
                )
            }

            if (parsed.active) {
                await tx.qaSpec.updateMany({
                    where: { specCode: parsed.specCode, active: true },
                    data: { active: false },
                })
            }

            const saved = await tx.qaSpec.create({
                data: {
                    specCode: parsed.specCode,
                    specVersion: nextVersion,
                    stage: parsed.stage,
                    maxFfaPct:
                        parsed.stage !== QaStage.CRACKLING &&
                        parsed.maxFfaPct != null
                            ? round2(parsed.maxFfaPct)
                            : null,
                    maxMcPct:
                        parsed.stage !== QaStage.CRACKLING &&
                        parsed.maxMcPct != null
                            ? round2(parsed.maxMcPct)
                            : null,
                    maxMoisturePct:
                        parsed.stage === QaStage.CRACKLING &&
                        parsed.maxMoisturePct != null
                            ? round2(parsed.maxMoisturePct)
                            : null,
                    active: parsed.active,
                },
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'QaSpec',
                entityId: `${saved.specCode}:v${saved.specVersion}`,
                after: saved,
                reason:
                    parsed.reason ??
                    `Create QA spec ${saved.specCode} v${saved.specVersion}`,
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
        requirePermission(session, 'qa', 'write')

        const raw = await parseJsonBody(req)
        const parsed = UpdateQaSpecSchema.parse(raw)
        const ip = getClientIp(req)

        const updated = await prisma.$transaction(async (tx) => {
            const existing = await tx.qaSpec.findUnique({
                where: { id: parsed.id },
            })
            if (!existing) {
                throw new NotFoundError(`QA spec #${parsed.id} not found`)
            }

            if (parsed.active === true) {
                await tx.qaSpec.updateMany({
                    where: { specCode: existing.specCode, active: true },
                    data: { active: false },
                })
            }

            const saved = await tx.qaSpec.update({
                where: { id: parsed.id },
                data: {
                    ...(parsed.maxFfaPct !== undefined
                        ? {
                              maxFfaPct:
                                  parsed.maxFfaPct != null
                                      ? round2(parsed.maxFfaPct)
                                      : null,
                          }
                        : {}),
                    ...(parsed.maxMcPct !== undefined
                        ? {
                              maxMcPct:
                                  parsed.maxMcPct != null
                                      ? round2(parsed.maxMcPct)
                                      : null,
                          }
                        : {}),
                    ...(parsed.maxMoisturePct !== undefined
                        ? {
                              maxMoisturePct:
                                  parsed.maxMoisturePct != null
                                      ? round2(parsed.maxMoisturePct)
                                      : null,
                          }
                        : {}),
                    ...(parsed.active !== undefined
                        ? { active: parsed.active }
                        : {}),
                },
            })

            if (
                parsed.maxFfaPct !== undefined ||
                parsed.maxMcPct !== undefined ||
                parsed.maxMoisturePct !== undefined
            ) {
                const matchingInspections = await tx.qaInspection.findMany({
                    where: {
                        specCode: saved.specCode,
                        specVersion: saved.specVersion,
                    },
                })
                for (const row of matchingInspections) {
                    const nextResult = evaluateQaInspectionResult(saved, {
                        stage: row.stage,
                        ffaPct:
                            row.ffaPct != null ? Number(row.ffaPct) : null,
                        mcPct: row.mcPct != null ? Number(row.mcPct) : null,
                        moisturePct:
                            row.moisturePct != null
                                ? Number(row.moisturePct)
                                : null,
                    })
                    if (row.result !== nextResult) {
                        await tx.qaInspection.update({
                            where: { id: row.id },
                            data: { result: nextResult },
                        })
                    }
                }
            }

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.UPDATE,
                entityType: 'QaSpec',
                entityId: `${saved.specCode}:v${saved.specVersion}`,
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
