import type { Routes } from '@/@types/routes'

const authRoute: Routes = {
    '/login': {
        key: 'login',
        authority: [],
    },
    '/change-password': {
        key: 'changePassword',
        authority: [],
    },
}

export default authRoute
