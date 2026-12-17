import { deflateRawSync, deflateSync } from 'node:zlib'
import { PDFDocument } from 'pdf-lib'
import { crc32 } from '../baking'
import { createZip, readZip } from '../zip'
import { extractCredential, MAX_PDF_DECOMPRESSED } from '../extract'
import { readSvgCredential, bakeSvg } from '../baking'

const MB = 1024 * 1024

/** ZIP con una voce deflate: la zip bomb si costruisce a mano (pochi KB che si espandono molto). */
function deflateZip(entries: Array<{ name: string, data: Buffer }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const comp = deflateRawSync(e.data)
    const name = Buffer.from(e.name)
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(e.data), 14)
    local.writeUInt32LE(comp.length, 18)
    local.writeUInt32LE(e.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    name.copy(local, 30)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc32(e.data), 16)
    central.writeUInt32LE(comp.length, 20)
    central.writeUInt32LE(0, 24) // dimensione dichiarata falsa: il controllo deve essere sui byte reali
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    name.copy(central, 46)
    locals.push(local, comp)
    centrals.push(central)
    offset += local.length + comp.length
  }
  const dir = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, dir, end])
}

describe('readZip: tetti di decompressione', () => {
  it('legge un archivio normale', () => {
    const out = readZip(createZip([{ name: 'a.txt', data: Buffer.from('ciao') }]))
    expect(out[0].data.toString()).toBe('ciao')
  })

  it('ferma una zip bomb con una voce oltre il tetto per voce (dimensione dichiarata falsa)', () => {
    const bomb = deflateZip([{ name: 'bomba.json', data: Buffer.alloc(100 * MB) }])
    expect(bomb.length).toBeLessThan(200 * 1024)
    expect(() => readZip(bomb)).toThrow(/troppo grande/)
  })

  it('ferma più voci che insieme superano il tetto totale (40 MB)', () => {
    const chunk = Buffer.alloc(15 * MB) // ogni voce è sotto il tetto per voce
    const zip = deflateZip([1, 2, 3, 4].map(i => ({ name: `v${i}.json`, data: chunk })))
    expect(() => readZip(zip)).toThrow(/troppo grande/)
  })

  it('un archivio troncato o con offset errati dà un errore pulito', () => {
    const zip = createZip([{ name: 'a.txt', data: Buffer.from('x') }])
    const broken = Buffer.from(zip)
    broken.writeUInt32LE(0xfffffff0, broken.length - 22 + 16) // offset del central directory fuori dal file
    expect(() => readZip(broken)).toThrow(/ZIP non valido/)
  })
})

describe('PDF: tetto agli stream allegati', () => {
  async function pdfWithAttachment(contents: Buffer): Promise<Buffer> {
    const pdf = await PDFDocument.create()
    pdf.addPage()
    await pdf.attach(contents, 'credential.jwt', { mimeType: 'application/jwt' })
    return Buffer.from(await pdf.save())
  }

  it('un allegato normale si estrae', async () => {
    const jwt = 'aaa.bbb.ccc'
    const out = await extractCredential(await pdfWithAttachment(Buffer.from(jwt)))
    expect(out).toMatchObject({ source: 'pdf', jwt })
  })

  it('uno stream Flate che si espande oltre il tetto dà un errore pulito', async () => {
    const pdf = await pdfWithAttachment(Buffer.alloc(MAX_PDF_DECOMPRESSED + 5 * MB))
    expect(pdf.length).toBeLessThan(200 * 1024)
    await expect(extractCredential(pdf)).rejects.toThrow(/troppo grandi/)
  })

  it('F-05: object stream che si espande a 200 MB: errore in meno di 1 s, memoria sotto controllo', async () => {
    // PDF a mano: un object stream (non un allegato) che pdf-lib avrebbe decompresso per intero
    const bomb = deflateSync(Buffer.alloc(200 * MB))
    const pdf = Buffer.concat([
      Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ' + bomb.length + ' >>\nstream\n', 'latin1'),
      bomb,
      Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
    ])
    expect(pdf.length).toBeLessThan(400 * 1024)
    const before = process.memoryUsage().rss
    const t0 = Date.now()
    await expect(extractCredential(pdf)).rejects.toThrow(/troppo grandi/)
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(process.memoryUsage().rss - before).toBeLessThan(50 * MB)
  })

  it('il tetto è complessivo: molti stream da 3 MB si fermano a 20 MB', async () => {
    const chunk = deflateSync(Buffer.alloc(3 * MB))
    const parts: Buffer[] = [Buffer.from('%PDF-1.7\n', 'latin1')]
    for (let i = 0; i < 20; i++) parts.push(Buffer.from(`${i + 1} 0 obj\n<< /Filter /FlateDecode >>\nstream\n`, 'latin1'), chunk, Buffer.from('\nendstream\nendobj\n', 'latin1'))
    await expect(extractCredential(Buffer.concat(parts))).rejects.toThrow(/troppo grandi/)
  })

  it('il JWT si trova anche in uno stream non compresso', async () => {
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Length 11 >>\nstream\r\naaa.bbb.ccc\r\nendstream\nendobj\n%%EOF', 'latin1')
    expect(await extractCredential(pdf)).toMatchObject({ source: 'pdf', jwt: 'aaa.bbb.ccc' })
  })
})

describe('SVG: lettura lineare (F-04)', () => {
  it('input ostile da 2 MB: readSvgCredential termina in meno di 200 ms', () => {
    const hostile = '<svg>' + '<openbadges:credential'.repeat(Math.floor((2 * MB) / 22))
    const t0 = Date.now()
    readSvgCredential(hostile)
    expect(Date.now() - t0).toBeLessThan(200)
    const hostile2 = '<svg><openbadges:credential ' + 'verify='.repeat(Math.floor((2 * MB) / 7)) + '>'
    const t1 = Date.now()
    readSvgCredential(hostile2)
    expect(Date.now() - t1).toBeLessThan(200)
  })

  it('un SVG oltre 2 MB è rifiutato prima della lettura', async () => {
    const big = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + ' '.repeat(3 * MB) + '</svg>')
    await expect(extractCredential(big)).rejects.toThrow(/SVG troppo grande/)
  })

  it('attributo verify con apici singoli o doppi, CDATA e solo la prima occorrenza', () => {
    expect(readSvgCredential('<svg><openbadges:credential verify="a.b.c"/></svg>')).toBe('a.b.c')
    expect(readSvgCredential("<svg><openbadges:credential  verify = 'a.b.c' ></openbadges:credential></svg>")).toBe('a.b.c')
    expect(readSvgCredential('<svg><openbadges:credential><![CDATA[{"x":1}]]></openbadges:credential></svg>')).toBe('{"x":1}')
    expect(readSvgCredential('<svg><openbadges:credentialx verify="no"/><openbadges:credential verify="a.b.c"/></svg>')).toBe('a.b.c')
    expect(readSvgCredential('<svg><openbadges:credential data-verify="x" verify="a.b.c"/></svg>')).toBe('a.b.c')
  })

  it('bakeSvg sostituisce la credenziale esistente', () => {
    const once = bakeSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'a.b.c')
    const twice = bakeSvg(once, 'd.e.f')
    expect(readSvgCredential(twice)).toBe('d.e.f')
    expect(twice.split('<openbadges:credential').length).toBe(2)
  })
})
