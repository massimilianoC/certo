// FORK: fetch sicuro per le richieste originate da input pubblico (did:web di
// terzi, liste di revoca di terzi). Difende da SSRF: solo https sulla porta 443,
// DNS risolto prima della richiesta e rifiutato se QUALSIASI indirizzo è non
// pubblico, nessun redirect, timeout, corpo letto in streaming con tetto di byte.
//
// RISCHIO RESIDUO (DNS rebinding): fetch() risolve di nuovo il nome per conto suo,
// quindi tra il nostro lookup e la connessione un DNS ostile può restituire un
// altro indirizzo (TOCTOU). Per chiuderlo del tutto servirebbe connettersi
// all'IP già verificato (agente con `lookup` fisso) oppure un proxy in uscita con
// regole di rete; qui si riduce il rischio senza eliminarlo. Un firewall in uscita sul
// server (blocco verso reti private e metadata 169.254.169.254) resta la difesa di fondo.

import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export type LookupFn = (hostname: string) => Promise<Array<{ address: string, family?: number }>>

/** Errore con messaggio generico per il chiamante e dettaglio solo per il log. */
export class SafeFetchError extends Error {
  constructor(message: string, public detail?: string) {
    super(message)
    this.name = 'SafeFetchError'
  }
}

function v4NonPublic(a: number, b: number, c: number): boolean {
  return a === 0 // 0.0.0.0/8
    || a === 10
    || (a === 100 && b >= 64 && b <= 127) // CGNAT 100.64/10
    || a === 127
    || (a === 169 && b === 254) // link-local e metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && c === 0) // 192.0.0.0/24
    || (a === 192 && b === 0 && c === 2) // TEST-NET-1
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19)) // benchmark
    || (a === 198 && b === 51 && c === 100) // TEST-NET-2
    || (a === 203 && b === 0 && c === 113) // TEST-NET-3
    || a >= 224 // multicast, riservati, broadcast
}

