import { z } from 'zod'
import { prisma } from '@/lib/db'
import { apiOk, BadRequestError, handleApiError } from '@/lib/api/response'
import { requirePermission } from '@/lib/auth/rbac'
import { requireActiveSession } from '@/lib/auth/session'
import {
    bangkokEndOfDay,
    bangkokStartOfDay,
    getExecutiveDashboardData,
    type DashboardRangePreset,
} from '@/lib/domain/dashboards'

const ExecutiveQuerySchema = z.object({
    preset: z
        .enum(['today', 'week', 'month', 'quarter', 'custom'])
        .default('month'),
    from: z.string().trim().min(1).optional(),
    to: z.string().trim().min(1).optional(),
})

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/

function parseQueryDate(raw: string, boundary: 'start' | 'end'): Date {
    const match = DATE_ONLY_REGEX.exec(raw)
    if (match) {
        const year = Number(match[1])
        const month = Number(match[2])
        const day = Number(match[3])
        const d =
            boundary === 'start'
                ? bangkokStartOfDay(year, month - 1, day)
                : bangkokEndOfDay(year, month - 1, day)
        const check = new Date(Date.UTC(year, month - 1, day))
        if (
            check.getUTCFullYear() !== year ||
            check.getUTCMonth() !== month - 1 ||
            check.getUTCDate() !== day
        ) {
            throw new BadRequestError(
                `Invalid calendar date: ${raw}`,
                'INVALID_DATE_RANGE',
                { raw },
            )
        }
        return d
    }

    const parsed = new Date(raw)
    if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestError(
            `Invalid date string: ${raw}`,
            'INVALID_DATE_RANGE',
            { raw },
        )
    }
    return parsed
}

export async function GET(req: Request) {
    try {
        const session = await requireActiveSession(req)
        requirePermission(session, 'exec_dashboard', 'read')

        const url = new URL(req.url)
        const parsed = ExecutiveQuerySchema.parse({
            preset: url.searchParams.get('preset') || undefined,
            from: url.searchParams.get('from') || undefined,
            to: url.searchParams.get('to') || undefined,
        })

        const from = parsed.from
            ? parseQueryDate(parsed.from, 'start')
            : undefined
        const to = parsed.to ? parseQueryDate(parsed.to, 'end') : undefined

        const data = await getExecutiveDashboardData(prisma, {
            preset: parsed.preset as DashboardRangePreset,
            from,
            to,
        })

        return apiOk(data)
    } catch (err) {
        return handleApiError(err)
    }
}
