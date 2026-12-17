// FORK: registro delle azioni: accessi, modifiche dal CMS, immutabilità.
import { authAuditMiddleware, changedFields, cmsActor, registerCmsAudit } from '../audit'
import lifecycles, { IMMUTABLE_MESSAGE, redactAuditLog } from '../../../api/audit-log-entry/content-types/audit-log-entry/lifecycles'

function strapiMock(requestCtx: any = null) {
  const record = jest.fn().mockResolvedValue(undefined)
  let subscribed: any = null
  const strapi: any = {
    service: jest.fn(() => ({ record })),
    log: { error: jest.fn() },
    requestContext: { get: () => requestCtx },
    db: { lifecycles: { subscribe: (s: any) => { subscribed = s } } },
  }
  return { strapi, record, subscribed: () => subscribed }
}

const ctxFor = (path: string, body: any, status: number, responseBody: any = {}) => ({
  method: 'POST', path, status: 0, body: undefined as any, state: {},
  request: { body, header: { 'x-forwarded-for': '203.0.113.9' }, ip: '127.0.0.1' },
  _respond(this: any) { this.status = status; this.body = responseBody },
})

describe('accessi', () => {
  it('login riuscito: azione, utente e IP, senza identificativo', async () => {
    const { strapi, record } = strapiMock()
    const ctx: any = ctxFor('/api/auth/local', { identifier: 'Op@Example.org', password: 'segreta' }, 200, { jwt: 'x', user: { id: 5 } })
    await authAuditMiddleware({}, { strapi })(ctx, async () => ctx._respond())
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.login', actorId: 5, metadata: { ip: '203.0.113.9', status: 200 } }))
    expect(JSON.stringify(record.mock.calls)).not.toContain('segreta')
  })

  it('login fallito: identificativo e IP, mai la password', async () => {
    const { strapi, record } = strapiMock()
    const ctx: any = ctxFor('/api/auth/local', { identifier: 'Op@Example.org', password: 'segreta' }, 400)
    await authAuditMiddleware({}, { strapi })(ctx, async () => ctx._respond())
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.login-failed', actorId: null, metadata: expect.objectContaining({ identifier: 'op@example.org', ip: '203.0.113.9' }) }))
    expect(JSON.stringify(record.mock.calls)).not.toContain('segreta')
  })

  it('registra anche se la rotta lancia, e ignora le altre rotte', async () => {
    const { strapi, record } = strapiMock()
    const ctx: any = ctxFor('/api/auth/forgot-password', { email: 'a@b.it' }, 500)
    await expect(authAuditMiddleware({}, { strapi })(ctx, async () => { ctx.status = 500; throw new Error('smtp') })).rejects.toThrow('smtp')
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.forgot-password-failed' }))
    const other: any = ctxFor('/api/credentials/issue', {}, 200)
    const next = jest.fn()
    await authAuditMiddleware({}, { strapi })(other, next)
    expect(next).toHaveBeenCalled()
    expect(record).toHaveBeenCalledTimes(1)
  })

  it('un errore del registro non blocca il login', async () => {
    const { strapi, record } = strapiMock()
    record.mockRejectedValue(new Error('db giù'))
    const ctx: any = ctxFor('/api/auth/local', { identifier: 'a' }, 200, { user: { id: 1 } })
    await expect(authAuditMiddleware({}, { strapi })(ctx, async () => ctx._respond())).resolves.toBeUndefined()
    expect(strapi.log.error).toHaveBeenCalled()
  })
})

describe('modifiche dal CMS', () => {
  it('cmsActor riconosce solo le richieste del pannello', () => {
    expect(cmsActor(strapiMock({ request: { path: '/content-manager/collection-types/api::credential.credential/1' }, state: { user: { id: 2, email: 'admin@example.org' } } }).strapi))
      .toEqual({ adminUserId: 2, adminEmail: 'admin@example.org', path: '/content-manager/collection-types/api::credential.credential/1' })
    expect(cmsActor(strapiMock({ request: { path: '/api/credentials/1/revoke' } }).strapi)).toBeNull()
    expect(cmsActor(strapiMock(null).strapi)).toBeNull()
  })

  it('campi cambiati senza valori né campi tecnici', () => {
    expect(changedFields({ revoked: true, password: 'x', updatedAt: 'y', documentId: 'z' })).toEqual(['password', 'revoked'])
  })

  it('una modifica dal CMS finisce nel registro; una del servizio no', async () => {
    const cms = strapiMock({ request: { path: '/content-manager/collection-types/x' }, state: { user: { id: 2 } } })
    registerCmsAudit(cms.strapi)
    await cms.subscribed().afterUpdate({ model: { uid: 'api::credential.credential' }, result: { id: 4, credentialId: 'urn:uuid:x' }, params: { data: { revoked: true } } })
    expect(cms.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'cms.update', entityType: 'api::credential.credential', entityId: '4', metadata: expect.objectContaining({ via: 'cms', adminUserId: 2, fields: ['revoked'], credentialId: 'urn:uuid:x' }) }))

    const svc = strapiMock({ request: { path: '/api/credentials/4/revoke' } })
    registerCmsAudit(svc.strapi)
    await svc.subscribed().afterUpdate({ model: { uid: 'api::credential.credential' }, result: { id: 4 }, params: { data: {} } })
    expect(svc.record).not.toHaveBeenCalled()
  })
})

describe('registro immutabile', () => {
  it.each(['beforeUpdate', 'beforeUpdateMany', 'beforeDelete', 'beforeDeleteMany'])('%s rifiuta', (hook) => {
    expect(() => (lifecycles as any)[hook]({ params: { data: { metadata: {} } } })).toThrow(IMMUTABLE_MESSAGE)
  })
})

describe('oscuramento dei dati personali', () => {
  it('ammesso solo dentro redactAuditLog e solo sui metadati', async () => {
    await expect(redactAuditLog(async () => (lifecycles as any).beforeUpdate({ params: { data: { metadata: {} } } }))).resolves.toBeUndefined()
    await expect(redactAuditLog(async () => (lifecycles as any).beforeUpdate({ params: { data: { action: 'x' } } }))).rejects.toThrow(IMMUTABLE_MESSAGE)
    await expect(redactAuditLog(async () => (lifecycles as any).beforeDelete({}))).rejects.toThrow(IMMUTABLE_MESSAGE)
  })
})
