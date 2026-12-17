// FORK: "baked badge" Open Badges 3.0, specifica §5.3.
// PNG: un solo chunk iTXt con keyword "openbadgecredential", senza compressione,
//      testo = JWT compatto (VC-JWT).
// SVG: xmlns:openbadges="https://purl.imsglobal.org/ob/v3p0" sulla radice e,
//      subito dopo il tag <svg>, <openbadges:credential verify="JWT"/>.

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export const OB3_PNG_KEYWORD = 'openbadgecredential'
export const OB3_SVG_NAMESPACE = 'https://purl.imsglobal.org/ob/v3p0'

let crcTable: Uint32Array | null = null
export function crc32(bytes: Buffer, crc = 0): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let c = (crc ^ 0xffffffff) >>> 0
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export const isPng = (b: Buffer) => b.length > 8 && b.subarray(0, 8).equals(PNG_SIGNATURE)

function* pngChunks(png: Buffer) {
  let offset = 8
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('latin1', offset + 4, offset + 8)
    const end = offset + 12 + length
    if (end > png.length) throw new Error('PNG troncato')
    yield { offset, length, type, data: png.subarray(offset + 8, offset + 8 + length), end }
    offset = end
    if (type === 'IEND') return
  }
}

function isCredentialChunk(type: string, data: Buffer) {
  return type === 'iTXt'
    && data.length > OB3_PNG_KEYWORD.length
    && data[OB3_PNG_KEYWORD.length] === 0
    && data.toString('latin1', 0, OB3_PNG_KEYWORD.length) === OB3_PNG_KEYWORD
}

/** Inserisce (o sostituisce) il chunk iTXt della credenziale prima di IEND. */
export function bakePng(png: Buffer, jwt: string): Buffer {
  if (!isPng(png)) throw new Error('Non è un PNG')
  const parts: Buffer[] = [png.subarray(0, 8)]
  let iend: Buffer | null = null
  for (const c of pngChunks(png)) {
    if (c.type === 'IEND') {
      iend = png.subarray(c.offset, c.end)
      break
    }
    if (!isCredentialChunk(c.type, c.data)) parts.push(png.subarray(c.offset, c.end))
  }
  if (!iend) throw new Error('PNG senza IEND')
  // keyword \0 flag(0) metodo(0) lingua "" \0 keyword tradotta "" \0 testo
  const data = Buffer.concat([Buffer.from(OB3_PNG_KEYWORD, 'latin1'), Buffer.from([0, 0, 0, 0, 0]), Buffer.from(jwt, 'utf8')])
  const typeAndData = Buffer.concat([Buffer.from('iTXt', 'latin1'), data])
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length, 0)
  typeAndData.copy(chunk, 4)
  chunk.writeUInt32BE(crc32(typeAndData), 8 + data.length)
  return Buffer.concat([...parts, chunk, iend])
}

/** Testo del primo chunk iTXt "openbadgecredential" (JWT o JSON), se presente. */
export function readPngCredential(png: Buffer): string | null {
  if (!isPng(png)) return null
  for (const c of pngChunks(png)) {
    if (!isCredentialChunk(c.type, c.data)) continue
    let p = OB3_PNG_KEYWORD.length + 1
    const compressed = c.data[p]
    if (compressed !== 0) throw new Error('Chunk compresso: non ammesso dalla specifica')
    p += 2
    p = c.data.indexOf(0, p) + 1 // lingua
    p = c.data.indexOf(0, p) + 1 // keyword tradotta
    return c.data.subarray(p).toString('utf8')
  }
  return null
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** SVG con <openbadges:credential verify="JWT"> subito dopo il tag di apertura <svg>. */
export function bakeSvg(svg: string, jwt: string): string {
  const cleaned = withoutSvgCredentials(svg) // FORK (F-04): senza regex con ripetizioni
  const open = cleaned.match(/<svg\b[^>]*>/)
  if (!open) throw new Error('Non è un SVG')
  let tag = open[0]
  if (!/xmlns:openbadges=/.test(tag)) {
    tag = tag.replace(/<svg\b/, `<svg xmlns:openbadges="${OB3_SVG_NAMESPACE}"`)
  }
  const element = `<openbadges:credential verify="${escapeAttr(jwt)}"></openbadges:credential>`
  const at = open.index! + open[0].length
  return cleaned.slice(0, open.index) + tag + element + cleaned.slice(at)
}

const SVG_OPEN = '<openbadges:credential'
const SVG_CLOSE = '</openbadges:credential>'

/**
 * FORK (F-04): posizione del primo elemento <openbadges:credential>, con indexOf.
 * La regex precedente era quadratica su input ostili (minuti per qualche MB).
 */
function findSvgCredential(svg: string, from = 0): { start: number, tagEnd: number, attrs: string, body: string | null, end: number } | null {
  let start = svg.indexOf(SVG_OPEN, from)
  while (start >= 0) {
    const next = svg.charAt(start + SVG_OPEN.length)
    if (/[\s/>]/.test(next)) break // \b: non un altro nome con lo stesso prefisso
    start = svg.indexOf(SVG_OPEN, start + 1)
  }
  if (start < 0) return null
  const gt = svg.indexOf('>', start)
  if (gt < 0) return null
  const selfClosing = svg.charAt(gt - 1) === '/'
  const attrs = svg.slice(start + SVG_OPEN.length, selfClosing ? gt - 1 : gt)
  if (selfClosing) return { start, tagEnd: gt + 1, attrs, body: null, end: gt + 1 }
  const close = svg.indexOf(SVG_CLOSE, gt + 1)
  if (close < 0) return null
  return { start, tagEnd: gt + 1, attrs, body: svg.slice(gt + 1, close), end: close + SVG_CLOSE.length }
}

function withoutSvgCredentials(svg: string): string {
  let out = ''
  let pos = 0
  for (let found = findSvgCredential(svg); found; found = findSvgCredential(svg, pos)) {
    out += svg.slice(pos, found.start)
    pos = found.end
    while (pos < svg.length && /\s/.test(svg.charAt(pos))) pos++
  }
  return out + svg.slice(pos)
}

function attrValue(attrs: string, name: string): string | null {
  // attrs è il solo tag di apertura: lunghezza limitata dal file, scansione lineare
  let i = attrs.indexOf(name)
  while (i >= 0) {
    const before = i === 0 ? ' ' : attrs.charAt(i - 1)
    let j = i + name.length
    while (/\s/.test(attrs.charAt(j))) j++
    if (/[\s"']/.test(before) && attrs.charAt(j) === '=') {
      j++
      while (/\s/.test(attrs.charAt(j))) j++
      const q = attrs.charAt(j)
      if (q === '"' || q === "'") {
        const close = attrs.indexOf(q, j + 1)
        if (close >= 0) return attrs.slice(j + 1, close)
      }
      return null
    }
    i = attrs.indexOf(name, i + 1)
  }
  return null
}

/** JWT dall'attributo verify, oppure JSON dal contenuto CDATA (prova incorporata). */
export function readSvgCredential(svg: string): string | null {
  const found = findSvgCredential(svg) // FORK (F-04): solo la prima occorrenza
  if (!found) return null
  const verify = attrValue(found.attrs, 'verify')
  if (verify !== null) return verify.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
  const body = (found.body || '').trim()
  const cdata = body.startsWith('<![CDATA[') && body.endsWith(']]>') ? body.slice(9, -3) : null
  return (cdata ?? body).trim() || null
}
