// FORK: il kit è solo degli operatori del profilo emittente.
import controller from '../controllers/kit'
import * as kit from '../../../openbadges/kit/kit'

jest.mock('../../../openbadges/kit/kit', () => {
  const actual = jest.requireActual('../../../openbadges/kit/kit')
  return { ...actual, buildKit: jest.fn(), buildBadgePng: jest.fn(), buildBadgePreview: jest.fn() }
})

const URN = 'urn:uuid:11111111-2222-4333-8444-555555555555'

function setup(owns: boolean, row: any = { issuer: { id: 3 } }) {
  jest.clearAllMocks()
  const userOwnsProfile = jest.fn().mockResolvedValue(owns)
  ;(globalThis as any).strapi = {
    db: { query: () => ({ findOne: jest.fn().mockResolvedValue(row) }) },
    service: () => ({ userOwnsProfile }),
    log: { error: jest.fn() },
  }
  ;(kit.buildBadgePng as jest.Mock).mockResolvedValue({ baseName: 'b', png: Buffer.from('png') })
  const headers: Record<string, string> = {}
  const ctx: any = {
    params: { id: URN, file: 'badge.png' }, query: {}, state: { policyUserId: 5 },
    set: (k: string, v: string) => { headers[k] = v }, remove: (k: string) => { delete headers[k] },
    notFound: jest.fn((m: string) => ({ status: 404, m })), internalServerError: jest.fn(),
  }
  return { ctx, headers, userOwnsProfile }
}

it('proprietario del profilo emittente: scarica', async () => {
  const { ctx, userOwnsProfile } = setup(true)
  await controller.file(ctx)
  expect(ctx.body).toEqual(Buffer.from('png'))
  expect(userOwnsProfile).toHaveBeenCalledWith(5, 3)
})

it('operatore di un altro ente: 404, nessun file generato', async () => {
  const { ctx } = setup(false)
  await controller.file(ctx)
  expect(ctx.notFound).toHaveBeenCalled()
  expect(kit.buildBadgePng).not.toHaveBeenCalled()
})

it('senza utente verificato o senza emittente: 404', async () => {
  const a = setup(true)
  a.ctx.state = {}
  await controller.file(a.ctx)
  expect(a.ctx.notFound).toHaveBeenCalled()
  const b = setup(true, { issuer: null })
  await controller.file(b.ctx)
  expect(b.ctx.notFound).toHaveBeenCalled()
})

it('anteprima pubblica: sugli errori niente cache pubblica', async () => {
  const { ctx, headers } = setup(true)
  ctx.params.file = 'preview.png'
  ;(kit.buildBadgePreview as jest.Mock).mockRejectedValue(new kit.KitError(404, 'Credenziale non trovata'))
  await controller.file(ctx)
  expect(ctx.status).toBe(404)
  expect(headers['Content-Type']).toBeUndefined()
  expect(headers['Cache-Control']).toBe('no-store')
})
