import { NextResponse } from 'next/server'
import { AuditAction } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
    apiOk,
    BadRequestError,
    ForbiddenError,
    handleApiError,
} from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { getClientIp } from '@/lib/auth/route-helpers'
import { requireActiveSession } from '@/lib/auth/session'
import { writeAuditLog } from '@/lib/domain/audit'
import {
    exportHistoryReplayWorkbook,
    replayHistoryWorkbookTx,
} from '@/lib/excel/exporter'
import { parseAuditWorkbookBuffer } from '@/lib/excel/seed-parser'

const XLSX_CONTENT_TYPE =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'import_export', 'write')
        if (session.role !== 'SUPER_ADMIN') {
            throw new ForbiddenError('History Replay is restricted to SUPER_ADMIN')
        }

        const buffer = await exportHistoryReplayWorkbook(prisma)
        return new NextResponse(new Uint8Array(buffer), {
            status: 200,
            headers: {
                'Content-Type': XLSX_CONTENT_TYPE,
                'Content-Disposition':
                    'attachment; filename="MotoFood_History_Replay_26Sheets.xlsx"',
                'Cache-Control': 'no-store',
            },
        })
    } catch (err) {
        return handleApiError(err)
    }
}

export async function POST(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'import_export', 'write')
        if (session.role !== 'SUPER_ADMIN') {
            throw new ForbiddenError('History Replay is restricted to SUPER_ADMIN')
        }

        const contentType = req.headers.get('content-type') ?? ''
        if (!contentType.includes('multipart/form-data')) {
            throw new BadRequestError(
                'Expected multipart/form-data upload with .xlsx file',
                'MISSING_FILE',
            )
        }

        const formData = await req.formData()
        const fileEntry = formData.get('file')
        if (!(fileEntry instanceof File)) {
            throw new BadRequestError(
                'Workbook file field "file" is required',
                'MISSING_FILE',
            )
        }

        const modeEntry = formData.get('mode')
        const mode =
            typeof modeEntry === 'string' && modeEntry === 'validate'
                ? 'validate'
                : 'replay'

        const arrayBuffer = await fileEntry.arrayBuffer()
        let parsed
        try {
            parsed = await parseAuditWorkbookBuffer(arrayBuffer)
        } catch (parseErr) {
            throw new BadRequestError(
                parseErr instanceof Error
                    ? parseErr.message
                    : 'Invalid 26-sheet Excel workbook',
                'INVALID_WORKBOOK',
            )
        }

        if (mode === 'validate') {
            return apiOk({
                mode: 'validate',
                fileName: fileEntry.name,
                counts: {
                    suppliers: parsed.suppliers.length,
                    customers: parsed.customers.length,
                    receivings: parsed.receivings.length,
                    batches: parsed.batches.length,
                    consolidations: parsed.consolidations.length,
                    packaging: parsed.packaging.length,
                    deliveries: parsed.deliveries.length,
                },
            })
        }

        const ip = getClientIp(req)
        const counts = await prisma.$transaction(
            async (tx) => {
                const imported = await replayHistoryWorkbookTx(tx, parsed)
                await writeAuditLog(tx, {
                    userId: session.userId,
                    action: AuditAction.CREATE,
                    entityType: 'HistoryReplay',
                    entityId: fileEntry.name || 'workbook.xlsx',
                    after: imported,
                    reason: '26-sheet Excel history replay import',
                    ipAddress: ip,
                })
                return imported
            },
            { maxWait: 10_000, timeout: 60_000 },
        )

        return apiOk(
            {
                mode: 'replay',
                fileName: fileEntry.name,
                counts,
            },
            undefined,
            200,
        )
    } catch (err) {
        return handleApiError(err)
    }
}
