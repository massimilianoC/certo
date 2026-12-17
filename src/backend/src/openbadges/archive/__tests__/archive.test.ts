// FORK: archivio di processo: pacchetti immutabili, indice, recupero, permessi.
import { generateKeyPairSync, createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, statSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { resetOb3Runtime, signIssuance } from '../../ob3/runtime'
import { readZip } from '../../kit/zip'
import { archiveIssuance, archiveRevocation, packagePath, reconcileArchive, releaseName } from '../archive'

const DID = 'did:web:badge.example.org:ob3:issuer'
const ID = 'urn:uuid:11111111-2222-4333-8444-555555555555'
const ID2 = 'urn:uuid:aaaaaaaa-2222-4333-8444-555555555555'
const dir = mkdtempSync(join(tmpdir(), 'ob3-archive-'))
const saved = { ...process.env }
let rows: Record<string, any>
let fakeStrapi: any
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

beforeAll(async () => {
  const keyFile = join(dir, 'key.pem')
  writeFileSync(keyFile, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string)
  Object.assign(process.env, {
    OB3_ISSUER_DID: DID, OB3_ISSUER_NAME: 'Ente di prova', OB3_ISSUER_URL: 'https://example.org/',
    OB3_SIGNING_KEY_FILE: keyFile, OB3_ENVIRONMENT: 'test', OB3_MARK_TEST: 'true',
    OB3_STATUS_URL: 'https://badge.example.org/ob3/issuer/status/revocations.json', OB3_STATUS_FILE: join(dir, 'revocations.json'),
  })
  resetOb3Runtime()
  const publicDir = join(dir, 'public')
  mkdirSync(join(publicDir, 'uploads'), { recursive: true })
  writeFileSync(join(publicDir, 'uploads', 'badge.png'), await sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 10, g: 120, b: 60, alpha: 1 } } }).png().toBuffer())
  const achievement = { id: 7, name: 'Badge di prova', description: 'Descrizione', criteria: { narrative: 'Criteri' }, image: { url: '/uploads/badge.png', mime: 'image/png' } }
  const audit = { id: 99, action: 'credential.issue', actorId: 5, createdAt: '2026-11-18T10:00:01Z' }
  const user = { id: 5, username: 'operatore', email: 'operatore@example.org' }
  fakeStrapi = {
    dirs: { static: { public: publicDir } },
    config: { get: (k: string, d: any) => (k === 'frontend.url' ? 'https://badge.example.org' : d) },
    log: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
    entityService: { findOne: jest.fn().mockResolvedValue(achievement) },
    db: {
      query: (uid: string) => ({
        findOne: jest.fn(async ({ where }: any) => {
          if (uid === 'api::credential.credential') return rows[where.credentialId] ?? null
          if (uid === 'api::audit-log-entry.audit-log-entry') return where.action === 'credential.issue' ? audit : { ...audit, id: 100, action: 'credential.revoke', createdAt: '2026-11-19T09:00:00Z' }
          if (uid === 'plugin::users-permissions.user') return user
          return null
        }),
        findMany: jest.fn(async () => Object.values(rows)),
      }),
    },
  }
  rows = {}
  for (const id of [ID, ID2]) {
    const signed = await signIssuance(fakeStrapi, { credentialId: id, issuanceDate: new Date('2026-11-18T10:00:00Z'), recipientEmail: 'prova@example.org', achievementId: 7 })
    rows[id] = {
      id: id === ID ? 1 : 2, credentialId: id, ob3Jwt: signed.ob3Jwt, ob3Sha256: signed.ob3Sha256, revoked: false, name: 'Badge di prova',
      issuanceDate: '2026-11-18T10:00:00Z', recipientName: 'Destinatario Prova', recipientEmail: 'prova@example.org',
      emailStatus: 'sent', emailSentAt: '2026-11-18T10:00:02Z', achievement, issuer: { id: 3, name: 'Ente di prova' }, recipient: { id: 4, name: 'Destinatario Prova' },
    }
  }
}, 30000)
afterAll(() => {
  process.env = saved
  resetOb3Runtime()
})

