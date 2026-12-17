// FORK: verifica di un file caricato (JWT, JSON, PNG, SVG, PDF, ZIP).
// JWT: firma con la chiave pubblicata nel did:web dell'emittente e stato di revoca.
// JSON senza firma (credential.json del kit): vale solo se è identico al payload
// della credenziale firmata registrata dal servizio con lo stesso id.

import { isDeepStrictEqual } from 'node:util'
import { verifyExternalJwt, ExternalJwtResult, isOwnIssuer } from '../ob3/external'
import { sha256Hex } from '../ob3/sign'
import { decodeOb3Jwt } from '../ob3/runtime'
import { extractCredential, Source } from './extract'
import { safeMessage } from '../safe-error'

export type FileVerification = (ExternalJwtResult | { verified: false, checks: any[], format?: string }) & { source?: Source, via?: string }

export const EMBEDDED_PROOF_MESSAGE = 'Credenziale JSON con firma incorporata: formato non verificabile. Usa credential.jwt o badge.png'

export function embeddedProofRejected(tag: Record<string, unknown> = {}): FileVerification {
  return { verified: false, ...tag, checks: [{ check: 'format', result: 'error', message: EMBEDDED_PROOF_MESSAGE }] }
}

/**
 * FORK (F-08, F-13): una credenziale che dichiara come emittente questo servizio vale
 * solo se il servizio l'ha davvero emessa (stesso id e stessa impronta del JWT
 * registrato), così una chiave trapelata non basta a ingannare il portale; e lo
 * stato di revoca si legge dal registro, non solo dalla lista pubblicata.
 */
export async function confirmOwnCredential(strapi: any, jwt: string, result: ExternalJwtResult): Promise<ExternalJwtResult> {
  if (!result.verified || !isOwnIssuer(result.issuer)) return result
  const id = result.credential?.id ?? result.credential?.jti
  const row = typeof id === 'string'
    ? await strapi.db.query('api::credential.credential').findOne({ where: { credentialId: id }, select: ['ob3Sha256', 'revoked'] })
    : null
  if (!row || !row.ob3Sha256 || row.ob3Sha256 !== sha256Hex(jwt.trim())) {
    return { ...result, verified: false, checks: [...result.checks, { check: 'registry', result: 'error', message: 'Firma valida, ma la credenziale non risulta emessa da questo servizio' }] }
  }
  if (row.revoked) {
    return { ...result, verified: false, checks: [...result.checks.filter(c => c.check !== 'status'), { check: 'status', result: 'error', message: 'Credenziale revocata dall\'emittente' }] }
  }
  return { ...result, checks: [...result.checks, { check: 'registry', result: 'success', message: 'Credenziale registrata dal servizio' }] }
}

export async function verifyUploadedFile(strapi: any, buf: Buffer): Promise<FileVerification> {
  let extracted
  try {
    extracted = await extractCredential(buf)
  } catch (error) {
    return { verified: false, checks: [{ check: 'format', result: 'error', message: safeMessage(error, 'File non riconosciuto') }] }
  }
  const tag = { source: extracted.source, via: extracted.via }

  if (extracted.jwt) return { ...(await confirmOwnCredential(strapi, extracted.jwt, await verifyExternalJwt(extracted.jwt))), ...tag }

  const json = extracted.json
  // FORK (F-02): la firma incorporata nel JSON non è legata all'emittente (la chiave
  // arriva da proof.verificationMethod): mai "verificata", vale solo il VC-JWT.
  if (json?.proof) return embeddedProofRejected(tag)
  if (typeof json?.id === 'string') {
    const row = await strapi.db.query('api::credential.credential').findOne({ where: { credentialId: json.id }, select: ['ob3Jwt'] })
    if (row?.ob3Jwt && isDeepStrictEqual(await decodeOb3Jwt(row.ob3Jwt), json)) {
      const result = await confirmOwnCredential(strapi, row.ob3Jwt, await verifyExternalJwt(row.ob3Jwt)) // FORK (F-13): revoca dal registro
      result.checks.unshift({ check: 'json', result: 'success', message: 'JSON identico alla credenziale firmata registrata dal servizio' })
      return { ...result, ...tag }
    }
  }
  return {
    verified: false,
    ...tag,
    checks: [{ check: 'json', result: 'error', message: 'JSON senza firma e non corrispondente a una credenziale firmata dal servizio: usa credential.jwt o badge.png' }],
  }
}
