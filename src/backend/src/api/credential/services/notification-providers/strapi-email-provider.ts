import { generateCredentialIssuanceEmail } from '../../templates/credential-issuance'
import { generateCredentialExpirationEmail } from '../../templates/credential-expiration'
import type { ExpirationWarningPayload, NotificationPayload, NotificationProvider } from './types'

// FORK: copia di ogni email di emissione all'ente (OB3_MAIL_COPY_TO, separati da virgole),
// in copia nascosta (predefinito) o visibile (OB3_MAIL_COPY_MODE=cc). Indirizzi non validi ignorati.
const COPY_EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/
export function mailCopy(env: Record<string, string | undefined> = process.env): Record<string, string[]> {
  const list = String(env.OB3_MAIL_COPY_TO || '')
    .split(',')
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a.length <= 254 && COPY_EMAIL_RE.test(a))
  if (!list.length) return {}
  const mode = String(env.OB3_MAIL_COPY_MODE || 'bcc').trim().toLowerCase() === 'cc' ? 'cc' : 'bcc'
  return { [mode]: [...new Set(list)] }
}

/**
 * Default notification provider: sends via Strapi's own email plugin
 * (nodemailer under the hood, see config/plugins.ts), using the existing
 * credential-issuance email template. This is exactly what credential.ts
 * did inline before this provider existed - no behavior change.
 */
export function createStrapiEmailProvider(strapi: any): NotificationProvider {
  return {
    async sendCredentialIssued({ to, achievement, credential, frontendUrl, user, attachments }: NotificationPayload) {
      const emailTemplate = generateCredentialIssuanceEmail({ achievement, credential, frontendUrl, user, withAttachments: !!attachments?.length })

      await strapi.plugins['email'].services.email.send({
        to,
        ...mailCopy(), // FORK: copia all'ente
        subject: emailTemplate.subject,
        text: emailTemplate.text,
        html: emailTemplate.html,
        ...(attachments?.length ? { attachments } : {}), // FORK: attestato PDF e kit ZIP
      })
    },

    async sendExpirationWarning({ to, achievement, credential, frontendUrl, user, daysLeft, expirationDate }: ExpirationWarningPayload) {
      const emailTemplate = generateCredentialExpirationEmail({ achievement, credential, frontendUrl, user, daysLeft, expirationDate })

      await strapi.plugins['email'].services.email.send({
        to,
        subject: emailTemplate.subject,
        text: emailTemplate.text,
        html: emailTemplate.html,
      })
    },
  }
}
