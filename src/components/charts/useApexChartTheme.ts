'use client'

import { useContext, useMemo } from 'react'
import ThemeContext from '@/components/template/Theme/ThemeContext'
import { MODE_DARK } from '@/constants/theme.constant'

export interface ApexChartThemeTokens {
    isDark: boolean
    mode: 'light' | 'dark'
    foreColor: string
    gridColor: string
    trackColor: string
    valueColor: string
    palette: {
        primary: string
        secondary: string
        success: string
        warning: string
        danger: string
    }
}

/**
 * Provides theme-aware colors and contrast tokens for ApexCharts across Light and Dark modes.
 */
export function useApexChartTheme(): ApexChartThemeTokens {
    const themeContext = useContext(ThemeContext)
    const isDark = themeContext?.theme?.mode === MODE_DARK

    return useMemo(
        () =>
            isDark
                ? {
                      isDark: true,
                      mode: 'dark',
                      foreColor: '#94A3B8',
                      gridColor: '#334155',
                      trackColor: '#1E293B',
                      valueColor: '#F8FAFC',
                      palette: {
                          primary: '#38BDF8',
                          secondary: '#60A5FA',
                          success: '#4ADE80',
                          warning: '#FBBF24',
                          danger: '#F87171',
                      },
                  }
                : {
                      isDark: false,
                      mode: 'light',
                      foreColor: '#475569',
                      gridColor: '#E2E8F0',
                      trackColor: '#E2E8F0',
                      valueColor: '#0F172A',
                      palette: {
                          primary: '#004369',
                          secondary: '#005B8D',
                          success: '#15803D',
                          warning: '#B45309',
                          danger: '#BA1A1A',
                      },
                  },
        [isDark],
    )
}

export default useApexChartTheme
