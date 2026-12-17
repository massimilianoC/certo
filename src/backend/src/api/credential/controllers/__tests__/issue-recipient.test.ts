// FORK (F-09, F-11): destinatario solo da stringhe, tetto ed esecuzione a gruppi.
import controllerFactory, { recipientFromBody, batchIssueMax } from '../credential'
import { revocationListExtension } from '../../../revocation-list/services/revocation-list'

jest.mock('@strapi/strapi', () => ({ factories: { createCoreController: (_uid: string, fn: any) => fn, createCoreService: (_uid: string, fn: any) => fn } }))

function setup() {
  const issue = jest.fn().mockImplementation(async (_a, recipient) => ({ credentialId: 'urn:uuid:x', recipient }))
  const strapi: any = {
    log: { error: jest.fn(), debug: jest.fn(), info: jest.fn() },
    entityService: {
      findMany: jest.fn().mockResolvedValue([{ id: 1, creator: { id: 9 } }]),
      findOne: jest.fn().mockResolvedValue({ id: 1, creator: { id: 9 } }),
    },
    service: jest.fn((uid: string) => {
      if (uid === 'api::profile.multi-tenancy') return { userOwnsProfile: jest.fn().mockResolvedValue(true) }
      if (uid === 'api::audit-log-entry.audit-log') return { record: jest.fn() }
      return { issue }
    }),
  }
  const controller: any = (controllerFactory as any)({ strapi })
  const ctx = (body: any): any => ({
    request: { body },
    state: { user: { id: 5 } },
    badRequest: jest.fn((m: string) => ({ status: 400, m })),
    notFound: jest.fn(), forbidden: jest.fn(),
  })
  return { controller, ctx, issue }
}

describe('recipientFromBody', () => {
  it('accetta solo stringhe valide e normalizza', () => {
    expect(recipientFromBody({ name: '  Giulia   Rossi ', email: ' Giulia@Example.ORG ', id: 7 })).toEqual({ name: 'Giulia Rossi', email: 'giulia@example.org' })
    expect(recipientFromBody({ name: 'A', email: { $containsi: '@' } })).toBeNull()
    expect(recipientFromBody({ name: '', email: 'a@b.it' })).toBeNull()
    expect(recipientFromBody({ name: 'a@b.it', email: 'a@b.it' })).toBeNull()
    expect(recipientFromBody({ name: 'A', email: 'non-email' })).toBeNull()
    expect(recipientFromBody(null)).toBeNull()
  })
})

describe('issue', () => {
  it('ignora recipientId e recipient.id', async () => {
    const { controller, ctx, issue } = setup()
    await controller.issue(ctx({ data: { achievementId: 1, recipientId: 7, recipient: { id: 7, name: 'Mario Rossi', email: 'mario@example.org' } } }))
    expect(issue).toHaveBeenCalledTimes(1)
    expect(issue.mock.calls[0][1]).toEqual({ name: 'Mario Rossi', email: 'mario@example.org', warnings: [] })
    expect(issue.mock.calls[0][5]).toBeUndefined() // nessun trustedId
  })

  it('email come oggetto → 400, nessuna emissione', async () => {
    const { controller, ctx, issue } = setup()
    const c = ctx({ data: { achievementId: 1, recipient: { name: 'X', email: { $containsi: '@' } } } })
    await controller.issue(c)
    expect(c.badRequest).toHaveBeenCalled()
    expect(issue).not.toHaveBeenCalled()
  })
})

describe('batchIssue', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Persona ${i}`, email: `p${i}@example.org` }))

  it(`oltre il tetto (${batchIssueMax()}) → 400`, async () => {
    const { controller, ctx, issue } = setup()
    const c = ctx({ data: { achievementId: 1, recipients: many(batchIssueMax() + 1) } })
    await controller.batchIssue(c)
    expect(c.badRequest).toHaveBeenCalledWith(expect.stringMatching(/Troppi destinatari/))
    expect(issue).not.toHaveBeenCalled()
  })

  it('al massimo 4 emissioni insieme e righe non valide segnalate', async () => {
    const { controller, ctx, issue } = setup()
    let running = 0
    let peak = 0
    issue.mockImplementation(async () => {
      running++; peak = Math.max(peak, running)
      await new Promise(r => setTimeout(r, 5))
      running--
      return {}
    })
    const recipients = [...many(10), { name: 'X', email: { $ne: null } }, { name: 'Y', email: 'y@example.org', id: 3 }]
    const out = await controller.batchIssue(ctx({ data: { achievementId: 1, recipients } }))
    expect(peak).toBeLessThanOrEqual(4)
    expect(out.results).toHaveLength(12)
    expect(out.results.filter((r: any) => r.success)).toHaveLength(11)
    expect(issue.mock.calls.every((c: any[]) => c[1].id === undefined)).toBe(true)
  })
})

describe('assignNextIndex (F-11)', () => {
  it('8 emissioni concorrenti ricevono 8 indici diversi', async () => {
    let row = { id: 1, nextIndex: 0 }
    const strapi: any = {
      entityService: {
        findOne: jest.fn(async () => { const copy = { ...row }; await new Promise(r => setTimeout(r, 2)); return copy }),
        update: jest.fn(async (_u: string, _id: number, { data }: any) => { row = { ...row, ...data } }),
      },
    }
    const svc: any = revocationListExtension({ strapi })
    const indexes = await Promise.all(Array.from({ length: 8 }, () => svc.assignNextIndex(1)))
    expect(new Set(indexes).size).toBe(8)
  })
})
