import { generateKeyPairSync, createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { getOb3Runtime, resetOb3Runtime, signIssuance } from '../../ob3/runtime'
import { buildRevocationList, publishRevocationList } from '../../ob3/revocation'
import { checkCredentialStatus, verifyExternalJwt } from '../../ob3/external'
import { buildBadgePng, buildKit, KitError, kitBaseName, kitFileName } from '../kit'
import { extractCredential } from '../extract'
import { readZip } from '../zip'
import { bakeSvg, readPngCredential } from '../baking'
import { verifyUploadedFile } from '../verify-file'

const DID = 'did:web:badge.example.org:ob3:issuer'
const STATUS_URL = 'https://badge.example.org/ob3/issuer/status/revocations.json'
const ID = 'urn:uuid:11111111-2222-4333-8444-555555555555'

const dir = mkdtempSync(join(tmpdir(), 'ob3-kit-'))
const saved = { ...process.env }
let jwt = ''
let row: any
let fakeStrapi: any

beforeAll(async () => {
  const keyFile = join(dir, 'key.pem')
  writeFileSync(keyFile, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string)
  Object.assign(process.env, {
    OB3_ISSUER_DID: DID, OB3_ISSUER_NAME: 'Ente di prova', OB3_ISSUER_URL: 'https://example.org/',
    OB3_ISSUER_EMAIL: 'openbadge@example.org', OB3_SIGNING_KEY_FILE: keyFile, OB3_ENVIRONMENT: 'test', OB3_MARK_TEST: 'true',
    OB3_STATUS_URL: STATUS_URL, OB3_STATUS_FILE: join(dir, 'revocations.json'),
  })
  resetOb3Runtime()
  const publicDir = join(dir, 'public')
  mkdirSync(join(publicDir, 'uploads'), { recursive: true })
  writeFileSync(join(publicDir, 'uploads', 'badge.png'), await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 10, g: 120, b: 60, alpha: 0.6 } } }).png().toBuffer())
  const achievement = { id: 7, name: 'Badge di prova', description: 'Descrizione', criteria: { narrative: 'Criteri' }, image: { url: '/uploads/badge.png', mime: 'image/png' } }
  fakeStrapi = {
    dirs: { static: { public: publicDir } },
    config: { get: (k: string, d: any) => (k === 'frontend.url' ? 'https://badge.example.org' : d) },
    log: { warn: jest.fn(), error: jest.fn() },
    entityService: { findOne: jest.fn().mockResolvedValue(achievement) },
    db: { query: () => ({ findOne: jest.fn(async () => row), findMany: jest.fn(async () => (row.revoked ? [row] : [])) }) },
  }
  const signed = await signIssuance(fakeStrapi, { credentialId: ID, issuanceDate: new Date('2026-11-18T10:00:00Z'), recipientEmail: 'prova@example.org', achievementId: 7 })
  jwt = signed.ob3Jwt
  row = { id: 1, credentialId: ID, ob3Jwt: jwt, ob3Sha256: signed.ob3Sha256, revoked: false, name: 'Badge di prova', achievement, recipient: { name: 'Destinatario Prova' } }
})
afterAll(() => {
  process.env = saved
  resetOb3Runtime()
})

const resolver = async () => ({ id: DID, verificationMethod: [{ id: `${DID}#k`, publicKeyJwk: getOb3Runtime().key.publicJwk }], assertionMethod: [`${DID}#k`] })
const emptyList = async () => buildRevocationList(STATUS_URL, DID, [])

