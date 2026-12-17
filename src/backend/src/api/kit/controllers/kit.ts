/**
 * FORK: controller del kit OB3 (PDF/A-3 firmato, PNG baked, JWT, JSON, ZIP) e
 * della verifica di qualunque file del kit.
 */
import { readFileSync, unlinkSync } from 'node:fs'
import { buildBadgePng, buildBadgePreview, buildKit, KIT_FILES, KIT_MIME, KitError, KitFile, kitFileName } from '../../../openbadges/kit/kit'
import { verifyUploadedFile } from '../../../openbadges/kit/verify-file'
import { logVerification, sha256Hex } from '../../../openbadges/ob3/verify-log'
import { buildRegistryCsv } from '../../../openbadges/registry/registry'
import { personalIdLabel, personalIdSettings } from '../../../openbadges/identity/personal-id'

const MAX_UPLOAD = 15 * 1024 * 1024

async function ownsCredentialIssuer(ctx: any, id: string): Promise<boolean> {
  const userId = ctx.state?.policyUserId ?? ctx.state?.user?.id
  if (!userId) return false
  const row = await strapi.db.query('api::credential.credential').findOne({ where: { credentialId: id }, populate: { issuer: { select: ['id'] } } })
  if (!row?.issuer?.id) return false
  return strapi.service('api::profile.multi-tenancy').userOwnsProfile(userId, row.issuer.id)
}

