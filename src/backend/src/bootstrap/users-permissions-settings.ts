/**
 * FORK: impostazioni di users-permissions applicate a ogni avvio.
 *
 * Strapi legge registrazione, conferma email e URL di reset password dallo
 * store del plugin nel database, non da config/plugins.ts: al primo avvio lo
 * store nasce con allow_register: true e l'URL di reset vuoto. Qui la policy
 * "solo iscritti" diventa effettiva: registrazione chiusa, nessuna conferma
 * email, link di reset verso il portale. Il modello dell'email di reset si
 * imposta solo se è ancora quello predefinito di Strapi, così le modifiche
 * fatte dal CMS restano.
 */
const STRAPI_DEFAULT_FROM = 'no-reply@strapi.io'

export function resetPasswordTemplate(env: Record<string, string | undefined> = process.env) {
  const serviceName = env.OB3_SERVICE_NAME?.trim() || 'Open Badge'
  const issuerName = env.OB3_ISSUER_NAME?.trim() || ''
  return {
    from: { name: serviceName, email: env.SMTP_FROM?.trim() || 'noreply@localhost' },
    response_email: env.SMTP_REPLY_TO?.trim() || '',
    object: `Reimposta la password - ${serviceName}`,
    message: `<p>Ciao,</p>
<p>abbiamo ricevuto una richiesta di reimpostazione della password per il tuo accesso a ${serviceName}.</p>
<p>Per scegliere una nuova password apri questo link:</p>
<p><%= URL %>?code=<%= TOKEN %></p>
<p>Se non hai fatto tu la richiesta, ignora questo messaggio.</p>${issuerName ? `\n<p>${issuerName.replace(/</g, '&lt;')}</p>` : ''}`,
  }
}

export async function enforceUsersPermissionsSettings(strapi: any): Promise<void> {
  const store = strapi.store({ type: 'plugin', name: 'users-permissions' })
  const frontendUrl = String(strapi.config.get('frontend.url', 'http://localhost:3000')).replace(/\/+$/, '')

  const advanced = (await store.get({ key: 'advanced' })) || {}
  await store.set({
    key: 'advanced',
    value: {
      ...advanced,
      allow_register: false,
      email_confirmation: false,
      email_reset_password: `${frontendUrl}/reset-password`,
    },
  })

  const email = (await store.get({ key: 'email' })) || {}
  const current = email.reset_password || { display: 'Email.template.reset_password', icon: 'sync' }
  if (!current.options || current.options?.from?.email === STRAPI_DEFAULT_FROM) {
    await store.set({ key: 'email', value: { ...email, reset_password: { ...current, options: resetPasswordTemplate() } } })
  }
  strapi.log.info('[users-permissions] registrazione chiusa, reset password verso il portale')
}
