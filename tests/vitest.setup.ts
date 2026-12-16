import { afterEach } from 'vitest'

afterEach(() => {
    if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState(null, '', '/')
    }
})
