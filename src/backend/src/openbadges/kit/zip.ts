// FORK: ZIP minimale per il kit (scrittura "stored") e lettura per la verifica
// di un kit caricato (stored o deflate), con limiti contro gli archivi abnormi.

import { inflateRawSync } from 'node:zlib'
import { crc32 } from './baking'

export interface ZipEntry {
  name: string
  data: Buffer
}

export function createZip(entries: ZipEntry[], date = new Date()): Buffer {
  const dosTime = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2)
  const dosDate = ((Math.max(date.getUTCFullYear(), 1980) - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate()
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data)
    const size = entry.data.length
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // nomi UTF-8
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(size, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(name.length, 26)
    name.copy(local, 30)
    locals.push(local, entry.data)

    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(dosTime, 12)
    central.writeUInt16LE(dosDate, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(size, 20)
    central.writeUInt32LE(size, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    name.copy(central, 46)
    centrals.push(central)
    offset += local.length + size
  }
  const centralDir = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralDir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralDir, end])
}

export const isZip = (b: Buffer) => b.length > 4 && b.readUInt32LE(0) === 0x04034b50

/**
 * Legge le voci dal central directory. Limiti: 50 voci, 20 MB per voce, 40 MB
 * decompressi in totale (FORK: contro le zip bomb; la decompressione si ferma
 * appena si supera il tetto, non dopo).
 */
export function readZip(zip: Buffer, { maxEntries = 50, maxEntrySize = 20 * 1024 * 1024, maxTotalSize = 40 * 1024 * 1024 } = {}): ZipEntry[] {
  try {
    return readZipUnchecked(zip, maxEntries, maxEntrySize, maxTotalSize)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new Error('ZIP troppo grande una volta decompresso')
    const code = (error as NodeJS.ErrnoException).code
    if (error instanceof RangeError || (error as Error).name === 'RangeError' || code === 'ERR_OUT_OF_RANGE') throw new Error('ZIP non valido') // offset fuori dal file
    throw error
  }
}

function readZipUnchecked(zip: Buffer, maxEntries: number, maxEntrySize: number, maxTotalSize: number): ZipEntry[] {
  let total = 0
  let eocd = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('ZIP non valido')
  const count = zip.readUInt16LE(eocd + 10)
  if (count > maxEntries) throw new Error('ZIP con troppe voci')
  let p = zip.readUInt32LE(eocd + 16)
  const out: ZipEntry[] = []
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP non valido')
    const method = zip.readUInt16LE(p + 10)
    const compSize = zip.readUInt32LE(p + 20)
    const size = zip.readUInt32LE(p + 24)
    const nameLen = zip.readUInt16LE(p + 28)
    const extraLen = zip.readUInt16LE(p + 30)
    const commentLen = zip.readUInt16LE(p + 32)
    const localOffset = zip.readUInt32LE(p + 42)
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen
    if (size > maxEntrySize || compSize > maxEntrySize) throw new Error('Voce ZIP troppo grande')
    const lNameLen = zip.readUInt16LE(localOffset + 26)
    const lExtraLen = zip.readUInt16LE(localOffset + 28)
    const start = localOffset + 30 + lNameLen + lExtraLen
    const raw = zip.subarray(start, start + compSize)
    let data: Buffer
    if (method === 0) data = Buffer.from(raw)
    else if (method === 8) data = inflateRawSync(raw, { maxOutputLength: Math.max(1, Math.min(maxEntrySize, maxTotalSize - total)) })
    else continue
    total += data.length
    if (total > maxTotalSize) throw new Error('ZIP troppo grande una volta decompresso')
    out.push({ name, data })
  }
  return out
}