export default {
  // FORK: impostazioni del modulo di emissione per gli operatori
  async settings(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('Accesso riservato agli operatori')
    ctx.set('Cache-Control', 'no-store')
    return { personalId: personalIdSettings() }
  },

  // FORK: registro CSV per l'operatore (solo i suoi profili emittenti)
  async registry(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('Accesso riservato agli operatori')
    const achievementId = Number.parseInt(String(ctx.query.achievement ?? ''), 10)
    const csv = await buildRegistryCsv(strapi, ctx.state.user.id, {
      achievementId: Number.isFinite(achievementId) && achievementId > 0 ? achievementId : undefined,
      frontendUrl: String(strapi.config.get('frontend.url', '')),
    })
    const stamp = new Date().toISOString().slice(0, 10)
    ctx.set('Content-Type', 'text/csv; charset=utf-8')
    ctx.set('Content-Disposition', `attachment; filename="registro-credenziali-${stamp}.csv"`)
    ctx.set('Cache-Control', 'no-store')
    ctx.body = csv
  },

  async file(ctx) {
    const { id, file } = ctx.params
    // FORK: anteprima pubblica senza dati incorporati (unico file del kit aperto a tutti)
    if (file === 'preview.png') {
      try {
        ctx.set('Content-Type', 'image/png')
        ctx.set('Cache-Control', 'public, max-age=300')
        ctx.set('X-Content-Type-Options', 'nosniff')
        ctx.body = await buildBadgePreview(strapi, String(id))
        return
      } catch (error) {
        // FORK: sugli errori niente Content-Type immagine né cache pubblica
        ctx.remove('Content-Type'); ctx.set('Cache-Control', 'no-store')
        if (error instanceof KitError) { ctx.status = error.status; ctx.body = { error: error.message }; return }
        strapi.log.error(`[ob3-kit] anteprima: ${(error as Error).message}`)
        return ctx.internalServerError('Anteprima non generata')
      }
    }
    if (!KIT_FILES.includes(file)) return ctx.notFound('File del kit sconosciuto')
    // FORK: il kit è degli operatori del profilo emittente, non di qualunque operatore
    // (con più enti sulla stessa installazione un operatore vedeva i kit degli altri).
    if (!(await ownsCredentialIssuer(ctx, String(id)))) return ctx.notFound('Credenziale non trovata')
    try {
      // FORK: badge.png (anche anteprima nella pagina) senza generare PDF e firma
      if (file === 'badge.png') {
        const { baseName, png } = await buildBadgePng(strapi, String(id))
        ctx.set('Content-Type', 'image/png')
        ctx.set('Content-Disposition', `${ctx.query.inline ? 'inline' : 'attachment'}; filename="${kitFileName(baseName, 'badge.png')}"`)
        ctx.set('Cache-Control', 'no-store')
        ctx.set('X-Content-Type-Options', 'nosniff')
        ctx.body = png
        return
      }
      const kit = await buildKit(strapi, String(id))
      const name = kitFileName(kit.baseName, file as KitFile)
      ctx.set('Content-Type', KIT_MIME[file as KitFile])
      ctx.set('Content-Disposition', `attachment; filename="${name}"`)
      ctx.set('Cache-Control', 'no-store')
      ctx.set('X-Content-Type-Options', 'nosniff')
      ctx.body = kit.files[file as KitFile]
    } catch (error) {
      if (error instanceof KitError) {
        ctx.status = error.status
        ctx.body = { error: error.message }
        return
      }
      strapi.log.error(`[ob3-kit] ${(error as Error).message}`)
      return ctx.internalServerError('Kit non generato')
    }
  },

  /** Dettagli riservati al proprietario del profilo emittente. */
  async operator(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('Accesso riservato agli operatori')
    const id = String(ctx.params.id)
    const where = /^\d+$/.test(id) ? { id: Number(id) } : { credentialId: id }
    const row: any = await strapi.db.query('api::credential.credential').findOne({
      where,
      populate: { issuer: true, recipient: true, achievement: true },
    })
    if (!row) return ctx.notFound('Credenziale non trovata')
    const owns = await strapi.service('api::profile.multi-tenancy').userOwnsProfile(ctx.state.user.id, row.issuer?.id)
    if (!owns) return ctx.forbidden('Non sei il proprietario dell\'emittente')
    return {
      credentialId: row.credentialId,
      badge: row.achievement?.name,
      issuer: row.issuer?.name,
      recipientName: row.recipientName || row.recipient?.name,
      recipientEmail: row.recipientEmail || row.recipient?.email,
      recipientGivenName: row.recipientGivenName || null,
      recipientFamilyName: row.recipientFamilyName || null,
      personalId: row.recipientIdNumber
        ? { label: personalIdLabel({ type: row.recipientIdType, number: row.recipientIdNumber, country: row.recipientIdCountry || undefined }, personalIdSettings()), number: row.recipientIdNumber }
        : null,
      issuanceDate: row.issuanceDate,
      expirationDate: row.expirationDate,
      emailStatus: row.emailStatus || null,
      emailSentAt: row.emailSentAt || null,
      emailError: row.emailError || null,
      revoked: !!row.revoked,
      revocationReason: row.revoked ? row.revocationReason : null,
      signed: !!row.ob3Jwt,
      sha256: row.ob3Sha256 || null,
    }
  },

  async verify(ctx) {
    let buf: Buffer | null = null
    const uploaded = ctx.request.files?.file
    const file = Array.isArray(uploaded) ? uploaded[0] : uploaded
    // FORK: il file temporaneo di formidable si legge in memoria e si cancella SEMPRE
    // (anche in caso di errore o file troppo grande); non viene mai copiato altrove.
    const tmpPath: string | undefined = file ? (file.filepath || file.path) : undefined
    try {
      if (file) {
        if ((file.size ?? 0) > MAX_UPLOAD) return ctx.badRequest('File troppo grande (max 15 MB)')
        buf = readFileSync(tmpPath as string)
      } else if (typeof ctx.request.body?.jwt === 'string') {
        buf = Buffer.from(ctx.request.body.jwt, 'utf8')
      } else if (typeof ctx.request.body?.credential === 'string') {
        buf = Buffer.from(ctx.request.body.credential, 'utf8')
      } else if (ctx.request.body?.credential && typeof ctx.request.body.credential === 'object') {
        buf = Buffer.from(JSON.stringify(ctx.request.body.credential), 'utf8')
      }
      return await verifyBuffer(ctx, buf)
    } finally {
      // anche file con altri nomi di campo o multipli: tutti i temporanei vanno rimossi
      const paths = new Set<string>()
      if (tmpPath) paths.add(tmpPath)
      for (const f of Object.values(ctx.request.files || {}).flat() as any[]) {
        const p = f?.filepath || f?.path
        if (p) paths.add(p)
      }
      for (const p of paths) {
        try { unlinkSync(p) } catch { /* già rimosso o assente */ }
      }
    }
  },
}

async function verifyBuffer(ctx, buf: Buffer | null) {
  if (!buf || buf.length === 0) return ctx.badRequest('Carica un file (campo "file") oppure invia "jwt"')
  if (buf.length > MAX_UPLOAD) return ctx.badRequest('File troppo grande (max 15 MB)')
  const result: any = await verifyUploadedFile(strapi, buf)
  logVerification(strapi, {
    endpoint: 'ob3/verify',
    credentialId: result.credential?.id,
    issuer: result.issuer,
    source: result.source,
    via: result.via,
    inputSha256: sha256Hex(buf),
    verified: !!result.verified,
    checks: result.checks,
  })
  return result
}
