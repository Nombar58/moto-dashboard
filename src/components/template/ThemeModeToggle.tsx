'use client'

import { PiMoonStarsDuotone, PiSunDimDuotone } from 'react-icons/pi'
import Tooltip from '@/components/ui/Tooltip'
import { MODE_DARK, MODE_LIGHT } from '@/constants/theme.constant'
import useTheme from '@/utils/hooks/useTheme'
import withHeaderItem from '@/utils/hoc/withHeaderItem'

const _ThemeModeToggle = () => {
    const mode = useTheme((state) => state.mode)
    const setMode = useTheme((state) => state.setMode)
    const isDark = mode === MODE_DARK

    const handleToggle = () => {
        setMode(isDark ? MODE_LIGHT : MODE_DARK)
    }

    return (
        <Tooltip title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}>
            <button
                type="button"
                aria-label={
                    isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'
                }
                aria-pressed={isDark}
                onClick={handleToggle}
                className="inline-flex h-11 w-11 sm:h-9 sm:w-9 cursor-pointer touch-manipulation items-center justify-center rounded-xl border border-gray-200/80 bg-gray-50/80 text-lg text-gray-600 transition-all duration-200 hover:border-primary/40 hover:bg-primary-subtle hover:text-primary dark:border-gray-700/80 dark:bg-gray-800/80 dark:text-amber-300 dark:hover:border-primary/40 dark:hover:bg-gray-700/80"
            >
                {isDark ? (
                    <PiSunDimDuotone aria-hidden="true" />
                ) : (
                    <PiMoonStarsDuotone aria-hidden="true" />
                )}
            </button>
        </Tooltip>
    )
}

const ThemeModeToggle = withHeaderItem(_ThemeModeToggle)

export default ThemeModeToggle
