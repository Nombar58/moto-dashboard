'use client'

import { useState, useEffect, useCallback, useMemo, type ReactNode } from 'react'
import SessionContext, { type ClientSession } from './SessionContext'

type AuthProviderProps = {
    session?: ClientSession | null
    children: ReactNode
}

function mapApiUserToSession(
    user: Record<string, unknown>,
): ClientSession | null {
    const id = user.userId ?? user.id
    if (typeof id !== 'number' || typeof user.email !== 'string') {
        return null
    }
    return {
        userId: id,
        email: user.email,
        fullName:
            typeof user.fullName === 'string' ? user.fullName : user.email,
        role: user.role as ClientSession['role'],
        department:
            typeof user.department === 'string' ? user.department : 'ALL',
        mustChangePassword: Boolean(user.mustChangePassword),
        tokenVersion:
            typeof user.tokenVersion === 'number'
                ? user.tokenVersion
                : undefined,
        avatarUrl:
            typeof user.avatarUrl === 'string' ? user.avatarUrl : null,
    }
}

const AuthProvider = ({ session, children }: AuthProviderProps) => {
    const [currentSession, setCurrentSession] = useState<ClientSession | null>(
        session ?? null,
    )

    useEffect(() => {
        if (session !== undefined) {
            setCurrentSession(session)
        }
    }, [session])

    const refreshSession = useCallback(async (): Promise<ClientSession | null> => {
        try {
            const res = await fetch('/api/auth/me', {
                method: 'GET',
                cache: 'no-store',
            })
            if (!res.ok) {
                setCurrentSession(null)
                return null
            }
            const json = (await res.json()) as {
                ok?: boolean
                data?: { user?: Record<string, unknown> }
            }
            const next = json?.data?.user
                ? mapApiUserToSession(json.data.user)
                : null
            setCurrentSession(next)
            return next
        } catch {
            return null
        }
    }, [])

    useEffect(() => {
        if (session === undefined) {
            void refreshSession()
        }
    }, [session, refreshSession])

    const value = useMemo(
        () => ({
            session: currentSession,
            setSession: setCurrentSession,
            refreshSession,
        }),
        [currentSession, refreshSession],
    )

    return (
        <SessionContext.Provider value={value}>
            {children}
        </SessionContext.Provider>
    )
}

export type { ClientSession }
export default AuthProvider
