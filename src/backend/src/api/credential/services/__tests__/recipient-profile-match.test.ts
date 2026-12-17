// FORK: abbinamento del profilo destinatario per identificativo personale, poi per email.
jest.mock('@strapi/strapi', () => ({ factories: { createCoreService: (_uid: string, fn: any) => fn } }))

import credentialServiceFactory from '../credential'

function fakeStrapi(profiles: any[]) {
  let nextId = 100
  const match = (p: any, where: any) => Object.entries(where).every(([k, v]: [string, any]) =>
    v && typeof v === 'object' && '$ne' in v ? p[k] !== v.$ne : p[k] === v)
  const query = {
    findOne: jest.fn(async ({ where }) => profiles.find((p) => match(p, where)) ?? null),
    findMany: jest.fn(async ({ where }) => profiles.filter((p) => match(p, where))),
    update: jest.fn(async ({ where, data }) => {
      const p = profiles.find((x) => x.id === where.id)
      Object.assign(p, data)
      return p
    }),
  }
  const strapi: any = {
    db: { query: () => query },
    entityService: {
      create: jest.fn(async (_uid: string, { data }) => {
        const p = { id: nextId++, ...data }
        profiles.push(p)
        return p
      }),
      findOne: jest.fn(),
    },
  }
  return { strapi, profiles }
}

const cf = { type: 'national', number: 'RSSMRA85T10A562S' }

describe('findOrCreateRecipientProfile', () => {
  it('stesso identificativo con un\'email nuova: stesso profilo, email aggiornata', async () => {
    const { strapi, profiles } = fakeStrapi([{ id: 1, name: 'Maria Rossi', email: 'vecchia@example.org', profileType: 'Recipient', personalIdType: 'national', personalIdNumber: cf.number, personalIdCountry: null }])
    const service: any = (credentialServiceFactory as any)({ strapi })
    const warnings: string[] = []
    const p = await service.findOrCreateRecipientProfile({ name: 'Maria Rossi', email: 'nuova@example.org', personalId: cf }, { warnings })
    expect(p.id).toBe(1)
    expect(profiles[0].email).toBe('nuova@example.org')
    expect(warnings).toEqual([])
  })

  it('stesso identificativo con un nome diverso: avviso', async () => {
    const { strapi } = fakeStrapi([{ id: 1, name: 'Maria Rossi', email: 'm@example.org', profileType: 'Recipient', personalIdType: 'national', personalIdNumber: cf.number, personalIdCountry: null }])
    const service: any = (credentialServiceFactory as any)({ strapi })
    const warnings: string[] = []
    await service.findOrCreateRecipientProfile({ name: 'Mario Rossi', email: 'm@example.org', personalId: cf }, { warnings })
    expect(warnings[0]).toMatch(/Maria Rossi/)
  })

  it('profilo esistente per email senza identificativo: lo completa', async () => {
    const { strapi, profiles } = fakeStrapi([{ id: 2, name: 'Maria Rossi', email: 'm@example.org', profileType: 'Recipient' }])
    const service: any = (credentialServiceFactory as any)({ strapi })
    const p = await service.findOrCreateRecipientProfile({ name: 'Maria Rossi', givenName: 'Maria', familyName: 'Rossi', email: 'm@example.org', personalId: cf }, { warnings: [] })
    expect(p.id).toBe(2)
    expect(profiles[0]).toMatchObject({ givenName: 'Maria', familyName: 'Rossi', personalIdNumber: cf.number })
  })

  it('stessa email ma un altro identificativo: profilo separato e avviso', async () => {
    const { strapi, profiles } = fakeStrapi([{ id: 3, name: 'Luca Rossi', email: 'famiglia@example.org', profileType: 'Recipient', personalIdType: 'national', personalIdNumber: 'RSSLCU80A01H501K', personalIdCountry: null }])
    const service: any = (credentialServiceFactory as any)({ strapi })
    const warnings: string[] = []
    const p = await service.findOrCreateRecipientProfile({ name: 'Maria Rossi', email: 'famiglia@example.org', personalId: cf }, { warnings })
    expect(p.id).not.toBe(3)
    expect(profiles).toHaveLength(2)
    expect(warnings[0]).toMatch(/profilo separato/)
  })

  it('il profilo emittente con la stessa email non diventa destinatario', async () => {
    const { strapi, profiles } = fakeStrapi([{ id: 4, name: 'Ente', email: 'info@example.org', profileType: 'Issuer' }])
    const service: any = (credentialServiceFactory as any)({ strapi })
    const p = await service.findOrCreateRecipientProfile({ name: 'Maria Rossi', email: 'info@example.org' }, { warnings: [] })
    expect(p.id).not.toBe(4)
    expect(profiles[1].profileType).toBe('Recipient')
  })
})
