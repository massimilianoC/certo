// FORK: policy "solo iscritti" (docs/sicurezza-privacy.md)
import accessPolicy, { classify } from '../access-policy'

const URN = 'urn:uuid:5abbe2fc-663d-4210-b949-bd4846c1e721'
const ENC = encodeURIComponent(URN)

describe('classify', () => {
  it.each([
    ['GET', `/api/credentials/${ENC}/verify`],
    ['GET', `/api/credentials/${URN}/verify`],
    ['GET', `/api/ob3/credentials/${ENC}/preview.png`],
    ['HEAD', `/api/ob3/credentials/${ENC}/preview.png`],
    ['POST', '/api/auth/local'],
    ['POST', '/api/auth/forgot-password'],
    ['POST', '/api/auth/reset-password'],
    ['GET', '/api/health'],
    ['OPTIONS', '/api/achievements'],
  ])('pubblico: %s %s', (method, path) => expect(classify(method, path)).toBe('public'))

  it.each([
    ['GET', '/api/achievements'],
    ['GET', '/api/credentials'],
    ['POST', '/api/credentials/issue'],
    ['POST', `/api/credentials/${ENC}/revoke`],
    ['GET', `/api/ob3/credentials/${ENC}/operator`],
    ['GET', '/api/ob3/credentials/12/operator'],
    // v7.1: verifica di file, validate e kit solo per gli operatori
    ['POST', '/api/credentials/validate'],
    ['POST', '/api/ob3/verify'],
    ['GET', `/api/ob3/credentials/${ENC}/kit.zip`],
    ['GET', `/api/ob3/credentials/${ENC}/badge.png`],
    ['GET', `/api/ob3/credentials/${ENC}/attestato.pdf`],
    ['GET', '/api/profiles/me'],
    ['GET', '/api/profiles/7'],
    ['GET', '/api/users/me'],
    ['POST', '/api/auth/change-password'],
    ['GET', '/api/dashboard/stats'],
  ])('solo operatori: %s %s', (method, path) => expect(classify(method, path)).toBe('authenticated'))

  it.each([
    ['GET', '/api/achievements/2/credentials'],
    ['GET', '/api/profiles/7/issuer'],
    ['GET', '/api/profiles/7/keys'],
    ['GET', '/api/credentials/12'],
    ['GET', `/api/credentials/${ENC}`],
    ['GET', '/api/credentials/12/certificate'],
    ['GET', '/api/verify/12'],
    // F-10: id numerici o forme diverse da urn:uuid
    ['GET', '/api/credentials/12/verify'],
    ['GET', '/api/credentials/abc/verify'],
    ['GET', '/api/ob3/credentials/12/kit.zip'],
    ['GET', '/api/ob3/credentials/12/attestato.pdf'],
    ['GET', '/api/ob3/credentials/12/preview.png'],
    ['POST', '/api/credentials'],
    ['PUT', '/api/credentials/12'],
    ['POST', '/api/credentials/import'],
    ['POST', '/api/achievements/create'],
    ['POST', '/api/achievements'],
    ['PUT', '/api/achievements/2'],
    ['DELETE', '/api/achievements/2'],
    ['PUT', '/api/profiles/7'],
    ['POST', '/api/profiles'],
    ['POST', '/API/profiles/'],
    ['GET', '/api/users'],
    ['GET', '/api/users/1'],
    ['POST', '/api/auth/local/register'],
    ['GET', '/api/connect/github'],
    ['GET', '/api/evidences'],
    ['GET', '/api/endorsements/1/verify'],
    ['POST', '/api/webhook-subscriptions'],
    ['GET', '/api/metrics'],
    ['POST', '/api/upload'],
  ])('disattivato: %s %s', (method, path) => expect(classify(method, path)).toBe('disabled'))

  it('id numerici e urn non validi non sono pubblici (F-10: disattivati anche con il login)', () => {
    expect(classify('GET', '/api/credentials/12/verify')).toBe('disabled')
    expect(classify('GET', '/api/ob3/credentials/12/kit.zip')).toBe('disabled')
    expect(classify('GET', '/api/ob3/credentials/urn:uuid:nope/kit.zip')).toBe('disabled')
    expect(classify('GET', `/api/ob3/credentials/${ENC}/../../users`)).toBe('authenticated')
  })

  // FORK: il router non distingue maiuscole e ignora lo slash finale (revisione 2026-11-20)
  it.each([
    ['GET', '/API/achievements/2/credentials', 'disabled'],
    ['GET', '/Api/Profiles/7/Issuer', 'disabled'],
    ['POST', '/API/auth/local/register', 'disabled'],
    ['POST', '/api/auth/local/register/', 'disabled'],
    ['POST', '/api/v1/auth/local/register/', 'disabled'],
    ['POST', '/API/V1/credentials', 'disabled'],
    ['POST', '/api/credentials/', 'disabled'],
    ['POST', '/api/credentials/import/', 'disabled'],
    ['GET', '/api/credentials/5/', 'disabled'],
    ['GET', '//api//credentials//5', 'disabled'],
    ['POST', '/api/webhook-subscriptions/', 'disabled'],
    ['POST', '/api/achievements/', 'disabled'],
    ['GET', '/API/credentials/1/verify', 'disabled'],
    ['GET', '/API/ob3/credentials/1/kit.zip', 'disabled'],
    ['GET', '/API/achievements', 'authenticated'],
    ['get', '/api/achievements', 'authenticated'],
    ['GET', `/API/CREDENTIALS/${ENC.toUpperCase()}/VERIFY`, 'public'],
    ['GET', `/api/ob3/credentials/${ENC}/PREVIEW.png`, 'public'],
    ['GET', `/api/credentials/${ENC}/verify/`, 'public'],
  ])('varianti del percorso: %s %s -> %s', (method, path, expected) => expect(classify(method, path)).toBe(expected))

  it('fuori da /api non interviene', () => {
    expect(classify('GET', '/admin')).toBe('outside')
    expect(classify('GET', '/uploads/badge.png')).toBe('outside')
    expect(classify('GET', '/_health')).toBe('outside')
  })
})

