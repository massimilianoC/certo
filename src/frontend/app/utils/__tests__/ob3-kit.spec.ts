import type { PDFRawStream, PDFString } from 'pdf-lib'
import { inflateSync } from 'node:zlib'
import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  bakePng,
  bakeSvg,
  buildCertificatePdf,
  buildReadme,
  crc32,
  createZip,
  extractJsonMember,
  OB3_SVG_NAMESPACE,
  readBakedPng,
} from '~/utils/ob3-kit'

const enc = new TextEncoder()
const dec = new TextDecoder()

// 1x1 transparent PNG
const PNG_1PX = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))

// Credential text kept byte-for-byte: odd spacing, escapes, non-ASCII, "]]>"
const CREDENTIAL = '{"@context":["https://www.w3.org/ns/credentials/v2"], "id":"urn:uuid:1234",  "name":"Città \\"verde\\" {x}","note":"a]]>b","n":1.50,"proof":{"type":"Ed25519Signature2020","jws":"aa.bb.cc"}}'
const EXPORT_RESPONSE = `{"data":${CREDENTIAL},"meta":{"format":"OpenBadges3.0"}}`
const VERIFY_RESPONSE = `{"verified":true,"checks":[{"check":"proof","result":"success","message":null}],"credential":${CREDENTIAL},"rawCredential":{"id":3,"name":"{\\"}"}}`

function pngChunks(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const chunks: { type: string, data: Uint8Array, crcOk: boolean }[] = []
  let offset = 8
  while (offset < png.length) {
    const length = view.getUint32(offset)
    const typeAndData = png.subarray(offset + 4, offset + 8 + length)
    chunks.push({
      type: dec.decode(png.subarray(offset + 4, offset + 8)),
      data: png.subarray(offset + 8, offset + 8 + length),
      crcOk: view.getUint32(offset + 8 + length) === crc32(typeAndData),
    })
    offset += 12 + length
  }
  return chunks
}

describe('extractJsonMember', () => {
  it('returns the exact bytes of the export `data` member', () => {
    const slice = extractJsonMember(enc.encode(EXPORT_RESPONSE), 'data')
    expect(slice && dec.decode(slice)).toBe(CREDENTIAL)
  })

  it('returns the exact bytes of the verify `credential` member', () => {
    const slice = extractJsonMember(enc.encode(VERIFY_RESPONSE), 'credential')
    expect(slice && dec.decode(slice)).toBe(CREDENTIAL)
  })

  it('handles whitespace and returns null for missing keys or non-objects', () => {
    expect(dec.decode(extractJsonMember(enc.encode(' {\n "a" : [1, "]"] ,"b":true}'), 'a')!)).toBe('[1, "]"]')
    expect(extractJsonMember(enc.encode(EXPORT_RESPONSE), 'missing')).toBeNull()
    expect(extractJsonMember(enc.encode('[1,2]'), 'data')).toBeNull()
    expect(extractJsonMember(enc.encode('{"data":'), 'data')).toBeNull()
  })
})

describe('bakePng', () => {
  it('adds one uncompressed iTXt openbadgecredential chunk before IEND', () => {
    const baked = bakePng(PNG_1PX, enc.encode(CREDENTIAL))
    const chunks = pngChunks(baked)
    expect(chunks.every(c => c.crcOk)).toBe(true)
    expect(chunks.at(-1)!.type).toBe('IEND')
    expect(chunks.at(-2)!.type).toBe('iTXt')
    const data = chunks.at(-2)!.data
    expect(dec.decode(data.subarray(0, 20))).toBe('openbadgecredential\0')
    expect(Array.from(data.subarray(20, 24))).toEqual([0, 0, 0, 0]) // no compression, empty language/translated keyword
    expect(readBakedPng(baked)).toBe(CREDENTIAL)
  })

  it('replaces an existing credential instead of adding a second one', () => {
    const twice = bakePng(bakePng(PNG_1PX, enc.encode('{"old":1}')), enc.encode(CREDENTIAL))
    expect(pngChunks(twice).filter(c => c.type === 'iTXt')).toHaveLength(1)
    expect(readBakedPng(twice)).toBe(CREDENTIAL)
  })

  it('rejects non-PNG input', () => {
    expect(() => bakePng(enc.encode('<svg/>'), enc.encode(CREDENTIAL))).toThrow()
  })
})

describe('bakeSvg', () => {
  it('adds the namespace and one openbadges:credential element right after <svg>', () => {
    const svg = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
    const baked = bakeSvg(bakeSvg(svg, '{"old":1}'), CREDENTIAL)
    expect(baked).toContain(`xmlns:openbadges="${OB3_SVG_NAMESPACE}"`)
    expect(baked.match(/<openbadges:credential>/g)).toHaveLength(1)
    expect(baked.match(/xmlns:openbadges=/g)).toHaveLength(1)
    expect(baked).toMatch(/viewBox="0 0 10 10" xmlns:openbadges="[^"]+"><openbadges:credential><!\[CDATA\[/)

    // text content = concatenation of the CDATA sections ("]]>" is split across two)
    const body = /<openbadges:credential>([\s\S]*)<\/openbadges:credential>/.exec(baked)![1]!
    const text = Array.from(body.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g), m => m[1]).join('')
    expect(text).toBe(CREDENTIAL)
  })
})