describe('packagePath', () => {
  it('AAAA/MM/<uuid>.zip e revoca accanto', () => {
    expect(packagePath(ID, '2026-11-18T10:00:00Z', 'emissione')).toBe('2026/11/11111111-2222-4333-8444-555555555555.zip')
    expect(packagePath(ID, '2026-11-18T10:00:00Z', 'revoca')).toBe('2026/11/11111111-2222-4333-8444-555555555555-revoca.zip')
    expect(() => packagePath('../../etc/passwd', null, 'emissione')).toThrow(/non archiviabile/)
  })

  it('releaseName dal percorso della release', () => {
    expect(releaseName('/percorso/che/non/esiste')).toBeNull()
  })
})

describe('archivio', () => {
  const root = join(dir, 'archivio')

  it('emissione: pacchetto completo con manifesto coerente, permessi stretti, indice', async () => {
    expect(await archiveIssuance(fakeStrapi, ID, new Date('2026-11-18T10:05:00Z'), root)).toBe('created')
    const file = join(root, packagePath(ID, rows[ID].issuanceDate, 'emissione'))
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(statSync(join(root, '2026')).mode & 0o777).toBe(0o700)
    const entries = Object.fromEntries(readZip(readFileSync(file)).map(e => [e.name, e.data]))
    expect(Object.keys(entries).sort()).toEqual(['attestato.pdf', 'badge.png', 'credenziale.jwt', 'credenziale.json', 'manifest.sha256', 'metadati.json', 'verbale.txt'].sort())
    expect(entries['credenziale.jwt'].toString()).toBe(rows[ID].ob3Jwt)
    for (const line of entries['manifest.sha256'].toString().trim().split('\n')) {
      const [hash, name] = line.split(/\s+/)
      expect(sha(entries[name])).toBe(hash)
    }
    const meta = JSON.parse(entries['metadati.json'].toString())
    expect(meta).toMatchObject({ evento: 'emissione', operatore: { id: 5, username: 'operatore' }, email: { esito: 'sent' }, destinatario: { nome: 'Destinatario Prova', email: 'prova@example.org' } })
    expect(entries['verbale.txt'].toString()).toMatch(/Verbale di emissione/)
    const index = readFileSync(join(root, 'index.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
    expect(index).toEqual([expect.objectContaining({ evento: 'emissione', credentialId: ID, sha256: sha(readFileSync(file)) })])
  })

  it('non sovrascrive mai: seconda chiamata → exists, file e indice invariati', async () => {
    const file = join(root, packagePath(ID, rows[ID].issuanceDate, 'emissione'))
    const before = readFileSync(file)
    expect(await archiveIssuance(fakeStrapi, ID, new Date(), root)).toBe('exists')
    expect(readFileSync(file).equals(before)).toBe(true)
    expect(readFileSync(join(root, 'index.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1)
  })

  it('revoca: pacchetto evento separato, originale intatto', async () => {
    rows[ID].revoked = true
    rows[ID].revocationReason = 'Emessa per errore'
    expect(await archiveRevocation(fakeStrapi, ID, new Date('2026-11-19T09:01:00Z'), root)).toBe('created')
    const entries = Object.fromEntries(readZip(readFileSync(join(root, packagePath(ID, rows[ID].issuanceDate, 'revoca')))).map(e => [e.name, e.data]))
    expect(JSON.parse(entries['metadati.json'].toString())).toMatchObject({ evento: 'revoca', revoca: { motivo: 'Emessa per errore', il: '2026-11-19T09:00:00.000Z' } })
    expect(await archiveRevocation(fakeStrapi, ID2, new Date(), root)).toBe('skipped') // non revocata
  })

  it('recupero: crea solo i pacchetti mancanti, anche per credenziali revocate', async () => {
    rows[ID2].revoked = true
    const out = await reconcileArchive(fakeStrapi, { root })
    expect(out).toEqual({ checked: 2, created: 2, failed: 0 })
    expect(await reconcileArchive(fakeStrapi, { root })).toEqual({ checked: 2, created: 0, failed: 0 })
    expect(readdirSync(join(root, '2026', '11')).filter(n => n.startsWith('.tmp-'))).toEqual([])
  })

  it('senza cartella configurata non fa nulla', async () => {
    expect(await archiveIssuance(fakeStrapi, ID, new Date(), null)).toBe('disabled')
    expect(await reconcileArchive(fakeStrapi, { root: null })).toEqual({ checked: 0, created: 0, failed: 0 })
    expect(existsSync(join(dir, 'nessuna'))).toBe(false)
  })
})
