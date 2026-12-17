/**
 * credential controller
 */

import { factories } from '@strapi/strapi'
import crypto from 'crypto'
import { credentialsRevokedTotal } from '../../../monitoring/metrics'
import { channelAlerts } from '../services/channel-alerts/index'
import { looksLikeCompactJwt, verifyExternalJwt } from '../../../openbadges/ob3/external' // FORK: verifica VC-JWT
import { publicVerificationResult } from '../../../openbadges/ob3/public' // FORK: vista pubblica
import { publishRevocationList } from '../../../openbadges/ob3/revocation' // FORK: lista di revoca
import { safeMessage } from '../../../openbadges/safe-error' // FORK: errori senza dettagli interni
import { logVerification } from '../../../openbadges/ob3/verify-log' // FORK: registro delle verifiche
import { confirmOwnCredential, embeddedProofRejected } from '../../../openbadges/kit/verify-file' // FORK (F-02, F-08)
import { scheduleArchive } from '../../../openbadges/archive/archive' // FORK: archivio di processo
import { parsePersonalId, personalIdSettings, personalIdWarnings, PersonalId } from '../../../openbadges/identity/personal-id' // FORK

// Define types to help with type assertions
interface Achievement {
  id: any
  name: string
  description: string
  image?: any
  creator?: {
    id: any
  }
}

interface Profile {
  id: any
  name: string
}

interface Credential {
  id: any
  credentialId: string
  name: string
  description: string
  issuanceDate: Date
  expirationDate?: Date
  revoked: boolean
  revocationReason?: string
  achievement?: Achievement
  issuer?: Profile
  recipient?: Profile
  evidence?: any[]
  proof?: any[]
}

// FORK: routes receive either the numeric row id or the public credentialId
// (urn:uuid:...); entityService.findOne only accepts the numeric id.
// FORK (F-09): destinatario costruito solo da stringhe. Il nome è pubblico nella
// verifica: niente "@" (un'email usata come nome finirebbe in chiaro).
const EMAIL_RE = /^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/
export function recipientFromBody(input: unknown): { name: string, email: string, givenName?: string, familyName?: string } | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  if (typeof raw.email !== 'string') return null
  const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
  // FORK: nome e cognome separati; "name" resta per i client che mandano un campo solo
  const givenName = clean(raw.givenName)
  const familyName = clean(raw.familyName)
  const name = givenName && familyName ? `${givenName} ${familyName}` : clean(raw.name)
  const email = raw.email.trim().toLowerCase()
  if (!name || name.length > 200 || name.includes('@')) return null
  if ((givenName || familyName) && (!givenName || !familyName || givenName.length > 100 || familyName.length > 100)) return null
  if (email.length > 254 || !EMAIL_RE.test(email)) return null
  return { name, email, ...(givenName ? { givenName, familyName } : {}) }
}

/**
 * FORK: destinatario completo (nome, cognome, email, identificativo personale) e avvisi.
 * L'identificativo è obbligatorio solo con OB3_PERSONAL_ID=required; il controllo formale
 * del codice fiscale dà un avviso, non blocca.
 */
export function recipientDetailsFromBody(input: unknown, env: Record<string, string | undefined> = process.env):
  { recipient: { name: string, email: string, givenName?: string, familyName?: string, personalId?: PersonalId, warnings: string[] } } | { error: string } {
  const base = recipientFromBody(input)
  if (!base) return { error: 'Nome, cognome ed email validi del destinatario sono obbligatori' }
  const settings = personalIdSettings(env)
  if (settings.mode === 'off') return { recipient: { ...base, warnings: [] } }
  const parsed = parsePersonalId((input as Record<string, unknown>).personalId)
  if (parsed.error) return { error: parsed.error }
  if (!parsed.id && settings.mode === 'required') return { error: `${settings.label} (o documento estero) obbligatorio` }
  return { recipient: { ...base, ...(parsed.id ? { personalId: parsed.id } : {}), warnings: personalIdWarnings(parsed.id, settings) } }
}

