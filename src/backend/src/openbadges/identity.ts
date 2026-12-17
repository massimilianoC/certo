// FORK: identità del servizio e dell'emittente, letta solo dall'ambiente.
// Nel codice non ci sono valori di una specifica installazione.

export interface ServiceIdentity {
  /** Nome del servizio (email, PDF, kit). OB3_SERVICE_NAME */
  serviceName: string
  /** Nome dell'emittente. OB3_ISSUER_NAME (obbligatoria per la firma) */
  issuerName: string
  /** Sito dell'emittente (https). OB3_ISSUER_URL */
  issuerUrl?: string
  /** Contatto dell'emittente. OB3_ISSUER_EMAIL */
  issuerEmail?: string
  /** FORK (F-19): colori di email e badge segnaposto (#rrggbb). OB3_BRAND_DARK, OB3_BRAND_ACCENT */
  brandDark: string
  brandAccent: string
  /** Paese (ISO 3166-1 alpha-2) e luogo della firma dell'attestato. OB3_ISSUER_COUNTRY, OB3_ISSUER_LOCATION */
  issuerCountry: string
  issuerLocation: string
}

const HEX = /^#[0-9a-f]{6}$/i
const COUNTRY = /^[A-Z]{2}$/

type Env = Record<string, string | undefined>

export function serviceIdentity(env: Env = process.env): ServiceIdentity {
  const value = (name: string) => env[name]?.trim() || undefined
  return {
    serviceName: value('OB3_SERVICE_NAME') ?? 'Open Badge',
    issuerName: value('OB3_ISSUER_NAME') ?? 'Ente emittente',
    issuerUrl: value('OB3_ISSUER_URL'),
    issuerEmail: value('OB3_ISSUER_EMAIL'),
    // valori validati: finiscono in HTML e SVG
    brandDark: HEX.test(value('OB3_BRAND_DARK') ?? '') ? value('OB3_BRAND_DARK')! : '#1f2937',
    brandAccent: HEX.test(value('OB3_BRAND_ACCENT') ?? '') ? value('OB3_BRAND_ACCENT')! : '#ffffff',
    issuerCountry: COUNTRY.test(value('OB3_ISSUER_COUNTRY') ?? '') ? value('OB3_ISSUER_COUNTRY')! : 'IT',
    issuerLocation: (value('OB3_ISSUER_LOCATION') ?? 'Italia').slice(0, 100),
  }
}
