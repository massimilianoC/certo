// FORK: indirizzo pubblico del portale, letto a runtime (NUXT_PUBLIC_WEBSITE_URL).
// Prima era una costante decisa alla build: nel browser valeva sempre il ripiego
// http://localhost:3000 (QR e link della pagina di verifica). Senza configurazione
// si usa l'origine della richiesta, mai localhost.
export function useWebsiteUrl(): string {
  const configured = String(useRuntimeConfig().public.websiteUrl || '').replace(/\/+$/, '')
  return configured || useRequestURL().origin
}
