import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { hasPermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import { computeRequisitionFulfillment } from '@/lib/domain/store-rm'

export type PendingWorkTone = 'danger' | 'warning' | 'primary'

export interface PendingWorkItem {
    id: string
    label: string
    count: number
    href: string
    tone: PendingWorkTone
}

const TONE_ORDER: Record<PendingWorkTone, number> = {
    danger: 0,
    warning: 1,
    primary: 2,
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        const role = session.role

        const canStore = hasPermission(role, 'store', 'read')
        const canQa = hasPermission(role, 'qa', 'read')
        const canPurchase = hasPermission(role, 'purchase', 'read')
        const canAdminUsers = hasPermission(role, 'admin_users', 'read')

        const threeDaysAhead = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)

        const [
            requisitions,
            unputawayCount,
            fgUninspected,
            ckUninspected,
            pendingCoaCount,
            urgentSoCount,
            pendingResetCount,
        ] = await Promise.all([
            canStore
                ? prisma.requisition.findMany({
                      select: {
                          kg: true,
                          note: true,
                          issues: { select: { kg: true } },
                          returns: { select: { kg: true } },
                          batch: {
                              select: { startedAt: true, endedAt: true },
                          },
                      },
                  })
                : Promise.resolve([]),
            canStore
                ? prisma.receiving.count({
                      where: {
                          remainingKg: { gt: 0 },
                          coldPutAways: { none: {} },
                      },
                  })
                : Promise.resolve(0),
            canQa
                ? prisma.finishGood.findMany({
                      select: { batchNo: true },
                  })
                : Promise.resolve([]),
            canQa
                ? prisma.cracklingLot.findMany({
                      select: { ckLotNo: true },
                  })
                : Promise.resolve([]),
            canQa
                ? prisma.delivery.count({
                      where: { coaCertificates: { none: { status: { not: 'VOID' } } } },
                  })
                : Promise.resolve(0),
            canPurchase
                ? prisma.salesOrder.count({
                      where: {
                          status: { in: ['OPEN', 'PARTIAL'] },
                          targetDeliveryDate: { lte: threeDaysAhead },
                      },
                  })
                : Promise.resolve(0),
            canAdminUsers
                ? prisma.passwordResetRequest.count({
                      where: { status: 'PENDING' },
                  })
                : Promise.resolve(0),
        ])

        const items: PendingWorkItem[] = []

        if (canStore) {
            const pendingReqCount = requisitions.filter((r) => {
                const issuedKg = r.issues.reduce(
                    (s, i) => s + Number(i.kg ?? 0),
                    0,
                )
                const returnedKg = r.returns.reduce(
                    (s, ret) => s + Number(ret.kg ?? 0),
                    0,
                )
                const fulfillment = computeRequisitionFulfillment({
                    requestedKg: Number(r.kg),
                    issuedKg,
                    returnedKg,
                    note: r.note,
                    batchStartedAt: r.batch?.startedAt,
                    batchEndedAt: r.batch?.endedAt,
                })
                return fulfillment.pendingKg > 0.001
            }).length

            if (pendingReqCount > 0) {
                items.push({
                    id: 'pending-requisitions',
                    label: 'ใบเบิก RM รอจ่าย (FIFO)',
                    count: pendingReqCount,
                    href: '/store?tab=issues-returns',
                    tone: 'warning',
                })
            }

            if (unputawayCount > 0) {
                items.push({
                    id: 'unputaway-rm',
                    label: 'วัตถุดิบรอจัดเก็บห้องเย็น',
                    count: unputawayCount,
                    href: '/store?tab=cold-storage',
                    tone: 'primary',
                })
            }
        }

        if (canQa) {
            const inspectedLots = await prisma.qaInspection.findMany({
                select: { lotNo: true, stage: true },
            })
            const fgInspectedSet = new Set(
                inspectedLots
                    .filter((i) => i.stage === 'POST_PRODUCTION')
                    .map((i) => i.lotNo),
            )
            const ckInspectedSet = new Set(
                inspectedLots
                    .filter((i) => i.stage === 'CRACKLING')
                    .map((i) => i.lotNo),
            )

            const pendingQaCount =
                fgUninspected.filter(
                    (fg) => !fgInspectedSet.has(`FG-${fg.batchNo}`),
                ).length +
                ckUninspected.filter((ck) => !ckInspectedSet.has(ck.ckLotNo))
                    .length

            if (pendingQaCount > 0) {
                items.push({
                    id: 'pending-qa',
                    label: 'คิวรอตรวจคุณภาพ (QA)',
                    count: pendingQaCount,
                    href: '/qa?tab=inspections',
                    tone: 'warning',
                })
            }

            if (pendingCoaCount > 0) {
                items.push({
                    id: 'pending-coa',
                    label: 'ใบส่งของรอออก COA',
                    count: pendingCoaCount,
                    href: '/qa?tab=coa',
                    tone: 'primary',
                })
            }
        }

        if (canPurchase && urgentSoCount > 0) {
            items.push({
                id: 'urgent-so',
                label: 'Sales Order ใกล้ครบกำหนดส่ง',
                count: urgentSoCount,
                href: '/purchase?tab=sales-orders',
                tone: 'danger',
            })
        }

        if (canAdminUsers && pendingResetCount > 0) {
            items.push({
                id: 'password-resets',
                label: 'คำขอรีเซ็ตรหัสผ่าน',
                count: pendingResetCount,
                href: '/admin/users',
                tone: 'danger',
            })
        }

        items.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone])

        const totalCount = items.reduce((sum, item) => sum + item.count, 0)

        return apiOk({
            totalCount,
            items,
        })
    } catch (err) {
        return handleApiError(err)
    }
}
