import { AuditAction, Prisma } from '@prisma/client'
import type { DbTx } from '@/lib/db'

export interface AuditLogInput {
    userId: number | null
    action: AuditAction
    entityType: string
    entityId: string
    before?: unknown
    after?: unknown
    reason?: string
    ipAddress?: string
}

function sanitizeJsonValue(
    value: unknown,
    seen: WeakSet<object> = new WeakSet(),
): Prisma.InputJsonValue | null {
    if (value === null || value === undefined) {
        return null
    }

    if (typeof value === 'string' || typeof value === 'boolean') {
        return value
    }

    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null
    }

    if (typeof value === 'bigint') {
        return value.toString()
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString()
    }

    if (Prisma.Decimal.isDecimal(value)) {
        return value.toString()
    }

    if (typeof value === 'object') {
        if (seen.has(value)) {
            return '[Circular]'
        }
        seen.add(value)
        try {
            if (Array.isArray(value)) {
                return value.map((item) => sanitizeJsonValue(item, seen))
            }

            const withToJson = value as { toJSON?: unknown }
            if (typeof withToJson.toJSON === 'function') {
                return sanitizeJsonValue(
                    (withToJson as { toJSON: () => unknown }).toJSON(),
                    seen,
                )
            }

            const out: Record<string, Prisma.InputJsonValue | null> = {}
            for (const [key, propValue] of Object.entries(value)) {
                if (
                    propValue === undefined ||
                    typeof propValue === 'function' ||
                    typeof propValue === 'symbol'
                ) {
                    continue
                }
                out[key] = sanitizeJsonValue(propValue, seen)
            }
            return out
        } finally {
            seen.delete(value)
        }
    }

    return null
}

function toAuditJsonField(
    value: unknown,
): Prisma.NullableJsonNullValueInput | Prisma.InputJsonValue | undefined {
    if (value === undefined) {
        return undefined
    }
    if (value === null) {
        return Prisma.DbNull
    }
    const sanitized = sanitizeJsonValue(value)
    return sanitized === null ? Prisma.DbNull : sanitized
}

/**
 * Persists an immutable audit trail entry within the caller's Prisma transaction,
 * normalizing Prisma Decimal, BigInt, and Date values into JSON-safe types.
 */
export async function writeAuditLog(
    tx: DbTx,
    input: AuditLogInput,
): Promise<void> {
    await tx.auditLog.create({
        data: {
            userId: input.userId,
            action: input.action,
            entityType: input.entityType,
            entityId: input.entityId,
            beforeJson: toAuditJsonField(input.before),
            afterJson: toAuditJsonField(input.after),
            reason: input.reason,
            ipAddress: input.ipAddress,
        },
    })
}
