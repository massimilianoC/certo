// FORK: identificativo personale del destinatario (codice fiscale o documento estero).
// Generico: etichetta, obbligatorietà e controllo formale vengono dalla configurazione.
// Il controllo formale produce solo avvisi: un numero "strano" non blocca l'emissione
// (persone straniere, codici fiscali provvisori, omocodie).

export type PersonalIdType = 'national' | 'foreign'
export type PersonalIdMode = 'required' | 'optional' | 'off'

export interface PersonalId {
  type: PersonalIdType
  number: string
  country?: string
}

export interface PersonalIdSettings {
  mode: PersonalIdMode
  label: string
  format: 'it-cf' | 'none'
}

export function personalIdSettings(env: Record<string, string | undefined> = process.env): PersonalIdSettings {
  const rawMode = String(env.OB3_PERSONAL_ID || 'optional').trim().toLowerCase()
  const mode: PersonalIdMode = rawMode === 'required' || rawMode === 'off' ? rawMode : 'optional'
  const label = String(env.OB3_PERSONAL_ID_LABEL || 'Codice fiscale').trim().slice(0, 60) || 'Codice fiscale'
  const format = String(env.OB3_PERSONAL_ID_FORMAT || 'it-cf').trim().toLowerCase() === 'none' ? 'none' : 'it-cf'
  return { mode, label, format }
}

export function normalizePersonalId(value: string): string {
  return value.replace(/[\s]+/g, '').toUpperCase()
}

const ID_CHARS = /^[A-Z0-9][A-Z0-9./-]{3,31}$/

const CF_ODD: Record<string, number> = {
  0: 1, 1: 0, 2: 5, 3: 7, 4: 9, 5: 13, 6: 15, 7: 17, 8: 19, 9: 21,
  A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15, H: 17, I: 19, J: 21, K: 2, L: 4, M: 18,
  N: 20, O: 11, P: 3, Q: 6, R: 8, S: 12, T: 14, U: 16, V: 10, W: 22, X: 25, Y: 24, Z: 23,
}

/** Controllo formale del codice fiscale italiano (persone fisiche), omocodie comprese. */
export function isValidItalianTaxCode(value: string): boolean {
  const cf = normalizePersonalId(value)
  if (!/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(cf)) return false
  let sum = 0
  for (let i = 0; i < 15; i++) {
    const c = cf[i]
    if (i % 2 === 0) sum += CF_ODD[c]
    else sum += /[0-9]/.test(c) ? Number(c) : c.charCodeAt(0) - 65
  }
  return String.fromCharCode(65 + (sum % 26)) === cf[15]
}

/**
 * Legge l'identificativo dal corpo della richiesta. Restituisce:
 * - { id } se presente e accettabile;
 * - { id: null } se assente;
 * - { error } se malformato (caratteri non ammessi, tipo sconosciuto).
 */
export function parsePersonalId(input: unknown): { id: PersonalId | null, error?: string } {
  if (input === undefined || input === null || input === '') return { id: null }
  if (typeof input !== 'object') return { id: null, error: 'Identificativo personale non valido' }
  const raw = input as Record<string, unknown>
  if (raw.number === undefined || raw.number === null || raw.number === '') return { id: null }
  if (typeof raw.number !== 'string') return { id: null, error: 'Identificativo personale non valido' }
  const type = raw.type === undefined || raw.type === 'national' ? 'national' : raw.type === 'foreign' ? 'foreign' : null
  if (!type) return { id: null, error: 'Tipo di identificativo non valido' }
  const number = normalizePersonalId(raw.number)
  if (!ID_CHARS.test(number)) {
    return { id: null, error: 'Identificativo personale: da 4 a 32 caratteri tra lettere, cifre e . / -' }
  }
  let country: string | undefined
  if (type === 'foreign' && raw.country !== undefined && raw.country !== null && raw.country !== '') {
    if (typeof raw.country !== 'string' || !/^[A-Za-z]{2}$/.test(raw.country.trim())) {
      return { id: null, error: 'Paese del documento: codice di due lettere (es. FR)' }
    }
    country = raw.country.trim().toUpperCase()
  }
  return { id: { type, number, ...(country ? { country } : {}) } }
}

/** Avvisi non bloccanti sull'identificativo. */
export function personalIdWarnings(id: PersonalId | null, settings: PersonalIdSettings): string[] {
  if (!id || id.type !== 'national' || settings.format !== 'it-cf') return []
  return isValidItalianTaxCode(id.number)
    ? []
    : [`${settings.label} ${id.number}: il controllo formale non torna. Verificare il dato (persona straniera? usare "Documento estero").`]
}

/** Chiave di confronto tra persone: tipo, paese e numero. */
export function personalIdKey(id: PersonalId): string {
  return `${id.type}:${id.country || ''}:${id.number}`
}

export function personalIdLabel(id: PersonalId, settings: PersonalIdSettings): string {
  return id.type === 'national' ? settings.label : `Documento${id.country ? ` (${id.country})` : ''}`
}
