import { generateKeyPairSync, createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkCreate, checkUpdate } from '../../../api/credential/content-types/credential/lifecycles'
import { assertPublicDidWebHost, looksLikeCompactJwt, verifyExternalJwt } from '../external'
import { decodeOb3Jwt, resetOb3Runtime, signIssuance, verifyStoredOb3 } from '../runtime'
import { buildOb3Credential, emailIdentity } from '../credential'
import { parseSigningKey, signOb3Credential } from '../sign'

const DID = 'did:web:badge.example.org:ob3:issuer'
const sha = (v: string) => createHash('sha256').update(v).digest('hex')
const rsaPem = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string

const baseInput = {
  credentialId: 'urn:uuid:11111111-2222-4333-8444-555555555555',
  issuanceDate: '2026-11-18T10:00:00Z',
  recipientEmail: 'destinatario.prova@example.org',
  achievement: { id: 7, name: 'Badge', description: 'Descrizione', criteriaNarrative: 'Criteri' },
}
const cfg = { issuerDid: DID, issuerName: 'Ente di prova', environment: 'test' as const, markTest: false, recipientHash: true, signingKeyFile: '' }

describe('immutabilità di ob3Jwt e ob3Sha256', () => {
  const jwt = 'aaa.bbb.ccc'
  const row = { id: 1, ob3Jwt: jwt, ob3Sha256: sha(jwt) }
  const fakeStrapi = (rows: any[]) => ({ db: { query: () => ({ findMany: jest.fn().mockResolvedValue(rows) }) } })

  it('accetta la creazione con coppia coerente o senza JWT', () => {
    expect(() => checkCreate({ ob3Jwt: jwt, ob3Sha256: sha(jwt) })).not.toThrow()
    expect(() => checkCreate({ name: 'x' })).not.toThrow()
  })

  it('rifiuta la creazione con impronta incoerente o mancante', () => {
    expect(() => checkCreate({ ob3Jwt: jwt, ob3Sha256: 'f'.repeat(64) })).toThrow(/coerenti/)
    expect(() => checkCreate({ ob3Jwt: jwt })).toThrow(/coerenti/)
  })

  it('rifiuta la modifica del JWT o dell\'impronta', async () => {
    await expect(checkUpdate(fakeStrapi([row]), { id: 1 }, { ob3Jwt: 'x.y.z' })).rejects.toThrow(/immutabile/)
    await expect(checkUpdate(fakeStrapi([row]), { id: 1 }, { ob3Sha256: 'f'.repeat(64) })).rejects.toThrow(/immutabile/)
    await expect(checkUpdate(fakeStrapi([row]), { id: 1 }, { ob3Jwt: null })).rejects.toThrow(/immutabile/)
  })

  it('accetta il salvataggio dal CMS con i valori invariati e le modifiche ad altri campi', async () => {
    await expect(checkUpdate(fakeStrapi([row]), { id: 1 }, { ...row, revoked: true })).resolves.toBeUndefined()
    await expect(checkUpdate(fakeStrapi([row]), { id: 1 }, { revoked: true })).resolves.toBeUndefined()
  })

  it('su una credenziale senza JWT ammette solo una coppia coerente', async () => {
    const legacy = { id: 2, ob3Jwt: null, ob3Sha256: null }
    await expect(checkUpdate(fakeStrapi([legacy]), { id: 2 }, { ob3Jwt: jwt })).rejects.toThrow(/coerenti/)
    await expect(checkUpdate(fakeStrapi([legacy]), { id: 2 }, { ob3Jwt: jwt, ob3Sha256: sha(jwt) })).resolves.toBeUndefined()
  })
})

