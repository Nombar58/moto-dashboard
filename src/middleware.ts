import { NextRequest, NextResponse } from 'next/server'
import { AUTH_COOKIE_NAME, verifySessionJwt } from '@/lib/auth/jwt'
import { canAccessPath, getDefaultRouteForRole } from '@/lib/auth/rbac'

const PUBLIC_PREFIXES = [
    '/login',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/request-reset',
] as const

function matchesPrefix(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

function isPublicPath(pathname: string): boolean {
    return PUBLIC_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))
}

function isApiPath(pathname: string): boolean {
    return pathname === '/api' || pathname.startsWith('/api/')
}

function isAllowedDuringPasswordReset(pathname: string): boolean {
    return (
        matchesPrefix(pathname, '/change-password') ||
        matchesPrefix(pathname, '/api/auth')
    )
}

function jsonErrorResponse(
    code: string,
    message: string,
    status: number,
): NextResponse {
    return NextResponse.json(
        {
            ok: false,
            error: {
                code,
                message,
            },
        },
        { status },
    )
}

export async function middleware(req: NextRequest): Promise<NextResponse> {
    const pathname = req.nextUrl.pathname

    if (isPublicPath(pathname)) {
        return NextResponse.next()
    }

    const token = req.cookies.get(AUTH_COOKIE_NAME)?.value
    const session = token ? await verifySessionJwt(token) : null

    if (!session) {
        if (isApiPath(pathname)) {
            return jsonErrorResponse(
                'UNAUTHORIZED',
                'Authentication required',
                401,
            )
        }
        return NextResponse.redirect(new URL('/login', req.url))
    }

    if (
        session.mustChangePassword &&
        !isAllowedDuringPasswordReset(pathname)
    ) {
        if (isApiPath(pathname)) {
            return jsonErrorResponse(
                'PASSWORD_CHANGE_REQUIRED',
                'Password change required before accessing ERP resources',
                403,
            )
        }
        return NextResponse.redirect(new URL('/change-password', req.url))
    }

    const defaultRoute = getDefaultRouteForRole(
        session.role,
        session.department,
    )

    if (pathname === '/') {
        return NextResponse.redirect(new URL(defaultRoute, req.url))
    }

    if (!canAccessPath(session.role, pathname, session.department)) {
        if (isApiPath(pathname)) {
            return jsonErrorResponse(
                'FORBIDDEN',
                'Insufficient permissions',
                403,
            )
        }
        return NextResponse.redirect(new URL(defaultRoute, req.url))
    }

    return NextResponse.next()
}

export const config = {
    matcher: ['/((?!.+\\.[\\w]+$|_next).*)', '/', '/(api)(.*)'],
}
