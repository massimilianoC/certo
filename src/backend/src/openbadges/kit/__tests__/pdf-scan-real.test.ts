// FORK (F-05): la scansione degli stream legge un attestato reale anche con
// un'immagine del badge grande (stream di pixel oltre il tetto per stream).
import sharp from 'sharp'
import QRCode from 'qrcode'
import { bakePng } from '../baking'
import { buildAttestatoPdf } from '../pdf'
import { extractCredential } from '../extract'

const JWT = 'eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJkaWQ6d2ViOmV4YW1wbGUub3JnIn0.c2lnbmF0dXJh'

it('attestato con immagine 2000x2000 a colori: il JWT allegato si estrae', async () => {
  const noise = Buffer.alloc(2000 * 2000 * 4)
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24
  const big = await sharp(noise, { raw: { width: 2000, height: 2000, channels: 4 } }).png().toBuffer()
  const flat = await sharp(big).flatten({ background: '#ffffff' }).png().toBuffer()
  const qr = await QRCode.toBuffer('https://badge.example.org/x', { type: 'png', width: 300, margin: 1 })
  const doc = await buildAttestatoPdf({
    serviceName: 'Prova', issuerName: 'Ente', issuerUrl: 'https://example.org/', recipientName: 'Nome', badgeName: 'Badge',
    badgeDescription: 'd', criteria: 'c', issuanceDate: '2026-11-18T10:00:00Z', credentialId: 'urn:uuid:11111111-2222-4333-8444-555555555555',
    verifyUrl: 'https://badge.example.org/x', issuerDid: 'did:web:example.org', test: true,
  } as any, { badgePng: flat, bakedPng: bakePng(big, JWT), qrPng: qr, jwt: JWT, now: new Date('2026-11-18T12:00:00Z') })
  const bytes = Buffer.from(await doc.save())
  const out = await extractCredential(bytes)
  expect(out).toMatchObject({ source: 'pdf', jwt: JWT })
}, 30000)
