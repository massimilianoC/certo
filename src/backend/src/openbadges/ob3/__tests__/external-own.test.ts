// FORK (F-07, F-08, F-13, F-18): dominio ed emittente proprio, registro, scadenza, intestazioni anomale.
import { generateKeyPairSync } from 'node:crypto'
import { didWebDomain, isOwnIssuer, verifyExternalJwt } from '../external'
import { buildOb3Credential } from '../credential'
import { parseSigningKey, sha256Hex, signOb3Credential } from '../sign'
import { confirmOwnCredential } from '../../kit/verify-file'

const DID = 'did:web:badge.example.org:ob3:issuer'
const key = parseSigningKey(generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string)
const didDoc = {
  id: DID,
  verificationMethod: [{ id: `${DID}#k1`, type: 'JsonWebKey2020', controller: DID, publicKeyJwk: key.publicJwk }],
  assertionMethod: [`${DID}#k1`],
}
const resolver = jest.fn().mockResolvedValue(didDoc)
const noList = jest.fn().mockRejectedValue(new Error('offline'))
const cfg = { issuerDid: DID, issuerName: 'Ente di prova', environment: 'test' as const, markTest: false, recipientHash: true, signingKeyFile: '' }
const input = {
  credentialId: 'urn:uuid:11111111-2222-4333-8444-555555555555',
  issuanceDate: '2026-11-18T10:00:00Z',
  recipientEmail: 'destinatario.prova@example.org',
  achievement: { id: 7, name: 'Badge', description: 'Descrizione', criteriaNarrative: 'Criteri' },
}
const signed = async (over: any = {}) => (await signOb3Credential({ ...buildOb3Credential(input, cfg), ...over }, key)).jwt

const ENV = process.env.OB3_ISSUER_DID
afterEach(() => { process.env.OB3_ISSUER_DID = ENV })

describe('F-07: dominio ed emittente proprio', () => {
  it('didWebDomain e isOwnIssuer', () => {
    expect(didWebDomain(DID)).toBe('badge.example.org')
    expect(didWebDomain('did:web:example.org%3A8443')).toBe('example.org:8443')
    expect(didWebDomain('https://x')).toBeUndefined()
    expect(isOwnIssuer(DID, { OB3_ISSUER_DID: DID })).toBe(true)
    expect(isOwnIssuer(DID, { OB3_ISSUER_DID: 'did:web:altro.example' })).toBe(false)
    expect(isOwnIssuer(DID, {})).toBe(false)
  })

  it('un JWT di un DID diverso da quello configurato → ownIssuer false e dominio valorizzato', async () => {
    process.env.OB3_ISSUER_DID = 'did:web:servizio.example'
    const result = await verifyExternalJwt(await signed(), resolver, noList)
    expect(result.verified).toBe(true)
    expect(result.ownIssuer).toBe(false)
    expect(result.issuerDomain).toBe('badge.example.org')
  })
})

describe('F-18: intestazioni e claim anomali', () => {
  it('kid numerico → esito negativo senza eccezioni', async () => {
    const { SignJWT } = await import('jose')
    const payload = buildOb3Credential(input, cfg) as any
    const jwt = await new SignJWT({ ...payload, iss: DID }).setProtectedHeader({ alg: 'RS256', kid: 5 as any }).sign(key.privateKey)
    const result = await verifyExternalJwt(jwt, resolver, noList)
    expect(result.verified).toBe(false)
    expect(result.checks[0].check).toBe('format')
  })

  it('iss numerico → esito negativo senza eccezioni', async () => {
    const { SignJWT } = await import('jose')
    const jwt = await new SignJWT({ type: ['VerifiableCredential'], iss: 12 as any, issuer: 12 }).setProtectedHeader({ alg: 'RS256' }).sign(key.privateKey)
    await expect(verifyExternalJwt(jwt, resolver, noList)).resolves.toMatchObject({ verified: false })
  })
})

describe('F-13: validUntil senza exp', () => {
  it('validUntil passato e nessun exp → non verificata', async () => {
    const { SignJWT } = await import('jose')
    const payload = { ...buildOb3Credential(input, cfg) as any, validUntil: '2020-01-01T00:00:00Z' }
    const jwt = await new SignJWT({ ...payload, iss: DID, jti: payload.id }).setProtectedHeader({ alg: 'RS256', kid: `${DID}#k1` }).sign(key.privateKey)
    const result = await verifyExternalJwt(jwt, resolver, noList)
    expect(result.verified).toBe(false)
    expect(result.checks.at(-1)).toMatchObject({ check: 'expiration' })
  })
})

describe('F-08 punto 2 e F-13: credenziali dell\'emittente del servizio', () => {
  const strapiWith = (row: any) => ({ db: { query: () => ({ findOne: jest.fn().mockResolvedValue(row) }) } })

  it('firmata con la chiave giusta ma assente dal registro → non verificata', async () => {
    process.env.OB3_ISSUER_DID = DID
    const jwt = await signed()
    const out = await confirmOwnCredential(strapiWith(null), jwt, await verifyExternalJwt(jwt, resolver, noList))
    expect(out.verified).toBe(false)
    expect(out.checks.at(-1)).toMatchObject({ check: 'registry', result: 'error' })
  })

  it('impronta diversa da quella registrata → non verificata', async () => {
    process.env.OB3_ISSUER_DID = DID
    const jwt = await signed()
    const out = await confirmOwnCredential(strapiWith({ ob3Sha256: 'f'.repeat(64), revoked: false }), jwt, await verifyExternalJwt(jwt, resolver, noList))
    expect(out.verified).toBe(false)
  })

  it('emissione registrata → verificata', async () => {
    process.env.OB3_ISSUER_DID = DID
    const jwt = await signed()
    const out = await confirmOwnCredential(strapiWith({ ob3Sha256: sha256Hex(jwt), revoked: false }), jwt, await verifyExternalJwt(jwt, resolver, noList))
    expect(out.verified).toBe(true)
    expect(out.checks.at(-1)).toMatchObject({ check: 'registry', result: 'success' })
  })

  it('revocata nel registro con lista irraggiungibile → non verificata', async () => {
    process.env.OB3_ISSUER_DID = DID
    const jwt = await signed({ credentialStatus: { id: 'https://badge.example.org/ob3/issuer/status/revocations.json', type: '1EdTechRevocationList' } })
    const before = await verifyExternalJwt(jwt, resolver, noList)
    expect(before.verified).toBe(true) // lista irraggiungibile: solo un avviso
    const out = await confirmOwnCredential(strapiWith({ ob3Sha256: sha256Hex(jwt), revoked: true }), jwt, before)
    expect(out.verified).toBe(false)
    expect(out.checks.find(c => c.check === 'status')).toMatchObject({ result: 'error' })
  })

  it('emittente esterno: il registro non viene consultato', async () => {
    process.env.OB3_ISSUER_DID = 'did:web:servizio.example'
    const jwt = await signed()
    const strapi = strapiWith(null)
    const out = await confirmOwnCredential(strapi, jwt, await verifyExternalJwt(jwt, resolver, noList))
    expect(out.verified).toBe(true)
  })
})
