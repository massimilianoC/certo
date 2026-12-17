/**
 * FORK: helpers for the downloadable credential kit (PDF certificate, baked
 * badge, ZIP). Everything runs in the browser; the backend is not involved
 * beyond the existing public/authenticated endpoints.
 *
 * The OB3 credential is always handled as the exact bytes emitted by the
 * backend: it is sliced out of the API response, never re-serialized.
 */
import type { PDFFont } from 'pdf-lib'
import { AFRelationship, PDFDocument, rgb, StandardFonts } from 'pdf-lib'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// ---------------------------------------------------------------------------
// Exact JSON member extraction
// ---------------------------------------------------------------------------

/**
 * Return the raw bytes of a top-level member of a JSON object, e.g. `data`
 * of `{"data":{...},"meta":{...}}`, without parsing and re-serializing it.
 * Returns null if the member is missing or the input is not a JSON object.
 */
export function extractJsonMember(bytes: Uint8Array, key: string): Uint8Array | null {
  const QUOTE = 0x22
  const BACKSLASH = 0x5C
  const isWs = (c: number) => c === 0x20 || c === 0x09 || c === 0x0A || c === 0x0D
  let i = 0
  const n = bytes.length
  const skipWs = () => {
    while (i < n && isWs(bytes[i]!)) {
      i++
    }
  }
  // Scan a string starting at bytes[i] === '"'; leaves i after the closing quote.
  const skipString = () => {
    i++
    while (i < n) {
      const c = bytes[i]!
      if (c === BACKSLASH) {
        i += 2
        continue
      }
      i++
      if (c === QUOTE) {
        return
      }
    }
    throw new Error('Unterminated string')
  }
  // Scan any JSON value starting at bytes[i]; leaves i after it.
  const skipValue = () => {
    skipWs()
    const c = bytes[i]
    if (c === QUOTE) {
      skipString()
      return
    }
    if (c === 0x7B || c === 0x5B) {
      let depth = 0
      while (i < n) {
        const d = bytes[i]!
        if (d === QUOTE) {
          skipString()
          continue
        }
        if (d === 0x7B || d === 0x5B) {
          depth++
        }
        else if (d === 0x7D || d === 0x5D) {
          depth--
          if (depth === 0) {
            i++
            return
          }
        }
        i++
      }
      throw new Error('Unterminated container')
    }
    // number, true, false, null
    while (i < n && !isWs(bytes[i]!) && bytes[i] !== 0x2C && bytes[i] !== 0x7D && bytes[i] !== 0x5D) {
      i++
    }
  }

  try {
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      i = 3
    }
    skipWs()
    if (bytes[i] !== 0x7B) {
      return null
    }
    i++
    while (i < n) {
      skipWs()
      if (bytes[i] === 0x7D) {
        return null
      }
      if (bytes[i] !== QUOTE) {
        return null
      }
      const keyStart = i
      skipString()
      const name = JSON.parse(decoder.decode(bytes.subarray(keyStart, i)))
      skipWs()
      if (bytes[i] !== 0x3A) {
        return null
      }
      i++
      skipWs()
      const valueStart = i
      skipValue()
      if (name === key) {
        const slice = bytes.slice(valueStart, i)
        JSON.parse(decoder.decode(slice)) // sanity check: must be valid JSON
        return slice
      }
      skipWs()
      if (bytes[i] === 0x2C) {
        i++
      }
    }
  }
  catch {
    return null
  }
  return null
}

// ---------------------------------------------------------------------------
// CRC32 (PNG chunks, ZIP)
// ---------------------------------------------------------------------------

let crcTable: Uint32Array | null = null

export function crc32(bytes: Uint8Array, crc = 0): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
      }
      crcTable[n] = c >>> 0
    }
  }
  let c = (crc ^ 0xFFFFFFFF) >>> 0
  for (let i = 0; i < bytes.length; i++) {
    c = crcTable[(c ^ bytes[i]!) & 0xFF]! ^ (c >>> 8)
  }
  return (c ^ 0xFFFFFFFF) >>> 0
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

// ---------------------------------------------------------------------------
// Open Badges 3.0 baking (spec section 5.3 "Baked Badge")
// ---------------------------------------------------------------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
export const OB3_PNG_KEYWORD = 'openbadgecredential'
export const OB3_SVG_NAMESPACE = 'https://purl.imsglobal.org/ob/v3p0'

export function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b)
}

