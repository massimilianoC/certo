// FORK (F-12): identificativo della credenziale da generatore crittografico.
import service from '../credential'

it('generateUUID è un UUID v4 e non usa Math.random', () => {
  const spy = jest.spyOn(Math, 'random')
  const svc: any = service({ strapi: {} as any })
  const ids = new Set(Array.from({ length: 50 }, () => svc.generateUUID()))
  expect(ids.size).toBe(50)
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(spy).not.toHaveBeenCalled()
  spy.mockRestore()
})
