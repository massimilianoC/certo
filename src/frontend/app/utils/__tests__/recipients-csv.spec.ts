import { describe, expect, it } from 'vitest'
import { MAX_RECIPIENTS, normalizeDate, parseRecipientsCsv } from '~/utils/recipients-csv'

describe('cSV destinatari (fork)', () => {
  it('legge il formato Excel italiano: punto e virgola, intestazioni in italiano, date gg/mm/aaaa, BOM', () => {
    const csv = '﻿nome;email;scadenza\r\nGiulia Rossi;Giulia.Rossi@example.org;31/12/2027\r\n"Bianchi, Luca";luca@example.org;\r\n'
    const { recipients, errors } = parseRecipientsCsv(csv, '2026-11-18')
    expect(errors).toEqual([])
    expect(recipients).toEqual([
      { name: 'Giulia Rossi', email: 'giulia.rossi@example.org', expirationDate: '2027-12-31' },
      { name: 'Bianchi, Luca', email: 'luca@example.org', expirationDate: '' },
    ])
  })

  it('accetta anche il modello inglese con la virgola', () => {
    const { recipients } = parseRecipientsCsv('name,email,expirationDate\nA B,a@b.it,2027-01-31', '2026-11-18')
    expect(recipients).toEqual([{ name: 'A B', email: 'a@b.it', expirationDate: '2027-01-31' }])
  })

  it('segnala gli errori con il numero di riga e tiene le righe valide', () => {
    const csv = 'nome;email;scadenza\nOk;ok@x.it;\n;senza@x.it;\nMario;non-email;\nAnna;anna@x.it;31/02/2027\nPia;pia@x.it;18/11/2026\nOk;ok@x.it;'
    const { recipients, errors } = parseRecipientsCsv(csv, '2026-11-18')
    expect(recipients).toHaveLength(1)
    expect(errors).toEqual([
      'Riga 3: nome mancante.',
      'Riga 4: email non valida (non-email).',
      'Riga 5: scadenza non valida (31/02/2027); usa gg/mm/aaaa.',
      'Riga 6: la scadenza deve essere da domani in poi (18/11/2026).',
      'Riga 7: destinatario ripetuto (Ok, ok@x.it).',
    ])
  })

  it('intestazione mancante', () => {
    expect(parseRecipientsCsv('foo;bar\n1;2').errors[0]).toMatch(/Intestazione non valida/)
  })

  it('normalizza le date', () => {
    expect(normalizeDate('1/3/2027')).toBe('2027-03-01')
    expect(normalizeDate('2027-3-1')).toBe('2027-03-01')
    expect(normalizeDate('')).toBe('')
    expect(normalizeDate('3/2027')).toBeNull()
  })

  it('tetto ai destinatari (F-11): 101 righe → errore e nessun destinatario', () => {
    const rows = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, i) => `Persona ${i};p${i}@example.org;`)
    const { recipients, errors } = parseRecipientsCsv(`nome;email;scadenza\n${rows.join('\n')}`, '2026-11-18')
    expect(recipients).toEqual([])
    expect(errors[0]).toMatch(/Troppi destinatari/)
  })

  it('il nome non può essere un\'email', () => {
    const { recipients, errors } = parseRecipientsCsv('nome;email\nmario@example.org;mario@example.org', '2026-11-18')
    expect(recipients).toEqual([])
    expect(errors[0]).toMatch(/Riga 2: il nome non può contenere "@"/)
  })
})
