// FORK: attestato PDF/A-3b generato dal server.
// - font incorporati (Sarabun, IBM Plex Mono: OFL), profilo colore sRGB (OutputIntent)
// - metadati XMP coerenti con il dizionario Info, pdfaid part=3 conformance=B
// - credential.jwt allegato (AFRelationship Data), seconda pagina con il JWT leggibile
// - immagini senza trasparenza (appiattite su bianco prima dell'inserimento)

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  AFRelationship, PDFDocument, PDFFont, PDFHexString, PDFName, PDFString, rgb,
} from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'

export interface AttestatoInfo {
  serviceName: string
  issuerName: string
  issuerUrl?: string
  recipientName?: string
  /** FORK: identificativo personale stampato sotto il nome (solo se l'achievement lo chiede) */
  personalIdLine?: string
  badgeName: string
  badgeDescription?: string
  criteria?: string
  issuanceDate: string
  expirationDate?: string
  credentialId: string
  verifyUrl: string
  issuerDid: string
  test: boolean
}

export interface AttestatoAssets {
  badgePng?: Buffer // senza trasparenza, per la pagina
  bakedPng?: Buffer // badge.png con la credenziale incorporata, allegato
  qrPng: Buffer
  jwt: string
  now?: Date
  jwtFileName?: string // nome dell'allegato (default credential.jwt)
  pngFileName?: string // nome dell'allegato (default badge.png)
}

const assetsDir = () => process.env.OB3_ASSETS_DIR || join(process.cwd(), 'assets')
const cache = new Map<string, Buffer>()
const asset = (rel: string) => {
  if (!cache.has(rel)) cache.set(rel, readFileSync(join(assetsDir(), rel)))
  return cache.get(rel)!
}

export function formatItalianDate(value?: string): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Rome' }).format(d)
}

function wrap(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    const candidate = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate
      continue
    }
    if (line) out.push(line)
    let rest = word
    while (font.widthOfTextAtSize(rest, size) > maxWidth) {
      let cut = rest.length
      while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--
      out.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    line = rest
  }
  if (line) out.push(line)
  return out
}

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isoSeconds = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')