/**
 * Bake an OB3 credential (exact JSON bytes) into a PNG: one uncompressed
 * iTXt chunk with keyword "openbadgecredential", inserted before IEND.
 * An existing openbadgecredential chunk is replaced (spec: MUST NOT appear
 * more than once).
 */
export function bakePng(png: Uint8Array, credential: Uint8Array): Uint8Array {
  if (!isPng(png)) {
    throw new Error('Not a PNG image')
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const keyword = encoder.encode(OB3_PNG_KEYWORD)
  const kept: Uint8Array[] = [png.subarray(0, 8)]
  let iend: Uint8Array | null = null
  let offset = 8
  while (offset + 12 <= png.length) {
    const length = view.getUint32(offset)
    const type = decoder.decode(png.subarray(offset + 4, offset + 8))
    const end = offset + 12 + length
    if (end > png.length) {
      throw new Error('Truncated PNG chunk')
    }
    const chunk = png.subarray(offset, end)
    const data = png.subarray(offset + 8, offset + 8 + length)
    const isOldCredential = type === 'iTXt'
      && data.length > keyword.length
      && data[keyword.length] === 0
      && keyword.every((b, i) => data[i] === b)
    if (type === 'IEND') {
      iend = chunk
      break
    }
    if (!isOldCredential) {
      kept.push(chunk)
    }
    offset = end
  }
  if (!iend) {
    throw new Error('PNG without IEND chunk')
  }

  // keyword \0 compressionFlag(0) compressionMethod(0) languageTag "" \0 translatedKeyword "" \0 text
  const chunkData = concat([keyword, new Uint8Array([0, 0, 0, 0, 0]), credential])
  const typeBytes = encoder.encode('iTXt')
  const header = new Uint8Array(8)
  new DataView(header.buffer).setUint32(0, chunkData.length)
  header.set(typeBytes, 4)
  const crc = new Uint8Array(4)
  new DataView(crc.buffer).setUint32(0, crc32(chunkData, crc32(typeBytes)))
  return concat([...kept, header, chunkData, crc, iend])
}

/** Read back the credential text from a baked PNG (used by tests and for checks). */
export function readBakedPng(png: Uint8Array): string | null {
  if (!isPng(png)) {
    return null
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const prefix = encoder.encode(`${OB3_PNG_KEYWORD}\0`)
  let offset = 8
  while (offset + 12 <= png.length) {
    const length = view.getUint32(offset)
    const type = decoder.decode(png.subarray(offset + 4, offset + 8))
    const data = png.subarray(offset + 8, offset + 8 + length)
    if (type === 'iTXt' && prefix.every((b, i) => data[i] === b)) {
      // skip compression flag, method, empty language tag + \0, empty translated keyword + \0
      return decoder.decode(data.subarray(prefix.length + 4))
    }
    offset += 12 + length
  }
  return null
}

/**
 * Bake an OB3 credential (embedded proof, JSON) into an SVG: xmlns:openbadges
 * on the root element and <openbadges:credential> with the JSON in CDATA
 * directly after the <svg> start tag. An existing element is replaced.
 */
export function bakeSvg(svg: string, credentialJson: string): string {
  const cleaned = svg.replace(/<openbadges:credential\b[\s\S]*?(?:\/>|<\/openbadges:credential>)/g, '')
  const match = /<svg\b[^>]*>/.exec(cleaned)
  if (!match) {
    throw new Error('Not an SVG document')
  }
  let startTag = match[0]
  if (!/\sxmlns:openbadges\s*=/.test(startTag)) {
    const selfClosing = startTag.endsWith('/>')
    startTag = `${startTag.slice(0, selfClosing ? -2 : -1)} xmlns:openbadges="${OB3_SVG_NAMESPACE}"${selfClosing ? '/>' : '>'}`
  }
  // "]]>" cannot appear inside CDATA: split it across two sections (the text content is unchanged).
  const cdata = credentialJson.replace(/\]\]>/g, ']]]]><![CDATA[>')
  const element = `<openbadges:credential><![CDATA[${cdata}]]></openbadges:credential>`
  return cleaned.slice(0, match.index) + startTag + element + cleaned.slice(match.index + match[0].length)
}

// ---------------------------------------------------------------------------
// ZIP (stored, no compression: the PDF and PNG are already compressed)
// ---------------------------------------------------------------------------

export interface ZipEntry {
  name: string
  data: Uint8Array
}

