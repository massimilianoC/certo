import { generateCertificateSvg } from '../certificate-template'

const base = {
  recipientName: 'Mario',
  achievementName: 'Corso',
  issuerName: 'Ente di prova',
  issueDate: '2026-01-02T00:00:00Z',
  credentialId: 'abc',
  verifyUrl: 'https://certo.example.org/credentials/abc',
}

describe('certificate-template escaping', () => {
  it('escapa l\'attributo href dell\'immagine', async () => {
    const svg = await generateCertificateSvg({ ...base, badgeImageUrl: 'https://x.example/a.png" onload="alert(1)' })
    expect(svg).toContain('href="https://x.example/a.png&quot; onload=&quot;alert(1)"')
    expect(svg).not.toContain('onload="alert(1)"')
  })

  it('escapa i valori testuali interpolati', async () => {
    const svg = await generateCertificateSvg({
      ...base,
      recipientName: '<script>alert(1)</script>',
      achievementName: '<img src=x>',
      issuerName: 'A & B',
      credentialId: '"><svg onload=1>',
    })
    expect(svg).not.toContain('<script>')
    expect(svg).not.toContain('<img src=x>')
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).toContain('A &amp; B')
    expect(svg).not.toContain('"><svg onload=1>')
  })
})
