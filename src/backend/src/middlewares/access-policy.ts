/**
 * FORK: policy di accesso "solo iscritti" (docs/sicurezza-privacy.md).
 *
 * Nel CERTo originale molte rotte sono `auth: false` (lettura di profili,
 * credenziali e destinatari, perfino create/update/delete degli achievement) e
 * con `auth: false` Strapi non applica i permessi di ruolo. Questo middleware
 * applica la policy a tutto /api indipendentemente da come sono dichiarate le
 * rotte, comprese quelle che l'upstream aggiungerà:
 *
 * 1. PUBBLICO: solo la validazione in lettura (verifica per urn:uuid, validate,
 *    verifica di un file, kit per urn:uuid), il login e il recupero password;
 * 2. DISATTIVATO per tutti: rotte inutilizzate dal portale e rischiose;
 * 3. tutto il resto richiede un JWT users-permissions valido di un utente non
 *    bloccato. Il controllo di proprietà resta nei controller.
 *
 * Il percorso è quello già riscritto da api-version-alias (/api/v1 -> /api).
 */
import type { Context, Next } from 'koa'

type Rule = [methods: string, pattern: RegExp]

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
// ctx.path non è decodificato: il frontend codifica ':' come %3A (qui già in minuscolo)
const URN = `urn(?::|%3a)uuid(?::|%3a)${UUID}`

// FORK (v7.1): pubblici solo la verifica dal link o dal QR e l'anteprima pulita del
// badge. Verifica di file, validate di JWT/JSON esterni e kit sono per gli operatori:
// chi riceve il badge ha già attestato e kit nell'email, e un terzo può verificare i
// file su verifybadge.org (did:web e lista di revoca restano pubblici).
export const PUBLIC_RULES: Rule[] = [
  ['GET', new RegExp(`^/api/credentials/${URN}/verify$`)],
  ['GET', new RegExp(`^/api/ob3/credentials/${URN}/preview\\.png$`)],
  ['POST', /^\/api\/auth\/local$/],
  ['POST', /^\/api\/auth\/forgot-password$/],
  ['POST', /^\/api\/auth\/reset-password$/],
  ['GET', /^\/api\/health$/],
]

