import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import { exportAuditReportWorkbook } from '@/lib/excel/exporter'

const XLSX_CONTENT_TYPE =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'traceability', 'read')

        const buffer = await exportAuditReportWorkbook(prisma, {
            role: session.role,
        })

        return new NextResponse(new Uint8Array(buffer), {
            status: 200,
            headers: {
                'Content-Type': XLSX_CONTENT_TYPE,
                'Content-Disposition':
                    'attachment; filename="MotoFood_Traceability_Audit_Report.xlsx"',
                'Cache-Control': 'no-store',
            },
        })
    } catch (err) {
        return handleApiError(err)
    }
}