function xmp(meta: { title: string, author: string, subject: string, keywords: string, creatorTool: string, producer: string, date: Date }) {
  const date = isoSeconds(meta.date)
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
    xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <dc:format>application/pdf</dc:format>
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(meta.title)}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>${xmlEscape(meta.author)}</rdf:li></rdf:Seq></dc:creator>
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(meta.subject)}</rdf:li></rdf:Alt></dc:description>
   <pdf:Keywords>${xmlEscape(meta.keywords)}</pdf:Keywords>
   <pdf:Producer>${xmlEscape(meta.producer)}</pdf:Producer>
   <xmp:CreatorTool>${xmlEscape(meta.creatorTool)}</xmp:CreatorTool>
   <xmp:CreateDate>${date}</xmp:CreateDate>
   <xmp:ModifyDate>${date}</xmp:ModifyDate>
   <xmp:MetadataDate>${date}</xmp:MetadataDate>
   <pdfaid:part>3</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`
}

/** PDF/A-3b non ancora firmato (la firma si applica con signAttestato). */
export async function buildAttestatoPdf(info: AttestatoInfo, assets: AttestatoAssets): Promise<PDFDocument> {
  const now = assets.now ?? new Date()
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.registerFontkit(fontkit)

  const title = `${info.test ? '[PROVA] ' : ''}${info.badgeName}${info.recipientName ? ` - ${info.recipientName}` : ''}`
  const meta = {
    title,
    author: info.issuerName,
    subject: 'Attestato Open Badges 3.0 con credenziale digitale firmata (VC-JWT) allegata',
    keywords: `Open Badges 3.0; ${info.credentialId}; ${info.issuerDid}`,
    creatorTool: `${info.serviceName} (CERTo, AGPL-3.0)`,
    producer: 'pdf-lib 1.17.1',
    date: new Date(Math.floor(now.getTime() / 1000) * 1000),
  }
  pdf.setTitle(meta.title)
  pdf.setAuthor(meta.author)
  pdf.setSubject(meta.subject)
  pdf.setKeywords([meta.keywords])
  pdf.setCreator(meta.creatorTool)
  pdf.setProducer(meta.producer)
  pdf.setCreationDate(meta.date)
  pdf.setModificationDate(meta.date)
  pdf.setLanguage('it-IT')

  // Metadati XMP (non compressi) e OutputIntent sRGB: requisiti PDF/A
  const ctx = pdf.context
  const metadata = ctx.stream(Buffer.from(xmp(meta), 'utf8'), { Type: 'Metadata', Subtype: 'XML' })
  pdf.catalog.set(PDFName.of('Metadata'), ctx.register(metadata))
  const icc = ctx.flateStream(asset('icc/sRGB-v2-micro.icc'), { N: 3 })
  const outputIntent = ctx.obj({
    Type: 'OutputIntent',
    S: 'GTS_PDFA1',
    OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
    Info: PDFString.of('sRGB IEC61966-2.1'),
    DestOutputProfile: ctx.register(icc),
  })
  pdf.catalog.set(PDFName.of('OutputIntents'), ctx.obj([ctx.register(outputIntent)]))
  const docId = createHash('md5').update(`${info.credentialId}|${isoSeconds(meta.date)}`).digest('hex')
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(docId), PDFHexString.of(docId)])

  const regular = await pdf.embedFont(asset('fonts/Sarabun-Regular.ttf'), { subset: false })
  const bold = await pdf.embedFont(asset('fonts/Sarabun-Bold.ttf'), { subset: false })
  const heavy = await pdf.embedFont(asset('fonts/Sarabun-ExtraBold.ttf'), { subset: false })
  const mono = await pdf.embedFont(asset('fonts/IBMPlexMono-Regular.ttf'), { subset: false })

  const dark = rgb(0.07, 0.07, 0.07)
  const grey = rgb(0.36, 0.36, 0.36)
  const accent = rgb(0, 0, 0)
  const A4: [number, number] = [595.28, 841.89]

  // ---- Pagina 1: attestato -------------------------------------------------
  const page = pdf.addPage(A4)
  const { width, height } = page.getSize()
  const margin = 56
  const contentWidth = width - 2 * margin
  let y = height - margin

  const lines = (font: PDFFont, text: string, size: number, maxWidth: number, maxLines = Infinity) => {
    const all = wrap(font, text, size, maxWidth)
    return all.length > maxLines ? [...all.slice(0, maxLines - 1), `${all[maxLines - 1]} …`] : all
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
  if (info.test) {
    page.drawText('PROVA - NON VALIDO COME ATTESTATO', { x: margin, y: height - 44, size: 9, font: bold, color: rgb(0.7, 0, 0) })
  }

  centered(info.serviceName, bold, 11, grey)
  y -= 8
  centered('Attestato di riconoscimento digitale', heavy, 22)
  y -= 12

  if (assets.badgePng) {
    const image = await pdf.embedPng(assets.badgePng)
    const scale = Math.min(130 / image.width, 130 / image.height, 1)
    const w = image.width * scale
    const h = image.height * scale
    y -= h
    page.drawImage(image, { x: (width - w) / 2, y, width: w, height: h })
    y -= 10
  }

  if (info.recipientName) {
    centered('Conferito a', regular, 11, grey)
    y -= 2
    centered(info.recipientName, heavy, 24)
    if (info.personalIdLine) {
      y -= 2
      centered(info.personalIdLine, regular, 10, grey)
    }
    y -= 6
  }
  centered(info.badgeName, bold, 16, accent)
  if (info.badgeDescription) {
    y -= 4
    centered(info.badgeDescription, regular, 10.5, grey, 4)
  }
  y -= 12

  const field = (label: string, value?: string, font = regular, maxLines = 3) => {
    if (!value) return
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

  const qrSize = 110
  const boxY = 60
  const qr = await pdf.embedPng(assets.qrPng)
  page.drawImage(qr, { x: margin, y: boxY, width: qrSize, height: qrSize })
  const textX = margin + qrSize + 16
  const textWidth = width - margin - textX
  y = boxY + qrSize
  left('Verifica: inquadra il QR o apri l\'indirizzo.', bold, 10.5, dark, textX, textWidth)
  y -= 2
  left(info.verifyUrl, mono, 8, dark, textX, textWidth)
  y -= 4
  left('Allegati a questo PDF: la credenziale Open Badges 3.0 firmata (file .jwt) e l\'immagine del badge con la credenziale incorporata (file .png). Per il validatore ufficiale 1EdTech (verifybadge.org) carica uno dei due. Il testo della credenziale è a pagina 2.', regular, 9, grey, textX, textWidth)
  y -= 2
  left(`Documento PDF/A-3 firmato digitalmente da ${info.issuerName}. Generato il ${formatItalianDate(now.toISOString())} da ${info.serviceName} (software CERTo, AGPL-3.0).`, regular, 7.5, grey, textX, textWidth)

  // ---- Pagina 2: credenziale digitale --------------------------------------
  const p2 = pdf.addPage(A4)
  y = height - margin
  const p2left = (text: string, font: PDFFont, size: number, color = dark) => {
    for (const line of wrap(font, text, size, contentWidth)) {
      y -= size * 1.35
      p2.drawText(line, { x: margin, y, size, font, color })
    }
  }
  p2left('Credenziale digitale (Open Badges 3.0, VC-JWT)', heavy, 16)
  y -= 6
  p2left(`Emittente: ${info.issuerName} - ${info.issuerDid}`, regular, 9.5, grey)
  p2left(`ID credenziale: ${info.credentialId}`, regular, 9.5, grey)
  y -= 6
  p2left('Il testo qui sotto è la credenziale firmata. È identico al file .jwt allegato a questo PDF e incluso nel kit ZIP. Per verificarla: pagina di verifica dell\'emittente (indirizzo e QR a pagina 1), oppure validatore ufficiale 1EdTech (verifybadge.org) caricando il file .jwt o l\'immagine .png.', regular, 9.5)
  y -= 8
  // JWT spezzato a larghezza fissa: copiando e unendo le righe si ottiene il JWT
  const monoSize = 7
  const perLine = Math.floor(contentWidth / mono.widthOfTextAtSize('M', monoSize))
  for (let i = 0; i < assets.jwt.length; i += perLine) {
    y -= monoSize * 1.4
    if (y < margin) break
    p2.drawText(assets.jwt.slice(i, i + perLine), { x: margin, y, size: monoSize, font: mono, color: dark })
  }

  await pdf.attach(Buffer.from(assets.jwt, 'utf8'), assets.jwtFileName || 'credential.jwt', {
    mimeType: 'application/jwt',
    description: 'Credenziale Open Badges 3.0 firmata (VC-JWT, RS256)',
    creationDate: meta.date,
    modificationDate: meta.date,
    afRelationship: AFRelationship.Data,
  })
  if (assets.bakedPng) {
    await pdf.attach(assets.bakedPng, assets.pngFileName || 'badge.png', {
      mimeType: 'image/png',
      description: 'Badge Open Badges 3.0 con la credenziale firmata incorporata (baked PNG)',
      creationDate: meta.date,
      modificationDate: meta.date,
      afRelationship: AFRelationship.Data,
    })
  }

  return pdf
}
