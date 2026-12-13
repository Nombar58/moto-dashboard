import { describe, it, expect } from 'vitest'
import appConfig from '@/configs/app.config'

describe('appConfig', () => {
  it('routes unauthenticated users to /login', () => {
    expect(appConfig.unAuthenticatedEntryPath).toBe('/login')
    expect(appConfig.authenticatedEntryPath).toBe('/dashboard/executive')
  })
})
