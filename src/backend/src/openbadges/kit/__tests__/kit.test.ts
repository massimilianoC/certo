import { generateKeyPairSync, createPrivateKey } from 'node:crypto'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString } from 'pdf-lib'
import QRCode from 'qrcode'
import sharp from 'sharp'
import { bakePng, bakeSvg, readPngCredential, readSvgCredential } from '../baking'
import { createZip, readZip } from '../zip'
import { buildAttestatoPdf } from '../pdf'
import { pdfSignerFor, signAttestato } from '../pdf-sign'

const JWT = 'eyJhbGciOiJSUzI1NiJ9.eyJpZCI6InVybjp1dWlkOjEifQ.c2lnbmF0dXJh'
const DID = 'did:web:badge.example.org:ob3:issuer'

async function png(alpha = true) {
  return sharp({ create: { width: 64, height: 64, channels: alpha ? 4 : 3, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } }).png().toBuffer()
}

describe('baked badge (OB3 §5.3)', () => {
  it('PNG: iTXt openbadgecredential non compresso con il JWT, unico', async () => {
    const baked = bakePng(await png(), JWT)
    expect(readPngCredential(baked)).toBe(JWT)
    const twice = bakePng(baked, 'a.b.c')
    expect(readPngCredential(twice)).toBe('a.b.c')
    expect(twice.toString('latin1').split('openbadgecredential').length - 1).toBe(1)
    expect((await sharp(twice).metadata()).width).toBe(64) // resta un PNG valido
  })

  it('SVG: attributo verify subito dopo <svg>, namespace OB3', () => {
    const baked = bakeSvg('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect/></svg>', JWT)
    expect(baked).toContain('xmlns:openbadges="https://purl.imsglobal.org/ob/v3p0"')
    expect(baked).toMatch(/<svg[^>]*><openbadges:credential verify="[^"]+"><\/openbadges:credential><rect\/>/)
    expect(readSvgCredential(baked)).toBe(JWT)
    expect(readSvgCredential('<svg><openbadges:credential><![CDATA[{"a":1}]]></openbadges:credential></svg>')).toBe('{"a":1}')
  })
})

describe('zip', () => {
  it('scrive e rilegge', () => {
    const zip = createZip([{ name: 'credential.jwt', data: Buffer.from(JWT) }, { name: 'LEGGIMI.txt', data: Buffer.from('è') }])
    const entries = readZip(zip)
    expect(entries.map(e => e.name)).toEqual(['credential.jwt', 'LEGGIMI.txt'])
    expect(entries[1].data.toString()).toBe('è')
  })
})

describe('attestato PDF/A-3 firmato', () => {
  const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
  const info = {
    serviceName: 'Open Badge di prova',
    issuerName: 'Ente di prova',
    issuerUrl: 'https://example.org/',
    recipientName: 'Destinatario Prova',
    badgeName: 'Badge di prova',
    badgeDescription: 'Descrizione con accenti: àèéìòù',
    criteria: 'Partecipazione alle attività.',
    issuanceDate: '2026-11-18T10:00:00Z',
    credentialId: 'urn:uuid:11111111-2222-4333-8444-555555555555',
    verifyUrl: 'https://badge.example.org/credentials/urn%3Auuid%3A11111111-2222-4333-8444-555555555555',
    issuerDid: DID,
    test: true,
  }

  it('contiene XMP PDF/A-3B, OutputIntent, allegati e una firma PAdES', async () => {
    const flat = await sharp(await png()).flatten({ background: '#ffffff' }).png().toBuffer()
    const baked = bakePng(await png(), JWT)
    const qr = await QRCode.toBuffer(info.verifyUrl, { type: 'png', width: 300, margin: 1 })
    const doc = await buildAttestatoPdf(info, { badgePng: flat, bakedPng: baked, qrPng: qr, jwt: JWT, now: new Date('2026-11-18T12:00:00Z') })
    const signer = pdfSignerFor(createPrivateKey(pem), { did: DID, didDocumentUrl: 'https://badge.example.org/ob3/issuer/did.json', name: 'Ente di prova' })
    const signed = await signAttestato(doc, signer, { reason: 'Attestato', location: 'Italia', name: 'Ente di prova', contactInfo: 'openbadge@example.org' })

    const text = signed.toString('latin1')
    expect(text).toContain('/ByteRange')
    expect(text).toContain('/ETSI.CAdES.detached')
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>')

    const pdf = await PDFDocument.load(signed)
    expect(pdf.getPageCount()).toBe(2)
    expect(pdf.catalog.lookup(PDFName.of('OutputIntents'), PDFArray).size()).toBe(1)
    const names = pdf.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray)
    const files: Record<string, Buffer> = {}
    for (let i = 0; i < names.size(); i += 2) {
      const spec = names.lookup(i + 1, PDFDict)
      expect(spec.get(PDFName.of('AFRelationship'))).toBe(PDFName.of('Data'))
      const st = spec.lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F')) as PDFRawStream
      files[(names.lookup(i) as PDFString).decodeText()] = inflateSync(Buffer.from(st.getContents()))
    }
    expect(files['credential.jwt'].toString()).toBe(JWT)
    expect(readPngCredential(files['badge.png'])).toBe(JWT)

    // per veraPDF (fuori dai test): OB3_PDF_OUT=cartella
    if (process.env.OB3_PDF_OUT) {
      mkdirSync(process.env.OB3_PDF_OUT, { recursive: true })
      writeFileSync(join(process.env.OB3_PDF_OUT, 'attestato-test.pdf'), signed)
    }
  })
})