// FORK (F-11): tetto dell'emissione multipla (BATCH_ISSUE_MAX) e gruppi da 4.
const BATCH_ISSUE_CONCURRENCY = 4
export function batchIssueMax(): number {
  const n = Number.parseInt(process.env.BATCH_ISSUE_MAX || '', 10)
  return Number.isFinite(n) && n > 0 ? n : 50
}

async function resolveCredentialRowId(id: string | number) {
  if (/^\d+$/.test(String(id))) return Number(id)
  const row = await strapi.db.query('api::credential.credential').findOne({
    where: { credentialId: String(id) },
    select: ['id'],
  })
  return row ? row.id : null
}

export default factories.createCoreController('api::credential.credential', ({ strapi }) => ({
  /**
   * Custom method to issue a new Open Badge credential
   */
  async issue(ctx) {
    try {
      // Auth is enforced by the route config (users-permissions on mutating
      // routes). No in-controller auth bypass.
      const { data } = ctx.request.body
      if (!data) {
        return ctx.badRequest('Missing required data')
      }

      // FORK (F-09): recipientId e recipient.id dal corpo sono ignorati (il client poteva
      // emettere al profilo di un altro ente e leggerne i dati nella risposta).
      const { achievementId, evidence = [] } = data
      
      if (!achievementId) {
        return ctx.badRequest('Achievement ID is required')
      }

      // Find the achievement and ensure it's published
      const achievements = await strapi.entityService.findMany('api::achievement.achievement', {
        status: 'published',
        filters: {
          id: achievementId,
        },
        populate: { creator: true, image: true },
      });

      if (!achievements || achievements.length === 0) {
        return ctx.notFound('Published achievement not found');
      }
      const achievement = achievements[0];

      if (!achievement) {
        return ctx.notFound('Achievement not found')
      }

      // FORK: emette solo il proprietario del profilo che ha creato l'achievement.
      const ownsIssuer = ctx.state.user && await strapi.service('api::profile.multi-tenancy')
        .userOwnsProfile(ctx.state.user.id, (achievement as any).creator?.id)
      if (!ownsIssuer) {
        return ctx.forbidden('Only the issuer can issue this achievement')
      }

      const details = recipientDetailsFromBody(data.recipient)
      if ('error' in details) {
        return ctx.badRequest(details.error)
      }
      const recipient = details.recipient

      // Support expirationDate at top-level or in recipient
      const expirationDate = data.expirationDate || data.recipient?.expirationDate || undefined

      // Create the credential
      const credential = await strapi.service('api::credential.credential').issue(
        achievement,
        recipient,
        evidence,
        expirationDate,
        ctx.state.user?.id
      )

      return credential
    } catch (error) {
      // strapi.log.error only prints its first argument - see the note in
      // bootstrap/seed-data.ts for why the error is interpolated in-message.
      strapi.log.error(`[credential.issue] Error: ${error.message}`)
      return ctx.badRequest(safeMessage(error, 'Failed to issue credential')) // FORK: niente dettagli interni
    }
  },

  /**
   * Verify a credential
   * @param {Object} ctx - The context object
   */
  async verify(ctx) {
    try {
      const { id } = ctx.params

      if (!id) {
        return ctx.badRequest('Credential ID is required')
      }

      // Attempt to use the verification service (which looks up by credentialId)
      try {
        const verificationService = strapi.service('api::credential.verification')
        const result = await verificationService.verifyCredential(id)
        logVerification(strapi, {
          endpoint: 'credentials/:id/verify',
          credentialId: result?.rawCredential?.credentialId || String(id),
          issuer: result?.credential?.issuer?.id,
          verified: !!result?.verified,
          checks: result?.checks,
        })
        return publicVerificationResult(result) // FORK: niente dati personali nella risposta pubblica
      } catch (error) {
        // If there's an error with the verification service, we'll attempt a fallback method
        console.warn('Using fallback verification method:', error.message)
        
        // Find the credential by credentialId field
        const credentials = await strapi.entityService.findMany('api::credential.credential', {
          status: 'published',
          filters: { credentialId: id },
          populate: [
            'achievement', 
            'achievement.image', 
            'achievement.criteria',
            'achievement.alignment',
            'achievement.skills',
            'issuer', 
            'issuer.image',
            'recipient', 
            'evidence',
            'proof'
          ],
        })

        if (!credentials || credentials.length === 0) {
          return ctx.notFound('Credential not found')
        }

        const credential = credentials[0]
        
        // Convert to Open Badge format for frontend display
        const openBadgeService = strapi.service('api::credential.open-badge')
        const serializedCredential = await openBadgeService.serializeCredential(credential.id)

        // Check if the credential is valid (not revoked and not expired)
        const isValid = !credential.revoked &&
          (!credential.expirationDate || new Date(credential.expirationDate as string) > new Date());

        // Return verification result
        const fallback = {
          verified: isValid,
          checks: [
            { check: 'existence', result: 'success', message: 'Credential exists in the system' },
            { check: 'revocation', result: !credential.revoked ? 'success' : 'error', 
              message: !credential.revoked ? null : 'Credential has been revoked' },
            { check: 'expiration', result: (!credential.expirationDate || new Date(credential.expirationDate as string) > new Date()) ? 'success' : 'error',
              message: (!credential.expirationDate || new Date(credential.expirationDate as string) > new Date()) ? null : 'Credential has expired' }
          ],
          credential: serializedCredential,
          rawCredential: credential
        } as any
        return publicVerificationResult(fallback) // FORK: niente dati personali nella risposta pubblica
      }
    } catch (error) {
      console.error('Error verifying credential:', error)
      return ctx.badRequest(safeMessage(error, 'Failed to verify credential')) // FORK: niente dettagli interni
    }
  },
  
  /**
   * Revoke a credential
   */
  async revoke(ctx) {
    try {
      const { id } = ctx.params
      const { reason } = ctx.request.body

      if (!id) {
        return ctx.badRequest('Credential ID is required')
      }

      // FORK: id numerico o credentialId; solo il proprietario del profilo emittente revoca.
      const rowId = await resolveCredentialRowId(id)
      const existing: any = rowId && await strapi.entityService.findOne('api::credential.credential', rowId, {
        populate: ['statusList', 'issuer', 'recipient'],
      })
      if (!existing) {
        return ctx.notFound('Credential not found')
      }
      if (!ctx.state.user) {
        return ctx.unauthorized('You must be logged in to revoke credentials')
      }
      const owns = await strapi.service('api::profile.multi-tenancy').userOwnsProfile(ctx.state.user.id, existing.issuer?.id)
      if (!owns) {
        return ctx.forbidden('Only the issuer can revoke this credential')
      }

      // Update the credential to revoked status
      const updatedCredential = await strapi.entityService.update('api::credential.credential', rowId, {
        data: {
          revoked: true,
          revocationReason: reason || 'No reason provided'
        },
      })

      // FORK: ripubblica la 1EdTechRevocationList pubblica (sola lettura, proxy).
      if (existing.ob3Jwt) {
        try {
          await publishRevocationList(strapi)
        } catch (error) {
          strapi.log.error(`[credential.revoke] lista di revoca non pubblicata: ${(error as Error).message}`)
          return ctx.internalServerError('Revoca registrata, ma la lista pubblica non è stata aggiornata: riprovare o avvisare il tecnico')
        }
      }

      // Also flip the bit in the issuer's status list, if this credential
      // has one (older credentials issued before status lists existed
      // won't - revoked: true above is still authoritative for those).
      if (existing?.statusList && existing.statusListIndex != null) {
        const revocationListService = strapi.service('api::revocation-list.revocation-list')
        await revocationListService.revokeCredentialInStatusList(existing.statusList.id, existing.statusListIndex)
      }

      const webhookDispatcher = strapi.service('api::webhook-subscription.dispatch')
      await webhookDispatcher.publishEvent('credential.revoked', {
        credentialId: updatedCredential.credentialId,
        reason: reason || 'No reason provided',
      })

      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'credential.revoke',
        entityType: 'credential',
        entityId: rowId, // FORK: id di riga risolto
        actorId: ctx.state.user?.id,
        metadata: { reason: reason || 'No reason provided' },
      })
      scheduleArchive(strapi, 'revoca', updatedCredential.credentialId) // FORK: archivio di processo
      credentialsRevokedTotal.inc()

      // Fan out admin channel alerts — best-effort
      channelAlerts.sendCredentialRevoked({
        credentialId: (updatedCredential as any).credentialId ?? String(id),
        recipientEmail: (existing as any)?.recipient?.email ?? '',
        reason: reason || 'No reason provided',
        revokedBy: ctx.state.user?.email,
      }).catch(() => {})

      return { success: true, credential: updatedCredential }
    } catch (error) {
      console.error('Error revoking credential:', error)
      return ctx.badRequest(safeMessage(error, 'Failed to revoke credential')) // FORK: niente dettagli interni
    }
  },

  /**
   * Renew a credential by re-issuing it with a new expiration date.
   * The original credential is left untouched (not auto-revoked).
   * Only the issuer profile owner can renew.
   */
  async renew(ctx) {
    try {
      const { id } = ctx.params
      const { newExpirationDate } = ctx.request.body

      if (!id) {
        return ctx.badRequest('Credential ID is required')
      }
      if (!newExpirationDate) {
        return ctx.badRequest('newExpirationDate is required')
      }
      // FORK: confronto per giorno di calendario (YYYY-MM-DD da input date), non per istante
      const parsedDate = new Date(newExpirationDate)
      const today = new Date().toISOString().slice(0, 10)
      if (isNaN(parsedDate.getTime()) || String(newExpirationDate).slice(0, 10) <= today) {
        return ctx.badRequest('La nuova scadenza deve essere una data da domani in poi')
      }

      // FORK: id o credentialId; achievement.creator serve all'emissione (senza, l'emittente
      // risultava undefined e la query della lista di stato falliva con un errore SQL).
      const rowId = await resolveCredentialRowId(id)
      const existing: any = rowId && await strapi.entityService.findOne('api::credential.credential', rowId, {
        populate: { achievement: { populate: ['creator', 'image'] }, issuer: true, recipient: true },
      } as any)
      if (!existing) {
        return ctx.notFound('Credential not found')
      }
      // FORK: una credenziale revocata non si rinnova (si emette una credenziale nuova)
      if (existing.revoked) {
        return ctx.badRequest('Credenziale revocata: non si può rinnovare. Emetti una nuova credenziale.')
      }

      // Only the issuer profile owner (or any authenticated user if issuer has no owner — legacy)
      if (ctx.state.user) {
        const multiTenancy = strapi.service('api::profile.multi-tenancy')
        const canAccess = await multiTenancy.userOwnsProfile(ctx.state.user.id, existing.issuer?.id)
        if (!canAccess) {
          return ctx.forbidden('Only the issuer can renew this credential')
        }
      } else {
        return ctx.unauthorized('You must be logged in to renew credentials')
      }

      const credentialService = strapi.service('api::credential.credential')
      const newCredential = await credentialService.issue(
        existing.achievement,
        existing.recipient,
        [],
        parsedDate.toISOString(),
        ctx.state.user?.id,
        { trustedId: true } // FORK (F-09): profilo letto dal database
      )

      const webhookDispatcher = strapi.service('api::webhook-subscription.dispatch')
      await webhookDispatcher.publishEvent('credential.renewed', {
        originalCredentialId: existing.credentialId,
        credentialId: newCredential?.credentialId,
        expirationDate: parsedDate.toISOString(),
      })

      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'credential.renew',
        entityType: 'credential',
        entityId: String(rowId), // FORK: id di riga risolto
        actorId: ctx.state.user?.id,
        metadata: { newCredentialId: newCredential?.credentialId, newExpirationDate },
      })

      return { success: true, credential: newCredential }
    } catch (error: any) {
      // FORK: niente dettagli interni (SQL) all'utente; il dettaglio va nel log
      strapi.log.error(`[credential.renew] ${error.message}`)
      return ctx.badRequest('Rinnovo non riuscito. Il dettaglio è nel log del server.')
    }
  },

  /**
   * Manually trigger the expiration notification scan.
   * Admin-only endpoint — useful for K8s CronJobs or system cron.
   */
  async expirationCheck(ctx) {
    try {
      const scanner = strapi.service('api::credential.expiration-scanner')
      const result = await scanner.runDailyCheck()
      return { success: true, ...result }
    } catch (error: any) {
      strapi.log.error('[credential.expirationCheck] Error:', { error: error.message })
      return ctx.internalServerError('Expiration check failed')
    }
  },

  /**
   * Export a credential as an Open Badge Verifiable Credential
   */
  async exportOpenBadge(ctx) {
    try {
      const { id } = ctx.params
      
      // Use the open-badge service to serialize the credential
      const openBadgeService = strapi.service('api::credential.open-badge')
      const openBadgeVC = await openBadgeService.serializeCredential(id)
      
      return openBadgeVC
    } catch (err) {
      console.error('Error exporting Open Badge:', err)
      return ctx.internalServerError('Error exporting Open Badge')
    }
  },

  /**
   * Import an Open Badge Verifiable Credential
   */
  async importOpenBadge(ctx) {
    try {
      const { credential } = ctx.request.body
      
      if (!credential) {
        return ctx.badRequest('Credential data is required')
      }

      // Use the open-badge service to import the credential
      const openBadgeService = strapi.service('api::credential.open-badge')
      const importedCredential = await openBadgeService.importCredential(credential)

      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'credential.import-open-badge',
        entityType: 'credential',
        entityId: importedCredential.id,
        actorId: ctx.state.user?.id,
        metadata: { credentialId: credential.id },
      })
      
      return { 
        success: true, 
        credential: importedCredential
      }
    } catch (err) {
      console.error('Error importing Open Badge:', err)
      return ctx.badRequest(safeMessage(err, 'Error importing Open Badge')) // FORK: niente dettagli interni
    }
  },

  /**
   * Validate a credential submitted in the request body
   * This is for validating external credentials not in our database
   */
  async validate(ctx) {
    try {
      const { credential, jwt } = ctx.request.body

      // FORK: credenziale VC-JWT (nostra o di terzi), verificata con la chiave
      // pubblicata nel did:web dell'emittente.
      const compact = looksLikeCompactJwt(jwt) ? jwt : looksLikeCompactJwt(credential) ? credential : null
      if (compact) {
        const result = await confirmOwnCredential(strapi, compact.trim(), await verifyExternalJwt(compact.trim())) // FORK (F-08)
        logVerification(strapi, { endpoint: 'credentials/validate', credentialId: result.credential?.id, issuer: result.issuer, source: 'jwt', verified: result.verified, checks: result.checks })
        return result
      }

      if (!credential) {
        return ctx.badRequest('Credential data is required')
      }

      // FORK (F-02): senza VC-JWT compatto non c'è una firma legata all'emittente.
      return embeddedProofRejected()
    } catch (error) {
      console.error('Error validating credential:', error)
      return ctx.badRequest(safeMessage(error, 'Failed to validate credential')) // FORK: niente dettagli interni
    }
  },

  /**
   * Export a credential
   * @param {Object} ctx - The context object
   */
  async export(ctx) {
    try {
      const { id } = ctx.params

      if (!id) {
        return ctx.badRequest('Credential ID is required')
      }

      const rowId = await resolveCredentialRowId(id)
      if (!rowId) {
        return ctx.notFound('Credential not found')
      }
      // FORK: export solo per chi possiede il profilo emittente o destinatario.
      if (!ctx.state.user) {
        return ctx.unauthorized('You must be logged in to export credentials')
      }
      const canAccess = await strapi.service('api::profile.multi-tenancy').userCanAccessCredential(ctx.state.user.id, rowId)
      if (!canAccess) {
        return ctx.forbidden('You cannot export this credential')
      }

      // Find the credential
      const credential = await strapi.entityService.findOne('api::credential.credential', rowId, {
        status: 'published',
        populate: ['achievement', 'issuer', 'recipient', 'evidence'],
      })

      if (!credential) {
        return ctx.notFound('Credential not found')
      }

      // Use the OpenBadge service to serialize the credential
      const openBadgeCredential = await strapi.service('api::credential.open-badge').serializeCredential(rowId)

      // Ensure proof is a single object, not an array (defensive, should be handled in service)
      if (Array.isArray(openBadgeCredential.proof)) {
        openBadgeCredential.proof = openBadgeCredential.proof[0]
      }

      // FORK: per le credenziali firmate OB3, data è il payload firmato e
      // meta.jwt i byte da consegnare (kit, PNG baked, validatori).
      const ob3Jwt = (credential as any).ob3Jwt
      return {
        data: openBadgeCredential,
        meta: ob3Jwt
          ? { format: 'OpenBadges3.0', proofFormat: 'VC-JWT', alg: 'RS256', jwt: ob3Jwt, sha256: (credential as any).ob3Sha256 }
          : { format: 'OpenBadges3.0' },
      }
    } catch (error) {
      console.error('Error exporting credential:', error)
      return ctx.badRequest(safeMessage(error, 'Failed to export credential')) // FORK: niente dettagli interni
    }
  },

  /**
   * Import a credential
   * @param {Object} ctx - The context object
   */
  async import(ctx) {
    try {
      const { certificateData } = ctx.request.body

      if (!certificateData) {
        return ctx.badRequest('Certificate data is required')
      }

      // Use the OpenBadge service to import the credential
      const credential = await strapi.service('api::credential.open-badge').importCredential(certificateData)

      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'credential.import',
        entityType: 'credential',
        entityId: credential.id,
        actorId: ctx.state.user?.id,
        metadata: { credentialId: credential.credentialId },
      })

      return {
        data: credential,
        meta: {
          message: 'Credential imported successfully',
        }
      }
    } catch (error) {
      console.error('Error importing credential:', error)
      return ctx.badRequest(safeMessage(error, 'Failed to import credential')) // FORK: niente dettagli interni
    }
  },

  /**
   * Get a certificate for a credential
   * @param {Object} ctx - The context object
   */
  async getCertificate(ctx) {
    try {
      const { id } = ctx.params
      
      if (!id) {
        return ctx.badRequest('Credential ID is required')
      }
      
      // Get the certificate service
      const certificateService = strapi.service('api::credential.certificate')
      
      // Generate the certificate SVG
      const rowId = await resolveCredentialRowId(id)
      if (!rowId) {
        return ctx.notFound('Credential not found')
      }
      const svg = await certificateService.generateCertificate(rowId)
      
      // Set the content type and return the SVG
      ctx.set('Content-Type', 'image/svg+xml')
      return svg
    } catch (error) {
      console.error('Error generating certificate:', error)
      return ctx.badRequest(safeMessage(error, 'Failed to generate certificate')) // FORK: niente dettagli interni
    }
  },

  /**
   * Direct certificate endpoint for /verify/:id
   * Returns the certificate image for a credential
   */
  async getDirectCertificate(ctx) {
    try {
      const { id } = ctx.params;
      
      if (!id) {
        return ctx.badRequest('Credential ID is required');
      }
      
      
      // Find credential by ID (could be UUID or database ID)
      let credential;
      
      // First try to find by credentialId (UUID)
      credential = await strapi.db.query('api::credential.credential').findOne({
        where: { credentialId: id },
        populate: ['achievement', 'issuer', 'recipient'],
      });
      
      // If not found, try by database ID
      if (!credential && !isNaN(parseInt(id))) {
        credential = await strapi.db.query('api::credential.credential').findOne({
          where: { id: parseInt(id) },
          populate: ['achievement', 'issuer', 'recipient'],
        });
      }
      
      if (!credential) {
        return ctx.notFound('Credential not found');
      }
      
      // Generate the certificate
      const certificateService = strapi.service('api::credential.certificate');
      const { image, contentType } = await certificateService.generateCertificate(credential);
      
      // Set content type and send the image
      ctx.type = contentType;
      return image;
    } catch (error) {
      console.error('Error generating certificate:', error);
      return ctx.badRequest(safeMessage(error, 'Failed to generate certificate')) // FORK: niente dettagli interni;
    }
  },

  /**
   * Override the default find method to filter results based on user ownership
   * Multi-tenancy: only return credentials the user can access (owns issuer or recipient profile)
   */
  async find(ctx) {
    if (!ctx.state.user) {
      return ctx.unauthorized('You must be logged in to list credentials');
    }
    
    try {
      const multiTenancy = strapi.service('api::profile.multi-tenancy');
      const credentials = await multiTenancy.getUserCredentials(ctx.state.user.id);
      
      return { data: credentials };
    } catch (err) {
      strapi.log.error('[credential.find] Multi-tenancy error:', { error: (err as Error).message });
      return ctx.internalServerError('Error fetching credentials');
    }
  },

  /**
   * Batch issue credentials to multiple recipients
   */
  async batchIssue(ctx) {
    try {
      const { data } = ctx.request.body
      if (!data || !Array.isArray(data.recipients) || data.recipients.length === 0) {
        return ctx.badRequest('Missing or invalid recipients array')
      }

      const { achievementId, recipients, evidence = [] } = data

      if (!achievementId) {
        return ctx.badRequest('Achievement ID is required')
      }

      // Find the achievement
      const achievement = await strapi.entityService.findOne('api::achievement.achievement', achievementId, {
        status: 'published',
        populate: { creator: true }
      }) as Achievement

      if (!achievement) {
        return ctx.notFound('Achievement not found')
      }
      if (!achievement.creator) {
        return ctx.badRequest('Achievement creator not found')
      }

      // FORK: emette solo il proprietario del profilo che ha creato l'achievement.
      const ownsIssuer = ctx.state.user && await strapi.service('api::profile.multi-tenancy')
        .userOwnsProfile(ctx.state.user.id, (achievement as any).creator?.id)
      if (!ownsIssuer) {
        return ctx.forbidden('Only the issuer can issue this achievement')
      }

      // FORK (F-11): tetto ai destinatari ed emissioni a gruppi, non tutte in parallelo.
      if (recipients.length > batchIssueMax()) {
        return ctx.badRequest(`Troppi destinatari (massimo ${batchIssueMax()}): dividi il file`)
      }

      const issueOne = async (recipientData, index: number) => {
        // FORK (F-09): solo nome ed email come stringhe, mai un id di profilo.
        const details = recipientDetailsFromBody(recipientData)
        const recipient = 'recipient' in details ? details.recipient : null
        const label = recipient?.email ?? (typeof recipientData?.email === 'string' ? recipientData.email : `riga ${index + 1}`)
        if (!recipient) {
          return { success: false, recipient: label, error: 'error' in details ? details.error : 'Destinatario non valido' }
        }
        try {
          const expirationDate = recipientData.expirationDate || undefined
          const credential = await strapi.service('api::credential.credential').issue(
            achievement,
            recipient,
            evidence,
            expirationDate,
            ctx.state.user?.id
          )
          return { success: true, recipient: recipient.email, data: credential, warnings: credential?.warnings || [] }
        } catch (error) {
          // FORK (F-14): nel log il numero di riga, non l'email
          strapi.log.error(`[credential.batchIssue] Error issuing row ${index + 1}: ${error.message}`)
          return { success: false, recipient: recipient.email, error: safeMessage(error, 'Emissione non riuscita') } // FORK: niente dettagli interni
        }
      }

      const results = []
      for (let i = 0; i < recipients.length; i += BATCH_ISSUE_CONCURRENCY) {
        const group = recipients.slice(i, i + BATCH_ISSUE_CONCURRENCY)
        results.push(...await Promise.all(group.map((r, j) => issueOne(r, i + j))))
      }

      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'credential.batch-issue',
        entityType: 'credential',
        entityId: String(achievementId),
        actorId: ctx.state.user?.id,
        metadata: {
          achievementId,
          recipientCount: recipients.length,
          succeeded: results.filter(r => r.success).length,
          failed: results.filter(r => !r.success).length,
        },
      })

      return { results }
    } catch (error) {
      strapi.log.error(`[credential.batchIssue] General error: ${error.message}`)
      return ctx.badRequest(safeMessage(error, 'Failed to batch issue credentials')) // FORK: niente dettagli interni
    }
  }
}))