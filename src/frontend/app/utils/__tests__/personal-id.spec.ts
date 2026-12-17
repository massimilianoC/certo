import { describe, expect, it } from 'vitest'
import { DEFAULT_PERSONAL_ID_SETTINGS, expiryAfterMonths, isValidItalianTaxCode, personalIdError, personalIdWarning } from '~/utils/personal-id'
import { parseRecipientsCsv } from '~/utils/recipients-csv'

describe('identificativo personale (fork)', () => {
  it('codice fiscale: controllo formale come nel backend', () => {
    expect(isValidItalianTaxCode('RSSMRA85T10A562S')).toBe(true)
    expect(isValidItalianTaxCode('rssmra85t10a56nh')).toBe(true) // omocodia
    expect(isValidItalianTaxCode('RSSMRA85T10A562T')).toBe(false)
  })

  it('avviso solo per il codice fiscale, errore solo per i caratteri', () => {
    expect(personalIdWarning({ type: 'national', number: 'RSSMRA85T10A562T' }, DEFAULT_PERSONAL_ID_SETTINGS)).toMatch(/controllo formale/)
    expect(personalIdWarning({ type: 'foreign', number: '12AB' }, DEFAULT_PERSONAL_ID_SETTINGS)).toBe('')
    expect(personalIdError({ type: 'national', number: 'AB<1>' })).not.toBe('')
    expect(personalIdError({ type: 'foreign', number: 'AB1234', country: 'Francia' })).not.toBe('')
    expect(personalIdError({ type: 'foreign', number: 'AB1234', country: 'fr' })).toBe('')
  })

  it('scadenza dopo n mesi', () => {
    expect(expiryAfterMonths(24, new Date(2026, 11, 4))).toBe('2028-12-04')
  })
})

describe('cSV con nome, cognome e identificativo (fork)', () => {
  const today = '2026-12-04'
  it('legge il modello nuovo: codice fiscale e documento estero con il paese', () => {
    const csv = '﻿nome;cognome;codice_fiscale;paese_documento;email;scadenza\r\nGiulia;Rossi;rssgli90a41h501y;;Giulia.Rossi@example.org;31/12/2027\r\nPierre;Martin;12ab 34567;fr;pierre@example.org;\r\n'
    const { recipients, errors, warnings } = parseRecipientsCsv(csv, today)
    expect(errors).toEqual([])
    expect(warnings).toEqual([])
    expect(recipients).toEqual([
      { name: 'Giulia Rossi', givenName: 'Giulia', familyName: 'Rossi', email: 'giulia.rossi@example.org', expirationDate: '2027-12-31', personalId: { type: 'national', number: 'RSSGLI90A41H501Y' } },
      { name: 'Pierre Martin', givenName: 'Pierre', familyName: 'Martin', email: 'pierre@example.org', expirationDate: '', personalId: { type: 'foreign', number: '12AB34567', country: 'FR' } },
    ])
  })

  it('codice fiscale formalmente errato: riga importata con avviso', () => {
    const { recipients, warnings } = parseRecipientsCsv('nome;cognome;cf;email\nGiulia;Rossi;RSSGLI90A41H501X;g@example.org\n', today)
    expect(recipients).toHaveLength(1)
    expect(warnings[0]).toMatch(/Riga 2/)
  })

  it('identificativo obbligatorio se richiesto; cognome mancante è un errore', () => {
    const required = { ...DEFAULT_PERSONAL_ID_SETTINGS, mode: 'required' as const }
    const r = parseRecipientsCsv('nome;cognome;cf;email\nGiulia;Rossi;;g@example.org\nLuca;;RSSLCU80A01H501K;l@example.org\n', today, required)
    expect(r.recipients).toEqual([])
    expect(r.errors).toHaveLength(2)
  })

  it('stesso identificativo due volte: riga ripetuta', () => {
    const r = parseRecipientsCsv('nome;cognome;cf;email\nGiulia;Rossi;RSSGLI90A41H501Y;a@example.org\nGiulia;Rossi;RSSGLI90A41H501Y;b@example.org\n', today)
    expect(r.recipients).toHaveLength(1)
    expect(r.errors[0]).toMatch(/ripetuto/)
  })

  it('il formato vecchio (nome unico, email) funziona ancora', () => {
    const r = parseRecipientsCsv('nome;email\nGiulia Rossi;g@example.org\n', today)
    expect(r.recipients).toEqual([{ name: 'Giulia Rossi', email: 'g@example.org', expirationDate: '' }])
  })
})
