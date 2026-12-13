import { SignJWT, jwtVerify } from 'jose'
import type { Role } from '@prisma/client'

export const AUTH_COOKIE_NAME = 'mf_session'
export const DEFAULT_JWT_EXPIRES_IN = '12h'

const VALID_ROLES = new Set<Role>([
    'SUPER_ADMIN',
    'EXECUTIVE',
    'PLANNER',
    'PURCHASE',
    'STORE',
    'PRODUCTION',
    'QA',
])

export interface SessionPayload {
    userId: number
    email: string
    fullName: string
    role: Role
    department: string
    mustChangePassword: boolean
    tokenVersion: number
}

function getJwtSecretString(): string {
    const configured = process.env.JWT_SECRET?.trim()
    if (configured) {
        return configured
    }

    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET environment variable is required in production')
    }

    return (
        process.env.AUTH_SECRET?.trim() ||
        'motofood-dev-jwt-secret-change-in-env-32bytes'
    )
}

async function getHmacKey(): Promise<CryptoKey | Uint8Array> {
    const raw = new TextEncoder().encode(getJwtSecretString())
    if (globalThis.crypto?.subtle) {
        return globalThis.crypto.subtle.importKey(
            'raw',
            raw,
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign', 'verify'],
        )
    }
    return raw
}

function isValidRole(value: unknown): value is Role {
    return typeof value === 'string' && VALID_ROLES.has(value as Role)
}

/**
 * Signs an HS256 session JWT compatible with Next.js Edge Runtime.
 */
export async function signSessionJwt(
    payload: SessionPayload,
    expiresIn: string | number = DEFAULT_JWT_EXPIRES_IN,
): Promise<string> {
    const key = await getHmacKey()
    return new SignJWT({
        userId: payload.userId,
        email: payload.email,
        fullName: payload.fullName,
        role: payload.role,
        department: payload.department,
        mustChangePassword: payload.mustChangePassword,
        tokenVersion: payload.tokenVersion,
    })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(String(payload.userId))
        .setIssuedAt()
        .setExpirationTime(expiresIn)
        .sign(key)
}

/**
 * Verifies an HS256 session JWT and validates required claim shapes.
 * Returns null for missing, tampered, malformed, or expired tokens.
 */
export async function verifySessionJwt(
    token: string,
): Promise<SessionPayload | null> {
    if (!token || typeof token !== 'string') {
        return null
    }

    try {
        const key = await getHmacKey()
        const { payload } = await jwtVerify(token, key, {
            algorithms: ['HS256'],
        })

        if (
            typeof payload.userId !== 'number' ||
            !Number.isInteger(payload.userId) ||
            payload.userId <= 0 ||
            typeof payload.email !== 'string' ||
            typeof payload.fullName !== 'string' ||
            !isValidRole(payload.role) ||
            typeof payload.department !== 'string' ||
            typeof payload.mustChangePassword !== 'boolean' ||
            typeof payload.tokenVersion !== 'number' ||
            !Number.isInteger(payload.tokenVersion) ||
            payload.tokenVersion < 1
        ) {
            return null
        }

        return {
            userId: payload.userId,
            email: payload.email,
            fullName: payload.fullName,
            role: payload.role,
            department: payload.department,
            mustChangePassword: payload.mustChangePassword,
            tokenVersion: payload.tokenVersion,
        }
    } catch {
        return null
    }
}
