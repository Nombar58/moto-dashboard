import authRoute from './authRoute'
import type { Routes } from '@/@types/routes'

export const protectedRoutes: Routes = {
    '/dashboard/executive': {
        key: 'executiveDashboard',
        authority: ['SUPER_ADMIN', 'EXECUTIVE', 'PLANNER'],
    },
    '/dashboard/departments/[dept]': {
        key: 'deptDashboard',
        authority: [],
        dynamicRoute: true,
    },
    '/production-plan': {
        key: 'productionPlan',
        authority: [
            'SUPER_ADMIN',
            'EXECUTIVE',
            'PLANNER',
            'PURCHASE',
            'STORE',
            'PRODUCTION',
        ],
    },
    '/purchase': {
        key: 'purchase',
        authority: ['SUPER_ADMIN', 'EXECUTIVE', 'PLANNER', 'PURCHASE', 'STORE'],
    },
    '/store': {
        key: 'store',
        authority: [],
    },
    '/production': {
        key: 'production',
        authority: [
            'SUPER_ADMIN',
            'EXECUTIVE',
            'PLANNER',
            'STORE',
            'PRODUCTION',
            'QA',
        ],
    },
    '/qa': {
        key: 'qa',
        authority: [
            'SUPER_ADMIN',
            'EXECUTIVE',
            'PLANNER',
            'STORE',
            'PRODUCTION',
            'QA',
        ],
    },
    '/calibration': {
        key: 'calibration',
        authority: [],
    },
    '/traceability': {
        key: 'traceability',
        authority: [],
    },
    '/admin/users': {
        key: 'adminUsers',
        authority: ['SUPER_ADMIN'],
    },
    '/profile': {
        key: 'profile',
        authority: [],
    },
}

export const publicRoutes: Routes = {}

export const authRoutes = authRoute
