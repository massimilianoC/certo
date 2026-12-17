/**
 * Credential service
 */

import { getNotificationProvider } from './notification-providers'
import { channelAlerts } from './channel-alerts/index'
import { credentialsIssuedTotal } from '../../../monitoring/metrics'
import { signIssuance } from '../../../openbadges/ob3/runtime' // FORK: firma OB3
import { buildKit, kitFileName } from '../../../openbadges/kit/kit' // FORK: kit allegato all'email
import { safeMessage } from '../../../openbadges/safe-error'
import { randomUUID } from 'node:crypto' // FORK (F-12)
import { scheduleArchive } from '../../../openbadges/archive/archive' // FORK: archivio di processo
import type { PersonalId } from '../../../openbadges/identity/personal-id' // FORK: identificativo personale

export default ({ strapi }) => ({
  /**
   * Issue a new credential
   * @param {Object} achievement - The achievement to issue
   * @param {Object} recipient - The recipient profile
   * @param {Array} evidence - Optional evidence items
   * @param {string} expirationDate - Optional expiration date for the credential
   * @param {number} [actorId] - The users-permissions user id of the caller, for the audit log
   */
  async issue(achievement, recipient, evidence = [], expirationDate = undefined, actorId = undefined, options: { trustedId?: boolean } = {}) {
    try {
      // FORK (F-09): l'id del profilo destinatario vale solo dai chiamanti interni
      // (rinnovo, emissioni programmate), mai dal corpo della richiesta.
      // FORK: avvisi non bloccanti (stesso identificativo con un nome diverso, ...)
      const warnings: string[] = Array.isArray(recipient?.warnings) ? [...recipient.warnings] : []
      const recipientEntity = await this.findOrCreateRecipientProfile(recipient, { ...options, warnings })
      const personalId: PersonalId | undefined = recipient?.personalId || undefined

      // FORK: niente account per i destinatari:
      // ricevono l'email con il link alla verifica e al kit.
      // await this.findOrCreateUser(recipientEntity)

      // FORK: il nome indicato nell'emissione vale per questa credenziale. Il profilo
      // destinatario è cercato per email e conserva il nome della prima emissione,
      // che prima finiva su tutte le credenziali successive con la stessa email.
      const recipientName = String(recipient.name || '').trim() || recipientEntity.name

      // Generate a unique credential ID
      const credentialId = `urn:uuid:${this.generateUUID()}`

      // Prepare the credential payload for signing (excluding proof)
      const credentialPayload = {
        credentialId,
        name: achievement.name,
        description: achievement.description,
        type: ['VerifiableCredential', 'OpenBadgeCredential'],
        achievement: achievement.id,
        issuer: achievement.creator?.id,
        recipient: recipientEntity.id,
        issuanceDate: new Date(),
        revoked: false,
        publishedAt: new Date(),
        ...(expirationDate ? { expirationDate: new Date(expirationDate) } : {})
      }
      // FORK: senza emittente le query successive falliscono con errori SQL poco chiari
      if (!credentialPayload.issuer) {
        throw new Error('Achievement senza profilo emittente (creator): emissione impossibile')
      }

      // FORK: firma OB3 VC-JWT RS256 al momento dell'emissione, al posto del
      // vecchio proof CERTo (non conforme). Senza configurazione OB3 l'emissione
      // fallisce: nessun ripiego su una firma non verificabile da terzi.
      const issuedAt = credentialPayload.issuanceDate
      const ob3 = await signIssuance(strapi, {
        credentialId,
        issuanceDate: issuedAt,
        expirationDate: credentialPayload.expirationDate,
        recipientEmail: recipientEntity.email,
        recipientName, // FORK: nome in chiaro nella credenziale firmata
        personalId, // FORK: identificativo personale (hash con sale)
        name: achievement.name,
        description: achievement.description,
        achievementId: achievement.id,
      })

      // Reserve a slot for this credential in the issuer's revocation
      // status list (StatusList2021), creating the list on first use.
      const revocationListService = strapi.service('api::revocation-list.revocation-list')
      const statusList = await revocationListService.getOrCreateActiveListForIssuer(credentialPayload.issuer)
      const statusListIndex = await revocationListService.assignNextIndex(statusList.id)

      // Create the credential
      const credential = await strapi.entityService.create('api::credential.credential', {
        data: {
          credentialId,
          name: achievement.name,
          description: achievement.description,
          type: ['VerifiableCredential', 'OpenBadgeCredential'],
          achievement: achievement.id,
          issuer: achievement.creator?.id,
          recipient: recipientEntity.id,
          issuanceDate: issuedAt, // FORK: stessa data firmata nel JWT
          revoked: false,
          publishedAt: new Date(),
          // FORK: niente proof CERTo; la credenziale firmata è ob3Jwt (immutabile).
          ob3Jwt: ob3.ob3Jwt,
          ob3Sha256: ob3.ob3Sha256,
          recipientName, // FORK: nome del destinatario per questa credenziale
          recipientEmail: recipientEntity.email, // FORK: email a cui è stata inviata (vista operatore)
          // FORK: dati del destinatario al momento dell'emissione (registro, archivio, attestato)
          recipientGivenName: recipient?.givenName || null,
          recipientFamilyName: recipient?.familyName || null,
          recipientIdType: personalId?.type || null,
          recipientIdNumber: personalId?.number || null,
          recipientIdCountry: personalId?.country || null,
          emailStatus: recipientEntity.email ? 'pending' : 'no-email',
          statusList: statusList.id,
          statusListIndex,
          ...(expirationDate ? { expirationDate: new Date(expirationDate) } : {})
        }
      })

      // Explicitly connect the credential to the recipient's profile.
      // This ensures the bidirectional relationship is updated.
      if (recipientEntity && recipientEntity.id && credential && credential.id) {
        await strapi.entityService.update('api::profile.profile', recipientEntity.id, {
          data: {
            receivedCredentials: {
              connect: [{ id: credential.id }],
            },
            publishedAt: new Date(),
          },
        })
      }

      // Add evidence if provided
      if (evidence && evidence.length > 0) {
        for (const item of evidence) {
          if (item.name || item.description) {
            await strapi.entityService.create('api::evidence.evidence', {
              data: {
                name: item.name || 'Evidence',
                description: item.description || '',
                credential: credential.id,
                publishedAt: new Date(),
              }
            })
          }
        }
      }

      // Return the full credential with populated relations
      const populatedCredential = await strapi.entityService.findOne(
        'api::credential.credential',
        credential.id,
        {
          status: 'published',
          populate: [
            'achievement',
            'issuer',
            'recipient',
            'evidence',
            'proof'
          ],
        }
      )

      // Convert to Open Badge format
      const openBadgeService = strapi.service('api::credential.open-badge')
      const serializedCredential = await openBadgeService.serializeCredential(credential.id)

      // Send notification email to recipient
      let emailSent = false
      let emailError = null

      try {
        if (recipientEntity.email) {
          // Check if a user was created for this profile
          const user = await strapi.query('plugin::users-permissions.user').findOne({
            where: { email: recipientEntity.email }
          })

          const frontendUrl = strapi.config.get('frontend.url', 'http://localhost:3000')

          // FORK: allega attestato PDF e kit ZIP generati dal server; se il kit non si
          // genera, l'email parte comunque con il link alla verifica.
          let attachments
          try {
            const kit = await buildKit(strapi, credential.credentialId)
            attachments = [
              { filename: kitFileName(kit.baseName, 'attestato.pdf'), content: kit.files['attestato.pdf'], contentType: 'application/pdf' },
              { filename: kitFileName(kit.baseName, 'kit.zip'), content: kit.files['kit.zip'], contentType: 'application/zip' },
            ]
          } catch (kitError) {
            strapi.log.error(`[ob3-mail] kit non allegato per ${credential.credentialId}: ${kitError.message}`)
          }

          const notificationProvider = getNotificationProvider(strapi)
          await notificationProvider.sendCredentialIssued({
            to: recipientEntity.email,
            achievement,
            credential,
            frontendUrl,
            user,
            attachments,
          })

          emailSent = true
          // FORK: esito dell'invio sulla credenziale (vista operatore)
          await strapi.db.query('api::credential.credential').update({
            where: { id: credential.id },
            data: { emailStatus: 'sent', emailSentAt: new Date(), emailError: null },
          })
          strapi.log.info(`[ob3-mail] email di emissione inviata per ${credential.credentialId} (allegati: ${attachments ? 'sì' : 'no'})`)
        }
      } catch (e) {
        // FORK: riga leggibile nel log (prima solo lo stack di nodemailer)
        strapi.log.error(`[ob3-mail] email di emissione NON inviata per ${credential.credentialId}: ${e.message}`)
        emailError = e.message
        try {
          await strapi.db.query('api::credential.credential').update({
            where: { id: credential.id },
            data: { emailStatus: 'failed', emailSentAt: new Date(), emailError: safeMessage(e, 'Invio non riuscito').slice(0, 300) },
          })
        } catch {}
      }

      // Notify any registered webhook subscriptions. Best-effort: dispatch()
      // never throws (each delivery is individually caught/logged), so this
      // can't fail the issuance itself.
      const webhookDispatcher = strapi.service('api::webhook-subscription.dispatch')
      await webhookDispatcher.dispatch('credential.issued', {
        credentialId: credential.credentialId,
        achievementId: achievement.id,
        issuerId: credentialPayload.issuer,
        recipientId: recipientEntity.id,
      })

      // Record who issued this - see known-issues-and-dev-notes.md item 5
      // (this controller path disables the normal permission check).
      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'credential.issue',
        entityType: 'credential',
        entityId: credential.id,
        actorId,
        metadata: { achievementId: achievement.id, recipientId: recipientEntity.id },
      })
      credentialsIssuedTotal.inc()
      scheduleArchive(strapi, 'emissione', credential.credentialId) // FORK: archivio di processo

      // Fan out admin channel alerts (Slack/Teams/Discord) — best-effort, never throws
      // FORK: 'custom.frontendUrl' non esiste nella configurazione: valeva sempre localhost (G-05)
      const frontendUrl = strapi.config.get('frontend.url', 'http://localhost:3000')
      channelAlerts.sendCredentialIssued({
        credentialId: credential.credentialId,
        credentialUrl: `${frontendUrl}/credentials/${encodeURIComponent(credential.credentialId)}`,
        achievementName: (achievement as any).achievementType ?? (achievement as any).name ?? 'Unknown',
        recipientEmail: (recipientEntity as any).email ?? '',
      }).catch(() => { /* already logged inside channelAlerts */ })
      return {
        credential: populatedCredential,
        openBadge: serializedCredential,
        notification: {
          sent: emailSent,
          error: emailError
        },
        warnings, // FORK
      }
    } catch (error) {
      console.error('Error issuing credential:', error)
      throw error
    }
  },

  /**
   * Find or create the recipient profile for an incoming credential -
   * either an existing profile by id, an existing one by email, or a new
   * bare Recipient profile if neither exists yet. Shared by issue() and by
   * the profile data-portability service's import path.
   * @param {Object} recipient - `{ id }` or `{ email, name }`
   */
  async findOrCreateRecipientProfile(recipient, { trustedId = false, warnings }: { trustedId?: boolean, warnings?: string[] } = {}) {
    let recipientEntity = null

    // FORK (F-09): l'email arriva dal client: solo stringa, mai un oggetto-filtro.
    if (recipient.email !== undefined && recipient.email !== null && typeof recipient.email !== 'string') {
      throw new Error('Email del destinatario non valida')
    }

    // FORK: nome, cognome e identificativo personale sul profilo (ultimi dati indicati)
    const personalId: PersonalId | undefined = recipient.personalId || undefined
    const details = {
      ...(recipient.givenName ? { givenName: recipient.givenName } : {}),
      ...(recipient.familyName ? { familyName: recipient.familyName } : {}),
      ...(personalId ? { personalIdType: personalId.type, personalIdNumber: personalId.number, personalIdCountry: personalId.country || null } : {}),
    }
    const q = strapi.db.query('api::profile.profile')
    const sameName = (a?: string, b?: string) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

    if (trustedId && recipient.id && recipient.id !== 0) {
      recipientEntity = await strapi.entityService.findOne(
        'api::profile.profile',
        recipient.id,
        { status: 'published' }
      )
    } else {
      // FORK: la persona si riconosce prima dall'identificativo personale, poi dall'email.
      if (personalId) {
        const byId = await q.findOne({
          where: { personalIdType: personalId.type, personalIdNumber: personalId.number, profileType: { $ne: 'Issuer' } },
        })
        if (byId && (byId.personalIdCountry || null) === (personalId.country || null)) {
          if (recipient.name && byId.name && !sameName(byId.name, recipient.name)) {
            warnings?.push(`Lo stesso identificativo era registrato con il nome "${byId.name}": controllare che sia la stessa persona.`)
          }
          recipientEntity = await q.update({
            where: { id: byId.id },
            data: { ...details, name: recipient.name || byId.name, ...(recipient.email ? { email: recipient.email } : {}) },
          })
        }
      }
      if (!recipientEntity && recipient.email) {
        const byEmail = await q.findMany({ where: { email: recipient.email, profileType: { $ne: 'Issuer' } }, orderBy: { id: 'asc' } })
        // Stessa email ma un altro identificativo: è un'altra persona (es. email di famiglia)
        const match = byEmail.find((p) => !personalId || !p.personalIdNumber)
        if (match) {
          recipientEntity = Object.keys(details).length ? await q.update({ where: { id: match.id }, data: details }) : match
        } else if (byEmail.length) {
          warnings?.push('Questa email è già usata da un destinatario con un altro identificativo: creato un profilo separato.')
        }
      }
      if (!recipientEntity) {
        recipientEntity = await strapi.entityService.create('api::profile.profile', {
          data: {
            name: recipient.name,
            email: recipient.email,
            ...details,
            profileType: 'Recipient',
            publishedAt: new Date(),
          }
        })
      }
    }

    if (!recipientEntity) {
      throw new Error('Unable to find or create recipient profile')
    }

    return recipientEntity
  },

  /**
   * Find or create a user associated with a profile
   * @param {Object} profile - The profile to associate with a user
   */
  async findOrCreateUser(profile) {
    try {
      if (!profile.email) {
        return null
      }

      // Check if user already exists
      const existingUser = await strapi.query('plugin::users-permissions.user').findOne({
        where: { email: profile.email },
        populate: {
          role: true,
          createdBy: true,
          updatedBy: true,
          localizations: true,
          provider: true,
          resetPasswordToken: true,
          username: true,
          email: true,
          password: true,
          locale: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true
        }
      })

      if (existingUser) {
        return existingUser
      }

      // Get the authenticated role
      const authenticatedRole = await strapi
        .query('plugin::users-permissions.role')
        .findOne({ where: { type: 'authenticated' } })

      if (!authenticatedRole) {
        console.error('Authenticated role not found')
        return null
      }

      // Generate a random password
      const randomPassword = this.generateRandomPassword()

      // Create a new user with a random password
      const newUser = await strapi.service('plugin::users-permissions.user').add({
        username: profile.email.split('@')[0] + Date.now(),
        email: profile.email,
        password: randomPassword,
        role: authenticatedRole.id,
        confirmed: true,
        provider: 'local'
      })

      return newUser
    } catch (error) {
      console.error('Error finding or creating user:', error)
      return null
    }
  },

  /**
   * Generate a random password
   * @returns {string} A random password
   */
  generateRandomPassword() {
    const length = 12
    const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()'
    let password = ''
    
    for (let i = 0; i < length; i++) {
      const randomIndex = Math.floor(Math.random() * charset.length)
      password += charset[randomIndex]
    }
    
    return password
  },

  /**
   * Get or create a default system issuer profile
   */
  async getDefaultIssuerId() {
    try {
      // Try to find a system issuer
      const existingIssuers = await strapi.entityService.findMany('api::profile.profile', {
        filters: { name: 'System Issuer' },
        status: 'published',
      })
      
      if (existingIssuers && existingIssuers.length > 0) {
        return existingIssuers[0].id
      }
      
      // Create a default system issuer
      const systemIssuer = await strapi.entityService.create('api::profile.profile', {
        data: {
          name: 'System Issuer',
          profileType: 'Issuer',
          publishedAt: new Date(),
        }
      })
      
      return systemIssuer.id
    } catch (error) {
      console.error('Error getting default issuer:', error)
      return null
    }
  },

  /**
   * Generate cryptographic proof for a credential, signed with the
   * issuer's own keypair (generated on first use - see
   * api::profile.issuer-keys). Throws rather than falling back to a fake
   * proof: an unsigned "signed" credential is worse than a failed issuance.
   * @param {string} issuerId - The ID of the issuer profile
   * @param {Object} credentialPayload - The credential payload
   */
  async generateProof(issuerId, credentialPayload) {
    const baseUrl = strapi.config.get('server.url', 'http://localhost:1337')
    const payload = { ...credentialPayload }
    delete payload.proof

    const issuerKeys = strapi.service('api::profile.issuer-keys')
    const { privateKey } = await issuerKeys.getOrCreateKeyPair(issuerId)

    const { SignJWT } = await import('jose')
    const jws = await new SignJWT(payload)
      .setProtectedHeader({ alg: 'EdDSA' })
      .sign(privateKey)

    return {
      type: "Ed25519Signature2020",
      created: new Date().toISOString(),
      verificationMethod: `${baseUrl}/api/profiles/${issuerId}/keys`,
      proofPurpose: "assertionMethod",
      jws
    }
  },

  /**
   * Generate a UUID v4
   * @returns {string} A UUID v4 string
   */
  generateUUID() {
    // FORK (F-12): l'id è l'unico segreto della pagina pubblica: generatore crittografico.
    return randomUUID()
  },
}) 