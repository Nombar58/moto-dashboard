import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    handleApiError,
    NotFoundError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    assertTimestampChain,
    DomainError,
    round3,
} from '@/lib/domain/fifo'
import {
    isValidZoneForCabinet,
    normalizeZoneCode,
    resolveCabinetZoneCount,
} from '@/lib/domain/cold-zones'
import { CreateRequisitionReturnSchema } from '@/lib/validators/store'

interface LockedReceivingReturnRow {
    lot_no: string
    net_kg: number | string | { toString(): string }
    remaining_kg: number | string | { toString(): string }
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'read')

        const url = new URL(req.url)
        const requisitionNo =
            url.searchParams.get('requisitionNo')?.trim() || undefined
        const lotNo = url.searchParams.get('lotNo')?.trim() || undefined

        const returns = await prisma.requisitionReturn.findMany({
            where: {
                ...(requisitionNo ? { requisitionNo } : {}),
                ...(lotNo ? { lotNo } : {}),
            },
            orderBy: [{ at: 'desc' }, { id: 'desc' }],
            include: {
                requisition: {
                    include: {
                        rawMaterial: { select: { sku: true, name: true } },
                    },
                },
                receiving: {
                    select: {
                        lotNo: true,
                        receivingNo: true,
                        receivedAt: true,
                    },
                },
                cabinet: {
                    select: { code: true, name: true, room: true },
                },
            },
        })

        return apiOk(returns)
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const raw = await parseJsonBody(req)
        const parsed = CreateRequisitionReturnSchema.parse(raw)
        const ip = getClientIp(req)
        const returnKg = round3(parsed.kg)

        const created = await prisma.$transaction(async (tx) => {
            const [requisition, cabinet] = await Promise.all([
                tx.requisition.findUnique({
                    where: { requisitionNo: parsed.requisitionNo },
                    select: { requisitionNo: true, rawMaterialSku: true },
                }),
                tx.coldCabinet.findUnique({
                    where: { code: parsed.cabinetCode },
                    select: { code: true, status: true, zoneCount: true },
                }),
            ])

            if (!requisition) {
                throw new NotFoundError(
                    `Requisition ${parsed.requisitionNo} not found`,
                )
            }
            if (!cabinet) {
                throw new NotFoundError(
                    `Cold cabinet ${parsed.cabinetCode} not found`,
                )
            }
            if (cabinet.status !== 'ACTIVE') {
                throw new BadRequestError(
                    `Cold cabinet ${parsed.cabinetCode} is ${cabinet.status} and cannot receive returns`,
                    'CABINET_INACTIVE',
                    { cabinetCode: parsed.cabinetCode, status: cabinet.status },
                )
            }

            const zoneCount = resolveCabinetZoneCount(
                cabinet.code,
                cabinet.zoneCount,
            )
            const normalizedZone = normalizeZoneCode(parsed.zoneCode)
            if (
                normalizedZone &&
                !isValidZoneForCabinet(cabinet.code, normalizedZone, zoneCount)
            ) {
                throw new BadRequestError(
                    `Invalid zone ${normalizedZone} for ${cabinet.code} (valid: Z1–Z${zoneCount})`,
                    'INVALID_ZONE',
                    { cabinetCode: cabinet.code, zoneCode: normalizedZone, zoneCount },
                )
            }

            const locked = await tx.$queryRaw<LockedReceivingReturnRow[]>`
                SELECT lot_no, net_kg, remaining_kg
                FROM receivings
                WHERE lot_no = ${parsed.lotNo}
                FOR UPDATE
            `

            if (locked.length === 0) {
                throw new NotFoundError(`Receiving lot ${parsed.lotNo} not found`)
            }

            const [issues, existingReturns] = await Promise.all([
                tx.requisitionIssue.findMany({
                    where: {
                        requisitionNo: parsed.requisitionNo,
                        lotNo: parsed.lotNo,
                    },
                    orderBy: [{ issuedAt: 'asc' }, { round: 'asc' }],
                }),
                tx.requisitionReturn.findMany({
                    where: {
                        requisitionNo: parsed.requisitionNo,
                        lotNo: parsed.lotNo,
                    },
                    select: { kg: true },
                }),
            ])

            if (issues.length === 0) {
                throw new DomainError(
                    409,
                    'RETURN_EXCEEDS_ISSUED',
                    `Lot ${parsed.lotNo} has no issued records for requisition ${parsed.requisitionNo}`,
                    {
                        requisitionNo: parsed.requisitionNo,
                        lotNo: parsed.lotNo,
                        returnKg,
                        netIssuedKg: 0,
                    },
                )
            }

            let maxIssuedAt = new Date(issues[0].issuedAt)
            for (const issue of issues) {
                const d = new Date(issue.issuedAt)
                if (d.getTime() > maxIssuedAt.getTime()) {
                    maxIssuedAt = d
                }
            }

            assertTimestampChain([
                {
                    label: `returnAt >= issuedAt (${parsed.requisitionNo} / ${parsed.lotNo})`,
                    before: maxIssuedAt,
                    after: parsed.at,
                },
            ])

            const totalIssuedKg = round3(
                issues.reduce((sum, i) => sum + Number(i.kg), 0),
            )
            const totalReturnedKg = round3(
                existingReturns.reduce((sum, r) => sum + Number(r.kg), 0),
            )
            const netIssuedKg = round3(totalIssuedKg - totalReturnedKg)

            if (returnKg > netIssuedKg) {
                throw new DomainError(
                    409,
                    'RETURN_EXCEEDS_ISSUED',
                    `Return quantity (${returnKg} kg) exceeds net issued quantity (${netIssuedKg} kg) for ${parsed.requisitionNo} / ${parsed.lotNo}`,
                    {
                        requisitionNo: parsed.requisitionNo,
                        lotNo: parsed.lotNo,
                        returnKg,
                        netIssuedKg,
                    },
                )
            }

            const netKg = round3(Number(locked[0].net_kg))
            const remainingAfterKg = round3(
                Number(locked[0].remaining_kg) + returnKg,
            )

            if (remainingAfterKg > netKg) {
                throw new DomainError(
                    409,
                    'RETURN_EXCEEDS_ISSUED',
                    `Return would restore remainingKg (${remainingAfterKg} kg) above receiving netKg (${netKg} kg)`,
                    { lotNo: parsed.lotNo, remainingAfterKg, netKg },
                )
            }

            await tx.receiving.update({
                where: { lotNo: parsed.lotNo },
                data: { remainingKg: remainingAfterKg },
            })

            const saved = await tx.requisitionReturn.create({
                data: {
                    requisitionNo: parsed.requisitionNo,
                    at: parsed.at,
                    lotNo: parsed.lotNo,
                    cabinetCode: parsed.cabinetCode,
                    zoneCode: normalizedZone,
                    kg: returnKg,
                },
                include: {
                    cabinet: {
                        select: { code: true, name: true, room: true },
                    },
                },
            })

            const result = {
                ...saved,
                remainingAfterKg,
            }

            await writeAuditLog(tx, {
                userId: session.userId,
                action: AuditAction.CREATE,
                entityType: 'RequisitionReturn',
                entityId: String(saved.id),
                after: result,
                ipAddress: ip,
            })

            return result
        })

        return apiOk(created, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
