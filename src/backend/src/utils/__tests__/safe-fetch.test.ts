import { assertSafeUrl, isNonPublicAddress, safeFetchJson, SafeFetchError } from '../safe-fetch'
import { resolveDidWeb } from '../did-web'
import { fetchRevocationList } from '../../openbadges/ob3/external'

const GENERIC = 'Documento DID non raggiungibile'
const opts = { errorMessage: GENERIC }
const pub = async () => [{ address: '93.184.216.34', family: 4 }]

describe('isNonPublicAddress', () => {
  it.each([
    '0.0.0.0', '10.1.2.3', '127.0.0.1', '127.255.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '100.64.0.1', '100.127.255.254', '224.0.0.1', '239.1.1.1', '255.255.255.255', '192.0.0.8',
    '::', '::1', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1',
    '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::7f00:1', '2001:db8::1', 'non-un-ip',
    // FORK: 6to4 con IPv4 non pubblico incorporato, Teredo sempre
    '2002:7f00:1::', '2002:c0a8:101::1', '2002:a9fe:a9fe::', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001::1',
  ])('rifiuta %s', ip => expect(isNonPublicAddress(ip)).toBe(true))

  it.each(['93.184.216.34', '8.8.8.8', '172.32.0.1', '100.63.255.255', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '2002:0808:0808::1', '2002:5db8:d822::1'])(
    'accetta %s', ip => expect(isNonPublicAddress(ip)).toBe(false))
})

describe('assertSafeUrl', () => {
  it('rifiuta http, porte diverse da 443 e credenziali', async () => {
    await expect(assertSafeUrl('http://example.org/x', GENERIC, pub)).rejects.toThrow(GENERIC)
    await expect(assertSafeUrl('https://example.org:8443/x', GENERIC, pub)).rejects.toThrow(GENERIC)
    await expect(assertSafeUrl('https://u:p@example.org/x', GENERIC, pub)).rejects.toThrow(GENERIC)
    await expect(assertSafeUrl('https://example.org:443/x', GENERIC, pub)).resolves.toBeInstanceOf(URL)
  })

  it('rifiuta IP letterali privati senza interrogare il DNS', async () => {
    const lookup = jest.fn()
    for (const u of ['https://127.0.0.1/', 'https://10.0.0.5/', 'https://[::1]/', 'https://[fd00::1]/', 'https://[::ffff:127.0.0.1]/', 'https://2130706433/']) {
      await expect(assertSafeUrl(u, GENERIC, lookup)).rejects.toThrow(GENERIC)
    }
    expect(lookup).not.toHaveBeenCalled()
  })

  it('rifiuta un host che risolve a un IP privato (lookup simulato)', async () => {
    const lookup = async () => [{ address: '10.0.0.7', family: 4 }]
    await expect(assertSafeUrl('https://evil.example.org/', GENERIC, lookup)).rejects.toThrow(GENERIC)
  })

  it('rifiuta se ANCHE UNO solo degli indirizzi è privato', async () => {
    const lookup = async () => [{ address: '93.184.216.34', family: 4 }, { address: '169.254.169.254', family: 4 }]
    await expect(assertSafeUrl('https://mixed.example.org/', GENERIC, lookup)).rejects.toThrow(GENERIC)
    const v6 = async () => [{ address: '93.184.216.34', family: 4 }, { address: 'fe80::1', family: 6 }]
    await expect(assertSafeUrl('https://mixed6.example.org/', GENERIC, v6)).rejects.toThrow(GENERIC)
  })

  it('rifiuta se il DNS fallisce o non restituisce indirizzi', async () => {
    await expect(assertSafeUrl('https://x.example.org/', GENERIC, async () => { throw new Error('ENOTFOUND') })).rejects.toThrow(GENERIC)
    await expect(assertSafeUrl('https://x.example.org/', GENERIC, async () => [])).rejects.toThrow(GENERIC)
  })
})

