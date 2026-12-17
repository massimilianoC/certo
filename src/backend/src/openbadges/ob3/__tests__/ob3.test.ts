import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadOb3Config, Ob3Config } from '../config'
import { achievementUrn, buildOb3Credential, emailIdentity, isoSeconds, TEST_PREFIX, uuidV5Urn } from '../credential'
import { jwtClaims, parseSigningKey, signOb3Credential, verifyOb3Jwt } from '../sign'

// Stessa forma del campione validato su verifybadge.org (0 errori), con valori
// di esempio e firmato con una chiave di prova usa e getta.
const SAMPLE_JWT = readFileSync(join(__dirname, 'fixtures/campione-ob3-rs256.jwt'), 'utf8').trim()

const b64json = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
const [SAMPLE_HEADER, SAMPLE_PAYLOAD] = SAMPLE_JWT.split('.').slice(0, 2).map(b64json)

/** Struttura (chiavi annidate e tipi), senza i valori. */
function shape(value: any): any {
  if (Array.isArray(value)) return value.map(shape)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, shape(value[k])]))
  }
  return typeof value
}

const rsaPem = (bits = 2048) =>
  generateKeyPairSync('rsa', { modulusLength: bits }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string

const config: Ob3Config = {
  issuerDid: 'did:web:badge.example.org:ob3:issuer',
  issuerName: 'Ente di prova',
  issuerUrl: 'https://example.org/',
  issuerEmail: 'openbadge@example.org',
  environment: 'production',
  markTest: false,
  recipientHash: false, // forma del campione validato (mailto)
  signingKeyFile: '/dev/null',
}

// Stessi dati del campione, così il confronto riguarda solo la forma.
const sampleInput = {
  credentialId: SAMPLE_PAYLOAD.id,
  name: SAMPLE_PAYLOAD.name,
  issuanceDate: SAMPLE_PAYLOAD.validFrom,
  recipientEmail: SAMPLE_PAYLOAD.credentialSubject.id.replace('mailto:', ''),
  achievement: {
    id: 1,
    name: SAMPLE_PAYLOAD.credentialSubject.achievement.name,
    description: SAMPLE_PAYLOAD.credentialSubject.achievement.description,
    criteriaNarrative: SAMPLE_PAYLOAD.credentialSubject.achievement.criteria.narrative,
    imageUrl: SAMPLE_PAYLOAD.credentialSubject.achievement.image.id,
  },
}

describe('credenziale OB3 come il campione validato', () => {
  const key = parseSigningKey(rsaPem())

  it('ha la stessa forma del payload campione', async () => {
    const { jwt } = await signOb3Credential(buildOb3Credential(sampleInput, config), key)
    expect(shape(b64json(jwt.split('.')[1]))).toEqual(shape(SAMPLE_PAYLOAD))
  })

  it('ha gli stessi valori del campione, tranne l\'id dell\'achievement', async () => {
    const { jwt } = await signOb3Credential(buildOb3Credential(sampleInput, config), key)
    const payload = b64json(jwt.split('.')[1])
    const expected = JSON.parse(JSON.stringify(SAMPLE_PAYLOAD))
    expected.credentialSubject.achievement.id = achievementUrn(config.issuerDid, 1)
    expect(payload).toEqual(expected)
  })

  it('ha lo stesso header del campione: RS256, JWT, jwk pubblico senza parti private', async () => {
    const { jwt } = await signOb3Credential(buildOb3Credential(sampleInput, config), key)
    const header = b64json(jwt.split('.')[0])
    expect(shape(header)).toEqual(shape(SAMPLE_HEADER))
    expect(header.alg).toBe('RS256')
    expect(header.jwk).not.toHaveProperty('d')
  })

  it('aggiunge validUntil ed exp con la scadenza, description se presente', async () => {
    const cred = buildOb3Credential(
      { ...sampleInput, description: 'Descrizione', expirationDate: '2027-11-18T10:00:00.500Z' },
      config,
    )
    expect(cred.validUntil).toBe('2027-11-18T10:00:00Z')
    expect(cred.description).toBe('Descrizione')
    expect(jwtClaims(cred).exp).toBe(Date.UTC(2027, 10, 18, 10) / 1000)
  })

  it('senza statusUrl non dichiara credentialStatus (forma del campione)', () => {
    expect(buildOb3Credential(sampleInput, config)).not.toHaveProperty('credentialStatus')
  })

  it('con statusUrl dichiara la 1EdTechRevocationList, firmata nel JWT', async () => {
    const statusUrl = 'https://badge.example.org/ob3/issuer/status/revocations.json'
    const cred = buildOb3Credential(sampleInput, { ...config, statusUrl })
    expect(cred.credentialStatus).toEqual({ id: statusUrl, type: '1EdTechRevocationList' })
    const { jwt } = await signOb3Credential(cred, key)
    expect(b64json(jwt.split('.')[1]).credentialStatus.type).toBe('1EdTechRevocationList')
  })

  it('in collaudo marca il nome come prova', () => {
    const cred = buildOb3Credential(sampleInput, { ...config, markTest: true })
    expect(cred.name.startsWith(TEST_PREFIX)).toBe(true)
  })
})

describe('destinatario con hash dell\'email (OB3 IdentityObject)', () => {
  it('vettore della specifica: a@example.com con sale Kosher', () => {
    expect(emailIdentity('a@example.com', 'Kosher').identityHash)
      .toBe('sha256$b5809d8a92f8858436d7e6b87c12ebc0ae1eac4baecc2c0b913aee2c922ef399')
  })

  it('niente email in chiaro né sub; sale diverso per ogni credenziale', async () => {
    const key = parseSigningKey(rsaPem())
    const a = buildOb3Credential(sampleInput, { ...config, recipientHash: true })
    const b = buildOb3Credential(sampleInput, { ...config, recipientHash: true })
    expect(a.credentialSubject).not.toHaveProperty('id')
    const [ida] = a.credentialSubject.identifier
    expect(ida).toMatchObject({ type: 'IdentityObject', identityType: 'emailAddress', hashed: true })
    expect(ida.salt).not.toBe(b.credentialSubject.identifier[0].salt)
    const { jwt } = await signOb3Credential(a, key)
    const payload = b64json(jwt.split('.')[1])
    expect(payload).not.toHaveProperty('sub')
    expect(JSON.stringify(payload)).not.toContain(sampleInput.recipientEmail)
    expect((await verifyOb3Jwt(jwt, { issuerDid: config.issuerDid, publicJwk: key.publicJwk })).valid).toBe(true)
  })
})

describe('verifica del JWT salvato', () => {
  const key = parseSigningKey(rsaPem())
  const expected = { issuerDid: config.issuerDid, publicJwk: key.publicJwk }

  it('accetta il JWT firmato con la chiave dell\'emittente', async () => {
    const { jwt } = await signOb3Credential(buildOb3Credential(sampleInput, config), key)
    const result = await verifyOb3Jwt(jwt, expected)
    expect(result.valid).toBe(true)
    expect(result.credential?.id).toBe(sampleInput.credentialId)
  })

  it('rifiuta una copia con un campo cambiato', async () => {
    const { jwt } = await signOb3Credential(buildOb3Credential(sampleInput, config), key)
    const [h, p, s] = jwt.split('.')
    const payload = b64json(p)
    payload.credentialSubject.id = 'mailto:altro@example.org'
    const forged = [h, Buffer.from(JSON.stringify(payload)).toString('base64url'), s].join('.')
    expect((await verifyOb3Jwt(forged, expected)).valid).toBe(false)
  })

  it('rifiuta un JWT firmato con un\'altra chiave, anche se la jwk nell\'header è coerente', async () => {
    const other = parseSigningKey(rsaPem())
    const { jwt } = await signOb3Credential(buildOb3Credential(sampleInput, config), other)
    expect((await verifyOb3Jwt(jwt, expected)).valid).toBe(false)
  })

  it('rifiuta un emittente diverso', async () => {
    const cred = buildOb3Credential(sampleInput, { ...config, issuerDid: 'did:web:example.org' })
    const { jwt } = await signOb3Credential(cred, key)
    expect((await verifyOb3Jwt(jwt, expected)).valid).toBe(false)
  })

  it('verifica il campione reale con la chiave pubblicata nel suo header', async () => {
    const result = await verifyOb3Jwt(SAMPLE_JWT, { issuerDid: config.issuerDid, publicJwk: SAMPLE_HEADER.jwk })
    expect(result.valid).toBe(true)
  })

  it('sha256 è l\'impronta del JWT compatto', async () => {
    const { jwt, sha256 } = await signOb3Credential(buildOb3Credential(sampleInput, config), key)
    expect(sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(require('node:crypto').createHash('sha256').update(jwt).digest('hex')).toBe(sha256)
  })
})

describe('chiave e configurazione', () => {
  it('rifiuta chiavi non RSA o troppo corte', () => {
    const ed = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    expect(() => parseSigningKey(ed)).toThrow(/RSA/)
    expect(() => parseSigningKey(rsaPem(1024))).toThrow(/troppo corta/)
  })

  it('accetta PKCS#8 oltre a PKCS#1', () => {
    const pk8 = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
      .export({ type: 'pkcs8', format: 'pem' }) as string
    expect(parseSigningKey(pk8).publicJwk.kty).toBe('RSA')
  })

  it('senza configurazione fallisce elencando le variabili mancanti', () => {
    expect(() => loadOb3Config({})).toThrow(/OB3_ISSUER_DID, OB3_ISSUER_NAME, OB3_SIGNING_KEY_FILE, OB3_ENVIRONMENT, OB3_STATUS_URL, OB3_STATUS_FILE/)
  })

  it('valida DID e ambiente', () => {
    const base = {
      OB3_ISSUER_DID: config.issuerDid,
      OB3_ISSUER_NAME: 'Ente di prova',
      OB3_SIGNING_KEY_FILE: '/x.pem',
      OB3_ENVIRONMENT: 'test',
      OB3_STATUS_URL: 'https://badge.example.org/ob3/issuer/status/revocations.json',
      OB3_STATUS_FILE: '/tmp/revocations.json',
    }
    expect(loadOb3Config(base).environment).toBe('test')
    // marcatura di prova solo su richiesta esplicita, anche con il DID di collaudo
    expect(loadOb3Config(base).markTest).toBe(false)
    expect(loadOb3Config({ ...base, OB3_MARK_TEST: 'true' }).markTest).toBe(true)
    expect(() => loadOb3Config({ ...base, OB3_STATUS_URL: 'http://x/y' })).toThrow(/OB3_STATUS_URL/)
    expect(() => loadOb3Config({ ...base, OB3_ISSUER_DID: 'did:web:x#k' })).toThrow(/did:web/)
    expect(() => loadOb3Config({ ...base, OB3_ENVIRONMENT: 'prod' })).toThrow(/OB3_ENVIRONMENT/)
  })

  it('rifiuta input incompleti', () => {
    expect(() => buildOb3Credential({ ...sampleInput, credentialId: '7' }, config)).toThrow(/urn:uuid/)
    expect(() => buildOb3Credential({ ...sampleInput, recipientEmail: '' }, config)).toThrow(/email/)
    expect(() => buildOb3Credential(
      { ...sampleInput, achievement: { ...sampleInput.achievement, imageUrl: '/uploads/x.png' } }, config,
    )).toThrow(/https/)
  })
})

describe('utilità', () => {
  it('UUID v5 conforme a RFC 4122 (stesso risultato di Python uuid.uuid5)', () => {
    // python3 -c "import uuid;print(uuid.uuid5(uuid.NAMESPACE_URL,'https://www.python.org/'))"
    expect(uuidV5Urn('https://www.python.org/')).toBe('urn:uuid:5406f80d-92e9-51cd-a176-77445955e733')
    expect(achievementUrn(config.issuerDid, 1)).toBe(achievementUrn(config.issuerDid, '1'))
  })

  it('date al secondo in UTC', () => {
    expect(isoSeconds('2026-11-18T18:27:37.123+01:00')).toBe('2026-11-18T17:27:37Z')
  })
})
