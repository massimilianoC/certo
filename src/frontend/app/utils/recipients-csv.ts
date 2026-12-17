/**
 * FORK: lettura del CSV dei destinatari, tollerante ai formati comuni:
 * - separatore ";" (Excel in italiano) o ","; BOM UTF-8; campi tra virgolette
 * - intestazioni in italiano o in inglese: nome/name, email/e-mail, scadenza/expirationDate
 * - scadenza facoltativa in gg/mm/aaaa o aaaa-mm-gg, da domani in poi
 * - nome e cognome in colonne separate (formato nuovo) o "nome" unico (formato vecchio)
 * - identificativo personale (codice fiscale o documento estero con il paese)
 * Gli errori indicano la riga del file; gli avvisi (codice fiscale formalmente errato)
 * non scartano la riga.
 */
import type { PersonalIdInput, PersonalIdSettings } from './personal-id'
import { DEFAULT_PERSONAL_ID_SETTINGS, normalizePersonalId, personalIdError, personalIdWarning } from './personal-id'

export interface CsvRecipient {
  name: string
  email: string
  expirationDate: string // aaaa-mm-gg oppure ''
  givenName?: string
  familyName?: string
  personalId?: PersonalIdInput
}

export interface CsvResult {
  recipients: CsvRecipient[]
  errors: string[]
  warnings: string[]
}

const HEADERS = {
  name: ['nome', 'name', 'nome e cognome', 'nominativo', 'destinatario', 'given name', 'givenname'],
  familyName: ['cognome', 'surname', 'family name', 'familyname', 'last name'],
  personalId: ['codice fiscale', 'codice_fiscale', 'cf', 'identificativo', 'identificativo personale', 'documento', 'numero documento', 'tax code', 'id'],
  country: ['paese', 'paese documento', 'paese_documento', 'nazione', 'country'],
  email: ['email', 'e-mail', 'mail', 'posta elettronica'],
  expiration: ['scadenza', 'expirationdate', 'expiration date', 'data di scadenza', 'expiration'],
}

function splitLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      }
      else if (ch === '"') {
        quoted = false
      }
      else {
        cur += ch
      }
    }
    else if (ch === '"') {
      quoted = true
    }
    else if (ch === sep) {
      out.push(cur)
      cur = ''
    }
    else {
      cur += ch
    }
  }
  out.push(cur)
  return out.map(v => v.trim())
}

/** gg/mm/aaaa, gg-mm-aaaa, gg.mm.aaaa o aaaa-mm-gg → aaaa-mm-gg ('' se vuota, null se non valida) */
export function normalizeDate(value: string): string | null {
  const v = value.trim()
  if (!v) {
    return ''
  }
  let y: number, m: number, d: number
  let match = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  }
  else {
    match = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
    if (!match) {
      return null
    }
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])]
  }
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export const MAX_RECIPIENTS = 50

export function parseRecipientsCsv(content: string, today = localToday(), settings: PersonalIdSettings = DEFAULT_PERSONAL_ID_SETTINGS): CsvResult {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  const headerLine = lines[0] || ''
  const sep = (headerLine.match(/;/g) || []).length >= (headerLine.match(/,/g) || []).length && headerLine.includes(';') ? ';' : ','
  const header = splitLine(headerLine, sep).map(h => h.toLowerCase())
  const find = (names: string[]) => header.findIndex(h => names.includes(h))
  const nameIdx = find(HEADERS.name)
  const emailIdx = find(HEADERS.email)
  const expIdx = find(HEADERS.expiration)
  const familyIdx = find(HEADERS.familyName)
  const idIdx = settings.mode === 'off' ? -1 : find(HEADERS.personalId)
  const countryIdx = find(HEADERS.country)
  const errors: string[] = []
  const warnings: string[] = []
  if (nameIdx < 0 || emailIdx < 0) {
    return { recipients: [], errors: ['Intestazione non valida: servono le colonne "nome" ed "email" (consigliate "cognome" e "codice_fiscale", facoltativa "scadenza").'], warnings }
  }
  const recipients: CsvRecipient[] = []
  const seen = new Set<string>()
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) {
      continue
    }
    const row = splitLine(lines[i], sep)
    const clean = (v: string | undefined) => (v || '').replace(/\s+/g, ' ').trim()
    const givenName = clean(row[nameIdx])
    const familyName = familyIdx >= 0 ? clean(row[familyIdx]) : ''
    const name = familyIdx >= 0 ? `${givenName} ${familyName}`.trim() : givenName
    const email = (row[emailIdx] || '').trim().toLowerCase()
    const exp = expIdx >= 0 ? normalizeDate(row[expIdx] || '') : ''
    const line = i + 1
    if (!givenName) {
      errors.push(`Riga ${line}: nome mancante.`)
      continue
    }
    if (familyIdx >= 0 && !familyName) {
      errors.push(`Riga ${line}: cognome mancante.`)
      continue
    }
    // FORK: il nome è pubblico nella verifica, un'email al suo posto finirebbe in chiaro
    if (name.includes('@')) {
      errors.push(`Riga ${line}: il nome non può contenere "@" (va scritto nome e cognome, non l'email).`)
      continue
    }
    if (!/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(email)) {
      errors.push(`Riga ${line}: email non valida (${email || 'vuota'}).`)
      continue
    }
    if (exp === null) {
      errors.push(`Riga ${line}: scadenza non valida (${row[expIdx]}); usa gg/mm/aaaa.`)
      continue
    }
    if (exp && exp <= today) {
      errors.push(`Riga ${line}: la scadenza deve essere da domani in poi (${row[expIdx]}).`)
      continue
    }
    // FORK: identificativo personale; paese diverso da IT = documento estero
    const idNumber = idIdx >= 0 ? normalizePersonalId(row[idIdx] || '') : ''
    const country = countryIdx >= 0 ? clean(row[countryIdx]).toUpperCase() : ''
    const personalId: PersonalIdInput | undefined = idNumber
      ? (country && country !== 'IT' ? { type: 'foreign', number: idNumber, country } : { type: 'national', number: idNumber })
      : undefined
    if (!personalId && settings.mode === 'required') {
      errors.push(`Riga ${line}: ${settings.label.toLowerCase()} o documento mancante.`)
      continue
    }
    const idError = personalIdError(personalId)
    if (idError) {
      errors.push(`Riga ${line}: identificativo non valido (${idError}).`)
      continue
    }
    const idWarning = personalIdWarning(personalId, settings)
    if (idWarning) {
      warnings.push(`Riga ${line} (${name}): ${idWarning}`)
    }
    const key = personalId ? `${personalId.type}:${personalId.country || ''}:${personalId.number}` : `${name.toLowerCase()}|${email}`
    if (seen.has(key)) {
      errors.push(`Riga ${line}: destinatario ripetuto (${name}, ${personalId?.number || email}).`)
      continue
    }
    seen.add(key)
    recipients.push({
      name,
      email,
      expirationDate: exp || '',
      ...(familyIdx >= 0 ? { givenName, familyName } : {}),
      ...(personalId ? { personalId } : {}),
    })
  }
  // FORK (F-11): stesso tetto del backend (BATCH_ISSUE_MAX predefinito)
  if (recipients.length > MAX_RECIPIENTS) {
    return { recipients: [], warnings, errors: [`Troppi destinatari (${recipients.length}): al massimo ${MAX_RECIPIENTS} per emissione, dividi il file.`] }
  }
  if (recipients.length === 0 && errors.length === 0) {
    errors.push('Il file non contiene destinatari.')
  }
  return { recipients, errors, warnings }
}
