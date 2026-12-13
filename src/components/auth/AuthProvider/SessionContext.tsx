'use client'

import { createContext } from 'react'
import type { Role } from '@prisma/client'

export interface ClientSession {
    userId: number
    email: string
    fullName: string
    role: Role
    department: string
    mustChangePassword: boolean
    tokenVersion?: number
    avatarUrl?: string | null
}

export interface SessionContextValue {
    session: ClientSession | null
    setSession: (next: ClientSession | null) => void
    refreshSession: () => Promise<ClientSession | null>
}

const SessionContext = createContext<SessionContextValue>({
    session: null,
    setSession: () => {},
    refreshSession: async () => null,
})

export default SessionContext
