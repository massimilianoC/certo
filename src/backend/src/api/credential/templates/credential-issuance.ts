// src/backend/src/api/credential/templates/credential-issuance.ts
// FORK: email di emissione in italiano, con i dati dell'emittente configurato (non più
// quelli di Schroedinger Hat), link alla verifica e al kit, nessun invito a
// creare una password (il portale non è aperto ai destinatari).

import { serviceIdentity } from '../../../openbadges/identity'

interface Achievement {
  name: string
}

interface Credential {
  credentialId: string
  expirationDate?: string | Date | null // FORK: scadenza in evidenza
}

interface User {
  username: string
  email: string
}

interface TemplateParams {
  achievement: Achievement
  credential: Credential
  frontendUrl: string
  user: User | null
  withAttachments?: boolean
}

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const generateCredentialIssuanceEmail = ({ achievement, credential, frontendUrl, withAttachments }: TemplateParams) => {
  const brand = serviceIdentity() // FORK (F-19): colori dalla configurazione
  const { issuerName, issuerEmail, issuerUrl: rawIssuerUrl } = brand
  const issuerUrl = rawIssuerUrl && /^https?:\/\//i.test(rawIssuerUrl) ? rawIssuerUrl : undefined // FORK: solo http(s) nei link
  const test = process.env.OB3_MARK_TEST === 'true' // FORK: marcatura di prova solo se richiesta
  const base = frontendUrl.replace(/\/+$/, '')
  const verifyUrl = `${base}/credentials/${encodeURIComponent(credential.credentialId)}`
  // FORK: scadenza nell'email e su LinkedIn (data in ora italiana)
  const expires = credential.expirationDate ? new Date(credential.expirationDate) : null
  const validExpiry = expires && !Number.isNaN(expires.getTime()) ? expires : null
  const expiryText = validExpiry ? validExpiry.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
  const linkedInExpiry = validExpiry ? `&expirationYear=${validExpiry.getUTCFullYear()}&expirationMonth=${validExpiry.getUTCMonth() + 1}` : ''
  const linkedInUrl = `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(achievement.name)}&organizationName=${encodeURIComponent(issuerName)}&issueYear=${new Date().getFullYear()}${linkedInExpiry}&certId=${encodeURIComponent(credential.credentialId)}&certUrl=${encodeURIComponent(verifyUrl)}`

  // FORK: link all'informativa privacy dell'ente (OB3_PRIVACY_URL, solo https)
  const privacyUrl = /^https:\/\/\S+$/.test(process.env.OB3_PRIVACY_URL?.trim() || '') ? process.env.OB3_PRIVACY_URL!.trim() : undefined

  const subject = `${test ? '[PROVA] ' : ''}Hai ricevuto un riconoscimento digitale: ${achievement.name}`

  const text = `${test ? 'ATTENZIONE: credenziale di PROVA, emessa in collaudo. Non attesta nulla.\n\n' : ''}Ciao,

${issuerName} ti ha conferito il riconoscimento digitale "${achievement.name}" (Open Badges 3.0).
${expiryText ? `\nValido fino al ${expiryText}.\n` : ''}
Vedi e verifica la credenziale:
${verifyUrl}

${withAttachments ? 'In allegato trovi l\'attestato (PDF firmato) e il kit completo (ZIP): immagine del badge con la\ncredenziale incorporata, credenziale digitale firmata e istruzioni per la verifica, anche sul\nvalidatore ufficiale 1EdTech (verifybadge.org). Conserva questa email: i file non si scaricano dal portale.' : 'Per avere l\'attestato e il kit (immagine del badge con la credenziale incorporata,\ncredenziale digitale firmata e istruzioni) chiedili all\'emittente: non si scaricano dal portale.'}

Aggiungilo a LinkedIn (Licenze e certificazioni):
${linkedInUrl}

ID credenziale: ${credential.credentialId}

${issuerEmail ? `Per informazioni: ${issuerEmail}\n\n` : ''}${privacyUrl ? `Informativa privacy: ${privacyUrl}\n\n` : ''}${issuerName}${issuerUrl ? `\n${issuerUrl}` : ''}`

  const html = `<!DOCTYPE html>
<html lang="it">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:Arial,Helvetica,sans-serif;color:#111;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f4;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;">
        <tr><td style="background:${brand.brandDark};padding:20px 28px;color:${brand.brandAccent};font-size:22px;font-weight:bold;">${esc(issuerName)} · Open Badge</td></tr>
        ${test ? '<tr><td style="background:#fff3cd;color:#7a0000;padding:10px 28px;font-size:13px;font-weight:bold;">Credenziale di PROVA, emessa in collaudo. Non attesta nulla.</td></tr>' : ''}
        <tr><td style="padding:28px;">
          <p style="margin:0 0 12px;font-size:16px;">Ciao,</p>
          <p style="margin:0 0 20px;font-size:16px;line-height:1.5;">${esc(issuerName)} ti ha conferito il riconoscimento digitale <strong>${esc(achievement.name)}</strong>, secondo lo standard internazionale Open Badges 3.0.</p>${expiryText ? `
          <p style="margin:0 0 20px;font-size:15px;"><strong>Valido fino al ${esc(expiryText)}</strong></p>` : ''}
          <p style="margin:0 0 24px;"><a href="${esc(verifyUrl)}" style="display:inline-block;padding:12px 22px;background:${brand.brandDark};color:${brand.brandAccent};text-decoration:none;font-weight:bold;">Vedi e verifica la credenziale</a></p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.5;">${withAttachments ? 'In allegato trovi l\'<strong>attestato</strong> (PDF firmato) e il <strong>kit completo</strong> (ZIP): immagine del badge con la credenziale incorporata, credenziale digitale firmata e istruzioni per la verifica, anche sul validatore ufficiale 1EdTech (verifybadge.org). Conserva questa email: i file non si scaricano dal portale.' : 'Per avere l\'<strong>attestato</strong> e il <strong>kit</strong> chiedili all\'emittente: non si scaricano dal portale.'}</p>
          <p style="margin:0 0 24px;"><a href="${esc(linkedInUrl)}" style="display:inline-block;padding:10px 18px;background:#0a66c2;color:#fff;text-decoration:none;">Aggiungi a LinkedIn</a></p>
          <p style="margin:0;font-size:12px;color:#555;">ID credenziale: ${esc(credential.credentialId)}</p>
        </td></tr>
        <tr><td style="padding:18px 28px;border-top:1px solid #eee;font-size:12px;color:#555;line-height:1.5;">
          ${issuerEmail ? `Per informazioni: <a href="mailto:${esc(issuerEmail)}" style="color:#111;">${esc(issuerEmail)}</a><br>` : ''}
          ${privacyUrl ? `<a href="${esc(privacyUrl)}" style="color:#111;">Informativa privacy</a><br>` : ''}
          ${esc(issuerName)}${issuerUrl ? ` &middot; <a href="${esc(issuerUrl)}" style="color:#111;">${esc(issuerUrl)}</a>` : ''}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  return { subject, text, html }
}
