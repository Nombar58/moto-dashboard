import { apiOk } from '@/lib/api/response'
import { clearSessionCookie } from '@/lib/auth/route-helpers'

export async function POST() {
    const res = apiOk({ loggedOut: true })
    clearSessionCookie(res)
    return res
}
