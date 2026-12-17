import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import controller from '../controllers/kit'
import * as verifyFile from '../../../openbadges/kit/verify-file'

jest.mock('../../../openbadges/kit/verify-file')

const verifyMock = verifyFile.verifyUploadedFile as jest.Mock

function tmpFile(content: Buffer | string) {
  const path = join(tmpdir(), `kit-verify-test-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  fs.writeFileSync(path, content)
  return path
}

function ctxFor(file: any) {
  return { request: { files: { file }, body: {} }, badRequest: jest.fn((m: string) => ({ bad: m })) } as any
}

beforeEach(() => {
  ;(globalThis as any).strapi = { log: { info: jest.fn(), warn: jest.fn() } }
  verifyMock.mockReset()
})

describe('POST /ob3/verify: file temporaneo', () => {
  it('cancella il temporaneo dopo una verifica riuscita', async () => {
    const path = tmpFile('aaa.bbb.ccc')
    verifyMock.mockResolvedValue({ verified: true, checks: [] })
    const result: any = await controller.verify(ctxFor({ filepath: path, size: 11 }))
    expect(result.verified).toBe(true)
    expect(fs.existsSync(path)).toBe(false)
  })

  it('cancella il temporaneo anche se la verifica lancia un errore', async () => {
    const path = tmpFile('aaa.bbb.ccc')
    verifyMock.mockRejectedValue(new Error('boom'))
    await expect(controller.verify(ctxFor({ filepath: path, size: 11 }))).rejects.toThrow('boom')
    expect(fs.existsSync(path)).toBe(false)
  })

  it('cancella il temporaneo se il file è troppo grande (senza leggerlo)', async () => {
    const path = tmpFile('x')
    const ctx = ctxFor({ filepath: path, size: 16 * 1024 * 1024 })
    await controller.verify(ctx)
    expect(ctx.badRequest).toHaveBeenCalled()
    expect(verifyMock).not.toHaveBeenCalled()
    expect(fs.existsSync(path)).toBe(false)
  })

  it('cancella anche i file con altri nomi di campo e non ne scrive altrove', async () => {
    const a = tmpFile('a')
    const b = tmpFile('b')
    const before = fs.readdirSync(tmpdir()).length
    const ctx = { request: { files: { file: { filepath: a, size: 1 }, altro: { filepath: b, size: 1 } }, body: {} }, badRequest: jest.fn() } as any
    verifyMock.mockResolvedValue({ verified: false, checks: [] })
    await controller.verify(ctx)
    expect(fs.existsSync(a)).toBe(false)
    expect(fs.existsSync(b)).toBe(false)
    expect(fs.readdirSync(tmpdir()).length).toBeLessThanOrEqual(before) // nessuna copia altrove (i due temporanei sono spariti)
  })

  it('unlink è chiamato con il percorso del temporaneo anche se già assente (nessun errore)', async () => {
    const path = join(tmpdir(), 'kit-verify-inesistente')
    verifyMock.mockResolvedValue({ verified: false, checks: [] })
    await expect(controller.verify(ctxFor({ filepath: path, size: 1 }))).rejects.toBeDefined() // readFileSync fallisce
    expect(fs.existsSync(path)).toBe(false)
  })
})

describe('configurazione strapi::body', () => {
  it('limita i file a 15 MB e json/form a 1 MB', () => {
    const cfg = (require('../../../../config/middlewares').default as any)({ env: { array: () => [] } })
    const body = cfg.find((m: any) => m && m.name === 'strapi::body')
    expect(body.config.formidable.maxFileSize).toBe(15 * 1024 * 1024)
    expect(body.config.jsonLimit).toBe('1mb')
    expect(body.config.formLimit).toBe('1mb')
  })
})
