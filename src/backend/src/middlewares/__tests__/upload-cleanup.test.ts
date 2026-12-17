// FORK (F-03): file temporanei cancellati su ogni rotta; multipart rifiutato sotto /api.
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import cleanup, { uploadedPaths } from '../upload-cleanup'
import accessPolicy, { rejectsMultipart } from '../access-policy'

function tmpFile() {
  const path = join(tmpdir(), `upload-cleanup-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  fs.writeFileSync(path, 'x')
  return path
}

describe('upload-cleanup', () => {
  it('raccoglie i percorsi di ogni campo, anche negli array e con la vecchia chiave path', () => {
    expect(uploadedPaths({ a: { filepath: '/t/1' }, b: [{ filepath: '/t/2' }, { path: '/t/3' }], c: null })).toEqual(['/t/1', '/t/2', '/t/3'])
    expect(uploadedPaths(undefined)).toEqual([])
  })

  it('cancella i file di tre campi diversi anche se next() lancia', async () => {
    const [a, b, c] = [tmpFile(), tmpFile(), tmpFile()]
    const ctx: any = { request: { files: { x: { filepath: a }, y: [{ filepath: b }], files: { filepath: c } } } }
    await expect(cleanup()(ctx, async () => { throw new Error('boom') })).rejects.toThrow('boom')
    for (const p of [a, b, c]) expect(fs.existsSync(p)).toBe(false)
  })

  it('non fallisce se il file è già stato cancellato', async () => {
    const ctx: any = { request: { files: { x: { filepath: join(tmpdir(), 'upload-cleanup-inesistente') } } } }
    await expect(cleanup()(ctx, async () => undefined)).resolves.toBeUndefined()
  })
})

describe('access-policy: multipart', () => {
  it.each([
    ['POST', '/api/credentials/validate', true],
    ['POST', '/api/auth/local', true],
    ['POST', '/API/credentials/validate/', true],
    ['PUT', '/api/profiles/me', true],
    ['POST', '/api/ob3/verify', false],
    ['POST', '/api/v1/ob3/verify', false],
    ['POST', '/upload', false],
    ['GET', '/api/credentials', false],
  ])('%s %s → rifiutato: %s', (method, path, expected) => {
    expect(rejectsMultipart(method, path, true)).toBe(expected)
  })

  it('senza multipart non rifiuta nulla', () => {
    expect(rejectsMultipart('POST', '/api/credentials/validate', false)).toBe(false)
  })

  it('il middleware risponde 415 senza chiamare next()', async () => {
    const next = jest.fn()
    const ctx: any = { method: 'POST', path: '/api/credentials/validate', is: () => 'multipart/form-data', request: { header: {} } }
    await accessPolicy({}, { strapi: {} as any })(ctx, next)
    expect(ctx.status).toBe(415)
    expect(next).not.toHaveBeenCalled()
  })
})