describe('kit generato dal server', () => {
  it('ZIP con PDF/A firmato, PNG baked, JWT, JSON, LEGGIMI e SHA256SUMS coerenti', async () => {
    const kit = await buildKit(fakeStrapi, ID, new Date('2026-11-18T12:00:00Z'))
    expect(kit.baseName).toBe('prova_destinatario-prova_badge-di-prova_ente-di-prova_11111111')
    const b = kit.baseName
    const byFull = Object.fromEntries(readZip(kit.files['kit.zip']).map(e => [e.name, e.data]))
    expect(Object.keys(byFull)).toEqual(['attestato.pdf', 'badge.png', 'credenziale.jwt', 'credenziale.json', 'LEGGIMI.txt', 'SHA256SUMS.txt'].map(n => `${b}_${n}`))
    const entries: Record<string, Buffer> = Object.fromEntries(Object.entries(byFull).map(([k, v]) => [k.slice(b.length + 1), v]))
    entries['credential.jwt'] = entries['credenziale.jwt']
    entries['credential.json'] = entries['credenziale.json']
    expect(entries['credential.jwt'].toString()).toBe(jwt)
    expect(readPngCredential(entries['badge.png'])).toBe(jwt)
    expect(JSON.parse(entries['credential.json'].toString()).credentialStatus).toEqual({ id: STATUS_URL, type: '1EdTechRevocationList' })
    for (const line of entries['SHA256SUMS.txt'].toString().trim().split('\n')) {
      const [sum, name] = line.split('  ')
      expect(createHash('sha256').update(byFull[name]).digest('hex')).toBe(sum)
    }
    const readme = entries['LEGGIMI.txt'].toString()
    expect(readme).toContain('https://verifybadge.org')
    expect(readme).toContain('PROVA')
    expect(entries['attestato.pdf'].toString('latin1')).toContain('/ETSI.CAdES.detached')
    if (process.env.OB3_PDF_OUT) writeFileSync(join(process.env.OB3_PDF_OUT, 'attestato-kit.pdf'), entries['attestato.pdf'])
  })

  it('usa il nome indicato nell\'emissione, non quello del profilo per email', async () => {
    row.recipientName = 'Giulia Rossi'
    const kit = await buildKit(fakeStrapi, ID)
    expect(kit.files['LEGGIMI.txt'].toString()).toContain('Conferito a:      Giulia Rossi')
    delete row.recipientName
    const fallback = await buildKit(fakeStrapi, ID)
    expect(fallback.files['LEGGIMI.txt'].toString()).toContain('Conferito a:      Destinatario Prova')
  })

  it('nomi file leggibili e sicuri: destinatario_badge_emittente_id_tipo', () => {
    const base = kitBaseName({ recipient: 'Niccolò D\'Àmico', badge: 'Badge di prova – Corso 2026!', issuer: 'Ente di prova', credentialId: 'urn:uuid:8dbde6b3-0000-4000-8000-000000000000' })
    expect(base).toBe('niccolo-d-amico_badge-di-prova-corso-2026_ente-di-prova_8dbde6b3')
    expect(kitFileName(base, 'credential.jwt')).toBe(`${base}_credenziale.jwt`)
    expect(base).toMatch(/^[a-z0-9_-]+$/)
  })

  it('badge.png leggero: stesso JWT incorporato e stesso nome del kit', async () => {
    const kit = await buildKit(fakeStrapi, ID)
    const only = await buildBadgePng(fakeStrapi, ID)
    expect(only.baseName).toBe(kit.baseName)
    expect(readPngCredential(only.png)).toBe(jwt)
  })

  it('rifiuta il kit per credenziali revocate o senza firma OB3', async () => {
    row.revoked = true
    await expect(buildKit(fakeStrapi, ID)).rejects.toMatchObject({ status: 410 })
    row.revoked = false
    const ob3 = row.ob3Jwt
    row.ob3Jwt = null
    await expect(buildKit(fakeStrapi, ID)).rejects.toBeInstanceOf(KitError)
    row.ob3Jwt = ob3
  })
})

