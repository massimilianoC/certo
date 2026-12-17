// FORK: avviso di scadenza in italiano, a nome dell'emittente configurato (prima: testo
// e contatti dell'istanza upstream).

import { serviceIdentity } from '../../../openbadges/identity'

interface Achievement {
  name: string
}

interface Credential {
  credentialId: string
  id: number | string
}

interface User {
  username: string
  email: string
}

interface ExpirationWarningParams {
  achievement: Achievement
  credential: Credential
  frontendUrl: string
  user: User | null
  daysLeft: number
  expirationDate: Date
}

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const generateCredentialExpirationEmail = ({
  achievement,
  credential,
  frontendUrl,
  daysLeft,
  expirationDate,
}: ExpirationWarningParams) => {
  const brand = serviceIdentity() // FORK (F-19): colori dalla configurazione
  const { issuerName, issuerEmail, issuerUrl: rawIssuerUrl } = brand
  const issuerUrl = rawIssuerUrl && /^https?:\/\//i.test(rawIssuerUrl) ? rawIssuerUrl : undefined // FORK: solo http(s) nei link
  const formattedDate = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Rome' }).format(expirationDate)
  const when = daysLeft <= 0 ? 'scade oggi' : daysLeft === 1 ? 'scade domani' : `scade tra ${daysLeft} giorni`
  const verifyUrl = `${frontendUrl.replace(/\/+$/, '')}/credentials/${encodeURIComponent(credential.credentialId)}`
  const subject = `Il tuo riconoscimento "${achievement.name}" ${when}`

  const text = `Ciao,

il riconoscimento digitale "${achievement.name}" rilasciato da ${issuerName} ${when} (${formattedDate}).

Dopo la scadenza resta verificabile, ma risulterà scaduto:
${verifyUrl}

${issuerEmail ? `Per informazioni o per un rinnovo: ${issuerEmail}\n\n` : ''}${issuerName}${issuerUrl ? `\n${issuerUrl}` : ''}`

  const html = `<!DOCTYPE html>
<html lang="it">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:Arial,Helvetica,sans-serif;color:#111;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f4;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;">
        <tr><td style="background:${brand.brandDark};padding:20px 28px;color:${brand.brandAccent};font-size:22px;font-weight:bold;">${esc(issuerName)} · Open Badge</td></tr>
        <tr><td style="padding:28px;">
          <p style="margin:0 0 12px;font-size:16px;">Ciao,</p>
          <p style="margin:0 0 20px;font-size:16px;line-height:1.5;">il riconoscimento digitale <strong>${esc(achievement.name)}</strong> rilasciato da ${esc(issuerName)} <strong>${esc(when)}</strong> (${esc(formattedDate)}).</p>
          <p style="margin:0 0 24px;font-size:14px;line-height:1.5;">Dopo la scadenza resta verificabile, ma risulterà scaduto.</p>
          <p style="margin:0 0 24px;"><a href="${esc(verifyUrl)}" style="display:inline-block;padding:12px 22px;background:${brand.brandDark};color:${brand.brandAccent};text-decoration:none;font-weight:bold;">Vedi la credenziale</a></p>
        </td></tr>
        <tr><td style="padding:18px 28px;border-top:1px solid #eee;font-size:12px;color:#555;line-height:1.5;">
          ${issuerEmail ? `Per informazioni o per un rinnovo: <a href="mailto:${esc(issuerEmail)}" style="color:#111;">${esc(issuerEmail)}</a><br>` : ''}
          ${esc(issuerName)}${issuerUrl ? ` &middot; <a href="${esc(issuerUrl)}" style="color:#111;">${esc(issuerUrl)}</a>` : ''}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  return { subject, text, html }
}
