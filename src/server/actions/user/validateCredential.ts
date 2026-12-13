'use server'
import type { SignInCredential } from '@/@types/auth'

type ValidatedUser = {
    id: string
    avatar: string
    userName: string
    email: string
    authority: string[]
}

const validateCredential = async (
    _values: SignInCredential,
): Promise<ValidatedUser | null> => {
    /** Stub until Wave 2 implements Prisma + bcrypt authentication */
    return null
}

export default validateCredential
