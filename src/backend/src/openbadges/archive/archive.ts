// FORK: archivio di processo delle credenziali (docs/archivio.md).
//
// Per ogni emissione un pacchetto ZIP immutabile con credenziale firmata, attestato,
// badge, metadati (chi, cosa, quando, esito dell'email), verbale leggibile e
// manifesto delle impronte; per ogni revoca un pacchetto evento separato, senza
// toccare l'originale. Ogni pacchetto è annotato in index.jsonl (solo aggiunte).
//
// L'archivio non blocca mai l'emissione: si scrive dopo, e un recupero periodico
// crea i pacchetti mancanti (anche per le credenziali emesse prima dell'archivio).
// Senza OB3_ARCHIVE_DIR l'archivio è spento.

import { createHash, randomBytes } from 'node:crypto'
import { promises as fs, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { decodeOb3Jwt } from '../ob3/runtime'
import { buildKit } from '../kit/kit'
import { createZip } from '../kit/zip'
import { serviceIdentity } from '../identity'

export type ArchiveEvent = 'emissione' | 'revoca'
export type ArchiveOutcome = 'created' | 'exists' | 'disabled' | 'skipped'

const UUID_RE = /^urn:uuid:([0-9a-f-]{36})$/i
const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

export function archiveDir(env: Record<string, string | undefined> = process.env): string | null {
  const dir = env.OB3_ARCHIVE_DIR?.trim()
  return dir ? dir : null
}

/** Nome della release dal percorso di lavoro (…/releases/<nome>/…), se c'è. */
export function releaseName(cwd = process.cwd()): string | null {
  try {
    const real = realpathSync(cwd)
    return /\/releases\/([^/]+)/.exec(real)?.[1] ?? null
  } catch {
    return null
  }
}

/** Percorso relativo del pacchetto: AAAA/MM/<uuid>.zip, revoca accanto all'originale. */
export function packagePath(credentialId: string, issuanceDate: string | Date | null | undefined, event: ArchiveEvent): string {
  const uuid = UUID_RE.exec(String(credentialId))?.[1]?.toLowerCase()
  if (!uuid) throw new Error('Identificativo della credenziale non archiviabile')
  const d = new Date(issuanceDate ?? Date.now())
  const date = Number.isNaN(d.getTime()) ? new Date() : d
  const yyyy = String(date.getUTCFullYear())
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  return join(yyyy, mm, event === 'emissione' ? `${uuid}.zip` : `${uuid}-revoca.zip`)
}

async function loadRow(strapi: any, credentialId: string) {
  return strapi.db.query('api::credential.credential').findOne({
    where: { credentialId },
    populate: { achievement: true, issuer: true, recipient: true },
  })
}

async function auditEntry(strapi: any, action: string, rowId: number) {
  try {
    return await strapi.db.query('api::audit-log-entry.audit-log-entry').findOne({
      where: { action, entityId: String(rowId) },
      orderBy: { id: 'desc' },
    })
  } catch {
    return null
  }
}

async function operator(strapi: any, userId: number | null | undefined) {
  if (!userId) return null
  try {
    const user = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { id: userId }, select: ['id', 'username', 'email'] })
    return user ? { id: user.id, username: user.username ?? null, email: user.email ?? null } : { id: userId, username: null, email: null }
  } catch {
    return { id: userId, username: null, email: null }
  }
}

const iso = (v: unknown) => (v ? new Date(v as any).toISOString() : null)

function verbale(lines: Array<[string, unknown]>, title: string): string {
  const width = Math.max(...lines.map(([k]) => k.length))
  const body = lines.map(([k, v]) => `${k.padEnd(width)}  ${v === null || v === undefined || v === '' ? '—' : String(v)}`).join('\n')
  return `${title}\n${'='.repeat(title.length)}\n\n${body}\n`
}

/** Scrive il file senza mai sovrascrivere: link atomico da un temporaneo nella stessa cartella. */
async function writeOnce(root: string, rel: string, data: Buffer): Promise<boolean> {
  const final = join(root, rel)
  const dir = join(final, '..')
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  const tmp = join(dir, `.tmp-${randomBytes(8).toString('hex')}`)
  await fs.writeFile(tmp, data, { mode: 0o600, flag: 'wx' })
  try {
    await fs.link(tmp, final)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  } finally {
    await fs.unlink(tmp).catch(() => undefined)
  }
}

async function appendIndex(root: string, entry: Record<string, unknown>) {
  await fs.appendFile(join(root, 'index.jsonl'), `${JSON.stringify(entry)}\n`, { mode: 0o600 })
}

