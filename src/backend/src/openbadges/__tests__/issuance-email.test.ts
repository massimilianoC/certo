import { generateCredentialIssuanceEmail } from '../../api/credential/templates/credential-issuance'

const base = { achievement: { name: 'Badge di prova' }, credential: { credentialId: 'urn:uuid:1' }, frontendUrl: 'https://badge.example.org', user: null }

describe('email di emissione', () => {
  const saved = process.env.OB3_ISSUER_NAME
  beforeAll(() => { process.env.OB3_ISSUER_NAME = 'Ente di prova' })
  afterAll(() => { if (saved === undefined) delete process.env.OB3_ISSUER_NAME; else process.env.OB3_ISSUER_NAME = saved })
  it('in italiano, senza riferimenti upstream, LinkedIn con il nome dell\'organizzazione', () => {
    const mail = generateCredentialIssuanceEmail(base)
    expect(mail.subject).toBe('Hai ricevuto un riconoscimento digitale: Badge di prova')
    expect(mail.html).not.toMatch(/schroedinger|organizationId/i)
    expect(mail.html).toContain('organizationName=Ente%20di%20prova')
    expect(mail.text).toContain('https://badge.example.org/credentials/urn%3Auuid%3A1')
  })
  it('cita gli allegati quando ci sono', () => {
    expect(generateCredentialIssuanceEmail({ ...base, withAttachments: true }).text).toContain('In allegato trovi l\'attestato')
    expect(generateCredentialIssuanceEmail(base).text).not.toContain('In allegato')
  })
})
