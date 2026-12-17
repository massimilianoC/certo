// FORK: con il relay per IP (SMTP_USERNAME vuoto) la configurazione non deve contenere auth.
import plugins from '../plugins'

const envFrom = (vars: Record<string, string | undefined>) => {
  const env: any = (key: string, def?: any) => (vars[key] !== undefined ? vars[key] : def)
  env.int = (key: string, def?: number) => (vars[key] !== undefined ? Number(vars[key]) : def)
  env.bool = (key: string, def?: boolean) => (vars[key] !== undefined ? vars[key] === 'true' : def)
  env.array = (key: string, def?: any) => def
  env.json = (key: string, def?: any) => def
  return env
}

describe('email provider (relay per IP)', () => {
  it('senza SMTP_USERNAME non passa auth (relay autorizzato per IP)', () => {
    const cfg: any = (plugins as any)({ env: envFrom({ SMTP_HOST: 'smtp-relay.example.org', SMTP_PORT: '587', SMTP_USERNAME: '', SMTP_PASSWORD: '' }) })
    expect(cfg.email.config.providerOptions).not.toHaveProperty('auth')
    expect(cfg.email.config.providerOptions.host).toBe('smtp-relay.example.org')
  })
  it('con SMTP_USERNAME passa le credenziali', () => {
    const cfg: any = (plugins as any)({ env: envFrom({ SMTP_USERNAME: 'u@x.it', SMTP_PASSWORD: 'p' }) })
    expect(cfg.email.config.providerOptions.auth).toEqual({ user: 'u@x.it', pass: 'p' })
  })
})
