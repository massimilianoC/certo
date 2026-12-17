// FORK: estrazione della credenziale da un file caricato nella pagina di verifica.
// Accetta tutti i formati che il servizio consegna: JWT, JSON, PNG baked, SVG baked,
// PDF (allegato credential.jwt o badge.png) e lo ZIP del kit.

import { inflateSync } from 'node:zlib'
import { isPng, readPngCredential, readSvgCredential } from './baking'
import { isZip, readZip } from './zip'

export type Source = 'jwt' | 'json' | 'png' | 'svg' | 'pdf' | 'zip'

export interface Extracted {
  source: Source
  via?: string // file interno da cui è stata letta (zip/pdf)
  jwt?: string
  json?: any
}

const COMPACT_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const MAX = 15 * 1024 * 1024
export const MAX_SVG = 2 * 1024 * 1024 // FORK (F-04)

function fromText(text: string, source: Source, via?: string): Extracted | null {
  const t = text.trim().replace(/^﻿/, '')
  if (COMPACT_JWT.test(t)) return { source, via, jwt: t }
  if (t.startsWith('{')) {
    try {
      return { source, via, json: JSON.parse(t) }
    } catch {
      return null
    }
  }
  return null
}

// FORK: tetto complessivo ai byte decompressi degli stream del PDF (zip bomb in PDF).
export const MAX_PDF_DECOMPRESSED = 20 * 1024 * 1024
// FORK (F-05): tetti della scansione degli stream.
const MAX_PDF_STREAMS = 2000
const MAX_PDF_STREAM_OUT = 4 * 1024 * 1024
const MAX_PDF_RAW_STREAM = 256 * 1024

/**
 * FORK (F-05): credenziale da un PDF senza interpretarlo. pdf-lib, al caricamento,
 * decomprimeva per intero ogni object stream senza tetto: un PDF di 1-2 MB poteva
 * esaurire la memoria del backend. Qui si scorrono gli stream nei byte del file e se
 * ne prova la decompressione Flate (un solo livello) con un tetto per stream e uno
 * comune. Vale il primo JWT compatto; altrimenti un PNG con la credenziale
 * incorporata. La firma si verifica dopo, quindi non conta da quale stream arriva.
 * pdf-lib resta solo per generare l'attestato.
 */
export function pdfStreamCandidates(buf: Buffer): { jwt?: string, png?: Buffer, tooLarge: boolean } {
  let budget = MAX_PDF_DECOMPRESSED
  let tooLarge = false
  let png: Buffer | undefined
  let pos = 0
  for (let n = 0; n < MAX_PDF_STREAMS && budget > 0; n++) {
    const kw = buf.indexOf('stream', pos, 'latin1')
    if (kw < 0) break
    pos = kw + 6
    if (kw >= 3 && buf.toString('latin1', kw - 3, kw) === 'end') continue // endstream
    let start = pos
    if (buf[start] === 0x0d) start++
    if (buf[start] !== 0x0a) {
      if (buf[pos] !== 0x0d) continue // "stream" non seguito da fine riga
    } else start++
    const stop = buf.indexOf('endstream', start, 'latin1')
    if (stop < 0) break
    pos = stop + 9
    const raw = buf.subarray(start, stop)
    let data: Buffer | null = null
    const cap = Math.min(budget, MAX_PDF_STREAM_OUT)
    try {
      data = inflateSync(raw, { maxOutputLength: Math.max(1, cap) })
      budget -= data.length
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
        tooLarge = true
        budget -= cap
        continue
      }
      data = raw.length <= MAX_PDF_RAW_STREAM ? raw : null // stream non compresso
    }
    if (!data) continue
    const text = data.length <= MAX_PDF_RAW_STREAM ? data.toString('latin1').trim() : ''
    if (COMPACT_JWT.test(text)) return { jwt: text, png, tooLarge }
    if (!png && isPng(data)) {
      try {
        if (readPngCredential(data)) png = Buffer.from(data)
      } catch {
        // PNG senza credenziale valida: si prosegue
      }
    }
  }
  return { png, tooLarge }
}

// Ordine di preferenza per estensione (i nomi dei file del kit sono base_tipo.ext)
const PREFERENCE_EXT = ['.jwt', '.png', '.svg', '.pdf', '.json']
const byPreference = (names: string[]) =>
  [...names].sort((a, b) => rank(a) - rank(b))
const rank = (name: string) => {
  const i = PREFERENCE_EXT.findIndex(ext => name.toLowerCase().endsWith(ext))
  return i < 0 ? 99 : i
}

export async function extractCredential(buf: Buffer, depth = 0): Promise<Extracted> {
  if (buf.length > MAX) throw new Error('File troppo grande')
  if (isZip(buf)) {
    if (depth > 0) throw new Error('ZIP annidato')
    const entries = readZip(buf)
    const byName = new Map(entries.map(e => [e.name.split('/').pop()!, e.data]))
    for (const name of byPreference([...byName.keys()])) {
      const data = byName.get(name)
      if (!data || rank(name) === 99) continue
      try {
        const inner = await extractCredential(data, depth + 1)
        return { ...inner, source: 'zip', via: name }
      } catch {
        // prova il file successivo
      }
    }
    throw new Error('Nello ZIP non c\'è una credenziale Open Badges')
  }
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    const found = pdfStreamCandidates(buf) // FORK (F-05)
    if (found.jwt) return { source: 'pdf', via: 'allegato .jwt', jwt: found.jwt }
    if (found.png) {
      const inner = await extractCredential(found.png, depth + 1)
      return { ...inner, source: 'pdf', via: 'allegato .png' }
    }
    if (found.tooLarge) throw new Error('Allegati del PDF troppo grandi una volta decompressi')
    throw new Error('Il PDF non contiene una credenziale allegata')
  }
  if (isPng(buf)) {
    const text = readPngCredential(buf)
    const found = text && fromText(text, 'png')
    if (found) return found
    throw new Error('Il PNG non contiene una credenziale Open Badges (baked badge)')
  }
  const text = buf.toString('utf8')
  if (/<svg[\s>]/.test(text.slice(0, 4096))) {
    if (buf.length > MAX_SVG) throw new Error('SVG troppo grande') // FORK (F-04)
    const inner = readSvgCredential(text)
    const found = inner && fromText(inner, 'svg')
    if (found) return found
    throw new Error('L\'SVG non contiene una credenziale Open Badges')
  }
  const found = fromText(text, COMPACT_JWT.test(text.trim()) ? 'jwt' : 'json')
  if (found) return found
  throw new Error('Formato non riconosciuto: servono JWT, JSON, PNG, SVG, PDF o ZIP del kit')
}
