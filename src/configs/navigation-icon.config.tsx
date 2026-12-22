import {
    PiGaugeDuotone,
    PiChartBarDuotone,
    PiCalendarCheckDuotone,
    PiShoppingCartSimpleDuotone,
    PiWarehouseDuotone,
    PiFactoryDuotone,
    PiFlaskDuotone,
    PiRulerDuotone,
    PiGitForkDuotone,
    PiUsersThreeDuotone,
    PiUserCircleGearDuotone,
} from 'react-icons/pi'
import type { JSX } from 'react'

export type NavigationIcons = Record<string, JSX.Element>

const navigationIcon: NavigationIcons = {
    executiveDashboard: <PiGaugeDuotone />,
    deptDashboard: <PiChartBarDuotone />,
    productionPlan: <PiCalendarCheckDuotone />,
    purchase: <PiShoppingCartSimpleDuotone />,
    store: <PiWarehouseDuotone />,
    production: <PiFactoryDuotone />,
    qa: <PiFlaskDuotone />,
    calibration: <PiRulerDuotone />,
    traceability: <PiGitForkDuotone />,
    adminUsers: <PiUsersThreeDuotone />,
    profile: <PiUserCircleGearDuotone />,
}

export default navigationIcon
