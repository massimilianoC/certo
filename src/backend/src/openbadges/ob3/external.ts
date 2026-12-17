// FORK: verifica di una credenziale OB3 in forma VC-JWT emessa da chiunque
// (anche da enti terzi), risolvendo la chiave dal did:web dell'emittente.
// Non usa la jwk dell'header come fonte di fiducia: deve coincidere con una
// chiave pubblicata nel documento DID.

import { DidWebDocument, didWebDocumentUrl, resolveDidWeb } from '../../utils/did-web'
import { safeFetchJson } from '../../utils/safe-fetch' // FORK: SSRF, redirect, tetto di byte

const ALLOWED_ALGS = ['RS256', 'ES256', 'EdDSA']
const COMPACT_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

export interface ExternalCheck {
  check: string
  result: 'success' | 'error' | 'warning'
  message?: string
}

export interface ExternalJwtResult {
  verified: boolean
  format: 'VC-JWT'
  issuer?: string
  // FORK (F-07): dominio verificato dal did:web e se l'emittente è questo servizio.
  // Il nome in issuer.name è dichiarato dall'emittente stesso: non prova nulla.
  issuerDomain?: string
  ownIssuer?: boolean
  checks: ExternalCheck[]
  credential?: Record<string, any>
}

/** FORK (F-07): host del did:web (did:web:host%3Aporta:percorso → host:porta). */
export function didWebDomain(did: string): string | undefined {
  if (typeof did !== 'string' || !did.startsWith('did:web:')) return undefined
  const host = did.slice('did:web:'.length).split(':', 1)[0]
  try {
    return decodeURIComponent(host).toLowerCase() || undefined
  } catch {
    return undefined
  }
}

/** FORK (F-07): l'emittente è quello configurato per questo servizio (OB3_ISSUER_DID). */
export function isOwnIssuer(did: string | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const own = env.OB3_ISSUER_DID?.trim()
  return !!own && !!did && did === own
}

export function looksLikeCompactJwt(value: unknown): value is string {
  return typeof value === 'string' && value.length < 200_000 && COMPACT_JWT.test(value.trim())
}

