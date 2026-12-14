import { AuditAction, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import { round3 } from '@/lib/domain/fifo'
import { nextDocumentNo } from '@/lib/domain/sequence'
import {
    assertReceivingRefsTx,
    assertReceivingWeights,
    RECEIVING_INCLUDE,
} from '@/lib/domain/store-rm'
import {
    CreateReceivingSchema,
    ListReceivingsQuerySchema,
} from '@/lib/validators/store'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const url = new URL(req.url)
        const query = ListReceivingsQuerySchema.parse({
            page: url.searchParams.get('page') ?? undefined,
            pageSize: url.searchParams.get('pageSize') ?? undefined,
            rawMaterialSku: url.searchParams.get('rawMaterialSku') || undefined,
            onlyRemaining: url.searchParams.get('onlyRemaining') || undefined,
            search: url.searchParams.get('search') || undefined,
        })

        const where: Prisma.ReceivingWhereInput = {}
        if (query.rawMaterialSku) {
            where.rawMaterialSku = query.rawMaterialSku
        }
        if (query.onlyRemaining) {
            where.remainingKg = { gt: 0 }
        }
        if (query.search) {
            where.OR = [
                { lotNo: { contains: query.search } },
                { receivingNo: { contains: query.search } },
                { rawMaterialSku: { contains: query.search } },
                { vehicleNo: { contains: query.search } },
                { note: { contains: query.search } },
                { rawMaterial: { name: { contains: query.search } } },
                {
                    suppliers: {
                        some: {
                            OR: [
                                { supplierCode: { contains: query.search } },
                                {
                                    supplier: {
                                        name: { contains: query.search },
                                    },
                                },
                            ],
                        },
                    },
                },
            ]
        }

        const skip = (query.page - 1) * query.pageSize
        const [rows, total] = await Promise.all([
            prisma.receiving.findMany({
                where,
                include: RECEIVING_INCLUDE,
                orderBy: [{ receivedAt: 'desc' }, { lotNo: 'desc' }],
                skip,
                take: query.pageSize,
            }),
            prisma.receiving.count({ where }),
        ])

        return apiOk(rows, {
            page: query.page,
            pageSize: query.pageSize,
            total,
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
        const parsed = CreateReceivingSchema.parse(raw)
        const ip = getClientIp(req)

        const netKg = assertReceivingWeights(
            parsed.grossKg,
            parsed.tareKg,
            parsed.suppliers,
        )

        const created = await prisma.$transaction(async (tx) => {
            await assertReceivingRefsTx(tx, {
                rawMaterialSku: parsed.rawMaterialSku,
                supplierCodes: parsed.suppliers.map((s) => s.supplierCode),
            })

            const receivingNo = await nextDocumentNo(
                tx,
                'RCV',
                parsed.receivedAt,
                3,
            )
            const lotNo = await nextDocumentNo(tx, 'RM', parsed.receivedAt, 2)

            const saved = await tx.receiving.create({
                data: {
                    lotNo,
                    receivingNo,
                    receivedAt: parsed.receivedAt,
                    rawMaterialSku: parsed.rawMaterialSku,
                    vehicleNo: parsed.vehicleNo ?? null,
                    grossKg: round3(parsed.grossKg),
                    tareKg: round3(parsed.tareKg),
                    netKg,
                    remainingKg: netKg,
                    note: parsed.note ?? null,
                    createdBy: session.userId,
                    suppliers: {
                        create: parsed.suppliers.map((s) => ({
                            supplierCode: s.supplierCode,
                            billedKg: round3(s.billedKg),
                            unitPrice: s.unitPrice,
                        })),
                    },
                },
                include: RECEIVING_INCLUDE,
            })

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'Receiving',
                entityId: lotNo,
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
