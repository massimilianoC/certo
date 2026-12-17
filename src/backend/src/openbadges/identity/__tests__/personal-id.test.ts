import { isValidItalianTaxCode, parsePersonalId, personalIdKey, personalIdSettings, personalIdWarnings } from '../personal-id'
import { recipientDetailsFromBody } from '../../../api/credential/controllers/credential'
import { buildOb3Credential, personalIdentity } from '../../ob3/credential'
import { createHash } from 'node:crypto'

jest.mock('@strapi/strapi', () => ({ factories: { createCoreController: (_uid: string, fn: any) => fn, createCoreService: (_uid: string, fn: any) => fn } }))

describe('codice fiscale (controllo formale)', () => {
  it('accetta codici con carattere di controllo corretto, anche in minuscolo e con spazi', () => {
    expect(isValidItalianTaxCode('RSSMRA85T10A562S')).toBe(true)
    expect(isValidItalianTaxCode('rssmra 85t10 a562s')).toBe(true)
  })
  it('accetta le omocodie (cifre sostituite da lettere) con il loro controllo', () => {
    expect(isValidItalianTaxCode('RSSMRA85T10A56NH')).toBe(true)
  })
  it('rifiuta controllo sbagliato e formati diversi', () => {
    expect(isValidItalianTaxCode('RSSMRA85T10A562T')).toBe(false)
    expect(isValidItalianTaxCode('12345678901')).toBe(false) // partita IVA o CF numerico
    expect(isValidItalianTaxCode('X1234567')).toBe(false)
  })
})

describe('identificativo personale', () => {
  it('normalizza e distingue nazionale ed estero', () => {
    expect(parsePersonalId({ number: ' rssmra85t10a562s ' })).toEqual({ id: { type: 'national', number: 'RSSMRA85T10A562S' } })
    expect(parsePersonalId({ type: 'foreign', number: '12ab 34567', country: 'fr' })).toEqual({ id: { type: 'foreign', number: '12AB34567', country: 'FR' } })
    expect(parsePersonalId(undefined)).toEqual({ id: null })
    expect(parsePersonalId({ number: '' })).toEqual({ id: null })
  })
  it('rifiuta caratteri non ammessi, tipi sconosciuti e oggetti al posto delle stringhe', () => {
    expect(parsePersonalId({ number: 'AB<script>' }).error).toBeTruthy()
    expect(parsePersonalId({ number: 'ABC' }).error).toBeTruthy()
    expect(parsePersonalId({ type: 'passport', number: 'AB12345' }).error).toBeTruthy()
    expect(parsePersonalId({ number: { not: '' } }).error).toBeTruthy()
    expect(parsePersonalId({ type: 'foreign', number: 'AB12345', country: 'Francia' }).error).toBeTruthy()
  })
  it('il codice fiscale sbagliato produce un avviso, non un errore; il documento estero nessun avviso', () => {
    const s = personalIdSettings({})
    expect(personalIdWarnings({ type: 'national', number: 'RSSMRA85T10A562T' }, s)).toHaveLength(1)
    expect(personalIdWarnings({ type: 'national', number: 'RSSMRA85T10A562S' }, s)).toEqual([])
    expect(personalIdWarnings({ type: 'foreign', number: 'X123' }, s)).toEqual([])
    expect(personalIdWarnings({ type: 'national', number: 'QUALSIASI' }, { ...s, format: 'none' })).toEqual([])
  })
  it('impostazioni: predefinite facoltativo e codice fiscale, configurabili', () => {
    expect(personalIdSettings({})).toEqual({ mode: 'optional', label: 'Codice fiscale', format: 'it-cf' })
    expect(personalIdSettings({ OB3_PERSONAL_ID: 'required', OB3_PERSONAL_ID_LABEL: 'NIF', OB3_PERSONAL_ID_FORMAT: 'none' }))
      .toEqual({ mode: 'required', label: 'NIF', format: 'none' })
    expect(personalIdSettings({ OB3_PERSONAL_ID: 'boh' }).mode).toBe('optional')
  })
  it('chiave di confronto con tipo e paese', () => {
    expect(personalIdKey({ type: 'foreign', number: 'A1', country: 'FR' })).toBe('foreign:FR:A1')
  })
})

