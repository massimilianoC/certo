// FORK: firma VC-JWT RS256 delle credenziali OB3 e verifica del JWT salvato.
// Header come nel campione validato: alg RS256, typ JWT, jwk pubblico incorporato.

import { createHash, createPrivateKey, createPublicKey, KeyObject } from 'node:crypto'
import { readFileSync } from 'node:fs'

export interface Ob3SigningKey {
  privateKey: KeyObject
  publicJwk: { kty: 'RSA'; n: string; e: string; key_ops: ['verify'] }
}

export interface Ob3SignedCredential {
  jwt: string
  sha256: string
}

const MIN_RSA_BITS = 2048

export function parseSigningKey(pem: string): Ob3SigningKey {
  const privateKey = createPrivateKey(pem) // PKCS#1 o PKCS#8
  if (privateKey.asymmetricKeyType !== 'rsa') {
    throw new Error('La chiave di firma OB3 deve essere RSA (il validatore accetta solo RS256)')
  }
  const bits = privateKey.asymmetricKeyDetails?.modulusLength ?? 0
  if (bits < MIN_RSA_BITS) {
    throw new Error(`Chiave RSA troppo corta: ${bits} bit, minimo ${MIN_RSA_BITS}`)
  }
  const jwk = createPublicKey(privateKey).export({ format: 'jwk' }) as { n: string; e: string }
  return { privateKey, publicJwk: { kty: 'RSA', n: jwk.n, e: jwk.e, key_ops: ['verify'] } }
}

export function loadSigningKey(file: string): Ob3SigningKey {
  let pem: string
  try {
    pem = readFileSync(file, 'utf8')
  } catch (error) {
    // Niente contenuto nel messaggio: solo il percorso e il codice di errore.
    throw new Error(`Chiave di firma OB3 non leggibile (${file}): ${(error as NodeJS.ErrnoException).code ?? 'errore'}`)
  }
  return parseSigningKey(pem)
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/** Claim JWT del profilo VC-JWT OB 3.0, come nel campione validato. */
export function jwtClaims(credential: Record<string, any>): Record<string, any> {
  const issuerId = typeof credential.issuer === 'string' ? credential.issuer : credential.issuer?.id
  const subjectId = credential.credentialSubject?.id
  const hasIdentifier = Array.isArray(credential.credentialSubject?.identifier) && credential.credentialSubject.identifier.length > 0
  if (!issuerId || (!subjectId && !hasIdentifier) || !credential.id || !credential.validFrom) {
    throw new Error('Credenziale incompleta: servono id, issuer.id, credentialSubject.id o identifier, validFrom')
  }
  const claims: Record<string, any> = {
    ...credential,
    iss: issuerId,
    // sub solo se c'è credentialSubject.id (VC-JWT); con IdentityObject non c'è
    ...(subjectId ? { sub: subjectId } : {}),
    jti: credential.id,
    nbf: Math.floor(new Date(credential.validFrom).getTime() / 1000),
  }
  if (credential.validUntil) {
    claims.exp = Math.floor(new Date(credential.validUntil).getTime() / 1000)
  }
  return claims
}

export async function signOb3Credential(
  credential: Record<string, any>,
  key: Ob3SigningKey,
): Promise<Ob3SignedCredential> {
  const { SignJWT } = await import('jose')
  const jwt = await new SignJWT(jwtClaims(credential))
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT', jwk: key.publicJwk })
    .sign(key.privateKey)
  return { jwt, sha256: sha256Hex(jwt) }
}

export interface Ob3VerifyResult {
  valid: boolean
  credential?: Record<string, any>
  reason?: string
}

/**
 * Verifica un JWT salvato con la chiave pubblica attesa (quella in did.json),
 * non con la jwk dell'header: l'header è solo un suggerimento e deve coincidere.
 */
export async function verifyOb3Jwt(
  jwt: string,
  expected: { issuerDid: string; publicJwk: { n: string; e: string } },
): Promise<Ob3VerifyResult> {
  const { jwtVerify, decodeProtectedHeader, importJWK } = await import('jose')
  try {
    const header = decodeProtectedHeader(jwt)
    if (header.alg !== 'RS256') return { valid: false, reason: 'alg non RS256' }
    const hjwk = header.jwk as { n?: string; e?: string } | undefined
    if (hjwk && (hjwk.n !== expected.publicJwk.n || hjwk.e !== expected.publicJwk.e)) {
      return { valid: false, reason: 'la chiave nell\'header non è quella dell\'emittente' }
    }
    const key = await importJWK({ kty: 'RSA', n: expected.publicJwk.n, e: expected.publicJwk.e }, 'RS256')
    const { payload } = await jwtVerify(jwt, key, { algorithms: ['RS256'], issuer: expected.issuerDid })
    const issuerId = typeof payload.issuer === 'string' ? payload.issuer : (payload.issuer as any)?.id
    if (issuerId !== expected.issuerDid) return { valid: false, reason: 'issuer diverso da iss' }
    if (payload.jti !== payload.id) return { valid: false, reason: 'jti diverso da id' }
    return { valid: true, credential: payload as Record<string, any> }
  } catch (error) {
    return { valid: false, reason: (error as Error).name || 'firma non valida' }
  }
}
