import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'
import type { Role } from '@prisma/client'
import { prisma } from '@/lib/db'
import { UnauthorizedError } from '@/lib/api/response'
import {
    AUTH_COOKIE_NAME,
    verifySessionJwt,
    type SessionPayload,
} from './jwt'

export interface ActiveSession {
    userId: number
    email: string
    fullName: string
    role: Role
    department: string
    mustChangePassword: boolean
    tokenVersion: number
}

/**
 * Validates a JWT token (or decoded SessionPayload) against the MySQL `users` table.
 * Enforces `status === 'ACTIVE'`, `deletedAt === null`, and `user.tokenVersion === payload.tokenVersion`
 * so password resets/changes immediately revoke older sessions (SPEC §2.1 R6).
 */
export async function resolveActiveSession(
    tokenOrPayload: string | SessionPayload | null | undefined,
): Promise<ActiveSession | null> {
    if (!tokenOrPayload) {
        return null
    }

    const payload =
        typeof tokenOrPayload === 'string'
            ? await verifySessionJwt(tokenOrPayload)
            : tokenOrPayload

    if (!payload) {
        return null
    }

    const user = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            department: true,
            status: true,
            mustChangePassword: true,
            tokenVersion: true,
            deletedAt: true,
        },
    })

    if (
        !user ||
        user.status !== 'ACTIVE' ||
        user.deletedAt !== null ||
        user.tokenVersion !== payload.tokenVersion
    ) {
        return null
    }

    return {
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        department: user.department,
        mustChangePassword: user.mustChangePassword,
        tokenVersion: user.tokenVersion,
    }
}

function parseCookieHeader(
    cookieHeader: string | null,
    cookieName: string,
): string | null {
    if (!cookieHeader) {
        return null
    }

    const segments = cookieHeader.split(';')
    for (const segment of segments) {
        const eqIdx = segment.indexOf('=')
        if (eqIdx === -1) {
            continue
        }
        const name = segment.slice(0, eqIdx).trim()
        if (name === cookieName) {
            const rawVal = segment.slice(eqIdx + 1).trim()
            try {
                return decodeURIComponent(rawVal)
            } catch {
                return rawVal
            }
        }
    }
    return null
}

async function extractSessionToken(
    req?: NextRequest | Request,
): Promise<string | null> {
    if (req) {
        if ('cookies' in req && typeof req.cookies?.get === 'function') {
            return req.cookies.get(AUTH_COOKIE_NAME)?.value ?? null
        }
        return parseCookieHeader(req.headers.get('cookie'), AUTH_COOKIE_NAME)
    }

    const cookieStore = await cookies()
    return cookieStore.get(AUTH_COOKIE_NAME)?.value ?? null
}

/**
 * Extracts the session cookie from a Request or Next.js cookies() store and validates it against DB.
 */
export async function getActiveSession(
    req?: NextRequest | Request,
): Promise<ActiveSession | null> {
    const token = await extractSessionToken(req)
    return resolveActiveSession(token)
}

/**
 * Resolves the active session or throws UnauthorizedError (401).
 */
export async function requireActiveSession(
    req?: NextRequest | Request,
): Promise<ActiveSession> {
    const session = await getActiveSession(req)
    if (!session) {
        throw new UnauthorizedError('Authentication required')
    }
    return session
}