describe('createZip', () => {
  it('writes a stored ZIP with consistent central directory', () => {
    const files = [
      { name: 'a.txt', data: enc.encode('ciao') },
      { name: 'credential.json', data: enc.encode(CREDENTIAL) },
    ]
    const zip = createZip(files, new Date(2026, 10, 18, 12, 0, 0))
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    const eocd = zip.length - 22
    expect(view.getUint32(eocd, true)).toBe(0x06054B50)
    expect(view.getUint16(eocd + 10, true)).toBe(2)
    let cd = view.getUint32(eocd + 16, true)
    for (const file of files) {
      expect(view.getUint32(cd, true)).toBe(0x02014B50)
      expect(view.getUint32(cd + 16, true)).toBe(crc32(file.data))
      const nameLength = view.getUint16(cd + 28, true)
      expect(dec.decode(zip.subarray(cd + 46, cd + 46 + nameLength))).toBe(file.name)
      const local = view.getUint32(cd + 42, true)
      expect(view.getUint32(local, true)).toBe(0x04034B50)
      const start = local + 30 + view.getUint16(local + 26, true)
      expect(dec.decode(zip.subarray(start, start + file.data.length))).toBe(dec.decode(file.data))
      cd += 46 + nameLength
    }
  })
})

describe('buildCertificatePdf', () => {
  const info = {
    serviceName: 'Open Badge di prova',
    recipientName: 'Maria Rossi',
    badgeName: 'Volontariato attivo',
    badgeDescription: 'Riconoscimento per l\'attività svolta. Emoji non supportata: 🏅',
    criteria: 'Almeno 40 ore di attività documentate.',
    issuerName: 'Ente di prova',
    issuerUrl: 'https://example.org/',
    issuanceDate: '2026-11-18T10:00:00.000Z',
    credentialId: 'urn:uuid:0b1c6a8e-2f43-4c1e-9f67-1d2b3c4d5e6f',
    verifyUrl: 'https://badge.example.org/credentials/urn%3Auuid%3A0b1c6a8e-2f43-4c1e-9f67-1d2b3c4d5e6f',
    verified: true,
  }

  it('embeds credential.json byte-for-byte with AFRelationship Data', async () => {
    const credentialJson = enc.encode(CREDENTIAL)
    const bytes = await buildCertificatePdf(info, { badgeImage: PNG_1PX, qrPng: PNG_1PX, credentialJson })
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(1)
    const [w, h] = [pdf.getPage(0).getWidth(), pdf.getPage(0).getHeight()]
    expect([Math.round(w), Math.round(h)]).toEqual([595, 842])

    const names = pdf.catalog.lookup(PDFName.of('Names'), PDFDict)
    const embedded = names.lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray)
    expect((embedded.lookup(0) as PDFString).decodeText()).toBe('credential.json')
    const spec = embedded.lookup(1, PDFDict)
    expect(spec.get(PDFName.of('AFRelationship'))).toBe(PDFName.of('Data'))
    expect(pdf.catalog.lookup(PDFName.of('AF'), PDFArray).size()).toBe(1)
    const stream = spec.lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F')) as PDFRawStream
    expect(stream.dict.get(PDFName.of('Subtype'))).toBe(PDFName.of('application/json'))
    expect(dec.decode(inflateSync(stream.getContents()))).toBe(CREDENTIAL)
  })

  // FORK: credenziali VC-JWT, si allega il JWT firmato
  it('attaches credential.jwt instead of the JSON when the signed JWT is available', async () => {
    const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJpZCI6InVybjp1dWlkOjEifQ.c2ln'
    const bytes = await buildCertificatePdf(info, { credentialJson: enc.encode(CREDENTIAL), credentialJwt: enc.encode(jwt) })
    const pdf = await PDFDocument.load(bytes)
    const names = pdf.catalog.lookup(PDFName.of('Names'), PDFDict)
    const embedded = names.lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray)
    expect(embedded.size()).toBe(2)
    expect((embedded.lookup(0) as PDFString).decodeText()).toBe('credential.jwt')
    const stream = embedded.lookup(1, PDFDict).lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F')) as PDFRawStream
    expect(stream.dict.get(PDFName.of('Subtype'))).toBe(PDFName.of('application/jwt'))
    expect(dec.decode(inflateSync(stream.getContents()))).toBe(jwt)
  })

  it('works without attachment and without images', async () => {
    const bytes = await buildCertificatePdf({ ...info, recipientName: undefined, verified: undefined })
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.catalog.get(PDFName.of('Names'))).toBeUndefined()
  })
})

describe('buildReadme', () => {
  it('contains the verification URL, the credential ID and LinkedIn steps', () => {
    const text = buildReadme({
      serviceName: 'Open Badge di prova',
      badgeName: 'Volontariato attivo',
      credentialId: 'urn:uuid:1',
      verifyUrl: 'https://badge.example.org/credentials/urn%3Auuid%3A1',
    }, { pdf: true, badge: true, json: false })
    expect(text).toContain('https://badge.example.org/credentials/urn%3Auuid%3A1')
    expect(text).toContain('ID credenziale: urn:uuid:1')
    expect(text).toContain('Licenze e certificazioni')
    expect(text).not.toContain('incorporata')
  })

  it('describes credential.jwt as the signed file when present (fork)', () => {
    const text = buildReadme({
      serviceName: 'Open Badge di prova',
      badgeName: 'Volontariato attivo',
      credentialId: 'urn:uuid:1',
      verifyUrl: 'https://badge.example.org/credentials/urn%3Auuid%3A1',
    }, { pdf: true, badge: true, json: true, jwt: true })
    expect(text).toContain('credential.jwt: la credenziale digitale firmata')
    expect(text).toContain('La firma è nel file credential.jwt')
    expect(text).toContain('incorporata')
  })
})
