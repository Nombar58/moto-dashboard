const MAX_FAILURES = 5
const WINDOW_MS = 15 * 60 * 1000

interface RateLimitEntry {
    failures: number[]
    lockedUntil?: number
}

const globalForRateLimit = globalThis as unknown as {
    __mfRateLimitStore?: Map<string, RateLimitEntry>
}

function getStore(): Map<string, RateLimitEntry> {
    if (!globalForRateLimit.__mfRateLimitStore) {
        globalForRateLimit.__mfRateLimitStore = new Map<string, RateLimitEntry>()
    }
    return globalForRateLimit.__mfRateLimitStore
}

/**
 * Normalizes IP + email into a deterministic rate-limit key (SPEC §2.1 R1).
 */
export function buildLoginRateLimitKey(ip: string, email: string): string {
    const normIp = ip.trim().toLowerCase() || 'unknown'
    const normEmail = email.trim().toLowerCase()
    return `${normIp}:${normEmail}`
}

function pruneExpired(entry: RateLimitEntry, now: number): void {
    const cutoff = now - WINDOW_MS
    entry.failures = entry.failures.filter((ts) => ts > cutoff)
    if (entry.lockedUntil !== undefined && now >= entry.lockedUntil) {
        entry.lockedUntil = undefined
    }
}

/**
 * Checks whether the given key is currently allowed to attempt login or password reset.
 * Locks for 15 minutes once 5 failures occur within a 15-minute window.
 */
export function checkRateLimit(key: string): {
    allowed: boolean
    retryAfterSec?: number
} {
    const store = getStore()
    const entry = store.get(key)
    if (!entry) {
        return { allowed: true }
    }

    const now = Date.now()
    if (entry.lockedUntil !== undefined) {
        if (now < entry.lockedUntil) {
            return {
                allowed: false,
                retryAfterSec: Math.max(
                    1,
                    Math.ceil((entry.lockedUntil - now) / 1000),
                ),
            }
        }
        // Lockout period has elapsed; reset state cleanly.
        store.delete(key)
        return { allowed: true }
    }

    pruneExpired(entry, now)
    if (entry.failures.length === 0) {
        store.delete(key)
        return { allowed: true }
    }

    if (entry.failures.length >= MAX_FAILURES) {
        const oldest = entry.failures[0]
        const unlockAt = oldest + WINDOW_MS
        entry.lockedUntil = unlockAt
        return {
            allowed: false,
            retryAfterSec: Math.max(1, Math.ceil((unlockAt - now) / 1000)),
        }
    }

    return { allowed: true }
}

/**
 * Records a failed login/reset attempt for the key, engaging a 15-minute lockout on the 5th failure.
 */
export function recordLoginFailure(key: string): void {
    const store = getStore()
    const now = Date.now()
    const existing = store.get(key)

    if (!existing) {
        store.set(key, { failures: [now] })
        return
    }

    pruneExpired(existing, now)
    existing.failures.push(now)

    if (existing.failures.length >= MAX_FAILURES) {
        existing.lockedUntil = now + WINDOW_MS
    }
}

/**
 * Clears any failure history and lockout for the given key (e.g., on successful login).
 */
export function clearRateLimit(key: string): void {
    getStore().delete(key)
}