function parseV6(ip: string): number[] | null {
  let s = ip.split('%')[0].toLowerCase()
  // coda IPv4 (es. ::ffff:1.2.3.4) -> due gruppi esadecimali
  const tail = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (tail) {
    const o = tail.slice(1).map(Number)
    if (o.some(n => n > 255)) return null
    s = `${s.slice(0, tail.index)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null
  const groups = [...head, ...(halves.length === 2 ? Array(missing).fill('0') : []), ...rest]
  if (groups.length !== 8) return null
  const out = groups.map(g => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : Number.NaN))
  return out.some(Number.isNaN) ? null : out
}

/** true se l'indirizzo NON è un indirizzo pubblico instradabile (o non è interpretabile). */
export function isNonPublicAddress(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) {
    const [a, b, c] = ip.split('.').map(Number)
    return v4NonPublic(a, b, c)
  }
  if (kind === 6) {
    const g = parseV6(ip)
    if (!g) return true
    // ::, ::1
    if (g.slice(0, 7).every(x => x === 0) && (g[7] === 0 || g[7] === 1)) return true
    const first5Zero = g.slice(0, 5).every(x => x === 0)
    // IPv4-mapped (::ffff:a.b.c.d) e IPv4-compatible (::a.b.c.d): si valuta l'IPv4 incorporato
    if (first5Zero && (g[5] === 0xffff || g[5] === 0)) {
      return v4NonPublic(g[6] >> 8, g[6] & 255, g[7] >> 8)
    }
    // NAT64 64:ff9b::/96: IPv4 incorporato
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every(x => x === 0)) {
      return v4NonPublic(g[6] >> 8, g[6] & 255, g[7] >> 8)
    }
    // FORK: 6to4 2002::/16: IPv4 incorporato nei gruppi 2-3, pubblico solo se lo e' l'IPv4
    if (g[0] === 0x2002) return v4NonPublic(g[1] >> 8, g[1] & 255, g[2] >> 8)
    // FORK: Teredo 2001:0000::/32: sempre non pubblico
    if (g[0] === 0x2001 && g[1] === 0) return true
    if ((g[0] & 0xfe00) === 0xfc00) return true // ULA fc00::/7
    if ((g[0] & 0xffc0) === 0xfe80) return true // link-local fe80::/10
    if ((g[0] & 0xffc0) === 0xfec0) return true // site-local (deprecato)
    if ((g[0] & 0xff00) === 0xff00) return true // multicast
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true // documentazione
    return false
  }
  return true
}

const defaultLookup: LookupFn = hostname => dnsLookup(hostname, { all: true })

function logDetail(message: string) {
  const log = (globalThis as any).strapi?.log
  if (log?.warn) log.warn(`[safe-fetch] ${message}`)
  else console.warn(`[safe-fetch] ${message}`)
}

export interface SafeFetchOptions {
  /** Messaggio generico restituito al chiamante in ogni errore. */
  errorMessage: string
  timeoutMs?: number
  maxBytes?: number
  headers?: Record<string, string>
  lookup?: LookupFn
  fetcher?: typeof fetch
}

/** Controlla schema, porta e indirizzi risolti di un URL; lancia SafeFetchError. */
export async function assertSafeUrl(rawUrl: string, errorMessage: string, lookup: LookupFn = defaultLookup): Promise<URL> {
  const fail = (detail: string) => {
    logDetail(detail)
    return new SafeFetchError(errorMessage, detail)
  }
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw fail('URL non valido')
  }
  if (url.protocol !== 'https:') throw fail(`schema non ammesso: ${url.protocol}`)
  if (url.port && url.port !== '443') throw fail(`porta non ammessa: ${url.port}`)
  if (url.username || url.password) throw fail('credenziali nell\'URL')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  let addresses: Array<{ address: string }>
  if (isIP(host)) {
    addresses = [{ address: host }]
  } else {
    try {
      addresses = await lookup(host)
    } catch (error) {
      throw fail(`DNS non risolto per ${host}: ${(error as Error).message}`)
    }
  }
  if (!addresses.length) throw fail(`nessun indirizzo per ${host}`)
  const bad = addresses.find(a => isNonPublicAddress(a.address))
  if (bad) throw fail(`${host} risolve a un indirizzo non pubblico (${bad.address})`)
  return url
}

/** Legge il corpo in streaming e si ferma appena supera maxBytes. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {})
    throw new Error(`corpo dichiarato troppo grande (${declared} byte)`)
  }
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error(`corpo oltre il tetto di ${maxBytes} byte`)
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** GET https verso un host pubblico; restituisce il corpo come testo (max 256 KB di default). */
export async function safeFetchText(rawUrl: string, options: SafeFetchOptions): Promise<string> {
  const { errorMessage, timeoutMs = 5000, maxBytes = 256 * 1024, lookup = defaultLookup, fetcher = fetch } = options
  const url = await assertSafeUrl(rawUrl, errorMessage, lookup)
  try {
    const response = await fetcher(url.toString(), {
      headers: options.headers,
      redirect: 'error', // un redirect potrebbe puntare a una rete interna
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      throw new Error(`HTTP ${response.status}`) // lo status resta nel log, non va al chiamante
    }
    return await readCapped(response, maxBytes)
  } catch (error) {
    if (error instanceof SafeFetchError) throw error
    const detail = `${url.hostname}: ${(error as Error).message}`
    logDetail(detail)
    throw new SafeFetchError(errorMessage, detail)
  }
}

/** Come safeFetchText ma interpreta il corpo come JSON (errore generico se non lo è). */
export async function safeFetchJson<T = any>(rawUrl: string, options: SafeFetchOptions): Promise<T> {
  const text = await safeFetchText(rawUrl, options)
  try {
    return JSON.parse(text) as T
  } catch (error) {
    const detail = `JSON non valido da ${rawUrl}: ${(error as Error).message}`
    logDetail(detail)
    throw new SafeFetchError(options.errorMessage, detail)
  }
}
