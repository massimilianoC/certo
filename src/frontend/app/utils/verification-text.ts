/**
 * FORK: testi della verifica in italiano e in inglese (pagina pubblica bilingue). L'esito negativo mostra sempre il
 * motivo (messaggi dei controlli falliti); gli avvisi si mostrano anche se valida.
 */
export interface VerificationCheck {
  check: string
  result: 'success' | 'warning' | 'error' | string
  message?: string | null
}

export type VerificationLang = 'it' | 'en'

const LABELS: Record<string, string> = {
  format: 'Formato',
  algorithm: 'Algoritmo di firma',
  issuer: 'Emittente',
  did: 'Identità dell\'emittente (did:web)',
  key: 'Chiave dell\'emittente',
  signature: 'Firma digitale',
  proof: 'Firma digitale',
  status: 'Stato di revoca',
  not_revoked: 'Non revocata',
  revocation: 'Non revocata',
  expiration: 'Scadenza',
  not_expired: 'Non scaduta',
  validity: 'Periodo di validità',
  json: 'Corrispondenza con la credenziale firmata',
  existence: 'Credenziale registrata',
  registry: 'Registro del servizio', // FORK (F-08)
}

const LABELS_EN: Record<string, string> = {
  format: 'Format',
  algorithm: 'Signature algorithm',
  issuer: 'Issuer',
  did: 'Issuer identity (did:web)',
  key: 'Issuer key',
  signature: 'Digital signature',
  proof: 'Digital signature',
  status: 'Revocation status',
  not_revoked: 'Not revoked',
  revocation: 'Not revoked',
  expiration: 'Expiration',
  not_expired: 'Not expired',
  validity: 'Validity period',
  json: 'Matches the signed credential',
  existence: 'Registered credential',
  registry: 'Service registry',
}

const SUCCESS_TEXT_EN: Record<string, string> = {
  did: 'Issuer DID document resolved on its domain',
  signature: 'Signature verified with the key published by the issuer',
  proof: 'Signature verified with the key published by the issuer',
  not_revoked: 'Not revoked by the issuer',
  not_expired: 'Within the validity period',
  existence: 'Present in the issuer registry',
}

const SUCCESS_TEXT: Record<string, string> = {
  did: 'Documento DID dell\'emittente risolto sul suo dominio',
  signature: 'Firma verificata con la chiave pubblicata dall\'emittente',
  proof: 'Firma verificata con la chiave pubblicata dall\'emittente',
  not_revoked: 'Non revocata dall\'emittente',
  not_expired: 'Entro il periodo di validità',
  existence: 'Presente nel registro dell\'emittente',
}

export function checkLabel(check: VerificationCheck, lang: VerificationLang = 'it'): string {
  return (lang === 'en' ? LABELS_EN : LABELS)[check.check] || check.check.replace(/_/g, ' ')
}

export function checkText(check: VerificationCheck, lang: VerificationLang = 'it'): string {
  // In inglese il testo standard dell'esito positivo: i messaggi del server sono in italiano
  if (check.result === 'success' && lang === 'en' && SUCCESS_TEXT_EN[check.check]) {
    return SUCCESS_TEXT_EN[check.check]!
  }
  if (check.message) {
    return check.message
  }
  if (check.result === 'success') {
    return (lang === 'en' ? SUCCESS_TEXT_EN : SUCCESS_TEXT)[check.check] || (lang === 'en' ? 'Check passed' : 'Controllo superato')
  }
  return lang === 'en' ? 'Check failed' : 'Controllo non superato'
}

export function resultLabel(check: VerificationCheck, lang: VerificationLang = 'it'): string {
  if (lang === 'en') {
    return check.result === 'success' ? 'Passed' : check.result === 'warning' ? 'Warning' : 'Failed'
  }
  return check.result === 'success' ? 'Superato' : check.result === 'warning' ? 'Avviso' : 'Non superato'
}

/** Sintesi sotto il titolo dell'esito. */
export function verificationSummary(verified: boolean | null | undefined, checks?: VerificationCheck[] | null, error?: string | null, lang: VerificationLang = 'it'): string {
  const list = checks || []
  const en = lang === 'en'
  if (verified) {
    const warnings = list.filter(c => c.result === 'warning').map(c => `${checkLabel(c, lang)}: ${checkText(c, lang)}`)
    if (warnings.length) {
      return `${en ? 'Valid credential, with warnings' : 'Credenziale valida, con avvisi'}: ${warnings.join(' · ')}`
    }
    return en ? 'All checks passed.' : 'Tutti i controlli superati.'
  }
  const errors = list.filter(c => c.result === 'error').map(c => `${checkLabel(c, lang)}: ${checkText(c, lang)}`)
  if (errors.length) {
    return `${en ? 'Reason' : 'Motivo'}: ${errors.join(' · ')}`
  }
  return error || (en ? 'Verification failed: the server gave no reason.' : 'Verifica non riuscita: il server non ha indicato il motivo.')
}

export const EXTERNAL_ISSUER_WARNING = 'Questa credenziale non è stata emessa da questo servizio. Il nome dell\'emittente è dichiarato dall\'emittente stesso: controlla che il dominio sia quello che ti aspetti.'

/** FORK (F-07): titolo dell'esito; per gli emittenti esterni non basta il nome dichiarato. */
export function verificationTitle(verified: boolean | null | undefined, ownIssuer?: boolean | null): string {
  if (!verified) {
    return 'Verifica non superata'
  }
  return ownIssuer === false ? 'Firma valida (emittente esterno)' : 'Credenziale verificata'
}
