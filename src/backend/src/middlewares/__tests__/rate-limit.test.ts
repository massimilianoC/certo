// FORK: percorsi canonici, IP dal proxy fidato, limite sugli endpoint pubblici costosi
import rateLimit, { getClientIp } from '../rate-limit'

const ctxFor = (path: string, xff?: string, ip = '10.0.0.1'): any => {
  const headers: Record<string, string> = {}
  return {
    request: { path, header: xff ? { 'x-forwarded-for': xff } : {}, ip },
    ip, status: 200, body: undefined,
    set: (k: string, v: string) => { headers[k] = v },
    headers,
  }
}

describe('getClientIp', () => {
  const saved = process.env.RATE_LIMIT_TRUSTED_PROXIES
  afterEach(() => { if (saved === undefined) delete process.env.RATE_LIMIT_TRUSTED_PROXIES; else process.env.RATE_LIMIT_TRUSTED_PROXIES = saved })
  it('usa il valore aggiunto dal proxy, non quello scritto dal client', () => {
    expect(getClientIp(ctxFor('/', '1.2.3.4, 203.0.113.9'))).toBe('203.0.113.9')
  })
  it('con 0 proxy fidati ignora l\'header', () => {
    process.env.RATE_LIMIT_TRUSTED_PROXIES = '0'
    expect(getClientIp(ctxFor('/', '1.2.3.4', '198.51.100.7'))).toBe('198.51.100.7')
  })
})

describe('rate limit', () => {
  const env = { ...process.env }
  beforeEach(() => { process.env.RATE_LIMIT_MAX = '2'; process.env.RATE_LIMIT_PUBLIC_MAX = '3' })
  afterAll(() => { process.env = env })

  const hit = async (mw: any, path: string, xff: string) => {
    const ctx = ctxFor(path, xff); const next = jest.fn(); await mw(ctx, next); return ctx.status
  }

  it('le varianti del percorso di login contano insieme', async () => {
    const mw = rateLimit({}, { strapi: {} as any })
    expect(await hit(mw, '/api/auth/local', '203.0.113.1')).toBe(200)
    expect(await hit(mw, '/API/auth/local/', '203.0.113.1')).toBe(200)
    expect(await hit(mw, '/api/v1/auth/local', '203.0.113.1')).toBe(429)
  })
  it('falsificare il primo valore di X-Forwarded-For non azzera il conteggio', async () => {
    const mw = rateLimit({}, { strapi: {} as any })
    expect(await hit(mw, '/api/auth/local', 'a, 203.0.113.2')).toBe(200)
    expect(await hit(mw, '/api/auth/local', 'b, 203.0.113.2')).toBe(200)
    expect(await hit(mw, '/api/auth/local', 'c, 203.0.113.2')).toBe(429)
  })
  it('limita la verifica di file e il kit pubblico', async () => {
    const mw = rateLimit({}, { strapi: {} as any })
    for (let i = 0; i < 3; i++) expect(await hit(mw, `/api/ob3/credentials/urn:uuid:${i}/kit.zip`, '203.0.113.3')).toBe(200)
    expect(await hit(mw, '/api/ob3/credentials/urn:uuid:9/attestato.pdf', '203.0.113.3')).toBe(429)
    expect(await hit(mw, '/api/ob3/verify', '203.0.113.3')).toBe(200)
  })
  it('non tocca le altre rotte', async () => {
    const mw = rateLimit({}, { strapi: {} as any })
    for (let i = 0; i < 5; i++) expect(await hit(mw, '/api/achievements', '203.0.113.4')).toBe(200)
  })
  it('non conta le chiamate SSR del frontend in loopback senza X-Forwarded-For', async () => {
    const mw = rateLimit({}, { strapi: {} as any })
    for (let i = 0; i < 6; i++) {
      const ctx = ctxFor('/api/credentials/urn:uuid:1/verify', undefined, '127.0.0.1'); const next = jest.fn()
      await mw(ctx, next); expect(ctx.status).toBe(200)
    }
  })
})