export function createZip(entries: ZipEntry[], date = new Date()): Uint8Array {
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const dosDate = ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const crc = crc32(entry.data)
    const size = entry.data.length

    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034B50, true)
    lv.setUint16(4, 20, true) // version needed
    lv.setUint16(6, 0x0800, true) // UTF-8 file names
    lv.setUint16(8, 0, true) // stored
    lv.setUint16(10, dosTime, true)
    lv.setUint16(12, dosDate, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, name.length, true)
    local.set(name, 30)
    locals.push(local, entry.data)

    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014B50, true)
    cv.setUint16(4, 20, true) // version made by
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, dosTime, true)
    cv.setUint16(14, dosDate, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    central.set(name, 46)
    centrals.push(central)

    offset += local.length + size
  }
  const centralDir = concat(centrals)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054B50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralDir.length, true)
  ev.setUint32(16, offset, true)
  return concat([...locals, centralDir, end])
}

// ---------------------------------------------------------------------------
// Certificate data, PDF and README
// ---------------------------------------------------------------------------

export interface CertificateInfo {
  serviceName: string
  recipientName?: string
  badgeName: string
  badgeDescription?: string
  criteria?: string
  issuerName?: string
  issuerUrl?: string
  issuanceDate?: string
  expirationDate?: string
  credentialId: string
  verifyUrl: string
  /** Status from the public verification, at download time. */
  verified?: boolean
}

export function formatItalianDate(value?: string): string {
  if (!value) {
    return ''
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

/** Keep only characters the standard (WinAnsi) PDF fonts can encode. */
function encodable(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet())
  return Array.from(text.replace(/\s+/g, ' ').trim())
    .map(ch => (supported.has(ch.codePointAt(0)!) ? ch : '?'))
    .join('')
}

function wrapText(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of encodable(font, text).split(' ')) {
    const candidate = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate
      continue
    }
    if (line) {
      lines.push(line)
    }
    // hard-break words longer than a line (URLs, IDs)
    let rest = word
    while (font.widthOfTextAtSize(rest, size) > maxWidth) {
      let cut = rest.length
      while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) {
        cut--
      }
      lines.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    line = rest
  }
  if (line) {
    lines.push(line)
  }
  return lines
}

export const VERIFY_NOTE = 'Questo attestato è verificabile: inquadra il QR o visita l\'indirizzo.'
export const ATTACHMENT_NOTE = 'Il file credential.json allegato è la credenziale digitale Open Badges 3.0 firmata.'
// FORK: credenziali firmate VC-JWT (RS256): il file firmato è il JWT.
export const ATTACHMENT_NOTE_JWT = 'Il file credential.jwt allegato è la credenziale digitale Open Badges 3.0 firmata (VC-JWT).'

export interface PdfAssets {
  /** PNG or JPEG bytes of the badge image. */
  badgeImage?: Uint8Array
  /** PNG bytes of the QR code pointing at info.verifyUrl. */
  qrPng?: Uint8Array
  /** Exact OB3 credential JSON bytes, attached as credential.json. */
  credentialJson?: Uint8Array
  /** FORK: compact VC-JWT bytes; when present it is the attachment (credential.jwt). */
  credentialJwt?: Uint8Array
  now?: Date
}