describe('safeFetchJson', () => {
  const okResponse = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, ...init })

  it('passa redirect:error, signal con timeout e restituisce il JSON', async () => {
    const fetcher = jest.fn().mockResolvedValue(okResponse('{"id":"did:web:example.org"}'))
    const doc = await safeFetchJson('https://example.org/.well-known/did.json', { ...opts, lookup: pub, fetcher })
    expect(doc).toEqual({ id: 'did:web:example.org' })
    const init = fetcher.mock.calls[0][1]
    expect(init.redirect).toBe('error')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('un redirect rifiutato dal fetch diventa errore generico, senza dettagli', async () => {
    const fetcher = jest.fn().mockRejectedValue(new TypeError('fetch failed: unexpected redirect to http://169.254.169.254/'))
    const error: any = await safeFetchJson('https://example.org/d.json', { ...opts, lookup: pub, fetcher }).catch(e => e)
    expect(error).toBeInstanceOf(SafeFetchError)
    expect(error.message).toBe(GENERIC)
    expect(error.message).not.toMatch(/169|redirect/)
  })

  it('lo status HTTP e i byte del corpo non arrivano al chiamante', async () => {
    const fetcher = jest.fn().mockResolvedValue(okResponse('<html>segreto-interno</html>', { status: 403 }))
    const error: any = await safeFetchJson('https://example.org/d.json', { ...opts, lookup: pub, fetcher }).catch(e => e)
    expect(error.message).toBe(GENERIC)
    const notJson = jest.fn().mockResolvedValue(okResponse('<html>segreto-interno</html>'))
    const error2: any = await safeFetchJson('https://example.org/d.json', { ...opts, lookup: pub, fetcher: notJson }).catch(e => e)
    expect(error2.message).toBe(GENERIC)
    expect(error2.message).not.toMatch(/segreto|Unexpected/)
  })

  it('si ferma al tetto di byte durante lo streaming', async () => {
    let pulled = 0
    const stream = new ReadableStream({
      pull(controller) {
        pulled++
        controller.enqueue(new Uint8Array(100 * 1024).fill(97))
        if (pulled > 50) controller.close()
      },
    })
    const fetcher = jest.fn().mockResolvedValue(new Response(stream, { status: 200 }))
    const error: any = await safeFetchJson('https://example.org/big.json', { ...opts, lookup: pub, fetcher, maxBytes: 256 * 1024 }).catch(e => e)
    expect(error).toBeInstanceOf(SafeFetchError)
    expect(pulled).toBeLessThan(10) // non ha letto i 5 MB offerti
  })

  it('rifiuta subito un content-length oltre il tetto', async () => {
    const fetcher = jest.fn().mockResolvedValue(okResponse('{}', { headers: { 'content-length': String(10 * 1024 * 1024) } }))
    await expect(safeFetchJson('https://example.org/d.json', { ...opts, lookup: pub, fetcher })).rejects.toThrow(GENERIC)
  })

  it('non chiama fetch se l\'host risolve a un IP privato', async () => {
    const fetcher = jest.fn()
    const lookup = async () => [{ address: '127.0.0.1', family: 4 }]
    await expect(safeFetchJson('https://evil.example.org/d.json', { ...opts, lookup, fetcher })).rejects.toThrow(GENERIC)
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('resolveDidWeb e fetchRevocationList senza fetcher iniettato', () => {
  it('rifiutano gli indirizzi privati prima di qualsiasi richiesta', async () => {
    const spy = jest.spyOn(globalThis, 'fetch')
    await expect(resolveDidWeb('did:web:127.0.0.1')).rejects.toThrow(GENERIC)
    await expect(resolveDidWeb('did:web:localhost')).rejects.toThrow(GENERIC)
    await expect(fetchRevocationList('https://10.0.0.1/list.json')).rejects.toThrow('Lista di revoca non raggiungibile')
    await expect(fetchRevocationList('http://example.org/list.json')).rejects.toThrow('Lista di revoca non raggiungibile')
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})
