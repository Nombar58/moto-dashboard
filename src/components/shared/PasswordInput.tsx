'use client'

import { useState } from 'react'
import { Input, InputProps } from '@/components/ui/Input'
import { PiEyeDuotone, PiEyeSlashDuotone } from 'react-icons/pi'
import type { MouseEvent, Ref } from 'react'

interface PasswordInputProps extends InputProps {
    onVisibleChange?: (visible: boolean) => void
    ref?: Ref<HTMLInputElement>
}

const PasswordInput = (props: PasswordInputProps) => {
    const { onVisibleChange, ref, ...rest } = props

    const [pwInputType, setPwInputType] = useState<'password' | 'text'>(
        'password',
    )

    const onPasswordVisibleClick = (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault()
        const nextValue = pwInputType === 'password' ? 'text' : 'password'
        setPwInputType(nextValue)
        onVisibleChange?.(nextValue === 'text')
    }

    return (
        <Input
            {...rest}
            ref={ref}
            type={pwInputType}
            suffix={
                <button
                    type="button"
                    aria-label={
                        pwInputType === 'password'
                            ? 'Show password'
                            : 'Hide password'
                    }
                    className="cursor-pointer select-none text-xl text-gray-500 hover:text-primary"
                    onClick={onPasswordVisibleClick}
                >
                    {pwInputType === 'password' ? (
                        <PiEyeSlashDuotone aria-hidden="true" />
                    ) : (
                        <PiEyeDuotone aria-hidden="true" />
                    )}
                </button>
            }
        />
    )
}

export default PasswordInput