/** A4 certificate with an optional embedded credential.json (AFRelationship Data). */
export async function buildCertificatePdf(info: CertificateInfo, assets: PdfAssets = {}): Promise<Uint8Array> {
  const now = assets.now ?? new Date()
  const pdf = await PDFDocument.create()
  pdf.setTitle(`${info.badgeName}${info.recipientName ? ` - ${info.recipientName}` : ''}`)
  pdf.setSubject('Attestato Open Badges 3.0')
  pdf.setAuthor(info.issuerName || info.serviceName)
  pdf.setCreator(`${info.serviceName} (CERTo, AGPL-3.0)`)
  pdf.setProducer('pdf-lib')
  pdf.setCreationDate(now)
  pdf.setModificationDate(now)

  const page = pdf.addPage([595.28, 841.89])
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const mono = await pdf.embedFont(StandardFonts.Courier)
  const dark = rgb(0.13, 0.15, 0.16)
  const grey = rgb(0.38, 0.42, 0.44)
  const accent = rgb(0.09, 0.24, 0.21)
  const { width, height } = page.getSize()
  const margin = 56
  const contentWidth = width - 2 * margin
  let y = height - margin

  // maxLines keeps long free text (descriptions, criteria) above the verification box
  const lines = (font: PDFFont, text: string, size: number, maxWidth: number, maxLines = Infinity) => {
    const all = wrapText(font, text, size, maxWidth)
    return all.length > maxLines ? [...all.slice(0, maxLines - 1), `${all[maxLines - 1]} ...`] : all
  }
  const centered = (text: string, font: PDFFont, size: number, color = dark, maxLines = Infinity) => {
    for (const line of lines(font, text, size, contentWidth, maxLines)) {
      y -= size * 1.25
      page.drawText(line, { x: (width - font.widthOfTextAtSize(line, size)) / 2, y, size, font, color })
    }
  }
  const left = (text: string, font: PDFFont, size: number, color = dark, x = margin, maxWidth = contentWidth, maxLines = Infinity) => {
    for (const line of lines(font, text, size, maxWidth, maxLines)) {
      y -= size * 1.35
      page.drawText(line, { x, y, size, font, color })
    }
  }

  page.drawRectangle({ x: 24, y: 24, width: width - 48, height: height - 48, borderColor: accent, borderWidth: 2 })

  centered(info.serviceName, bold, 11, accent)
  y -= 8
  centered('Attestato di riconoscimento digitale', bold, 20)
  y -= 12

  if (assets.badgeImage) {
    try {
      const image = isPng(assets.badgeImage)
        ? await pdf.embedPng(assets.badgeImage)
        : await pdf.embedJpg(assets.badgeImage)
      const scale = Math.min(130 / image.width, 130 / image.height, 1)
      const w = image.width * scale
      const h = image.height * scale
      y -= h
      page.drawImage(image, { x: (width - w) / 2, y, width: w, height: h })
      y -= 10
    }
    catch {
      // unsupported image format: the certificate is still valid without it
    }
  }

  if (info.recipientName) {
    centered('Conferito a', regular, 11, grey)
    y -= 2
    centered(info.recipientName, bold, 22)
    y -= 6
  }
  centered(info.badgeName, bold, 16, accent)
  if (info.badgeDescription) {
    y -= 4
    centered(info.badgeDescription, regular, 10.5, grey, 4)
  }
  y -= 12

  const field = (label: string, value?: string, font = regular, maxLines = 3) => {
    if (!value) {
      return
    }
    left(label, bold, 9, grey)
    y += 1
    left(value, font, 10.5, dark, margin, contentWidth, maxLines)
    y -= 5
  }
  field('Criteri', info.criteria, regular, 6)
  field('Emittente', [info.issuerName, info.issuerUrl].filter(Boolean).join(' - '))
  field('Data di emissione', formatItalianDate(info.issuanceDate))
  field('Scadenza', formatItalianDate(info.expirationDate))
  field('ID credenziale', info.credentialId, mono)
  if (info.verified !== undefined) {
    field(`Stato della verifica al ${formatItalianDate(now.toISOString())}`, info.verified
      ? 'Valida secondo la verifica pubblica del servizio'
      : 'NON VALIDA: verificare la pagina pubblica per i dettagli')
  }

  // Verification box at the bottom of the page
  const qrSize = 110
  const boxY = 60
  if (assets.qrPng) {
    const qr = await pdf.embedPng(assets.qrPng)
    page.drawImage(qr, { x: margin, y: boxY, width: qrSize, height: qrSize })
  }
  const textX = margin + (assets.qrPng ? qrSize + 16 : 0)
  const textWidth = width - margin - textX
  y = boxY + qrSize
  left(VERIFY_NOTE, bold, 10.5, dark, textX, textWidth)
  y -= 2
  left(info.verifyUrl, mono, 8.5, accent, textX, textWidth)
  y -= 4
  left(assets.credentialJwt
    ? ATTACHMENT_NOTE_JWT
    : assets.credentialJson
      ? ATTACHMENT_NOTE
      : 'La credenziale digitale firmata è consultabile all\'indirizzo di verifica.', regular, 9, grey, textX, textWidth)
  y -= 2
  left(`Generato il ${formatItalianDate(now.toISOString())} da ${info.serviceName} (software CERTo, AGPL-3.0).`, regular, 7.5, grey, textX, textWidth)

  if (assets.credentialJwt) {
    // FORK: allega i byte firmati, non una ricostruzione
    await pdf.attach(assets.credentialJwt, 'credential.jwt', {
      mimeType: 'application/jwt',
      description: 'Credenziale Open Badges 3.0 firmata (VC-JWT, RS256)',
      creationDate: now,
      modificationDate: now,
      afRelationship: AFRelationship.Data,
    })
  }
  else if (assets.credentialJson) {
    await pdf.attach(assets.credentialJson, 'credential.json', {
      mimeType: 'application/json',
      description: 'Credenziale Open Badges 3.0 firmata (OpenBadgeCredential)',
      creationDate: now,
      modificationDate: now,
      afRelationship: AFRelationship.Data,
    })
  }

  return pdf.save()
}