describe('destinatario dalla richiesta', () => {
  const body = { givenName: ' Maria ', familyName: 'Rossi', email: 'Maria@Example.org', personalId: { number: 'RSSMRA85T10A562S' } }
  it('compone nome e cognome e porta identificativo e avvisi', () => {
    expect(recipientDetailsFromBody(body, {})).toEqual({
      recipient: { name: 'Maria Rossi', givenName: 'Maria', familyName: 'Rossi', email: 'maria@example.org', personalId: { type: 'national', number: 'RSSMRA85T10A562S' }, warnings: [] },
    })
  })
  it('con il campo unico "name" funziona come prima', () => {
    expect(recipientDetailsFromBody({ name: 'Mario Bianchi', email: 'm@example.org' }, {})).toEqual({ recipient: { name: 'Mario Bianchi', email: 'm@example.org', warnings: [] } })
  })
  it('nome senza cognome non basta', () => {
    expect('error' in recipientDetailsFromBody({ givenName: 'Maria', email: 'm@example.org' }, {})).toBe(true)
  })
  it('identificativo obbligatorio solo con OB3_PERSONAL_ID=required', () => {
    const noId = { givenName: 'Maria', familyName: 'Rossi', email: 'm@example.org' }
    expect('recipient' in recipientDetailsFromBody(noId, {})).toBe(true)
    expect(recipientDetailsFromBody(noId, { OB3_PERSONAL_ID: 'required' })).toEqual({ error: 'Codice fiscale (o documento estero) obbligatorio' })
  })
  it("con OB3_PERSONAL_ID=off l'identificativo è ignorato", () => {
    const r = recipientDetailsFromBody(body, { OB3_PERSONAL_ID: 'off' })
    expect('recipient' in r && r.recipient.personalId).toBeUndefined()
  })
  it('codice fiscale con controllo sbagliato: emissione possibile, con avviso', () => {
    const r = recipientDetailsFromBody({ ...body, personalId: { number: 'RSSMRA85T10A562T' } }, {})
    expect('recipient' in r && r.recipient.warnings).toHaveLength(1)
  })
})

describe('identificativi nella credenziale OB3', () => {
  const config: any = { issuerDid: 'did:web:example.org', issuerName: 'Ente', recipientHash: true, markTest: false }
  const input: any = {
    credentialId: 'urn:uuid:11111111-2222-4333-8444-555555555555',
    issuanceDate: '2026-12-04T10:00:00Z',
    recipientEmail: 'maria@example.org',
    recipientName: 'Maria  Rossi',
    personalId: { type: 'national', number: 'RSSMRA85T10A562S' },
    achievement: { id: 1, name: 'Corso' },
  }
  it('email (hash), nome in chiaro, codice fiscale (hash con sale)', () => {
    const ids = buildOb3Credential(input, config).credentialSubject.identifier
    expect(ids.map((i: any) => i.identityType)).toEqual(['emailAddress', 'name', 'nationalIdentityNumber'])
    expect(ids[1]).toEqual({ type: 'IdentityObject', identityHash: 'Maria Rossi', identityType: 'name', hashed: false })
    const cf = ids[2]
    expect(cf.hashed).toBe(true)
    expect(cf.identityHash).toBe(`sha256$${createHash('sha256').update(`RSSMRA85T10A562S${cf.salt}`).digest('hex')}`)
    expect(JSON.stringify(ids)).not.toContain('RSSMRA')
  })
  it('documento estero come "identifier" con il paese', () => {
    const id = personalIdentity({ type: 'foreign', number: 'AB123', country: 'FR' }, 'sale')
    expect(id.identityType).toBe('identifier')
    expect(id.identityHash).toBe(`sha256$${createHash('sha256').update('FR:AB123sale').digest('hex')}`)
  })
  it('senza nome e identificativo la credenziale resta come prima', () => {
    const { recipientName: _n, personalId: _p, ...plain } = input
    expect(buildOb3Credential(plain, config).credentialSubject.identifier).toHaveLength(1)
  })
})
