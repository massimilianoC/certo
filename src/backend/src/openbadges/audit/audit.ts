/**
 * FORK: registro delle azioni oltre a emissioni e revoche (che i controller
 * registrano già): accessi degli operatori e modifiche fatte dal CMS.
 *
 * - accessi: login riuscito o fallito, richiesta e uso del recupero password,
 *   cambio password; con IP del client (dal proxy fidato);
 * - CMS: creazione, modifica e cancellazione di credenziali, profili,
 *   achievement e utenti fatte dal pannello di amministrazione, con l'utente
 *   amministratore e i nomi dei campi cambiati (non i valori: niente password).
 *
 * Un errore di scrittura del registro non blocca mai l'operazione: va nel log.
 */
import type { Context, Next } from 'koa'
import { getClientIp } from '../../middlewares/rate-limit'

const AUTH_ROUTES: Record<string, string> = {
  '/api/auth/local': 'auth.login',
  '/api/auth/forgot-password': 'auth.forgot-password',
  '/api/auth/reset-password': 'auth.reset-password',
  '/api/auth/change-password': 'auth.change-password',
}

export const CMS_AUDITED_MODELS = [
  'api::credential.credential',
  'api::profile.profile',
  'api::achievement.achievement',
  'plugin::users-permissions.user',
]

const IGNORED_FIELDS = new Set(['updatedAt', 'createdAt', 'publishedAt', 'updatedBy', 'createdBy', 'documentId', 'locale', 'id'])

async function record(strapi: any, entry: Record<string, any>) {
  try {
    await strapi.service('api::audit-log-entry.audit-log').record(entry)
  } catch (error) {
    strapi.log.error(`[audit] registro non scritto (${entry.action}): ${(error as Error).message}`)
  }
}

function authAction(method: string, path: string): string | null {
  if (method !== 'POST') return null
  const p = path.toLowerCase().replace(/\/+$/, '').replace(/^\/api\/v1(?=\/)/, '/api')
  return AUTH_ROUTES[p] ?? null
}

/** Identificativo usato al login, accorciato: nel registro, non nella risposta. */
function identifierOf(body: any): string | null {
  const raw = body?.identifier ?? body?.email
  return typeof raw === 'string' ? raw.trim().toLowerCase().slice(0, 120) : null
}

/** Middleware dopo strapi::body: registra l'esito delle rotte di accesso. */
export function authAuditMiddleware(_config: any, { strapi }: { strapi: any }) {
  return async (ctx: Context, next: Next) => {
    const action = authAction(ctx.method, ctx.path)
    if (!action) return next()
    const identifier = identifierOf((ctx.request as any).body)
    try {
      await next()
    } finally {
      const ok = ctx.status >= 200 && ctx.status < 300
      const userId = (ctx.body as any)?.user?.id ?? (ctx.state as any)?.user?.id ?? null
      await record(strapi, {
        action: ok ? action : `${action}-failed`,
        entityType: 'user',
        entityId: userId ? String(userId) : '-',
        actorId: ok ? userId : null,
        metadata: { ip: getClientIp(ctx), status: ctx.status, ...(ok && userId ? {} : { identifier }) },
      })
    }
  }
}

/** Utente amministratore e percorso, se la modifica arriva dal CMS. */
export function cmsActor(strapi: any): { adminUserId: number | null, adminEmail: string | null, path: string } | null {
  const ctx = strapi.requestContext?.get?.()
  const path: string = ctx?.request?.path || ctx?.path || ''
  if (!path.startsWith('/content-manager/') && !path.startsWith('/admin/')) return null
  const user = ctx?.state?.user
  return { adminUserId: user?.id ?? null, adminEmail: user?.email ?? null, path }
}

export function changedFields(data: Record<string, unknown> | undefined): string[] {
  return Object.keys(data || {}).filter(k => !IGNORED_FIELDS.has(k)).sort()
}

/** Iscrive i lifecycle del CMS sui modelli del processo di certificazione. */
export function registerCmsAudit(strapi: any) {
  const log = (action: string) => async (event: any) => {
    const actor = cmsActor(strapi)
    if (!actor) return // operazioni del servizio: le registrano già i controller
    const result = event.result || {}
    await record(strapi, {
      action,
      entityType: event.model?.uid || 'sconosciuto',
      entityId: String(result.id ?? event.params?.where?.id ?? '-'),
      actorId: null,
      metadata: {
        via: 'cms',
        ...actor,
        fields: changedFields(event.params?.data),
        ...(result.credentialId ? { credentialId: result.credentialId } : {}),
      },
    })
  }
  strapi.db.lifecycles.subscribe({
    models: CMS_AUDITED_MODELS,
    afterCreate: log('cms.create'),
    afterUpdate: log('cms.update'),
    afterDelete: log('cms.delete'),
  })
}
