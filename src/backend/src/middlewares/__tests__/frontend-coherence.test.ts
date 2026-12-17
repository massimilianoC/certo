// FORK: ogni chiamata del portale deve passare la policy. Una revisione ha trovato
// la pagina "Emetti" chiusa per sbaglio: questo test confronta le chiamate del
// frontend (sorgente) con classify(). Le eccezioni sono codice morto upstream,
// che nessuna pagina usa; aggiungerne una richiede di verificarlo.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { classify } from '../access-policy'

const FRONTEND = join(__dirname, '../../../../frontend')
const DIRS = ['app', 'server'].map(d => join(FRONTEND, d))

const SAMPLE_URN = 'urn:uuid:00000000-0000-4000-8000-000000000000'

const DEAD_UPSTREAM = new Set([
  'POST /api/auth/local/register', // registrazione chiusa
  'GET /api/connect/X', // OAuth non configurato
  'POST /api/credentials/import',
  'GET /api/credentials/X', // getCertificate, non usato
  'GET /api/profiles/X/keys', // getIssuerKeys, non usato
  'POST /api/profiles', // profili dal CMS
  'POST /api/achievements', 'PUT /api/achievements/X', 'DELETE /api/achievements/X', // achievement dal CMS
])

function files(dir: string): string[] {
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.') || name === '__tests__') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(files(p))
    else if (/\.(ts|vue)$/.test(name) && !/\.spec\.ts$/.test(name)) out.push(p)
  }
  return out
}

function calls(): Array<{ method: string, path: string, where: string }> {
  const found: Array<{ method: string, path: string, where: string }> = []
  for (const file of DIRS.flatMap(files)) {
    const src = readFileSync(file, 'utf8')
    const re = /(?:this\.(get|post|put|delete|patch)\s*(?:<[^>]*>)?\s*\(\s*|\b(?:\$fetch|fetch)\s*(?:<[^>]*>)?\s*\(\s*)[`'"](?:\$\{[^}]+\})?(\/api\/[^`'"?\s]*)[^`'"]*[`'"]([^)]{0,200})/g
    for (const m of src.matchAll(re)) {
      const explicit = /method:\s*['"](\w+)['"]/.exec(m[3] || '')?.[1]
      const method = (m[1] || explicit || 'GET').toUpperCase()
      const path = m[2].replace(/\$\{[^}]+\}/g, 'X').replace(/\/+$/, '')
      found.push({ method, path, where: file.replace(FRONTEND + '/', '') })
    }
  }
  return found
}

describe('coerenza frontend / access-policy', () => {
  const all = calls()

  it('trova le chiamate del portale', () => {
    expect(all.length).toBeGreaterThan(20)
    expect(all.some(c => c.path === '/api/credentials/issue')).toBe(true)
  })

  it('nessuna chiamata usata dal portale è disattivata', () => {
    const blocked = all
      // F-10: verifica e kit accettano solo urn:uuid, che il portale passa come id
      .filter(c => classify(c.method, c.path) === 'disabled' && classify(c.method, c.path.replace(/\/X(?=\/|$)/g, `/${SAMPLE_URN}`)) === 'disabled')
      .map(c => `${c.method} ${c.path}`)
      .filter(k => !DEAD_UPSTREAM.has(k))
    expect([...new Set(blocked)]).toEqual([])
  })
})
