// FORK: la risposta pubblica della verifica non espone dati di contatto
import { publicVerificationResult } from '../public'

describe('publicVerificationResult', () => {
  const raw = {
    credentialId: 'urn:uuid:1', name: 'Badge', revoked: false, recipientName: 'Mario Rossi',
    recipientEmail: 'mario@example.org', emailError: 'smtp', ob3Jwt: 'a.b.c', owner: { id: 3 },
    recipient: { name: 'Mario Rossi', email: 'mario@example.org', telephone: '+39' },
    issuer: { name: 'Ente', url: 'https://example.org/', email: 'ente@example.org', telephone: '+39' },
  }
  const out = publicVerificationResult({
    verified: true, checks: [], rawCredential: raw,
    credential: { credentialSubject: { id: 'mailto:mario@example.org', type: ['AchievementSubject'] } },
  })
  const text = JSON.stringify(out)

  it('non contiene email né telefoni', () => {
    expect(text).not.toContain('example.org"') // nessuna email
    expect(text).not.toContain('mario@')
    expect(text).not.toContain('ente@')
    expect(text).not.toContain('telephone')
    expect(text).not.toContain('emailError')
    expect(text).not.toContain('owner')
  })
  it('mantiene nome del destinatario, emittente e JWT firmato', () => {
    expect(out.rawCredential.recipientName).toBe('Mario Rossi')
    expect(out.rawCredential.issuer).toEqual({ name: 'Ente', url: 'https://example.org/', image: undefined })
    expect(out.jwt).toBeUndefined() // v7.1: il JWT non esce dalla verifica pubblica
    expect(out.credential.credentialSubject).toEqual({ type: ['AchievementSubject'] })
  })

  it('non espone la serializzazione del vecchio formato (id numerici interni)', () => {
    const legacy = publicVerificationResult({
      verified: false, checks: [], rawCredential: { ...raw, ob3Jwt: undefined },
      credential: { issuer: { id: 'https://x/api/profiles/7/issuer' } },
    })
    expect(legacy.credential).toBeUndefined()
    expect(JSON.stringify(legacy)).not.toContain('/api/profiles/7')
  })

  // v7.1 (revisione Fable F-01): sub, id e identifier (hash con sale) non escono mai
  it('toglie sub, id e identifier del destinatario dal payload', () => {
    const r = publicVerificationResult({
      verified: true, checks: [], rawCredential: { ...raw },
      credential: { sub: 'mailto:mario@example.org', name: 'Badge',
        credentialSubject: { id: 'mailto:mario@example.org', identifier: [{ identityHash: 'sha256$x', salt: 's' }], achievement: { name: 'A' } } },
    })
    const t = JSON.stringify(r)
    expect(t).not.toContain('mailto:')
    expect(t).not.toContain('identityHash')
    expect(t).not.toContain('"sub"')
    expect(r.credential.credentialSubject.achievement).toEqual({ name: 'A' })
    expect(r.jwt).toBeUndefined()
  })
  it('per le credenziali revocate non mostra il nome del destinatario', () => {
    const r = publicVerificationResult({ verified: false, checks: [], rawCredential: { ...raw, revoked: true, revocationReason: 'errore' }, credential: {} })
    expect(JSON.stringify(r)).not.toContain('Mario Rossi')
    expect(r.rawCredential.revoked).toBe(true)
  })
})
