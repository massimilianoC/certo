// FORK (F-02): un JSON con firma incorporata non risulta mai verificato.
import { verifyUploadedFile } from '../verify-file'
import openBadgeService from '../../../api/credential/services/open-badge'

const forged = {
  '@context': ['https://www.w3.org/ns/credentials/v2'],
  id: 'urn:uuid:11111111-2222-4333-8444-555555555555',
  type: ['VerifiableCredential', 'OpenBadgeCredential'],
  name: 'Titolo inventato',
  issuanceDate: '2026-01-01T00:00:00Z',
  issuer: { id: 'did:web:emittente.example', name: 'Emittente vero' },
  credentialSubject: { type: ['AchievementSubject'] },
  proof: {
    type: 'Ed25519Signature2020',
    proofPurpose: 'assertionMethod',
    verificationMethod: 'https://attaccante.example/key.json',
    jws: 'eyJhbGciOiJFZERTQSJ9.e30.c2lnbmF0dXJh',
  },
}

describe('F-02: JSON con proof incorporata', () => {
  it('il file caricato non risulta verificato e il servizio open-badge non viene chiamato', async () => {
    const service = { validateExternalCredential: jest.fn().mockResolvedValue({ verified: true, checks: [] }) }
    const strapi = { service: jest.fn(() => service), db: { query: jest.fn() } }
    const result: any = await verifyUploadedFile(strapi, Buffer.from(JSON.stringify(forged)))
    expect(result.verified).toBe(false)
    expect(result.checks[0].check).toBe('format')
    expect(service.validateExternalCredential).not.toHaveBeenCalled()
    expect(strapi.service).not.toHaveBeenCalled()
  })

  it('validateExternalCredential non verifica mai, anche con una chiave che firma davvero', async () => {
    const safeFetch = jest.fn()
    const service: any = openBadgeService({ strapi: { log: { warn: jest.fn() } } })
    service.verifyExternalProof = jest.fn().mockResolvedValue({ valid: true })
    service.resolveDid = jest.fn().mockResolvedValue({ id: 'did:web:emittente.example' })
    const result: any = await service.validateExternalCredential(forged)
    expect(result.verified).toBe(false)
    expect(service.verifyExternalProof).not.toHaveBeenCalled()
    expect(safeFetch).not.toHaveBeenCalled()
  })
})
