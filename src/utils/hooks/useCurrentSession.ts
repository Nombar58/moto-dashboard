import { useContext } from 'react'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'

const useCurrentSession = () => {
    return useContext(SessionContext)
}

export default useCurrentSession
