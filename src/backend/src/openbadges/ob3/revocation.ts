// FORK: pubblicazione della 1EdTech Revocation List (file statico servito dal proxy
// su OB3_STATUS_URL, sola lettura pubblica). Il database CERTo resta la fonte
// di verità: il file si rigenera per intero a ogni revoca e all'avvio.
// Il motivo della revoca si pubblica (revocationReason, facoltativo nella specifica):
// il modulo di revoca avvisa l'operatore che è pubblico e non deve contenere dati personali.

import { chmodSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { getOb3Runtime } from './runtime'

export interface RevocationList {
  id: string
  issuer: string
  revokedCredential: RevokedEntry[]
  revokedCredentials: RevokedEntry[]
}

export interface RevokedEntry {
  id: string
  revoked: boolean
  revocationReason?: string
}

export interface RevokedInput {
  id: string
  reason?: string | null
}

/**
 * La specifica 1EdTech è incoerente: il modello dati chiama l'elenco
 * "revokedCredential" (ed è la chiave letta dal validatore ufficiale,
 * RevocationListProbe), il testo e l'esempio "revokedCredentials".
 * Si pubblica lo stesso elenco con entrambe le chiavi.
 */
export function buildRevocationList(statusUrl: string, issuerDid: string, revoked: Array<string | RevokedInput>): RevocationList {
  const byId = new Map<string, RevokedInput>()
  for (const r of revoked) {
    const item = typeof r === 'string' ? { id: r } : r
    byId.set(item.id, item)
  }
  const entries: RevokedEntry[] = [...byId.keys()].sort().map((id) => {
    const reason = String(byId.get(id)!.reason || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    return reason ? { id, revoked: true, revocationReason: reason } : { id, revoked: true }
  })
  return { id: statusUrl, issuer: issuerDid, revokedCredential: entries, revokedCredentials: entries }
}

/** Scrittura atomica: file temporaneo nella stessa cartella, poi rename. */
export function writeAtomically(file: string, content: string) {
  const tmp = join(dirname(file), `.${basename(file)}.tmp-${process.pid}-${Date.now()}`)
  try {
    writeFileSync(tmp, content)
    // Con una umask restrittiva del servizio (es. systemd UMask=0077) senza chmod il proxy non legge il file
    chmodSync(tmp, 0o644)
    renameSync(tmp, file)
  } catch (error) {
    try { unlinkSync(tmp) } catch {}
    throw error
  }
}

export async function publishRevocationList(strapi: any): Promise<RevocationList> {
  const { config } = getOb3Runtime()
  const { decodeJwt } = await import('jose')
  const rows: any[] = await strapi.db.query('api::credential.credential').findMany({
    where: { revoked: true, ob3Jwt: { $notNull: true } },
    select: ['credentialId', 'ob3Jwt', 'revocationReason'],
  })
  // Solo le credenziali firmate con l'emittente configurato (se il DID cambia, le vecchie restano fuori)
  const ids = rows
    .filter(r => { try { return decodeJwt(r.ob3Jwt).iss === config.issuerDid } catch { return false } })
    .map(r => ({ id: r.credentialId, reason: r.revocationReason }))
  const list = buildRevocationList(config.statusUrl!, config.issuerDid, ids)
  writeAtomically(config.statusFile!, `${JSON.stringify(list, null, 2)}\n`)
  return list
}
