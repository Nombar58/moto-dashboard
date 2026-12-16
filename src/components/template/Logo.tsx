import classNames from 'classnames'
import {
    APP_NAME,
    APP_SHORT_NAME,
    APP_SUBTITLE,
} from '@/constants/app.constant'
import Image from 'next/image'
import type { CommonProps } from '@/@types/common'

interface LogoProps extends CommonProps {
    type?: 'full' | 'streamline'
    mode?: 'light' | 'dark'
    imgClass?: string
    logoWidth?: number
    logoHeight?: number
}

const LOGO_SRC = '/img/logo/moto-logo.png'

const Logo = (props: LogoProps) => {
    const {
        type = 'full',
        className,
        imgClass,
        style,
        logoWidth,
        logoHeight,
    } = props

    const width = logoWidth || (type === 'full' ? 38 : 36)
    const height = logoHeight || (type === 'full' ? 38 : 36)

    return (
        <div
            className={classNames(
                'logo inline-flex items-center gap-2.5',
                className,
            )}
            style={style}
        >
            <Image
                className={classNames(
                    'shrink-0 rounded-none bg-white object-contain',
                    imgClass,
                )}
                src={LOGO_SRC}
                alt={`${APP_NAME} logo`}
                width={width}
                height={height}
                priority
            />
            {type === 'full' && (
                <div className="flex min-w-0 flex-col">
                    <span className="truncate text-lg font-extrabold leading-none tracking-tight text-gray-900 dark:text-gray-100">
                        {APP_SHORT_NAME}
                    </span>
                    <span className="mt-0.5 truncate text-[11px] font-medium leading-tight tracking-wide text-gray-500 dark:text-gray-400">
                        {APP_SUBTITLE}
                    </span>
                </div>
            )}
        </div>
    )
}

export default Logo