function zipWithManifest(files: Array<{ name: string, data: Buffer }>, now: Date): Buffer {
  const manifest = files.map(f => `${sha256(f.data)}  ${f.name}`).join('\n') + '\n'
  return createZip([...files, { name: 'manifest.sha256', data: Buffer.from(manifest, 'utf8') }], now)
}

export async function archiveExists(root: string, rel: string): Promise<boolean> {
  try {
    await fs.access(join(root, rel))
    return true
  } catch {
    return false
  }
}

export async function archiveIssuance(strapi: any, credentialId: string, now = new Date(), root = archiveDir()): Promise<ArchiveOutcome> {
  if (!root) return 'disabled'
  const row = await loadRow(strapi, credentialId)
  if (!row?.ob3Jwt) return 'skipped'
  const rel = packagePath(row.credentialId, row.issuanceDate, 'emissione')
  if (await archiveExists(root, rel)) return 'exists'

  const payload = await decodeOb3Jwt(row.ob3Jwt)
  const kit = await buildKit(strapi, row.credentialId, now, { allowRevoked: true })
  const audit = await auditEntry(strapi, 'credential.issue', row.id)
  const op = await operator(strapi, audit?.actorId)
  const meta = {
    evento: 'emissione',
    archiviatoIl: now.toISOString(),
    servizio: { nome: serviceIdentity().serviceName, release: releaseName() },
    credenziale: {
      credentialId: row.credentialId,
      nome: row.name,
      emessaIl: iso(row.issuanceDate),
      scadenza: iso(row.expirationDate),
      revocata: !!row.revoked,
      ob3Sha256: row.ob3Sha256,
      statusListIndex: row.statusListIndex ?? null,
      emittenteDid: typeof payload.issuer === 'object' ? payload.issuer.id : payload.issuer,
    },
    achievement: row.achievement ? { id: row.achievement.id, nome: row.achievement.name ?? null } : null,
    profiloEmittente: row.issuer ? { id: row.issuer.id, nome: row.issuer.name ?? null } : null,
    destinatario: {
      nome: row.recipientName || row.recipient?.name || null,
      cognome: row.recipientFamilyName || null,
      nomeProprio: row.recipientGivenName || null,
      identificativo: row.recipientIdNumber ? { tipo: row.recipientIdType, numero: row.recipientIdNumber, paese: row.recipientIdCountry || null } : null,
      email: row.recipientEmail || row.recipient?.email || null,
      profiloId: row.recipient?.id ?? null,
    },
    email: { esito: row.emailStatus ?? null, inviataIl: iso(row.emailSentAt), errore: row.emailError ?? null },
    operatore: op,
    registro: audit ? { id: audit.id, azione: audit.action, il: iso(audit.createdAt) } : null,
  }
  const text = verbale([
    ['Credenziale', row.credentialId],
    ['Badge', row.name],
    ['Emessa il', meta.credenziale.emessaIl],
    ['Scadenza', meta.credenziale.scadenza],
    ['Emittente', `${meta.profiloEmittente?.nome ?? '—'} (${meta.credenziale.emittenteDid})`],
    ['Destinatario', meta.destinatario.nome],
    ['Identificativo personale', meta.destinatario.identificativo ? `${meta.destinatario.identificativo.numero} (${meta.destinatario.identificativo.tipo === 'national' ? 'nazionale' : `documento estero${meta.destinatario.identificativo.paese ? `, ${meta.destinatario.identificativo.paese}` : ''}`})` : '—'],
    ['Email destinatario', meta.destinatario.email],
    ['Operatore', op ? `${op.username ?? ''} <${op.email ?? ''}> (utente ${op.id})` : 'non registrato'],
    ['Email di emissione', `${meta.email.esito ?? '—'}${meta.email.inviataIl ? ` il ${meta.email.inviataIl}` : ''}${meta.email.errore ? ` (errore: ${meta.email.errore})` : ''}`],
    ['Impronta JWT (SHA-256)', row.ob3Sha256],
    ['Release del servizio', meta.servizio.release],
    ['Archiviato il', meta.archiviatoIl],
  ], 'Verbale di emissione Open Badges 3.0')

  const zip = zipWithManifest([
    { name: 'verbale.txt', data: Buffer.from(text, 'utf8') },
    { name: 'credenziale.jwt', data: Buffer.from(row.ob3Jwt, 'utf8') },
    { name: 'credenziale.json', data: Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8') },
    { name: 'attestato.pdf', data: kit.files['attestato.pdf'] },
    { name: 'badge.png', data: kit.files['badge.png'] },
    { name: 'metadati.json', data: Buffer.from(`${JSON.stringify(meta, null, 2)}\n`, 'utf8') },
  ], now)
  if (!(await writeOnce(root, rel, zip))) return 'exists'
  await appendIndex(root, { il: now.toISOString(), evento: 'emissione', credentialId: row.credentialId, file: rel, sha256: sha256(zip) })
  return 'created'
}

export async function archiveRevocation(strapi: any, credentialId: string, now = new Date(), root = archiveDir()): Promise<ArchiveOutcome> {
  if (!root) return 'disabled'
  const row = await loadRow(strapi, credentialId)
  if (!row?.ob3Jwt || !row.revoked) return 'skipped'
  const rel = packagePath(row.credentialId, row.issuanceDate, 'revoca')
  if (await archiveExists(root, rel)) return 'exists'

  const audit = await auditEntry(strapi, 'credential.revoke', row.id)
  const op = await operator(strapi, audit?.actorId)
  const meta = {
    evento: 'revoca',
    archiviatoIl: now.toISOString(),
    servizio: { nome: serviceIdentity().serviceName, release: releaseName() },
    credenziale: { credentialId: row.credentialId, nome: row.name, emessaIl: iso(row.issuanceDate), ob3Sha256: row.ob3Sha256 },
    revoca: { il: iso(audit?.createdAt ?? row.updatedAt), motivo: row.revocationReason ?? null },
    destinatario: { nome: row.recipientName || row.recipient?.name || null },
    operatore: op,
    registro: audit ? { id: audit.id, azione: audit.action, il: iso(audit.createdAt) } : null,
    pacchettoEmissione: packagePath(row.credentialId, row.issuanceDate, 'emissione'),
  }
  const text = verbale([
    ['Credenziale', row.credentialId],
    ['Badge', row.name],
    ['Emessa il', meta.credenziale.emessaIl],
    ['Revocata il', meta.revoca.il],
    ['Motivo', meta.revoca.motivo],
    ['Destinatario', meta.destinatario.nome],
    ['Operatore', op ? `${op.username ?? ''} <${op.email ?? ''}> (utente ${op.id})` : 'non registrato'],
    ['Impronta JWT (SHA-256)', row.ob3Sha256],
    ['Archiviato il', meta.archiviatoIl],
  ], 'Verbale di revoca Open Badges 3.0')

  const zip = zipWithManifest([
    { name: 'verbale.txt', data: Buffer.from(text, 'utf8') },
    { name: 'credenziale.jwt', data: Buffer.from(row.ob3Jwt, 'utf8') },
    { name: 'metadati.json', data: Buffer.from(`${JSON.stringify(meta, null, 2)}\n`, 'utf8') },
  ], now)
  if (!(await writeOnce(root, rel, zip))) return 'exists'
  await appendIndex(root, { il: now.toISOString(), evento: 'revoca', credentialId: row.credentialId, file: rel, sha256: sha256(zip) })
  return 'created'
}

/** Crea i pacchetti mancanti. Ritorna i conteggi; gli errori vanno nel log, mai al chiamante. */
export async function reconcileArchive(strapi: any, { limit = 500, root = archiveDir() }: { limit?: number, root?: string | null } = {}) {
  const out = { checked: 0, created: 0, failed: 0 }
  if (!root) return out
  const rows: any[] = await strapi.db.query('api::credential.credential').findMany({
    where: { ob3Jwt: { $notNull: true } },
    select: ['credentialId', 'issuanceDate', 'revoked'],
    orderBy: { id: 'asc' },
  })
  for (const row of rows) {
    if (out.created >= limit) break
    out.checked++
    const todo: ArchiveEvent[] = []
    try {
      if (!(await archiveExists(root, packagePath(row.credentialId, row.issuanceDate, 'emissione')))) todo.push('emissione')
      if (row.revoked && !(await archiveExists(root, packagePath(row.credentialId, row.issuanceDate, 'revoca')))) todo.push('revoca')
    } catch {
      continue // id non archiviabile (credenziali di prova nel vecchio formato)
    }
    for (const event of todo) {
      try {
        const result = event === 'emissione' ? await archiveIssuance(strapi, row.credentialId, new Date(), root) : await archiveRevocation(strapi, row.credentialId, new Date(), root)
        if (result === 'created') out.created++
      } catch (error) {
        out.failed++
        strapi.log.error(`[ob3-archive] ${event} di ${row.credentialId} non archiviata: ${(error as Error).message}`)
      }
    }
  }
  return out
}

/** Dopo un'emissione o una revoca: in coda, senza bloccare la risposta. */
export function scheduleArchive(strapi: any, event: ArchiveEvent, credentialId: string | undefined) {
  if (!credentialId || !archiveDir()) return
  setImmediate(() => {
    const run = event === 'emissione' ? archiveIssuance : archiveRevocation
    run(strapi, credentialId).catch((error) => {
      strapi.log.error(`[ob3-archive] ${event} di ${credentialId} non archiviata (riprova il recupero periodico): ${(error as Error).message}`)
    })
  })
}

