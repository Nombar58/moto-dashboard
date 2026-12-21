import { AuditAction, Prisma, QaStage } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { round2, syncAffectedCoasForLotTx } from '@/lib/domain/coa'
import {
    assertInspectionTimestampsTx,
    evaluateQaInspectionResult,
    QA_INSPECTION_INCLUDE,
    resolveInspectionSourceTx,
    resolveQaSpecTx,
    validateRetestTargetTx,
} from '@/lib/domain/qa'
import {
    CreateQaInspectionSchema,
    ListQaInspectionsQuerySchema,
} from '@/lib/validators/qa'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'qa', 'read')

        const url = new URL(req.url)
        const query = ListQaInspectionsQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            stage: url.searchParams.get('stage') || undefined,
            result: url.searchParams.get('result') || undefined,
            lotNo: url.searchParams.get('lotNo') || undefined,
            search: url.searchParams.get('search') || undefined,
        })
        const includeOptions =
            url.searchParams.get('includeOptions') === '1' ||
            url.searchParams.get('includeOptions') === 'true'

        const where: Prisma.QaInspectionWhereInput = {}
        if (query.stage) {
            where.stage = query.stage
        }
        if (query.result) {
            where.result = query.result
        }
        if (query.lotNo) {
            where.lotNo = query.lotNo
        }
        if (query.search) {
            where.OR = [
                { lotNo: { contains: query.search } },
                { specCode: { contains: query.search } },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [inspections, total] = await Promise.all([
            prisma.qaInspection.findMany({
                where,
                include: QA_INSPECTION_INCLUDE,
                orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.qaInspection.count({ where }),
        ])

        const meta = {
            page: query.page,
            pageSize: query.pageSize,
            total,
        }

        if (!includeOptions) {
            return apiOk(inspections, meta)
        }

        const [finishGoods, consolidations, cracklingLots, specs] =
            await Promise.all([
                prisma.finishGood.findMany({
                    orderBy: [{ endedAt: 'desc' }, { batchNo: 'desc' }],
                    take: 200,
                }),
                prisma.consolidation.findMany({
                    orderBy: [{ consolidatedAt: 'desc' }, { clLotNo: 'desc' }],
                    take: 200,
                }),
                prisma.cracklingLot.findMany({
                    orderBy: [{ collectedAt: 'desc' }, { ckLotNo: 'desc' }],
                    include: {
                        product: { select: { sku: true, name: true } },
                    },
                    take: 200,
                }),
                prisma.qaSpec.findMany({
                    orderBy: [{ specCode: 'asc' }, { specVersion: 'desc' }],
                }),
            ])

        return apiOk(
            {
                inspections,
                options: {
                    finishGoods: finishGoods.map((fg) => ({
                        ...fg,
                        fgLotNo: `FG-${fg.batchNo}`,
                    })),
                    consolidations,
                    cracklingLots,
                    specs,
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
        requirePermission(session, 'qa', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateQaInspectionSchema.parse(raw)
        const ip = getClientIp(req)
        const now = new Date()

        const created = await prisma.$transaction(async (tx) => {
            const { canonicalLotNo, sourceAt } = await resolveInspectionSourceTx(
                tx,
                {
                    lotNo: parsed.lotNo,
                    stage: parsed.stage,
                },
            )

            await assertInspectionTimestampsTx(tx, {
                sourceAt,
                inspectedAt: parsed.inspectedAt,
                now,
            })

            if (parsed.retestOfId != null) {
                await validateRetestTargetTx(tx, {
                    retestOfId: parsed.retestOfId,
                    lotNo: canonicalLotNo,
                    stage: parsed.stage,
                    inspectedAt: parsed.inspectedAt,
                })
            }

            const spec = await resolveQaSpecTx(tx, {
                stage: parsed.stage,
                specCode: parsed.specCode,
                specVersion: parsed.specVersion,
            })

            const ffaPct =
                parsed.stage !== QaStage.CRACKLING && parsed.ffaPct != null
                    ? round2(parsed.ffaPct)
                    : null
            const mcPct =
                parsed.stage !== QaStage.CRACKLING && parsed.mcPct != null
                    ? round2(parsed.mcPct)
                    : null
            const moisturePct =
                parsed.stage === QaStage.CRACKLING &&
                parsed.moisturePct != null
                    ? round2(parsed.moisturePct)
                    : null

            const result = evaluateQaInspectionResult(spec, {
                stage: parsed.stage,
                ffaPct,
                mcPct,
                moisturePct,
            })

            const saved = await tx.qaInspection.create({
                data: {
                    lotNo: canonicalLotNo,
                    stage: parsed.stage,
                    inspectedAt: parsed.inspectedAt,
                    specCode: spec.specCode,
                    specVersion: spec.specVersion,
                    ffaPct,
                    mcPct,
                    moisturePct,
                    result,
                    retestOfId: parsed.retestOfId ?? null,
                    inspectorId: session.userId,
                },
                include: QA_INSPECTION_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'QaInspection',
                entityId: String(saved.id),
                after: saved,
                reason:
                    parsed.retestOfId != null
                        ? `Retest of inspection #${parsed.retestOfId}`
                        : `Initial QA inspection for ${canonicalLotNo}`,
                ipAddress: ip,
            })

            await syncAffectedCoasForLotTx(tx, {
                lotNo: canonicalLotNo,
                stage: parsed.stage,
                userId: session.userId,
                ipAddress: ip,
                reason:
                    parsed.retestOfId != null
                        ? `Auto-sync COA from QA retest #${saved.id}`
                        : `Auto-sync COA from QA inspection #${saved.id}`,
            })

            return saved
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