describe('middleware', () => {
  const verify = jest.fn()
  const findOne = jest.fn()
  const strapi: any = {
    plugin: () => ({ service: () => ({ verify }) }),
    db: { query: () => ({ findOne }) },
  }
  const run = async (method: string, path: string, authorization?: string) => {
    const ctx: any = { method, path, request: { header: authorization ? { authorization } : {} }, status: 200, body: undefined }
    const next = jest.fn()
    await accessPolicy({}, { strapi })(ctx, next)
    return { ctx, next }
  }
  beforeEach(() => { verify.mockReset(); findOne.mockReset() })

  it('lascia passare la verifica pubblica senza token', async () => {
    const { next } = await run('GET', `/api/credentials/${ENC}/verify`)
    expect(next).toHaveBeenCalled()
  })
  it('401 senza token sulle rotte degli operatori', async () => {
    const { ctx, next } = await run('GET', '/api/achievements')
    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(401)
  })
  it('401 con un token non valido', async () => {
    verify.mockRejectedValue(new Error('invalid'))
    const { ctx, next } = await run('GET', '/api/achievements/2', 'Bearer abc')
    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(401)
  })
  it('401 per un utente bloccato', async () => {
    verify.mockResolvedValue({ id: 3 })
    findOne.mockResolvedValue({ id: 3, blocked: true })
    const { ctx } = await run('GET', '/api/achievements', 'Bearer ok')
    expect(ctx.status).toBe(401)
  })
  it('passa con un token valido di un utente attivo', async () => {
    verify.mockResolvedValue({ id: 3 })
    findOne.mockResolvedValue({ id: 3, blocked: false })
    const { next } = await run('GET', '/api/achievements', 'Bearer ok')
    expect(next).toHaveBeenCalled()
  })
  it('404 sulle rotte disattivate anche con un token valido', async () => {
    verify.mockResolvedValue({ id: 3 })
    findOne.mockResolvedValue({ id: 3, blocked: false })
    const { ctx, next } = await run('GET', '/api/achievements/2/credentials', 'Bearer ok')
    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(404)
  })
})