export function buildReadme(info: CertificateInfo, files: { pdf: boolean, badge: boolean, json: boolean, jwt?: boolean }): string {
  const lines = [
    `${info.serviceName} - il tuo riconoscimento digitale`,
    '='.repeat(48),
    '',
    `Riconoscimento: ${info.badgeName}`,
    ...(info.recipientName ? [`Conferito a: ${info.recipientName}`] : []),
    ...(info.issuerName ? [`Emittente: ${info.issuerName}${info.issuerUrl ? ` (${info.issuerUrl})` : ''}`] : []),
    ...(info.issuanceDate ? [`Data di emissione: ${formatItalianDate(info.issuanceDate)}`] : []),
    ...(info.expirationDate ? [`Scadenza: ${formatItalianDate(info.expirationDate)}`] : []),
    `ID credenziale: ${info.credentialId}`,
    `Pagina di verifica: ${info.verifyUrl}`,
    '',
    'COSA CONTIENE QUESTA CARTELLA',
    ...(files.pdf ? ['- attestato.pdf: l\'attestato da stampare o inviare. Contiene il QR code di verifica e, allegato, il file della credenziale.'] : []),
    ...(files.badge
      ? [files.json || files.jwt
          ? '- badge.png: l\'immagine del badge. Dentro l\'immagine è incorporata la credenziale digitale (formato Open Badges 3.0 "baked badge"): si può caricare direttamente su un validatore.'
          : '- badge.png: l\'immagine del badge.']
      : []),
    // FORK: con VC-JWT il file firmato è credential.jwt; il JSON è il suo contenuto in chiaro
    ...(files.jwt
      ? [
          '- credential.jwt: la credenziale digitale firmata (Open Badges 3.0, formato VC-JWT). È il file da usare con i validatori e i portafogli digitali. Non modificarlo: anche un solo carattere cambiato la rende non verificabile.',
          ...(files.json ? ['- credential.json: il contenuto della credenziale in chiaro, solo da leggere. La firma è nel file credential.jwt.'] : []),
        ]
      : files.json ? ['- credential.json: la credenziale digitale firmata, in formato Open Badges 3.0. Non modificarlo: anche un solo carattere cambiato la rende non verificabile.'] : []),
    '- LEGGIMI.txt: questo file.',
    '',
    'COS\'È UN OPEN BADGE',
    'Un Open Badge è un riconoscimento digitale basato su uno standard internazionale',
    '(Open Badges 3.0, 1EdTech). Contiene chi lo ha rilasciato, a chi, per che cosa e quando,',
    'ed è firmato digitalmente dall\'emittente: chiunque può controllare che sia autentico.',
    '',
    'COME VERIFICARLO',
    `- Apri la pagina di verifica: ${info.verifyUrl}`,
    '  oppure inquadra il QR code stampato sull\'attestato.',
    '- La pagina mostra se il riconoscimento è valido, revocato o scaduto.',
    '- Non serve registrarsi.',
    '',
    'COME AGGIUNGERLO A LINKEDIN',
    '1. Apri il tuo profilo LinkedIn e scegli "Aggiungi sezione del profilo".',
    '2. Seleziona "Licenze e certificazioni".',
    `3. Nome: ${info.badgeName}`,
    `4. Organizzazione emittente: ${info.issuerName || info.serviceName}`,
    ...(info.issuanceDate ? [`5. Data di rilascio: ${formatItalianDate(info.issuanceDate)}`] : ['5. Data di rilascio: quella indicata sull\'attestato']),
    `6. ID credenziale: ${info.credentialId}`,
    `7. URL credenziale: ${info.verifyUrl}`,
    '8. Salva. Puoi anche caricare badge.png o attestato.pdf come contenuto multimediale.',
    '',
    'COME CONSERVARLO',
    '- Tieni una copia di questa cartella (o del file ZIP) sul computer e in un archivio',
    '  sicuro, per esempio una chiavetta o uno spazio cloud personale.',
    '- Per dimostrare il riconoscimento basta il link di verifica; i file servono come',
    '  copia personale e per i servizi che accettano Open Badges (portafogli digitali).',
    '',
    `Per informazioni contatta l'emittente${info.issuerUrl ? ` (${info.issuerUrl})` : ''}.`,
  ]
  return `${lines.join('\r\n')}\r\n`
}
