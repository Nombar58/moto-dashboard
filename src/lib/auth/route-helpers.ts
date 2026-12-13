import { NextResponse } from 'next/server'
import type { Role } from '@prisma/client'
import { z } from 'zod'
import { BadRequestError } from '@/lib/api/response'
import { AUTH_COOKIE_NAME } from '@/lib/auth/jwt'

export const SESSION_COOKIE_MAX_AGE_SEC = 60 * 60 * 12

export const RoleSchema = z.enum([
    'SUPER_ADMIN',
    'EXECUTIVE',
    'PLANNER',
    'PURCHASE',
    'STORE',
    'PRODUCTION',
    'QA',
])

export const DEFAULT_DEPARTMENT_BY_ROLE: Record<Role, string> = {
    SUPER_ADMIN: 'ALL',
    EXECUTIVE: 'EXECUTIVE',
    PLANNER: 'PLANNING',
    PURCHASE: 'PURCHASE',
    STORE: 'STORE',
    PRODUCTION: 'PRODUCTION',
    QA: 'QA',
}

export const USER_SAFE_SELECT = {
    id: true,
    email: true,
    fullName: true,
    phone: true,
    avatarUrl: true,
    role: true,
    department: true,
    status: true,
    mustChangePassword: true,
    tokenVersion: true,
    lastLoginAt: true,
    createdBy: true,
    createdAt: true,
    updatedAt: true,
    deletedAt: true,
} as const

/**
 * Extracts a normalized client IP string from reverse-proxy or request headers.
 */
export function getClientIp(req: Request): string {
    const forwarded = req.headers.get('x-forwarded-for')
    if (forwarded) {
        const first = forwarded.split(',')[0]?.trim()
        if (first) {
            return first
        }
    }
    const realIp = req.headers.get('x-real-ip')?.trim()
    return realIp || 'unknown'
}

/**
 * Parses a required JSON request body, throwing BadRequestError on malformed JSON.
 */
export async function parseJsonBody(req: Request): Promise<unknown> {
    try {
        return await req.json()
    } catch {
        throw new BadRequestError('Invalid JSON request body', 'INVALID_JSON')
    }
}

/**
 * Parses an optional JSON request body; returns `{}` when body is empty.
 */
export async function parseOptionalJsonBody(
    req: Request,
): Promise<Record<string, unknown>> {
    const text = await req.text()
    if (!text.trim()) {
        return {}
    }
    try {
        const parsed = JSON.parse(text)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new BadRequestError('Request body must be a JSON object', 'INVALID_JSON')
        }
        return parsed as Record<string, unknown>
    } catch (err) {
        if (err instanceof BadRequestError) {
            throw err
        }
        throw new BadRequestError('Invalid JSON request body', 'INVALID_JSON')
    }
}

/**
 * Parses a positive integer path parameter or throws BadRequestError (400).
 */
export function parsePositiveIntParam(raw: string, label = 'ID'): number {
    const num = Number(raw)
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(num) || num <= 0) {
        throw new BadRequestError(`Invalid ${label}`, 'INVALID_ID')
    }
    return num
}

/**
 * Attaches the signed session JWT cookie per SPEC §2.1 R1.
 */
export function attachSessionCookie(res: NextResponse, token: string): void {
    res.cookies.set(AUTH_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        maxAge: SESSION_COOKIE_MAX_AGE_SEC,
    })
}

/**
 * Clears the session JWT cookie on logout.
 */
export function clearSessionCookie(res: NextResponse): void {
    res.cookies.set(AUTH_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 0,
    })
}