describe('verifica di VC-JWT di terzi via did:web', () => {
  const key = parseSigningKey(rsaPem())
  const didDoc = {
    id: DID,
    verificationMethod: [{ id: `${DID}#k1`, type: 'JsonWebKey2020', controller: DID, publicKeyJwk: key.publicJwk }],
    assertionMethod: [`${DID}#k1`],
  }
  const resolver = jest.fn().mockResolvedValue(didDoc)
  const signed = async (over: any = {}) =>
    (await signOb3Credential({ ...buildOb3Credential(baseInput, cfg), ...over }, key)).jwt

  beforeEach(() => resolver.mockClear())

  it('verifica un JWT con la chiave pubblicata nel DID', async () => {
    const result = await verifyExternalJwt(await signed(), resolver)
    expect(result.verified).toBe(true)
    expect(result.issuer).toBe(DID)
    expect(resolver).toHaveBeenCalledWith(DID)
  })

  it('rifiuta se la chiave non è nel DID, anche con jwk coerente nell\'header', async () => {
    const other = parseSigningKey(rsaPem())
    const jwt = (await signOb3Credential(buildOb3Credential(baseInput, cfg), other)).jwt
    const result = await verifyExternalJwt(jwt, resolver)
    expect(result.verified).toBe(false)
    expect(result.checks.at(-1)?.check).toBe('key')
  })

  it('rifiuta una copia alterata', async () => {
    const [h, p, s] = (await signed()).split('.')
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString())
    payload.name = 'Altro'
    const forged = [h, Buffer.from(JSON.stringify(payload)).toString('base64url'), s].join('.')
    expect((await verifyExternalJwt(forged, resolver)).verified).toBe(false)
  })

  it('rifiuta una chiave che il DID non dichiara per assertionMethod', async () => {
    const doc = { ...didDoc, assertionMethod: [] }
    expect((await verifyExternalJwt(await signed(), jest.fn().mockResolvedValue(doc))).verified).toBe(false)
  })

  it('rifiuta una credenziale scaduta', async () => {
    const cred = buildOb3Credential({ ...baseInput, expirationDate: '2020-01-01T00:00:00Z' }, cfg)
    const jwt = (await signOb3Credential(cred, key)).jwt
    const result = await verifyExternalJwt(jwt, resolver)
    expect(result.verified).toBe(false)
    expect(result.checks.at(-1)?.check).toBe('expiration')
  })

  it('rifiuta emittenti non did:web e host interni, senza risolverli', async () => {
    const httpIssuer = await signed({ issuer: { id: 'https://example.org', type: ['Profile'], name: 'X' } })
    expect((await verifyExternalJwt(httpIssuer, resolver)).verified).toBe(false)
    expect(() => assertPublicDidWebHost('did:web:localhost')).toThrow()
    expect(() => assertPublicDidWebHost('did:web:10.0.0.1')).toThrow()
    expect(() => assertPublicDidWebHost('did:web:example.com%3A8443')).toThrow()
    expect(() => assertPublicDidWebHost(DID)).not.toThrow()
  })

  it('riconosce solo JWT compatti', () => {
    expect(looksLikeCompactJwt('a.b.c')).toBe(true)
    expect(looksLikeCompactJwt({ id: 'x' })).toBe(false)
    expect(looksLikeCompactJwt('{"a":1}')).toBe(false)
  })
})

describe('firma all\'emissione con chiave da file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ob3-'))
  const keyFile = join(dir, 'issuer-rsa.pem')
  const saved = { ...process.env }

  beforeAll(() => {
    writeFileSync(keyFile, rsaPem())
    chmodSync(keyFile, 0o600)
    Object.assign(process.env, {
      OB3_ISSUER_DID: DID,
      OB3_ISSUER_NAME: 'Ente di prova',
      OB3_SIGNING_KEY_FILE: keyFile,
      OB3_ENVIRONMENT: 'test',
      OB3_STATUS_URL: 'https://badge.example.org/ob3/issuer/status/revocations.json',
      OB3_STATUS_FILE: join(dir, 'revocations.json'),
    })
    resetOb3Runtime()
  })
  afterAll(() => {
    process.env = saved
    resetOb3Runtime()
  })

  const fakeStrapi = {
    entityService: {
      findOne: jest.fn().mockResolvedValue({
        id: 7, name: 'Badge di prova', description: 'Descrizione', criteria: { narrative: 'Criteri' }, image: { url: '/uploads/x.png' },
      }),
    },
  }

  it('firma dai dati dell\'achievement salvato e il JWT si verifica con la chiave configurata', async () => {
    const { ob3Jwt, ob3Sha256 } = await signIssuance(fakeStrapi, {
      credentialId: baseInput.credentialId,
      issuanceDate: new Date('2026-11-18T10:00:00Z'),
      recipientEmail: 'Destinatario.Prova@Example.org',
      achievementId: 7,
    })
    expect(fakeStrapi.entityService.findOne).toHaveBeenCalledWith('api::achievement.achievement', 7, { populate: ['criteria', 'image'] })
    expect(ob3Sha256).toBe(sha(ob3Jwt))
    const payload = await decodeOb3Jwt(ob3Jwt)
    // email con hash salato (minuscola, come normalizzata all'emissione)
    const [ident] = payload.credentialSubject.identifier
    expect(ident.identityHash).toBe(emailIdentity('destinatario.prova@example.org', ident.salt).identityHash)
    expect(JSON.stringify(payload)).not.toContain('destinatario.prova@example.org')
    expect(payload.credentialSubject.achievement.criteria.narrative).toBe('Criteri')
    expect(payload.credentialSubject.achievement).not.toHaveProperty('image') // nessuna base pubblica configurata
    expect((await verifyStoredOb3(ob3Jwt, ob3Sha256)).valid).toBe(true)
    expect((await verifyStoredOb3(ob3Jwt, 'f'.repeat(64))).valid).toBe(false)
  })

  it('senza configurazione non firma', async () => {
    resetOb3Runtime()
    const env = process.env.OB3_SIGNING_KEY_FILE
    delete process.env.OB3_SIGNING_KEY_FILE
    await expect(signIssuance(fakeStrapi, { ...baseInput, issuanceDate: new Date(), achievementId: 7 })).rejects.toThrow(/OB3_SIGNING_KEY_FILE/)
    process.env.OB3_SIGNING_KEY_FILE = env
    resetOb3Runtime()
  })
})
