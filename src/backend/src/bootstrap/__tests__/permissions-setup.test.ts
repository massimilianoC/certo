// FORK (F-15): una riga per ruolo, nessun SQL diretto, nessuna cancellazione.
import { setupPermissions } from '../permissions-setup'

function fakeDb() {
  const roles = [
    { id: 1, type: 'authenticated' }, { id: 2, type: 'public' },
  ]
  const perms: Array<{ id: number, action: string, role: number }> = []
  const permQuery = {
    findOne: jest.fn(async ({ where }: any) => perms.find(p => p.action === where.action && p.role === where.role.id) ?? null),
    create: jest.fn(async ({ data }: any) => { const row = { id: perms.length + 1, ...data }; perms.push(row); return row }),
    delete: jest.fn(), deleteMany: jest.fn(), update: jest.fn(),
  }
  const strapi: any = {
    log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    query: (uid: string) => ({ findOne: async ({ where }: any) => (uid === 'plugin::users-permissions.role' ? roles.find(r => r.type === where.type) ?? null : null) }),
    db: { query: () => permQuery, connection: { raw: jest.fn() } },
  }
  return { strapi, perms, permQuery }
}

describe('setupPermissions', () => {
  it('la stessa azione su due ruoli crea due righe distinte, senza SQL diretto', async () => {
    const { strapi, perms, permQuery } = fakeDb()
    await setupPermissions(strapi)
    const verify = perms.filter(p => p.action === 'api::credential.credential.verify')
    expect(verify.map(p => p.role).sort()).toEqual([1, 2])
    expect(new Set(verify.map(p => p.id)).size).toBe(2)
    expect(strapi.db.connection.raw).not.toHaveBeenCalled()
    expect(permQuery.delete).not.toHaveBeenCalled()
    expect(permQuery.deleteMany).not.toHaveBeenCalled()
  })

  it('idempotente e senza profile.create', async () => {
    const { strapi, perms } = fakeDb()
    await setupPermissions(strapi)
    const n = perms.length
    await setupPermissions(strapi)
    expect(perms.length).toBe(n)
    expect(perms.some(p => p.action === 'api::profile.profile.create')).toBe(false)
    expect(perms.some(p => p.action === 'api::kit.kit.registry' && p.role === 1)).toBe(true)
  })
})
