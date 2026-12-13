import bcrypt from 'bcryptjs'
import { randomInt } from 'node:crypto'

const BCRYPT_COST = 12
const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const LOWER_CHARS = 'abcdefghijkmnopqrstuvwxyz'
const DIGIT_CHARS = '23456789'
const SYMBOL_CHARS = '!@#$%^&*_-+=?'
const ALL_TEMP_CHARS = UPPER_CHARS + LOWER_CHARS + DIGIT_CHARS + SYMBOL_CHARS

/**
 * Hashes a plaintext password with bcryptjs using cost factor 12 (SPEC §2.1 R1).
 */
export async function hashPassword(plain: string): Promise<string> {
    return bcrypt.hash(plain, BCRYPT_COST)
}

/**
 * Verifies a plaintext password against a stored bcrypt hash.
 */
export async function verifyPassword(
    plain: string,
    hash: string,
): Promise<boolean> {
    if (!plain || !hash) {
        return false
    }
    return bcrypt.compare(plain, hash)
}

function pickRandomChar(charset: string): string {
    return charset[randomInt(0, charset.length)]
}

/**
 * Generates a CSPRNG temporary password guaranteed to include uppercase,
 * lowercase, numeric digit, and symbol characters (SPEC §2.1 R6).
 */
export function generateTempPassword(length = 12): string {
    if (!Number.isInteger(length) || length < 8) {
        throw new Error('Temporary password length must be an integer >= 8')
    }

    const chars: string[] = [
        pickRandomChar(UPPER_CHARS),
        pickRandomChar(LOWER_CHARS),
        pickRandomChar(DIGIT_CHARS),
        pickRandomChar(SYMBOL_CHARS),
    ]

    for (let i = chars.length; i < length; i++) {
        chars.push(pickRandomChar(ALL_TEMP_CHARS))
    }

    // Fisher-Yates shuffle using CSPRNG so guaranteed char classes are not at fixed indices.
    for (let i = chars.length - 1; i > 0; i--) {
        const j = randomInt(0, i + 1)
        const tmp = chars[i]
        chars[i] = chars[j]
        chars[j] = tmp
    }

    return chars.join('')
}

/**
 * Validates a user's chosen new password against SPEC §2.3 policy:
 * minimum 8 characters, at least 1 uppercase, 1 lowercase, 1 digit,
 * and distinct from the previous or temporary password.
 */
export function validateNewPassword(
    newPw: string,
    tempOrOldPw?: string,
): { valid: boolean; reason?: string } {
    if (typeof newPw !== 'string' || newPw.length < 8) {
        return {
            valid: false,
            reason: 'Password must be at least 8 characters long',
        }
    }

    if (!/[A-Z]/.test(newPw)) {
        return {
            valid: false,
            reason: 'Password must contain at least one uppercase letter',
        }
    }

    if (!/[a-z]/.test(newPw)) {
        return {
            valid: false,
            reason: 'Password must contain at least one lowercase letter',
        }
    }

    if (!/[0-9]/.test(newPw)) {
        return {
            valid: false,
            reason: 'Password must contain at least one number',
        }
    }

    if (tempOrOldPw !== undefined && newPw === tempOrOldPw) {
        return {
            valid: false,
            reason: 'New password must be different from your temporary or current password',
        }
    }

    return { valid: true }
}