describe('estrazione da ogni formato consegnato', () => {
  it('JWT, PNG, SVG, PDF, ZIP restituiscono lo stesso JWT; JSON come oggetto', async () => {
    const kit = await buildKit(fakeStrapi, ID)
    const cases: Array<[string, Buffer]> = [
      ['jwt', kit.files['credential.jwt']],
      ['png', kit.files['badge.png']],
      ['svg', Buffer.from(bakeSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>', jwt))],
      ['pdf', kit.files['attestato.pdf']],
      ['zip', kit.files['kit.zip']],
    ]
    for (const [source, buf] of cases) {
      const ex = await extractCredential(buf)
      expect([source, ex.source, ex.jwt]).toEqual([source, source, jwt])
    }
    const json = await extractCredential(kit.files['credential.json'])
    expect(json.json.id).toBe(ID)
    await expect(extractCredential(Buffer.from('ciao'))).rejects.toThrow(/Formato non riconosciuto/)
  })
})

describe('revoca interoperabile (1EdTechRevocationList)', () => {
  it('pubblica la lista nel formato della specifica e la verifica la legge', async () => {
    row.revoked = true
    row.revocationReason = '  Errore di\nemissione '
    const list = await publishRevocationList(fakeStrapi)
    const entries = [{ id: ID, revoked: true, revocationReason: 'Errore di emissione' }]
    // chiave singolare letta dal validatore 1EdTech (RevocationListProbe), plurale dell'esempio
    expect(list).toEqual({ id: STATUS_URL, issuer: DID, revokedCredential: entries, revokedCredentials: entries })
    expect(JSON.parse(readFileSync(process.env.OB3_STATUS_FILE!, 'utf8'))).toEqual(list)
    // leggibile dal proxy anche con umask restrittiva del servizio
    expect(statSync(process.env.OB3_STATUS_FILE!).mode & 0o777).toBe(0o644)

    const revoked = await verifyExternalJwt(jwt, resolver, async () => list)
    expect(revoked.verified).toBe(false)
    expect(revoked.checks.at(-1)).toMatchObject({ check: 'status', result: 'error' })

    row.revoked = false
    const empty = await publishRevocationList(fakeStrapi)
    expect(empty.revokedCredentials).toEqual([])
    expect((await verifyExternalJwt(jwt, resolver, async () => empty)).verified).toBe(true)
    expect(existsSync(process.env.OB3_STATUS_FILE!)).toBe(true)
  })

  it('lista irraggiungibile: firma valida con avviso; revoked "false" non conta', async () => {
    const down = await checkCredentialStatus({ id: ID, credentialStatus: { id: STATUS_URL, type: '1EdTechRevocationList' } }, async () => { throw new Error('timeout') })
    expect(down).toMatchObject({ revoked: null, check: { result: 'warning' } })
    const singular = await checkCredentialStatus({ id: ID, credentialStatus: { id: STATUS_URL, type: '1EdTechRevocationList' } }, async () => ({ revokedCredential: [{ id: ID }] }))
    expect(singular.revoked).toBe(true) // revoked omesso = revocata
    const notRevoked = await checkCredentialStatus({ id: ID, credentialStatus: { id: STATUS_URL, type: '1EdTechRevocationList' } }, async () => ({ revokedCredentials: [{ id: ID, revoked: 'false' }] }))
    expect(notRevoked.revoked).toBe(false)
  })
})

describe('verifica di file caricati', () => {
  it('JSON del kit: valido solo se identico alla credenziale firmata registrata', async () => {
    const kit = await buildKit(fakeStrapi, ID)
    // la verifica JWT usa il resolver reale: qui basta il ramo JSON → confronto
    const tampered = JSON.parse(kit.files['credential.json'].toString())
    tampered.name = 'Altro'
    const result = await verifyUploadedFile(fakeStrapi, Buffer.from(JSON.stringify(tampered)))
    expect(result.verified).toBe(false)
    expect(result.checks[0].message).toMatch(/non corrispondente/)
  })

  it('formato sconosciuto: errore leggibile', async () => {
    const result = await verifyUploadedFile(fakeStrapi, Buffer.from('%PDF-1.7\n%%EOF'))
    expect(result.verified).toBe(false)
  })
})
