// FORK: firma all'emissione e verifica del JWT salvato, con configurazione e
// chiave caricate una volta dall'ambiente del processo.

import { loadOb3Config, Ob3Config } from './config'
import { buildOb3Credential } from './credential'
import { loadSigningKey, Ob3SigningKey, sha256Hex, signOb3Credential, verifyOb3Jwt, Ob3VerifyResult } from './sign'

interface Runtime {
  config: Ob3Config
  key: Ob3SigningKey
}

let cached: Runtime | null = null

export function getOb3Runtime(env: Record<string, string | undefined> = process.env): Runtime {
  if (!cached) {
    const config = loadOb3Config(env)
    cached = { config, key: loadSigningKey(config.signingKeyFile) }
  }
  return cached
}

/** Solo per i test. */
export function resetOb3Runtime() {
  cached = null
}

export interface IssuanceInput {
  credentialId: string
  issuanceDate: Date
  expirationDate?: Date | string | null
  recipientEmail: string
  recipientName?: string // FORK
  personalId?: { type: 'national' | 'foreign', number: string, country?: string } // FORK
  name?: string
  description?: string
  achievementId: number | string
}

/**
 * Costruisce e firma la credenziale OB3 per una nuova emissione.
 * Rilegge l'achievement con criteri e immagine, per firmare i dati salvati.
 */
export async function signIssuance(strapi: any, input: IssuanceInput) {
  const { config, key } = getOb3Runtime()
  const achievement: any = await strapi.entityService.findOne('api::achievement.achievement', input.achievementId, {
    populate: ['criteria', 'image'],
  })
  if (!achievement) throw new Error('Achievement non trovato per la firma OB3')

  // Le immagini entrano nella credenziale solo se c'è una base pubblica
  // (OB3_IMAGE_BASE_URL): se /uploads non è pubblico, la credenziale resta senza immagine.
  const imageBase = process.env.OB3_IMAGE_BASE_URL?.replace(/\/+$/, '')
  const imageUrl = imageBase && achievement.image?.url
    ? (/^https:\/\//.test(achievement.image.url) ? achievement.image.url : `${imageBase}${achievement.image.url}`)
    : undefined

  const credential = buildOb3Credential({
    credentialId: input.credentialId,
    name: input.name,
    description: input.description,
    issuanceDate: input.issuanceDate,
    expirationDate: input.expirationDate,
    recipientEmail: input.recipientEmail,
    recipientName: input.recipientName,
    personalId: input.personalId,
    achievement: {
      id: achievement.id,
      name: achievement.name,
      description: achievement.description,
      criteriaNarrative: achievement.criteria?.narrative,
      imageUrl,
    },
  }, config)

  const { jwt, sha256 } = await signOb3Credential(credential, key)
  return { ob3Jwt: jwt, ob3Sha256: sha256 }
}

/** Verifica un JWT salvato con la chiave dell'emittente configurato, e la sua impronta. */
export async function verifyStoredOb3(jwt: string, expectedSha256?: string | null): Promise<Ob3VerifyResult> {
  if (expectedSha256 && sha256Hex(jwt) !== expectedSha256) {
    return { valid: false, reason: 'impronta sha256 diversa da quella registrata all\'emissione' }
  }
  const { config, key } = getOb3Runtime()
  return verifyOb3Jwt(jwt, { issuerDid: config.issuerDid, publicJwk: key.publicJwk })
}

export async function decodeOb3Jwt(jwt: string): Promise<Record<string, any>> {
  const { decodeJwt } = await import('jose')
  return decodeJwt(jwt) as Record<string, any>
}
