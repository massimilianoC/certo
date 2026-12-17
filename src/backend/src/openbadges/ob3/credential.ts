// FORK: costruzione del documento Open Badges 3.0 a partire dai dati CERTo.
// La forma riproduce la credenziale campione che ha passato il validatore 1EdTech
// con 0 errori (src/backend/src/openbadges/ob3/__tests__/fixtures/campione-ob3-rs256.jwt).

import { createHash, randomBytes } from 'node:crypto'
import type { Ob3Config } from './config'

export const OB3_CONTEXT = [
  'https://www.w3.org/ns/credentials/v2',
  'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
  'https://purl.imsglobal.org/spec/ob/v3p0/extensions.json',
]

export const OB3_SCHEMA = [
  {
    id: 'https://purl.imsglobal.org/spec/ob/v3p0/schema/json/ob_v3p0_achievementcredential_schema.json',
    type: '1EdTechJsonSchemaValidator2019',
  },
]

export const TEST_PREFIX = '[PROVA] '

export interface Ob3CredentialInput {
  credentialId: string // urn:uuid generato da CERTo
  name?: string
  description?: string
  issuanceDate: Date | string
  expirationDate?: Date | string | null
  recipientEmail: string
  /** FORK: nome e cognome del destinatario, in chiaro (IdentityObject 'name') */
  recipientName?: string
  /** FORK: identificativo personale, solo come hash con sale */
  personalId?: { type: 'national' | 'foreign', number: string, country?: string }
  achievement: {
    id: number | string // id interno CERTo, usato solo per derivare un URN stabile
    name: string
    description?: string
    criteriaNarrative?: string
    imageUrl?: string // URL assoluto https
  }
}

const UUID_RE = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const URL_NAMESPACE = '6ba7b8119dad11d180b400c04fd430c8' // RFC 4122, namespace URL

/** UUID v5 (RFC 4122) come urn:uuid: stabile per lo stesso nome. */
export function uuidV5Urn(name: string): string {
  const hash = createHash('sha1')
    .update(Buffer.from(URL_NAMESPACE, 'hex'))
    .update(name, 'utf8')
    .digest()
  const b = hash.subarray(0, 16)
  b[6] = (b[6] & 0x0f) | 0x50
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * Id dell'achievement. Le API CERTo non sono pubbliche, quindi niente URL
 * interni: un URN derivato da DID emittente e id CERTo, stabile nel tempo.
 */
export function achievementUrn(issuerDid: string, achievementId: number | string): string {
  return uuidV5Urn(`${issuerDid}/achievements/${achievementId}`)
}

/** ISO 8601 in UTC al secondo, come nel campione (es. 2026-11-18T17:27:37Z). */
export function isoSeconds(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) throw new Error(`Data non valida: ${value}`)
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/**
 * OB3 IdentityObject per l'email (specifica B.1.12 e 9.3): 'sha256$' + esadecimale di
 * sha256(email + sale). Sale casuale per credenziale: badge diversi della stessa
 * persona non sono collegabili dall'hash.
 */
export function emailIdentity(email: string, salt = randomBytes(16).toString('hex')) {
  const hash = createHash('sha256').update(`${email}${salt}`, 'utf8').digest('hex')
  return { type: 'IdentityObject', identityHash: `sha256$${hash}`, identityType: 'emailAddress', hashed: true, salt }
}

/** FORK: IdentityObject in chiaro con il nome del destinatario (identityType 'name'). */
export function nameIdentity(name: string) {
  return { type: 'IdentityObject', identityHash: name, identityType: 'name', hashed: false }
}

/**
 * FORK: IdentityObject con hash e sale dell'identificativo personale. Codice fiscale o
 * identificativo nazionale: 'nationalIdentityNumber'; documento estero: 'identifier'
 * (con il paese davanti, es. FR:12AB34567). Chi conosce il dato può verificare che il
 * badge sia di quella persona; dal badge il dato non si ricava.
 */
export function personalIdentity(id: { type: 'national' | 'foreign', number: string, country?: string }, salt = randomBytes(16).toString('hex')) {
  const value = id.type === 'foreign' && id.country ? `${id.country}:${id.number}` : id.number
  const hash = createHash('sha256').update(`${value}${salt}`, 'utf8').digest('hex')
  return { type: 'IdentityObject', identityHash: `sha256$${hash}`, identityType: id.type === 'national' ? 'nationalIdentityNumber' : 'identifier', hashed: true, salt }
}

export function buildOb3Credential(input: Ob3CredentialInput, config: Ob3Config, salt?: string): Record<string, any> {
  if (!UUID_RE.test(input.credentialId)) {
    throw new Error('credentialId deve essere un urn:uuid')
  }
  const email = input.recipientEmail?.trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    throw new Error('Destinatario senza email valida')
  }
  if (!input.achievement?.name?.trim()) {
    throw new Error('Achievement senza nome')
  }

  const prefix = config.markTest ? TEST_PREFIX : ''
  const name = prefix + (input.name?.trim() || input.achievement.name.trim())

  const issuer: Record<string, any> = {
    id: config.issuerDid,
    type: ['Profile'],
    name: config.issuerName,
  }
  if (config.issuerUrl) issuer.url = config.issuerUrl
  if (config.issuerEmail) issuer.email = config.issuerEmail

  const achievement: Record<string, any> = {
    id: achievementUrn(config.issuerDid, input.achievement.id),
    type: ['Achievement'],
    name: input.achievement.name.trim(),
    description: input.achievement.description?.trim() || input.achievement.name.trim(),
    criteria: {
      narrative: input.achievement.criteriaNarrative?.trim() || 'Criteri non specificati.',
    },
  }
  if (input.achievement.imageUrl) {
    if (!/^https:\/\//.test(input.achievement.imageUrl)) {
      throw new Error('L\'immagine dell\'achievement deve avere un URL https assoluto')
    }
    achievement.image = { id: input.achievement.imageUrl, type: 'Image' }
  }

  const credential: Record<string, any> = {
    '@context': OB3_CONTEXT,
    id: input.credentialId,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    name,
  }
  if (input.description?.trim()) credential.description = input.description.trim()
  credential.issuer = issuer
  credential.validFrom = isoSeconds(input.issuanceDate)
  if (input.expirationDate) credential.validUntil = isoSeconds(input.expirationDate)
  // FORK: oltre all'email (hash) il nome in chiaro e l'identificativo personale (hash):
  // senza il nome il badge non diceva a chi era stato conferito.
  const extra: Record<string, any>[] = []
  const recipientName = input.recipientName?.replace(/\s+/g, ' ').trim()
  if (recipientName) extra.push(nameIdentity(recipientName))
  if (input.personalId?.number) extra.push(personalIdentity(input.personalId))
  credential.credentialSubject = config.recipientHash
    ? { type: ['AchievementSubject'], achievement, identifier: [emailIdentity(email, salt), ...extra] }
    : { type: ['AchievementSubject'], achievement, id: `mailto:${email}`, ...(extra.length ? { identifier: extra } : {}) }
  credential.credentialSchema = OB3_SCHEMA
  // Revoca interoperabile: 1EdTech Revocation List Status Method. Fa parte della
  // firma: una credenziale emessa senza credentialStatus non diventa revocabile dopo.
  if (config.statusUrl) {
    credential.credentialStatus = { id: config.statusUrl, type: '1EdTechRevocationList' }
  }
  return credential
}
