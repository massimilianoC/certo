/**
 * FORK: identificativo personale del destinatario (codice fiscale o documento estero).
 * Stesso controllo formale del backend (src/backend/src/openbadges/identity/personal-id.ts):
 * dà solo avvisi, non blocca (persone straniere, codici provvisori).
 */
export type PersonalIdType = 'national' | 'foreign'

export interface PersonalIdInput {
  type: PersonalIdType
  number: string
  country?: string
}

export interface PersonalIdSettings {
  mode: 'required' | 'optional' | 'off'
  label: string
  format: 'it-cf' | 'none'
}

export const DEFAULT_PERSONAL_ID_SETTINGS: PersonalIdSettings = { mode: 'optional', label: 'Codice fiscale', format: 'it-cf' }

export function normalizePersonalId(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase()
}

export const PERSONAL_ID_CHARS = /^[A-Z0-9][A-Z0-9./-]{3,31}$/

const CF_ODD: Record<string, number> = {
  0: 1,
  1: 0,
  2: 5,
  3: 7,
  4: 9,
  5: 13,
  6: 15,
  7: 17,
  8: 19,
  9: 21,
  A: 1,
  B: 0,
  C: 5,
  D: 7,
  E: 9,
  F: 13,
  G: 15,
  H: 17,
  I: 19,
  J: 21,
  K: 2,
  L: 4,
  M: 18,
  N: 20,
  O: 11,
  P: 3,
  Q: 6,
  R: 8,
  S: 12,
  T: 14,
  U: 16,
  V: 10,
  W: 22,
  X: 25,
  Y: 24,
  Z: 23,
}

export function isValidItalianTaxCode(value: string): boolean {
  const cf = normalizePersonalId(value)
  if (!/^[A-Z]{6}[0-9LMNP-V]{2}[A-EHLMPRST][0-9LMNP-V]{2}[A-Z][0-9LMNP-V]{3}[A-Z]$/.test(cf)) {
    return false
  }
  let sum = 0
  for (let i = 0; i < 15; i++) {
    const c = cf[i]
    if (i % 2 === 0) {
      sum += CF_ODD[c]
    }
    else {
      sum += /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 65
    }
  }
  return String.fromCharCode(65 + (sum % 26)) === cf[15]
}

/** Errore bloccante (caratteri non ammessi) o '' */
export function personalIdError(id: PersonalIdInput | undefined): string {
  if (!id?.number) {
    return ''
  }
  if (!PERSONAL_ID_CHARS.test(normalizePersonalId(id.number))) {
    return 'Da 4 a 32 caratteri tra lettere, cifre e . / -'
  }
  if (id.type === 'foreign' && id.country && !/^[A-Z]{2}$/i.test(id.country.trim())) {
    return 'Paese: codice di due lettere (es. FR)'
  }
  return ''
}

/** Avviso non bloccante (controllo formale del codice fiscale) o '' */
export function personalIdWarning(id: PersonalIdInput | undefined, settings: PersonalIdSettings): string {
  if (!id?.number || id.type !== 'national' || settings.format !== 'it-cf') {
    return ''
  }
  return isValidItalianTaxCode(id.number) ? '' : `${settings.label}: il controllo formale non torna. Verifica il dato; per una persona straniera scegli "Documento estero".`
}

/** Scadenza a partire da oggi dopo n mesi (aaaa-mm-gg, data locale) */
export function expiryAfterMonths(months: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() + months, now.getDate())
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
