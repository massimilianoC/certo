import { buildRegistryCsv, credentialStatus, csvCell } from '../registry'

describe('registro CSV', () => {
  it('celle: virgolette, separatore e niente formule', () => {
    expect(csvCell('a;b')).toBe('"a;b"')
    expect(csvCell('di "Mario"')).toBe('"di ""Mario"""')
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('-1')).toBe("'-1")
    expect(csvCell(null)).toBe('')
  })

  it('stato', () => {
    const now = new Date('2026-12-01T00:00:00Z')
    expect(credentialStatus({ revoked: true }, now)).toBe('revocata')
    expect(credentialStatus({ expirationDate: '2026-11-30T00:00:00Z' }, now)).toBe('scaduta')
    expect(credentialStatus({ expirationDate: '2027-01-01T00:00:00Z' }, now)).toBe('valida')
  })

  it('solo i profili dell\'operatore, con operatore che ha emesso', async () => {
    const findMany = jest.fn(async (args: any) => {
      if (args.where?.issuer) return [
        { id: 1, credentialId: 'urn:uuid:1', name: 'Badge; corso', recipientName: 'Giulia Rossi', recipientEmail: 'g@example.org', issuanceDate: '2026-11-18T10:00:00Z', revoked: false, emailStatus: 'sent', emailSentAt: '2026-11-18T10:00:05Z' },
        { id: 2, credentialId: 'urn:uuid:2', name: 'Badge', recipient: { name: 'Luca', email: 'l@example.org' }, issuanceDate: '2026-11-18T11:00:00Z', revoked: true, revocationReason: 'Errore' },
      ]
      if (args.where?.action) return [{ entityId: '1', actorId: 5 }]
      return [{ id: 5, username: 'operatore' }]
    })
    const strapi: any = {
      service: () => ({ getUserProfileIds: jest.fn().mockResolvedValue([3]) }),
      db: { query: () => ({ findMany }) },
    }
    const csv = await buildRegistryCsv(strapi, 5, { frontendUrl: 'https://badge.example.org/', now: new Date('2026-12-01T00:00:00Z') })
    expect(csv.startsWith('﻿Identificativo;Badge;')).toBe(true)
    const lines = csv.trim().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toBe('urn:uuid:1;"Badge; corso";Giulia Rossi;;;;g@example.org;2026-11-18;;valida;;sent;2026-11-18T10:00:05.000Z;operatore;https://badge.example.org/credentials/urn%3Auuid%3A1')
    expect(lines[2]).toContain(';revocata;Errore;')
    expect(findMany.mock.calls[0][0].where.issuer).toEqual({ id: { $in: [3] } })
  })

  it('operatore senza profili: solo l\'intestazione', async () => {
    const strapi: any = { service: () => ({ getUserProfileIds: jest.fn().mockResolvedValue([]) }), db: { query: () => ({ findMany: jest.fn() }) } }
    expect((await buildRegistryCsv(strapi, 9)).trim().split('\r\n')).toHaveLength(1)
  })
})
