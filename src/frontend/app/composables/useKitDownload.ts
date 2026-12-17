/**
 * FORK: ogni download di una credenziale passa dal kit generato dal server, così
 * il file contiene sempre la credenziale firmata ed è verificabile:
 * - badge.png: immagine del badge con il JWT incorporato (OB3 §5.3.1)
 * - attestato.pdf: PDF/A-3 firmato con JWT e PNG allegati
 * - credential.jwt: la credenziale firmata
 * - kit.zip: tutto, con LEGGIMI e SHA256SUMS
 */
export type KitFile = 'badge.png' | 'attestato.pdf' | 'credential.jwt' | 'credential.json' | 'kit.zip'

export function useKitDownload() {
  const config = useRuntimeConfig()

  // FORK (v7.1): il kit è riservato agli operatori, quindi la richiesta porta il token
  const authStore = useAuthStore()

  async function downloadKitFile(credentialId: string, file: KitFile) {
    await downloadAuthenticated(`/api/ob3/credentials/${encodeURIComponent(credentialId)}/${file}`, file)
  }

  // FORK: registro CSV delle credenziali emesse dai profili dell'operatore
  async function downloadRegistry() {
    await downloadAuthenticated('/api/ob3/registry.csv', 'registro-credenziali.csv')
  }

  async function downloadAuthenticated(path: string, fallbackName: string) {
    const response = await fetch(
      `${config.public.apiUrl}${path}`,
      { credentials: 'omit', headers: authStore.token ? { Authorization: `Bearer ${authStore.token}` } : {} },
    )
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw new Error(body?.error || `HTTP ${response.status}`)
    }
    const disposition = response.headers.get('Content-Disposition') || ''
    const name = disposition.match(/filename="([^"]+)"/)?.[1] || fallbackName
    const url = URL.createObjectURL(await response.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return { downloadKitFile, downloadRegistry }
}