export const DISABLED_RULES: Rule[] = [
  // registrazione e accessi esterni: il servizio non li offre
  ['*', /^\/api\/auth\/local\/register$/],
  ['*', /^\/api\/auth\/(?:email-confirmation|send-email-confirmation)$/],
  ['*', /^\/api\/connect\//],
  ['*', /^\/api\/auth\/[^/]+\/callback$/],
  // amministrazione utenti e file: solo dal CMS
  ['*', /^\/api\/users(?!\/me$)(?:\/|$)/],
  ['*', /^\/api\/users-permissions\//],
  ['*', /^\/api\/upload(?:\/|$)/],
  ['*', /^\/api\/metrics$/],
  // scritture dirette sulle credenziali: si emette, revoca e rinnova solo con le azioni dedicate
  ['POST', /^\/api\/credentials$/],
  ['PUT,PATCH,DELETE', /^\/api\/credentials\/[^/]+$/],
  ['POST', /^\/api\/credentials\/(?:import|expiration-check)$/],
  ['GET', /^\/api\/credentials\/[^/]+$/],
  ['GET', /^\/api\/credentials\/[^/]+\/(?:certificate|status)$/],
  ['GET', /^\/api\/verify\//],
  // FORK (F-10): verifica e kit solo per urn:uuid, anche con il login (l'id numerico
  // permetteva di scorrere le credenziali di tutti). /operator controlla la proprietà.
  ['GET', new RegExp(`^/api/credentials/(?!${URN}/verify$)[^/]+/verify$`)],
  ['GET', new RegExp(`^/api/ob3/credentials/(?!${URN}/)(?!operator$)[^/]+/(?!operator$)[^/]+$`)],
  // letture di massa o con dati personali, non usate dal portale
  ['GET', /^\/api\/achievements\/[^/]+\/credentials$/],
  ['GET', /^\/api\/achievements\/creator\//],
  // gli achievement si gestiscono solo dal CMS: via API nessuna scrittura (upstream: anche anonima)
  ['POST,PUT,PATCH,DELETE', /^\/api\/achievements(?:\/|$)/],
  ['GET', /^\/api\/profiles\/[^/]+\/(?:keys|issuer|\.well-known\/jwks\.json)$/],
  // i profili si creano e modificano dal CMS (la creazione via API era già rotta: Strapi 5 rifiuta owner nel corpo)
  ['POST', /^\/api\/profiles$/],
  ['PUT,PATCH,DELETE', /^\/api\/profiles\/(?!me(?:\/|$))[^/]+$/],
  ['POST', /^\/api\/profiles\/me\/import$/],
  ['DELETE', /^\/api\/profiles\/me\/data$/],
  // tipi senza uso nel portale (endorsement ed evidenze), webhook (SSRF autenticato), cron manuali
  ['*', /^\/api\/(?:endorsements|evidences|revocation-lists|webhook-subscriptions)(?:\/|$)/],
  ['POST', /^\/api\/scheduled-issuances\/run-check$/],
]

function matches(rules: Rule[], method: string, path: string): boolean {
  const m = method === 'HEAD' ? 'GET' : method
  return rules.some(([methods, pattern]) => (methods === '*' || methods.split(',').includes(m)) && pattern.test(path))
}

export type AccessDecision = 'public' | 'disabled' | 'authenticated' | 'outside'

/**
 * Forma canonica del percorso, come la vede il router: koa-router non distingue
 * maiuscole e minuscole e ignora lo slash finale (sensitive: false, strict: false).
 * Senza questa normalizzazione "/API/..." o ".../" aggiravano le regole.
 */
export function canonicalPath(path: string): string {
  let p = String(path || '/').toLowerCase().replace(/\/{2,}/g, '/')
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p.replace(/^\/api\/v1(?=\/|$)/, '/api')
}

export function classify(method: string, rawPath: string): AccessDecision {
  const path = canonicalPath(rawPath)
  const m = String(method || '').toUpperCase()
  if (!path.startsWith('/api/') && path !== '/api') return 'outside'
  if (m === 'OPTIONS') return 'public' // preflight CORS, senza dati
  if (matches(DISABLED_RULES, m, path)) return 'disabled'
  if (matches(PUBLIC_RULES, m, path)) return 'public'
  return 'authenticated'
}

/**
 * FORK (F-03): strapi::body accetta multipart su ogni rotta e cancella da solo solo i
 * file del campo `files`. Sotto /api l'unica rotta che riceve file è la verifica di un
 * file: altrove il multipart si rifiuta prima che il corpo venga letto e scritto su disco.
 */
const MULTIPART_ALLOWED = new Set(['/api/ob3/verify'])

export function rejectsMultipart(method: string, rawPath: string, isMultipart: boolean): boolean {
  if (!isMultipart) return false
  const m = String(method || '').toUpperCase()
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false
  const path = canonicalPath(rawPath)
  if (!path.startsWith('/api/') && path !== '/api') return false
  return !MULTIPART_ALLOWED.has(path)
}

export default (_config: any, { strapi }: { strapi: any }) => {
  return async (ctx: Context, next: Next) => {
    if (rejectsMultipart(ctx.method, ctx.path, typeof ctx.is === 'function' && !!ctx.is('multipart/*'))) {
      ctx.status = 415
      ctx.body = { data: null, error: { status: 415, name: 'UnsupportedMediaTypeError', message: 'Formato della richiesta non accettato' } }
      return
    }
    const decision = classify(ctx.method, ctx.path)
    if (decision === 'outside' || decision === 'public') return next()

    if (decision === 'disabled') {
      ctx.status = 404
      ctx.body = { data: null, error: { status: 404, name: 'NotFoundError', message: 'Not Found' } }
      return
    }

    const header = String(ctx.request.header.authorization || '')
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1]
    let userOk = false
    if (token) {
      try {
        const payload = await strapi.plugin('users-permissions').service('jwt').verify(token)
        const userId = payload && (payload as any).id
        if (userId) {
          const user = await strapi.db.query('plugin::users-permissions.user').findOne({
            where: { id: userId },
            select: ['id', 'blocked'],
          })
          userOk = !!user && !user.blocked
          // FORK: utente verificato, per i controller con auth: false che controllano la proprietà
          if (userOk) ctx.state = Object.assign(ctx.state || {}, { policyUserId: user.id })
        }
      } catch {
        userOk = false
      }
    }
    if (!userOk) {
      ctx.status = 401
      ctx.body = { data: null, error: { status: 401, name: 'UnauthorizedError', message: 'Accesso riservato agli operatori' } }
      return
    }
    return next()
  }
}
