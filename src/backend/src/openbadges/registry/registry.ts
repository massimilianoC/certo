// FORK: registro delle credenziali emesse dai profili dell'operatore, in CSV
// (separatore ';' e BOM, come il CSV dei destinatari: si apre in Excel).
// Serve come verbale di un corso o di un'attività: chi, cosa, quando, stato,
// esito dell'email, operatore che ha emesso.

import { personalIdLabel, personalIdSettings } from '../identity/personal-id'

export const REGISTRY_COLUMNS = [
  'Identificativo', 'Badge', 'Destinatario', 'Cognome', 'Nome', 'Identificativo personale', 'Email destinatario', 'Emessa il', 'Scadenza',
  'Stato', 'Motivo della revoca', 'Email di emissione', 'Email inviata il', 'Emessa da', 'Link di verifica',
] as const

/** Cella CSV: virgolette raddoppiate e niente formule (CSV injection). */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// FORK: identificativo personale con il tipo (es. "Codice fiscale RSSMRA…", "Documento (FR) 12AB…")
function personalIdCell(r: any): string {
  if (!r.recipientIdNumber) return ''
  return `${personalIdLabel({ type: r.recipientIdType, number: r.recipientIdNumber, country: r.recipientIdCountry || undefined }, personalIdSettings())} ${r.recipientIdNumber}`
}

const day = (v: unknown) => (v ? new Date(v as any).toISOString().slice(0, 10) : '')

export function credentialStatus(row: { revoked?: boolean, expirationDate?: string | Date | null }, now = new Date()): string {
  if (row.revoked) return 'revocata'
  if (row.expirationDate && new Date(row.expirationDate) < now) return 'scaduta'
  return 'valida'
}

export async function buildRegistryCsv(strapi: any, userId: number, opts: { achievementId?: number, frontendUrl?: string, now?: Date } = {}): Promise<string> {
  const profileIds: number[] = await strapi.service('api::profile.multi-tenancy').getUserProfileIds(userId)
  const rows: any[] = profileIds.length
    ? await strapi.db.query('api::credential.credential').findMany({
        where: { issuer: { id: { $in: profileIds } }, ...(opts.achievementId ? { achievement: { id: opts.achievementId } } : {}) },
        populate: { recipient: { select: ['name', 'email'] } },
        orderBy: { issuanceDate: 'asc' },
      })
    : []

  const audits: any[] = rows.length
    ? await strapi.db.query('api::audit-log-entry.audit-log-entry').findMany({
        where: { action: 'credential.issue', entityId: { $in: rows.map(r => String(r.id)) } },
        select: ['entityId', 'actorId'],
      })
    : []
  const actorByRow = new Map(audits.map(a => [String(a.entityId), a.actorId]))
  const actorIds = [...new Set(audits.map(a => a.actorId).filter(Boolean))]
  const users: any[] = actorIds.length
    ? await strapi.db.query('plugin::users-permissions.user').findMany({ where: { id: { $in: actorIds } }, select: ['id', 'username'] })
    : []
  const userName = new Map(users.map(u => [u.id, u.username]))

  const base = (opts.frontendUrl || '').replace(/\/+$/, '')
  const lines = [REGISTRY_COLUMNS.join(';')]
  for (const r of rows) {
    const actor = actorByRow.get(String(r.id))
    lines.push([
      r.credentialId,
      r.name,
      r.recipientName || r.recipient?.name,
      r.recipientFamilyName,
      r.recipientGivenName,
      personalIdCell(r),
      r.recipientEmail || r.recipient?.email,
      day(r.issuanceDate),
      day(r.expirationDate),
      credentialStatus(r, opts.now),
      r.revoked ? r.revocationReason : '',
      r.emailStatus,
      r.emailSentAt ? new Date(r.emailSentAt).toISOString() : '',
      actor ? (userName.get(actor) ?? `utente ${actor}`) : '',
      base && r.credentialId ? `${base}/credentials/${encodeURIComponent(r.credentialId)}` : '',
    ].map(csvCell).join(';'))
  }
  return `﻿${lines.join('\r\n')}\r\n`
}
