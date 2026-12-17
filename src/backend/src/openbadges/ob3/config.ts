// FORK: configurazione della firma OB3 (VC-JWT RS256). Vedi docs/openbadges-ob3.md.

export type Ob3Environment = 'test' | 'production'

export interface Ob3Config {
  issuerDid: string
  issuerName: string
  issuerUrl?: string
  issuerEmail?: string
  environment: Ob3Environment
  /** Destinatario come IdentityObject con hash dell'email (default) invece di mailto: in chiaro */
  recipientHash: boolean
  /** Marca le credenziali come prova ("[PROVA]" nel nome, banda nel PDF, avvisi). Default: no */
  markTest: boolean
  signingKeyFile: string
  /** URL pubblico della 1EdTechRevocationList (https) */
  statusUrl?: string
  /** File locale da cui il proxy serve statusUrl */
  statusFile?: string
}

type Env = Record<string, string | undefined>

const REQUIRED = [
  'OB3_ISSUER_DID', 'OB3_ISSUER_NAME', 'OB3_SIGNING_KEY_FILE', 'OB3_ENVIRONMENT',
  'OB3_STATUS_URL', 'OB3_STATUS_FILE', // revoca interoperabile (1EdTechRevocationList)
] as const

/**
 * Legge la configurazione da variabili d'ambiente. Fallisce in modo esplicito:
 * senza configurazione non si emette, e non c'è ripiego sul vecchio proof CERTo.
 */
export function loadOb3Config(env: Env = process.env): Ob3Config {
  const missing = REQUIRED.filter(name => !env[name]?.trim())
  if (missing.length > 0) {
    throw new Error(`Firma OB3 non configurata: mancano ${missing.join(', ')}`)
  }

  const issuerDid = env.OB3_ISSUER_DID!.trim()
  if (!/^did:web:[^:#?/]+(:[^:#?/]+)*$/.test(issuerDid)) {
    throw new Error('OB3_ISSUER_DID deve essere un did:web senza frammento')
  }

  const environment = env.OB3_ENVIRONMENT!.trim()
  if (environment !== 'test' && environment !== 'production') {
    throw new Error('OB3_ENVIRONMENT deve essere "test" o "production"')
  }

  const issuerUrl = env.OB3_ISSUER_URL?.trim() || undefined
  if (issuerUrl && !/^https:\/\//.test(issuerUrl)) {
    throw new Error('OB3_ISSUER_URL deve essere un URL https')
  }

  const statusUrl = env.OB3_STATUS_URL!.trim()
  if (!/^https:\/\/[^/]+\/.+/.test(statusUrl)) {
    throw new Error('OB3_STATUS_URL deve essere un URL https')
  }

  return {
    statusUrl,
    statusFile: env.OB3_STATUS_FILE!.trim(),
    issuerDid,
    issuerName: env.OB3_ISSUER_NAME!.trim(),
    issuerUrl,
    issuerEmail: env.OB3_ISSUER_EMAIL?.trim() || undefined,
    environment,
    // FORK: niente marcatura di prova di default, così il flusso di collaudo è
    // identico a quello reale; si attiva con OB3_MARK_TEST=true
    markTest: env.OB3_MARK_TEST?.trim() === 'true',
    // FORK: email del destinatario con hash salato (OB3 IdentityObject), decisione 2026-11-18
    recipientHash: env.OB3_RECIPIENT_HASH?.trim() !== 'false',
    signingKeyFile: env.OB3_SIGNING_KEY_FILE!.trim(),
  }
}
