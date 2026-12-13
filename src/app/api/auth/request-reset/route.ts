import { z } from 'zod'
import { prisma } from '@/lib/db'
import { apiOk, handleApiError } from '@/lib/api/response'
import { parseJsonBody } from '@/lib/auth/route-helpers'

const RequestResetSchema = z.object({
    email: z.string().trim().toLowerCase().email().max(191),
})

export async function POST(req: Request) {
    try {
        const raw = await parseJsonBody(req)
        const { email } = RequestResetSchema.parse(raw)

        const user = await prisma.user.findUnique({
            where: { email },
            select: {
                id: true,
                status: true,
                deletedAt: true,
            },
        })

        if (user && user.status === 'ACTIVE' && user.deletedAt === null) {
            await prisma.passwordResetRequest.create({
                data: {
                    userId: user.id,
                    requestedEmail: email,
                    status: 'PENDING',
                },
            })
        }

        // Generic response prevents email enumeration while preserving SPEC §2.3 flow.
        return apiOk({
            accepted: true,
            message:
                'If an active account matches that email, a reset request has been sent to the Super Admin.',
        })
    } catch (err) {
        return handleApiError(err)
    }
}
