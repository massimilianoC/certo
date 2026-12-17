import { describe, expect, it } from 'vitest'
import { checkLabel, checkText, EXTERNAL_ISSUER_WARNING, resultLabel, verificationSummary, verificationTitle } from '~/utils/verification-text'

describe('titolo dell\'esito (F-07)', () => {
  it('emittente esterno: firma valida, non "credenziale verificata"', () => {
    expect(verificationTitle(true, false)).toBe('Firma valida (emittente esterno)')
    expect(EXTERNAL_ISSUER_WARNING).toMatch(/non è stata emessa da questo servizio/)
  })

  it('emittente proprio o verifica per link: credenziale verificata', () => {
    expect(verificationTitle(true, true)).toBe('Credenziale verificata')
    expect(verificationTitle(true, null)).toBe('Credenziale verificata')
  })

  it('esito negativo', () => {
    expect(verificationTitle(false, false)).toBe('Verifica non superata')
  })

  it('etichetta del controllo sul registro', () => {
    expect(checkLabel({ check: 'registry', result: 'error' })).toBe('Registro del servizio')
  })
})

// FORK: pagina pubblica bilingue
describe('testi della verifica in inglese', () => {
  const ok = { check: 'not_revoked', result: 'success', message: 'Non revocata dall\'emittente' }
  it('etichette ed esiti in inglese, italiano predefinito', () => {
    expect(checkLabel(ok, 'en')).toBe('Not revoked')
    expect(checkText(ok, 'en')).toBe('Not revoked by the issuer')
    expect(resultLabel(ok, 'en')).toBe('Passed')
    expect(resultLabel(ok)).toBe('Superato')
    expect(verificationSummary(true, [ok], null, 'en')).toBe('All checks passed.')
    expect(verificationSummary(true, [ok])).toBe('Tutti i controlli superati.')
  })
  it('il motivo di un errore resta quello del server', () => {
    const ko = { check: 'proof', result: 'error', message: 'firma non valida' }
    expect(verificationSummary(false, [ko], null, 'en')).toBe('Reason: Digital signature: firma non valida')
  })
})
