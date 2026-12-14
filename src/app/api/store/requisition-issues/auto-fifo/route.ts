import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp, parseJsonBody } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { executeRequisitionIssueTx } from '@/lib/domain/store-rm'
import { AutoFifoIssueSchema } from '@/lib/validators/store'

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'store', 'write')

        const raw = await parseJsonBody(req)
        const parsed = AutoFifoIssueSchema.parse(raw)
        const ip = getClientIp(req)

        const result = await prisma.$transaction((tx) =>
            executeRequisitionIssueTx(tx, {
                requisitionNo: parsed.requisitionNo,
                issuedAt: parsed.issuedAt,
                kg: parsed.kg,
                round: parsed.round,
                selectedLotNo: parsed.selectedLotNo,
                userId: session.userId,
                ipAddress: ip,
            }),
        )

        return apiOk(result, undefined, 201)
    } catch (err) {
        return handleApiError(err)
    }
}