/** Rifiuta host che puntano alla rete interna (richiesta anonima → fetch lato server). */
export function assertPublicDidWebHost(did: string) {
  const url = new URL(didWebDocumentUrl(did))
  const host = url.hostname.toLowerCase()
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[')
  if (isIp || host === 'localhost' || !host.includes('.') || /\.(local|internal|localhost|lan|home)$/.test(host) || url.port) {
    throw new Error('did:web con host non pubblico')
  }
}

function methodsOf(doc: DidWebDocument): Array<Record<string, any>> {
  const vm = doc.verificationMethod
  return (Array.isArray(vm) ? vm : vm ? [vm] : []) as Array<Record<string, any>>
}

function assertionIds(doc: DidWebDocument): Set<string> | null {
  const am = (doc as any).assertionMethod
  if (!Array.isArray(am)) return null
  return new Set(am.map((m: any) => (typeof m === 'string' ? m : m?.id)).filter(Boolean))
}

function sameJwk(a: any, b: any) {
  if (!a || !b || a.kty !== b.kty) return false
  if (a.kty === 'RSA') return a.n === b.n && a.e === b.e
  if (a.kty === 'OKP' || a.kty === 'EC') return a.crv === b.crv && a.x === b.x && (a.y ?? null) === (b.y ?? null)
  return false
}

/** Lista 1EdTechRevocationList dall'URL dichiarato (https, host pubblico, max 256 KB). */
export async function fetchRevocationList(url: string): Promise<any> {
  // FORK: https/443, DNS verificato (nessun indirizzo non pubblico), nessun redirect,
  // timeout 5 s, corpo max 256 KB in streaming, errori generici (dettaglio nel log).
  return safeFetchJson(url, { errorMessage: 'Lista di revoca non raggiungibile', headers: { Accept: 'application/json' } })
}

export type StatusOutcome = { revoked: boolean | null, check: ExternalCheck }

export async function checkCredentialStatus(
  claims: any,
  fetchList: (url: string) => Promise<any> = fetchRevocationList,
): Promise<StatusOutcome> {
  const status = claims.credentialStatus
  if (!status) return { revoked: null, check: { check: 'status', result: 'success', message: 'Nessuno stato di revoca dichiarato' } }
  if (status.type !== '1EdTechRevocationList' || typeof status.id !== 'string') {
    return { revoked: null, check: { check: 'status', result: 'warning', message: `Metodo di stato non supportato: ${status.type}` } }
  }
  try {
    const list = await fetchList(status.id)
    // entrambe le chiavi usate dalla specifica 1EdTech (singolare nel modello dati, plurale nell'esempio)
    const entries: any[] = [
      ...(Array.isArray(list?.revokedCredential) ? list.revokedCredential : []),
      ...(Array.isArray(list?.revokedCredentials) ? list.revokedCredentials : []),
    ]
    const hit = entries.find(e => e?.id === claims.id)
    const revoked = !!hit && hit.revoked !== false && hit.revoked !== 'false'
    return revoked
      ? { revoked: true, check: { check: 'status', result: 'error', message: 'Credenziale revocata dall\'emittente' } }
      : { revoked: false, check: { check: 'status', result: 'success', message: 'Non revocata (lista di revoca dell\'emittente)' } }
  } catch (error) {
    return { revoked: null, check: { check: 'status', result: 'warning', message: 'Lista di revoca non raggiungibile' } } // FORK: niente dettagli dell'errore al chiamante
  }
}

export async function verifyExternalJwt(
  jwt: string,
  resolver: (did: string) => Promise<DidWebDocument> = resolveDidWeb,
  fetchList: (url: string) => Promise<any> = fetchRevocationList,
): Promise<ExternalJwtResult> {
  const checks: ExternalCheck[] = []
  const fail = (check: string, message: string, extra: Partial<ExternalJwtResult> = {}): ExternalJwtResult => {
    checks.push({ check, result: 'error', message })
    return { verified: false, format: 'VC-JWT', checks, ...extra }
  }

  const { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } = await import('jose')
  let header: any
  let claims: any
  try {
    header = decodeProtectedHeader(jwt.trim())
    claims = decodeJwt(jwt.trim())
  } catch {
    return fail('format', 'Non è un JWT compatto leggibile')
  }

  if (!ALLOWED_ALGS.includes(header.alg)) return fail('algorithm', `Algoritmo non supportato: ${header.alg}`)
  const types: unknown = claims.type
  if (!Array.isArray(types) || !types.includes('VerifiableCredential')) {
    return fail('format', 'Il payload non è una Verifiable Credential')
  }

  // FORK (F-18): kid e iss non stringa davano un errore 500 invece di un esito negativo
  if (header.kid !== undefined && typeof header.kid !== 'string') return fail('format', 'Intestazione JWT non valida (kid)')
  if (claims.iss !== undefined && typeof claims.iss !== 'string') return fail('format', 'Claim iss non valido')
  const iss: string | undefined = claims.iss
  const issuerId = typeof claims.issuer === 'string' ? claims.issuer : claims.issuer?.id
  if (!iss || issuerId !== iss) return fail('issuer', 'iss e issuer.id mancano o non coincidono', { issuer: typeof issuerId === 'string' ? issuerId : undefined })
  if (!iss.startsWith('did:web:')) return fail('issuer', 'Emittente non did:web: chiave non risolvibile', { issuer: iss })

  let doc: DidWebDocument
  try {
    assertPublicDidWebHost(iss)
    doc = await resolver(iss)
  } catch (error) {
    // FORK: messaggio generico; il dettaglio (status, byte, DNS) è già nel log
    const message = (error as Error).message === 'did:web con host non pubblico' ? 'did:web con host non pubblico' : 'Documento DID non raggiungibile'
    return fail('did', message, { issuer: iss })
  }
  if (doc.id && doc.id !== iss) return fail('did', 'Il documento DID dichiara un altro id', { issuer: iss })
  checks.push({ check: 'did', result: 'success' })

  const allowed = assertionIds(doc)
  const candidates = methodsOf(doc).filter(m => m.publicKeyJwk && (!allowed || allowed.has(m.id)))
  const matching = header.kid
    ? candidates.filter(m => m.id === header.kid || m.id === `${iss}${header.kid.startsWith('#') ? '' : '#'}${header.kid}`)
    : header.jwk
      ? candidates.filter(m => sameJwk(m.publicKeyJwk, header.jwk))
      : candidates
  if (matching.length === 0) return fail('key', 'Nessuna chiave dell\'emittente corrisponde alla firma', { issuer: iss })

  for (const method of matching) {
    try {
      const key = await importJWK(method.publicKeyJwk, header.alg)
      const { payload } = await jwtVerify(jwt.trim(), key, { algorithms: [header.alg], issuer: iss })
      if (payload.jti && claims.id && payload.jti !== claims.id) {
        return fail('format', 'jti diverso da id', { issuer: iss })
      }
      checks.push({ check: 'signature', result: 'success' })
      // FORK (F-13): senza exp, la scadenza dichiarata in validUntil (o expirationDate) vale lo stesso
      const until = claims.validUntil ?? claims.expirationDate
      if (payload.exp === undefined && typeof until === 'string' && !Number.isNaN(Date.parse(until)) && Date.parse(until) < Date.now()) {
        return fail('expiration', 'Credenziale scaduta', { issuer: iss, issuerDomain: didWebDomain(iss), ownIssuer: isOwnIssuer(iss) })
      }
      const status = await checkCredentialStatus(claims, fetchList)
      checks.push(status.check)
      return {
        verified: status.revoked !== true,
        format: 'VC-JWT',
        issuer: iss,
        issuerDomain: didWebDomain(iss),
        ownIssuer: isOwnIssuer(iss),
        checks,
        credential: payload as Record<string, any>,
      }
    } catch (error) {
      const name = (error as Error & { code?: string }).code || (error as Error).name
      if (name === 'ERR_JWT_EXPIRED') return fail('expiration', 'Credenziale scaduta', { issuer: iss })
      if (name === 'ERR_JWT_CLAIM_VALIDATION_FAILED') return fail('validity', 'Credenziale non ancora valida o claim non validi', { issuer: iss })
      // firma non valida con questa chiave: provare la successiva
    }
  }
  return fail('signature', 'Firma non valida', { issuer: iss })
}
