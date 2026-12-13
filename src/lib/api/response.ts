import { NextResponse } from 'next/server'
import { ZodError } from 'zod'

export interface ApiMeta {
    page: number
    pageSize: number
    total: number
}

export interface ApiSuccessEnvelope<T> {
    ok: true
    data: T
    meta?: ApiMeta
}

export interface ApiErrorEnvelope {
    ok: false
    error: {
        code: string
        message: string
        details?: unknown
    }
}

/**
 * Base HTTP/domain error mapped into the standard SPEC §5 error envelope.
 */
export class ApiError extends Error {
    readonly statusCode: number
    readonly code: string
    readonly details?: unknown

    constructor(
        statusCode: number,
        code: string,
        message: string,
        details?: unknown,
    ) {
        super(message)
        this.name = new.target.name
        this.statusCode = statusCode
        this.code = code
        this.details = details
    }
}

export class UnauthorizedError extends ApiError {
    constructor(message = 'Authentication required', details?: unknown) {
        super(401, 'UNAUTHORIZED', message, details)
    }
}

export class ForbiddenError extends ApiError {
    constructor(message = 'Insufficient permissions', details?: unknown) {
        super(403, 'FORBIDDEN', message, details)
    }
}

export class BadRequestError extends ApiError {
    constructor(
        message = 'Bad request',
        code = 'BAD_REQUEST',
        details?: unknown,
    ) {
        super(400, code, message, details)
    }
}

export class NotFoundError extends ApiError {
    constructor(message = 'Resource not found', details?: unknown) {
        super(404, 'NOT_FOUND', message, details)
    }
}

export class ConflictError extends ApiError {
    constructor(
        message = 'Resource conflict',
        code = 'CONFLICT',
        details?: unknown,
    ) {
        super(409, code, message, details)
    }
}

export class TooManyRequestsError extends ApiError {
    constructor(message = 'Too many requests', details?: unknown) {
        super(429, 'RATE_LIMITED', message, details)
    }
}

/**
 * Builds a standard SPEC §5 success JSON response: `{ ok: true, data, meta? }`.
 */
export function apiOk<T>(
    data: T,
    meta?: ApiMeta,
    status = 200,
): NextResponse<ApiSuccessEnvelope<T>> {
    const body: ApiSuccessEnvelope<T> = { ok: true, data }
    if (meta !== undefined) {
        body.meta = meta
    }
    return NextResponse.json(body, { status })
}

/**
 * Builds a standard SPEC §5 error JSON response: `{ ok: false, error: { code, message, details? } }`.
 */
export function apiError(
    code: string,
    message: string,
    status = 400,
    details?: unknown,
): NextResponse<ApiErrorEnvelope> {
    const errorObj: ApiErrorEnvelope['error'] = { code, message }
    if (details !== undefined) {
        errorObj.details = details
    }
    return NextResponse.json({ ok: false, error: errorObj }, { status })
}

/**
 * Converts thrown ApiError, ZodError, known Prisma client errors, or unknown errors
 * into a consistent SPEC §5 error response.
 * Kept free of runtime @prisma/client imports so Edge-safe callers of ForbiddenError remain clean.
 */
export function handleApiError(
    err: unknown,
): NextResponse<ApiErrorEnvelope> {
    if (err instanceof ApiError) {
        return apiError(err.code, err.message, err.statusCode, err.details)
    }

    if (err instanceof ZodError) {
        return apiError(
            'VALIDATION_ERROR',
            'Validation failed',
            400,
            err.issues,
        )
    }

    if (
        typeof err === 'object' &&
        err !== null &&
        'name' in err &&
        (err as { name: unknown }).name === 'PrismaClientKnownRequestError' &&
        'code' in err
    ) {
        const prismaCode = (err as { code: unknown }).code
        if (prismaCode === 'P2002') {
            return apiError('CONFLICT', 'Duplicate record already exists', 409)
        }
        if (prismaCode === 'P2025') {
            return apiError('NOT_FOUND', 'Record not found', 404)
        }
    }

    console.error('[API Error]', err)
    return apiError('INTERNAL_ERROR', 'Internal server error', 500)
}
