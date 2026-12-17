// FORK: identità dell'installazione letta dalla configurazione pubblica di Nuxt
// (NUXT_PUBLIC_*, anche a runtime). Nel codice non ci sono valori di un ente.
export interface BrandingConfig {
  /** Nome del servizio. NUXT_PUBLIC_BRAND_NAME */
  name: string
  /** Logo del servizio. NUXT_PUBLIC_BRAND_LOGO_URL */
  logoUrl: string
  /** Colore principale. NUXT_PUBLIC_BRAND_PRIMARY_COLOR */
  primaryColor: string
  /** Ente che gestisce il servizio. NUXT_PUBLIC_ORG_NAME (vuoto: frasi senza nome) */
  orgName: string
  /** Sito dell'ente. NUXT_PUBLIC_ORG_URL */
  orgUrl: string
  /** Contatto di supporto. NUXT_PUBLIC_SUPPORT_EMAIL */
  supportEmail: string
  /** Archivio del sorgente AGPL servito dal portale. NUXT_PUBLIC_SOURCE_URL */
  sourceUrl: string
  /** Informativa privacy: '/privacy' o URL esterno; vuoto = nessun link. NUXT_PUBLIC_PRIVACY_URL */
  privacyUrl: string
}

const DEFAULT_BRANDING: BrandingConfig = {
  name: 'Open Badge',
  logoUrl: '/certo-logo.png',
  primaryColor: '#5AB69F',
  orgName: '',
  orgUrl: '',
  supportEmail: '',
  sourceUrl: '/sorgente/sorgente.tar.gz',
  privacyUrl: '',
}

function validColor(value: string | undefined): string {
  if (!value) {
    return DEFAULT_BRANDING.primaryColor
  }

  return /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_BRANDING.primaryColor
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

/** Solo http(s): un valore di configurazione non diventa mai un link javascript: */
function httpUrl(value: unknown, fallback: string): string {
  const v = text(value, '')
  return /^(https?:\/\/|\/(?!\/))/i.test(v) ? v : fallback
}

export function useBranding(): BrandingConfig {
  const config = useRuntimeConfig()
  const publicConfig = config.public as Record<string, unknown>

  return {
    name: text(publicConfig.brandName, DEFAULT_BRANDING.name),
    logoUrl: httpUrl(publicConfig.brandLogoUrl, DEFAULT_BRANDING.logoUrl),
    primaryColor: validColor(typeof publicConfig.brandPrimaryColor === 'string'
      ? publicConfig.brandPrimaryColor
      : undefined),
    orgName: text(publicConfig.orgName, DEFAULT_BRANDING.orgName),
    orgUrl: httpUrl(publicConfig.orgUrl, DEFAULT_BRANDING.orgUrl),
    supportEmail: /^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(text(publicConfig.supportEmail, '')) ? text(publicConfig.supportEmail, '') : '',
    sourceUrl: httpUrl(publicConfig.sourceUrl, DEFAULT_BRANDING.sourceUrl),
    privacyUrl: httpUrl(publicConfig.privacyUrl, DEFAULT_BRANDING.privacyUrl),
  }
}
