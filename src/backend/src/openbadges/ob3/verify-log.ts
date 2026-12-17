// FORK: registro JSON di ogni verifica (riuscita o fallita) nel log del backend
// (journald). Niente contenuto della credenziale né IP del richiedente: il JWT
// contiene l'email del destinatario. Si registrano id, emittente, formato,
// esito, controlli e impronta del file caricato.

import { createHash } from 'node:crypto'

export interface VerifyLogEntry {
  endpoint: string
  credentialId?: string
  issuer?: string
  source?: string
  via?: string
  inputSha256?: string
  verified: boolean
  checks?: Array<{ check: string, result: string, message?: string | null }>
}

export const sha256Hex = (b: Buffer) => createHash('sha256').update(b).digest('hex')

export function logVerification(strapi: any, entry: VerifyLogEntry) {
  const record = {
    event: 'ob3.verification',
    at: new Date().toISOString(),
    ...entry,
    failed: (entry.checks || []).filter(c => c.result === 'error').map(c => `${c.check}: ${c.message ?? ''}`.trim()),
  }
  const line = `[ob3-verify] ${JSON.stringify(record)}`
  if (entry.verified) strapi.log.info(line)
  else strapi.log.warn(line)
}
