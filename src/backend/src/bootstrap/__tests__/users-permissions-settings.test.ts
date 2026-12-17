// FORK: la registrazione si chiude nello store del plugin (plugins.ts non basta)
import { enforceUsersPermissionsSettings } from '../users-permissions-settings'

function fakeStrapi(initial: Record<string, any>) {
  const data = { ...initial }
  return {
    data,
    store: () => ({
      get: async ({ key }: any) => data[key],
      set: async ({ key, value }: any) => { data[key] = value },
    }),
    config: { get: (k: string, d: any) => (k === 'frontend.url' ? 'https://badge.example.org/' : d) },
    log: { info: jest.fn() },
  }
}

describe('enforceUsersPermissionsSettings', () => {
  it('chiude la registrazione e imposta il link di reset verso il portale', async () => {
    const s = fakeStrapi({ advanced: { unique_email: true, allow_register: true, email_confirmation: true, email_reset_password: null } })
    await enforceUsersPermissionsSettings(s)
    expect(s.data.advanced).toEqual({ unique_email: true, allow_register: false, email_confirmation: false, email_reset_password: 'https://badge.example.org/reset-password' })
  })
  it('sostituisce il modello di reset predefinito di Strapi', async () => {
    const s = fakeStrapi({ email: { reset_password: { display: 'x', icon: 'sync', options: { from: { email: 'no-reply@strapi.io' } } } } })
    await enforceUsersPermissionsSettings(s)
    expect(s.data.email.reset_password.options.object).toMatch(/^Reimposta la password/)
    expect(s.data.email.reset_password.options.message).toContain('<%= URL %>?code=<%= TOKEN %>')
  })
  it('non tocca un modello già personalizzato dal CMS', async () => {
    const custom = { display: 'x', icon: 'sync', options: { from: { email: 'ente@example.org' }, object: 'Mio oggetto' } }
    const s = fakeStrapi({ email: { reset_password: custom } })
    await enforceUsersPermissionsSettings(s)
    expect(s.data.email.reset_password).toEqual(custom)
  })
})
