<script setup lang="ts">
import type {
  AchievementCredential,
  Evidence,
  VerificationResult
} from '~/types/openbadges'
import QRCode from 'qrcode'
import { apiClient } from '~/api/api-client'
const websiteUrl = useWebsiteUrl() // FORK: indirizzo del portale a runtime

const { t, locale } = useI18n()
// FORK: pagina pubblica in italiano e inglese; date nel fuso dell'emittente
const vlang = computed<'it' | 'en'>(() => locale.value === 'en' ? 'en' : 'it')
const route = useRoute()
const config = useRuntimeConfig()
const brandName = useBranding().name

// ============================================================================
// 1. ROUTE PARAMS & STATIC URLs
// ============================================================================
const rawId = route.params.id
const credentialId = rawId
  ? decodeURIComponent(Array.isArray(rawId) ? rawId[0] : rawId)
  : ''

const shareableUrl = `${websiteUrl}/credentials/${encodeURIComponent(credentialId)}`
// FORK: anteprima per la condivisione = badge PNG del kit (prima: funzione Netlify upstream inesistente)
// FORK (v7.1): anteprima pulita, senza la credenziale incorporata (preview.png)
const ogImageUrl = `${websiteUrl}/api/ob3/credentials/${encodeURIComponent(credentialId)}/preview.png`

// ============================================================================
// 2. DATA FETCHING
// ============================================================================
// For SSR meta tags to work, the API must be reachable from the Nuxt server process.
// In local dev: set NUXT_PUBLIC_API_URL to your backend (e.g., http://127.0.0.1:1337)
// In production: set to your production API URL

// FORK: lato server (SSR) si chiama il backend sull'indirizzo interno, se configurato
// (NUXT_API_URL_SERVER): niente giro dal proxy pubblico e rate limit per visitatore intatto.
const apiUrl = (import.meta.server ? (config.apiUrlServer as string) : '') || config.public.apiUrl || ''

// useAsyncData fetches on server (SSR) and hydrates on client
// We catch errors to prevent page crash, but data will be null if fetch fails
const { data: verificationData, error: fetchError, status, refresh } = await useAsyncData<VerificationResult | null>(
  `credential-${credentialId}`,
  async () => {
    if (!credentialId) { return null }

    const url = `${apiUrl}/api/credentials/${encodeURIComponent(credentialId)}/verify`
    console.log(`[${import.meta.server ? 'SSR' : 'Client'}] Fetching: ${url}`)

    try {
      const result = await $fetch<VerificationResult>(url)
      console.log(`[${import.meta.server ? 'SSR' : 'Client'}] Fetch success:`, result?.credential?.name || result?.rawCredential?.name)
      return result
    }
    catch (err) {
      console.error(`[${import.meta.server ? 'SSR' : 'Client'}] Fetch failed:`, err)
      // Return null instead of throwing - page will render with fallback meta tags
      return null
    }
  },
  {
    // Nuxt 3.10+ options
    server: true, // Fetch on server for SSR
    lazy: false, // Block render until fetch completes (needed for SEO)
    default: () => null,
  }
)

// Client-side retry if SSR fetch failed (e.g., localhost not reachable from server)
onMounted(async () => {
  if (!verificationData.value && credentialId) {
    console.log('[Client] SSR data missing, retrying with apiClient...')
    try {
      verificationData.value = await apiClient.verifyBadge(credentialId)
      console.log('[Client] Retry success:', verificationData.value?.credential?.name)
    }
    catch (err) {
      console.error('[Client] Retry failed:', err)
    }
  }
})

// Client-only, same as the navigator.share() call in shareCredential() below -
// avoids an SSR/hydration special case for a supplementary feature.
const qrCodeDataUrl = ref('')
onMounted(async () => {
  try {
    qrCodeDataUrl.value = await QRCode.toDataURL(shareableUrl, { width: 160, margin: 1 })
  }
  catch (err) {
    console.error('Error generating QR code:', err)
  }
})

// ============================================================================
// 3. COMPUTED DATA EXTRACTION
// ============================================================================
const credential = computed<AchievementCredential | null>(() => {
  const data = verificationData.value
  if (!data) { return null }
  return data.credential || data.rawCredential as AchievementCredential || null
})

const verificationResult = computed(() => verificationData.value)
const loading = computed(() => status.value === 'pending')
const error = computed(() => {
  if (fetchError.value) { return fetchError.value.message }
  if (status.value === 'error' && !verificationData.value && credentialId) {
    return t('pub.cred.fetchFailed')
  }
  return null
})

// ============================================================================
// 4. SEO METADATA
// Per Nuxt 3 docs: use getter functions () => value for reactive meta tags
// https://nuxt.com/docs/api/composables/use-seo-meta
// ============================================================================

// Helper functions to extract data (keeps useSeoMeta clean)
function getCredentialName(): string {
  const cred = verificationData.value?.credential || verificationData.value?.rawCredential
  return cred?.name || cred?.title || ''
}

function getCredentialDescription(): string {
  const cred = verificationData.value?.credential || verificationData.value?.rawCredential
  return cred?.description || ''
}

function getIssuerName(): string {
  const cred = verificationData.value?.credential || verificationData.value?.rawCredential
  return cred?.issuer?.name || brandName
}

function getRecipientName(): string {
  return verificationData.value?.rawCredential?.recipient?.name || ''
}

// SEO with getter functions (Nuxt 3 documented pattern)
useSeoMeta({
  // Title
  // FORK: il nome del servizio lo aggiunge titleTemplate (app.vue): prima compariva due volte
  title: () => getCredentialName() || t('pub.cred.title'),

  // Description
  description: () => {
    const desc = getCredentialDescription()
    if (desc) { return desc }

    const name = getCredentialName()
    if (name) {
      const issuer = getIssuerName()
      const recipient = getRecipientName()
      return recipient
        ? t('pub.cred.seoAwarded', { name, recipient, issuer, brand: brandName })
        : t('pub.cred.seoIssued', { name, issuer, brand: brandName })
    }
    return t('pub.cred.seoGeneric', { brand: brandName })
  },

  // Open Graph
  ogType: 'website',
  ogSiteName: brandName,
  ogUrl: shareableUrl,
  ogTitle: () => {
    const name = getCredentialName()
    return name ? `${name} | ${brandName}` : `${t('pub.cred.title')} | ${brandName}`
  },
  ogDescription: () => {
    const desc = getCredentialDescription()
    if (desc) { return desc }
    const name = getCredentialName()
    if (name) { return t('pub.cred.seoIssued', { name, issuer: getIssuerName(), brand: brandName }) }
    return t('pub.cred.seoGeneric', { brand: brandName })
  },
  ogImage: ogImageUrl,
  ogImageWidth: 600,
  ogImageHeight: 600,
  ogImageAlt: () => {
    const name = getCredentialName()
    return name ? t('pub.cred.ogAlt', { name }) : `${t('pub.cred.title')} ${brandName}`
  },

  // Twitter
  twitterCard: 'summary', // FORK: immagine quadrata del badge
  twitterTitle: () => {
    const name = getCredentialName()
    return name ? `${name} | ${brandName}` : `${t('pub.cred.title')} | ${brandName}`
  },
  twitterDescription: () => {
    const desc = getCredentialDescription()
    if (desc) { return desc }
    const name = getCredentialName()
    if (name) { return t('pub.cred.seoIssued', { name, issuer: getIssuerName(), brand: brandName }) }
    return t('pub.cred.seoGeneric', { brand: brandName })
  },
  twitterImage: ogImageUrl,
  twitterImageAlt: () => {
    const name = getCredentialName()
    return name ? t('pub.cred.ogAlt', { name }) : `${t('pub.cred.title')} ${brandName}`
  },

  // Author
  author: () => getIssuerName(),
})

useHead({
  link: [{ rel: 'canonical', href: shareableUrl }],
  script: [
    {
      // JSON-LD structured data — schema.org EducationalOccupationalCredential
      // Makes credential pages indexable by Google and understandable by AI crawlers
      type: 'application/ld+json',
      innerHTML: () => {
        const cred = verificationData.value?.credential ?? verificationData.value?.rawCredential
        if (!cred) { return JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage' }) }
        return JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'EducationalOccupationalCredential',
          '@id': shareableUrl,
          'name': cred.name ?? cred.title ?? 'Digital Credential',
          'description': cred.description ?? '',
          'url': shareableUrl,
          'credentialCategory': 'badge',
          'dateCreated': cred.issuanceDate ?? cred.validFrom ?? undefined, // FORK: OB3 usa validFrom
          'expires': cred.expirationDate ?? cred.validUntil ?? undefined,
          'recognizedBy': cred.issuer
            ? {
                '@type': 'Organization',
                'name': typeof cred.issuer === 'string' ? cred.issuer : cred.issuer.name ?? '',
                'url': typeof cred.issuer === 'object' ? cred.issuer.url ?? undefined : undefined,
              }
            : undefined,
          'image': verificationData.value?.rawCredential?.achievement?.image?.url ?? undefined,
          // Open Badges 3.0 extension
          'identifier': credentialId,
          'publisher': {
            '@type': 'Organization',
            'name': brandName,
            'url': websiteUrl,
          },
        })
      },
    },
  ],
})

// ============================================================================
// 5. UI HELPERS
// ============================================================================
async function refreshCredentialDetails() {
  await refresh()
  // If useAsyncData refresh failed, try apiClient (client-side only)
  if (!verificationData.value && credentialId && import.meta.client) {
    try {
      verificationData.value = await apiClient.verifyBadge(credentialId)
    }
    catch (err) {
      console.error('Refresh retry failed:', err)
    }
  }
}

// Client-side only state for image handling
const currentImageIndex = ref(0)
const imageLoadError = ref(false)

// Format dates with proper localization
const formattedIssuanceDate = computed(() => {
  const date = credential.value?.issuanceDate || credential.value?.validFrom // FORK: OB3 usa validFrom
  if (!date) { return t('pub.cred.notStated') }
  return formatDate(date)
})

const formattedExpirationDate = computed(() => {
  const date = credential.value?.expirationDate || credential.value?.validUntil // FORK: OB3 usa validUntil
  if (!date) { return t('pub.cred.noExpiry') }
  return formatDate(date)
})

// Get all possible image URLs for display
const imageUrlOptions = computed(() => {
  if (!credential.value) { return [] }

  const cred = credential.value
  const rawCred = verificationData.value?.rawCredential

  const options = [
    // FORK: Option 1 = badge PNG del kit (con la credenziale incorporata). Prima era
    // l'immagine SVG "certificato" di CERTo, che richiama immagini esterne non
    // caricabili dentro <img> (immagine rotta).
    `${config.public.apiUrl}/api/ob3/credentials/${encodeURIComponent(typeof cred.id === 'string' && cred.id ? cred.id : credentialId)}/preview.png`,

    // Option 2: Raw credential achievement image URL (Strapi format)
    rawCred?.achievement?.image?.url,

    // Option 3: Raw credential achievement image formats (Strapi responsive images)
    rawCred?.achievement?.image?.formats?.large?.url,
    rawCred?.achievement?.image?.formats?.medium?.url,
    rawCred?.achievement?.image?.formats?.small?.url,

    // Option 4: OpenBadges achievement image ID
    typeof cred.credentialSubject?.achievement?.image?.id === 'string'
      ? cred.credentialSubject.achievement.image.id.replace('https://bold-approval-5bde4fbd5d.strapiapp.comhttps://', 'https://')
      : null,

    // Option 5: OpenBadges issuer image
    typeof cred.issuer?.image === 'string' ? cred.issuer.image : null
  ].filter(Boolean) as string[]

  return [...new Set(options)]
})

// Get the current image URL based on the current index
const displayImageUrl = computed(() => {
  if (imageUrlOptions.value.length === 0) { return null }
  return imageUrlOptions.value[currentImageIndex.value]
})

// Handle image error by trying the next URL in the options
function handleImageError() {
  if (currentImageIndex.value < imageUrlOptions.value.length - 1) {
    currentImageIndex.value++
  }
  else {
    imageLoadError.value = true
  }
}

function formatDate(dateString: string) {
  if (!dateString) { return t('pub.cred.notStated') }

  try {
    const date = new Date(dateString)
    // FORK: formato della lingua scelta e fuso di Roma, uguale sul server e nel browser
    return new Intl.DateTimeFormat(vlang.value === 'en' ? 'en-GB' : 'it-IT', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Rome',
      timeZoneName: 'short'
    }).format(date)
  }
  catch (err) {
    console.error('Error formatting date:', err)
    return dateString
  }
}

async function shareCredential() {
  try {
    if (navigator.share) {
      await navigator.share({
        title: credential.value?.name || t('pub.cred.title'),
        text: t('pub.cred.shareText', { name: credential.value?.name || '' }),
        url: shareableUrl
      })
    }
    else {
      await navigator.clipboard.writeText(shareableUrl)
    }
  }
  catch (err) {
    console.error('Error sharing:', err)
  }
}

// ============================================================================
// FORK: DOWNLOAD KIT - generato e firmato dal server (PDF/A-3, PNG baked, JWT, ZIP)
// ============================================================================
// FORK: dettagli riservati all'operatore proprietario (email del destinatario, esito invio)
const operatorInfo = ref<any>(null)
onMounted(async () => {
  const authStore = useAuthStore()
  if (!authStore.isAuthenticated) {
    return
  }
  try {
    operatorInfo.value = await apiClient.get<any>(`/api/ob3/credentials/${encodeURIComponent(credentialId)}/operator`)
  }
  catch {
    operatorInfo.value = null // non proprietario o non autenticato: nessun dettaglio
  }
})
const EMAIL_STATUS: Record<string, string> = { 'sent': 'inviata', 'failed': 'NON inviata', 'pending': 'in corso', 'no-email': 'nessuna email' }
function formatDateTime(value?: string | null) {
  return value ? new Intl.DateTimeFormat('it-IT', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Rome' }).format(new Date(value)) : '-'
}

const kitAllowed = computed(() => useAuthStore().isAuthenticated)
const kitBusy = ref<'pdf' | 'zip' | 'badge' | null>(null)
const kitMessage = ref('')
const KIT_FILE = { pdf: 'attestato.pdf', zip: 'kit.zip', badge: 'badge.png' } as const
const { downloadKitFile } = useKitDownload()

async function runKit(kind: 'pdf' | 'zip' | 'badge') {
  if (!credential.value || kitBusy.value) {
    return
  }
  kitBusy.value = kind
  kitMessage.value = ''
  try {
    const cred = credential.value
    const id = typeof cred.id === 'string' && cred.id ? cred.id : credentialId
    await downloadKitFile(id, KIT_FILE[kind])
  }
  catch (err: any) {
    console.error('Credential kit error:', err)
    kitMessage.value = `Download non riuscito: ${err?.message || 'errore sconosciuto'}`
  }
  finally {
    kitBusy.value = null
  }
}

// ============================================================================
// EXPIRATION & RENEWAL
// ============================================================================
const isExpired = computed(() => {
  const d = credential.value?.expirationDate || credential.value?.validUntil
  return d ? new Date(d) < new Date() : false
})

const daysUntilExpiry = computed(() => {
  const d = credential.value?.expirationDate || credential.value?.validUntil
  if (!d) { return null }
  const diff = new Date(d).getTime() - Date.now()
  return Math.ceil(diff / (1000 * 60 * 60 * 24))
})

const isExpiringSoon = computed(() => {
  const days = daysUntilExpiry.value
  return days !== null && days > 0 && days <= 30
})

const renewalState = ref<'idle' | 'picking' | 'loading' | 'success' | 'error'>('idle')
const renewalError = ref('')
const renewalNewExpiry = ref('')

async function submitRenewal() {
  if (!renewalNewExpiry.value) { return }
  renewalState.value = 'loading'
  renewalError.value = ''
  try {
    const numericId = verificationData.value?.rawCredential?.id
    if (!numericId) { throw new Error('Credential ID not available') }
    await apiClient.renewCredential(numericId, renewalNewExpiry.value)
    renewalState.value = 'success'
    await refreshCredentialDetails()
  }
  catch (err: any) {
    renewalState.value = 'error'
    renewalError.value = err?.data?.error?.message || err?.message || t('pub.cred.renewFailed')
  }
}
</script>

<template>
  <div class="container mx-auto py-10 px-4">
    <!-- Loading State -->
    <div
      v-if="loading"
      class="max-w-lg mx-auto p-8 rounded-2xl bg-white/80 backdrop-blur-lg border border-gray-200 shadow-xl"
    >
      <div class="flex flex-col items-center justify-center">
        <div class="i-lucide-loader-2 w-12 h-12 animate-spin text-primary-500 mb-4" />
        <h2 class="text-xl font-medium">
          {{ t('credential.loadingVerification') }}
        </h2>
      </div>
    </div>

    <!-- Invalid Credential ID -->
    <div
      v-else-if="!credentialId"
      class="max-w-lg mx-auto p-8 rounded-2xl bg-white/80 backdrop-blur-lg border border-gray-200 shadow-xl"
    >
      <div class="text-center">
        <div class="i-lucide-alert-triangle w-16 h-16 mx-auto text-amber-500 mb-4" />
        <h2 class="text-2xl font-semibold mb-3">
          {{ t('errors.notFound') }}
        </h2>
        <p class="text-gray-600 mb-6">
          {{ t('errors.notFoundMessage') }}
        </p>
        <NuxtLink
          to="/verify"
          class="inline-flex items-center px-4 py-2 rounded-lg bg-primary-500 hover:bg-primary-600 text-white transition-colors"
        >
          <div class="i-lucide-search mr-2" />
          {{ t('credential.verifyAnother') }}
        </NuxtLink>
      </div>
    </div>

    <!-- Error State -->
    <div
      v-else-if="error"
      class="max-w-lg mx-auto p-8 rounded-2xl bg-white/80 backdrop-blur-lg border border-gray-200 shadow-xl"
    >
      <div class="text-center">
        <div class="i-lucide-x-circle w-16 h-16 mx-auto text-red-500 mb-4" />
        <h2 class="text-2xl font-semibold mb-3">
          {{ t('pub.cred.errorTitle') }}
        </h2>
        <p class="text-gray-600 mb-6">
          {{ error }}
        </p>
        <button
          class="inline-flex items-center px-4 py-2 rounded-lg bg-primary-500 hover:bg-primary-600 text-white transition-colors"
          @click="refreshCredentialDetails"
        >
          <div class="i-lucide-refresh-cw mr-2" />
          {{ t('pub.cred.tryAgain') }}
        </button>
      </div>
    </div>

    <!-- Credential Details -->
    <div v-else-if="credential" class="max-w-4xl mx-auto">
      <!-- FORK: dettagli per l'operatore (visibili solo al proprietario dell'emittente) -->
      <div v-if="operatorInfo" class="mb-6 p-5 rounded-2xl bg-amber-50/80 border border-amber-200 shadow-sm">
        <h2 class="font-semibold mb-3">
          Dettagli per l'operatore
        </h2>
        <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div>
            <dt class="text-text-secondary">
              Destinatario
            </dt><dd>{{ operatorInfo.recipientName || '-' }}</dd>
          </div>
          <div>
            <dt class="text-text-secondary">
              Email del destinatario
            </dt><dd>{{ operatorInfo.recipientEmail || '-' }}</dd>
          </div>
          <div>
            <dt class="text-text-secondary">
              Email di emissione
            </dt>
            <dd :class="operatorInfo.emailStatus === 'failed' ? 'text-red-700 font-medium' : ''">
              {{ EMAIL_STATUS[operatorInfo.emailStatus] || 'non registrato (emessa prima di questa versione)' }}
              <span v-if="operatorInfo.emailSentAt"> · {{ formatDateTime(operatorInfo.emailSentAt) }}</span>
            </dd>
          </div>
          <div>
            <dt class="text-text-secondary">
              Emessa il
            </dt><dd>{{ formatDateTime(operatorInfo.issuanceDate) }}</dd>
          </div>
          <div v-if="operatorInfo.emailError" class="sm:col-span-2">
            <dt class="text-text-secondary">
              Errore di invio
            </dt><dd class="text-red-700">
              {{ operatorInfo.emailError }}
            </dd>
          </div>
          <div>
            <dt class="text-text-secondary">
              Stato
            </dt><dd>{{ operatorInfo.revoked ? `Revocata${operatorInfo.revocationReason ? ` (${operatorInfo.revocationReason})` : ''}` : 'Attiva' }}</dd>
          </div>
          <div>
            <dt class="text-text-secondary">
              Firma OB3
            </dt><dd>{{ operatorInfo.signed ? 'presente' : 'assente (credenziale precedente)' }}</dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="text-text-secondary">
              Impronta SHA-256 del JWT
            </dt><dd class="font-mono text-xs break-all">
              {{ operatorInfo.sha256 || '-' }}
            </dd>
          </div>
        </dl>
      </div>

      <!-- FORK: download kit, solo per gli operatori (v7.1); il destinatario lo ha ricevuto per email -->
      <p v-if="!kitAllowed" class="mb-6 text-sm text-text-secondary">
        {{ t('pub.cred.kitByEmail') }}
        <a class="underline" href="https://verifybadge.org" rel="noopener noreferrer" target="_blank">verifybadge.org</a>.
      </p>
      <div v-else class="mb-6 p-5 rounded-2xl bg-white/80 border border-gray-200 shadow-md">
        <div class="flex flex-wrap items-center gap-3">
          <button
            class="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[var(--brand-primary)] text-text-primary font-semibold hover:opacity-90 disabled:opacity-50"
            :disabled="!!kitBusy"
            @click="runKit('pdf')"
          >
            <div class="w-5 h-5" :class="kitBusy === 'pdf' ? 'i-lucide-loader-2 animate-spin' : 'i-lucide-file-down'" />
            Scarica il tuo attestato (PDF)
          </button>
          <button
            class="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-gray-300 font-medium hover:border-[var(--brand-primary)] disabled:opacity-50"
            :disabled="!!kitBusy"
            @click="runKit('zip')"
          >
            <div class="w-4 h-4" :class="kitBusy === 'zip' ? 'i-lucide-loader-2 animate-spin' : 'i-lucide-package'" />
            Scarica kit completo (ZIP)
          </button>
          <button
            class="text-sm underline text-text-secondary hover:text-text-primary disabled:opacity-50"
            :disabled="!!kitBusy"
            @click="runKit('badge')"
          >
            Solo badge PNG con credenziale incorporata
          </button>
        </div>
        <p class="mt-2 text-sm text-text-secondary">
          L'attestato è un PDF/A-3 firmato dall'emittente, con QR di verifica e la credenziale firmata allegata. Il kit ZIP contiene anche badge.png e credential.jwt, da caricare sul validatore ufficiale 1EdTech (verifybadge.org) per la controprova.
        </p>
        <p v-if="kitMessage" class="mt-2 text-sm text-amber-700" role="status">
          {{ kitMessage }}
        </p>
      </div>

      <!-- Expiration / Renewal Banner -->
      <div
        v-if="isExpired || isExpiringSoon"
        class="mb-6 p-5 rounded-2xl border shadow-md"
        :class="isExpired ? 'bg-red-50 border-red-300' : 'bg-amber-50 border-amber-300'"
      >
        <div class="flex items-start gap-4">
          <div
            class="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
            :class="isExpired ? 'bg-red-100' : 'bg-amber-100'"
          >
            <div
              class="w-6 h-6"
              :class="isExpired ? 'i-lucide-clock-alert text-red-600' : 'i-lucide-alarm-clock text-amber-600'"
            />
          </div>
          <div class="flex-1">
            <h3 class="font-semibold mb-1" :class="isExpired ? 'text-red-700' : 'text-amber-700'">
              {{ isExpired ? t('pub.cred.expired') : daysUntilExpiry === 1 ? t('pub.cred.expiresInOne') : t('pub.cred.expiresIn', { days: String(daysUntilExpiry) }) }}
            </h3>
            <p class="text-sm" :class="isExpired ? 'text-red-600' : 'text-amber-600'">
              {{ isExpired ? t('pub.cred.expiredText') : t('pub.cred.expiringText') }}
            </p>

            <!-- Renewal form (issuer only - shown when logged in) -->
            <div v-if="renewalState === 'idle' || renewalState === 'picking'" class="mt-3">
              <button
                v-if="renewalState === 'idle'"
                class="text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                :class="isExpired ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-amber-500 hover:bg-amber-600 text-white'"
                @click="renewalState = 'picking'"
              >
                {{ t('pub.cred.renew') }}
              </button>
              <div v-else class="flex flex-wrap items-center gap-2 mt-2">
                <label class="text-sm font-medium text-gray-700">{{ t('pub.cred.newExpiry') }}</label>
                <input
                  v-model="renewalNewExpiry"
                  type="date"
                  :min="new Date(Date.now() + 86400000).toISOString().split('T')[0]"
                  class="text-sm border border-gray-300 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-primary-400"
                >
                <button
                  class="text-sm font-medium px-4 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white transition-colors disabled:opacity-50"
                  :disabled="!renewalNewExpiry"
                  @click="submitRenewal"
                >
                  {{ t('pub.cred.confirm') }}
                </button>
                <button
                  class="text-sm text-gray-500 hover:text-gray-700"
                  @click="renewalState = 'idle'"
                >
                  {{ t('pub.cred.cancel') }}
                </button>
              </div>
            </div>
            <div v-else-if="renewalState === 'loading'" class="mt-3 flex items-center gap-2 text-sm text-gray-600">
              <div class="i-lucide-loader-2 w-4 h-4 animate-spin" /> {{ t('pub.cred.renewing') }}
            </div>
            <div v-else-if="renewalState === 'success'" class="mt-3 text-sm text-green-700 font-medium">
              {{ t('pub.cred.renewed') }}
            </div>
            <div v-else-if="renewalState === 'error'" class="mt-3 text-sm text-red-700">
              ✗ {{ renewalError }}
            </div>
          </div>
        </div>
      </div>

      <!-- Verification Status -->
      <div
        class="mb-8 p-6 rounded-2xl bg-white/80 backdrop-blur-lg border border-gray-200 shadow-xl"
        :class="{
          'border-green-500': verificationResult?.verified,
          'border-red-500': verificationResult && !verificationResult.verified,
        }"
      >
        <div class="flex items-center justify-between">
          <div class="flex items-center">
            <div
              class="w-12 h-12 rounded-full flex items-center justify-center mr-4"
              :class="{
                'bg-green-100': verificationResult?.verified,
                'bg-red-100': verificationResult && !verificationResult.verified,
              }"
            >
              <div
                v-if="verificationResult?.verified"
                class="i-lucide-check-circle w-8 h-8 text-green-500"
              />
              <div
                v-else
                class="i-lucide-x-circle w-8 h-8 text-red-500"
              />
            </div>
            <div>
              <h3 class="text-xl font-semibold mb-1">
                {{ verificationResult?.verified ? t('credential.verificationSuccess') : t('credential.verificationFailed') }}
              </h3>
              <p class="text-gray-600">
                {{ verificationSummary(verificationResult?.verified, verificationResult?.checks, verificationResult?.error, vlang) }}
              </p>
            </div>
          </div>
          <button
            class="p-2 rounded-lg hover:bg-gray-100 transition-colors"
            :title="t('pub.cred.refresh')"
            @click="refreshCredentialDetails"
          >
            <div class="i-lucide-refresh-cw w-5 h-5" />
          </button>
        </div>

        <!-- Verification Checks -->
        <div v-if="verificationResult?.checks?.length" class="mt-6">
          <h4 class="font-medium mb-4 text-gray-700">
            {{ t('pub.cred.checks') }}
          </h4>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="check in verificationResult.checks"
              :key="check.check"
              class="group relative overflow-hidden rounded-xl p-4 transition-all duration-300 hover:scale-[1.02] hover:shadow-lg"
              :class="{
                'bg-gradient-to-br from-green-50 to-emerald-50 border border-green-200/60': check.result === 'success',
                'bg-gradient-to-br from-amber-50 to-yellow-50 border border-amber-200/60': check.result === 'warning',
                'bg-gradient-to-br from-red-50 to-rose-50 border border-red-200/60': check.result === 'error',
              }"
            >
              <!-- Background decoration -->
              <div
                class="absolute -right-4 -top-4 h-20 w-20 rounded-full opacity-20 blur-2xl transition-opacity group-hover:opacity-30"
                :class="{
                  'bg-green-400': check.result === 'success',
                  'bg-amber-400': check.result === 'warning',
                  'bg-red-400': check.result === 'error',
                }"
              />

              <div class="relative flex items-start gap-3">
                <!-- Icon container with ring -->
                <div
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full ring-4 transition-transform group-hover:scale-110"
                  :class="{
                    'bg-green-100 ring-green-200/50': check.result === 'success',
                    'bg-amber-100 ring-amber-200/50': check.result === 'warning',
                    'bg-red-100 ring-red-200/50': check.result === 'error',
                  }"
                >
                  <div
                    class="h-5 w-5"
                    :class="{
                      'i-lucide-shield-check text-green-600': check.check === 'not_revoked' && check.result === 'success',
                      'i-lucide-calendar-check text-green-600': check.check === 'not_expired' && check.result === 'success',
                      'i-lucide-file-check-2 text-green-600': check.check === 'proof' && check.result === 'success',
                      'i-lucide-check-circle text-green-600': check.result === 'success' && !['not_revoked', 'not_expired', 'proof'].includes(check.check),
                      'i-lucide-alert-triangle text-amber-600': check.result === 'warning',
                      'i-lucide-x-circle text-red-600': check.result === 'error',
                    }"
                  />
                </div>

                <div class="min-w-0 flex-1">
                  <!-- Status badge -->
                  <div class="mb-1.5 flex items-center gap-2">
                    <span
                      class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold uppercase tracking-wide"
                      :class="{
                        'bg-green-100 text-green-700': check.result === 'success',
                        'bg-amber-100 text-amber-700': check.result === 'warning',
                        'bg-red-100 text-red-700': check.result === 'error',
                      }"
                    >
                      {{ resultLabel(check, vlang) }}
                    </span>
                  </div>

                  <!-- Check name with friendly label -->
                  <div class="font-semibold text-gray-800">
                    {{ checkLabel(check, vlang) }}
                  </div>

                  <!-- Description based on check type and result -->
                  <p class="mt-1 text-xs text-gray-500">
                    {{ checkText(check, vlang) }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Main Credential Card -->
      <div class="mb-8 overflow-hidden rounded-2xl bg-white/80 backdrop-blur-lg border border-gray-200 shadow-xl">
        <!-- Credential Image -->
        <div
          v-if="displayImageUrl && !imageLoadError"
          class="relative aspect-video bg-gray-100"
        >
          <img
            :src="displayImageUrl"
            :alt="credential.name || t('pub.cred.imageAlt')"
            class="w-full h-full object-contain"
            @error="handleImageError"
          >
          <div class="absolute bottom-4 right-4 flex gap-2">
            <!-- FORK: tolto lo scaricamento dell'immagine SVG di CERTo (non contiene la credenziale): si usa il kit -->
            <button
              class="p-2 rounded-lg bg-white/90 hover:bg-white shadow-lg transition-colors"
              :title="t('pub.cred.share')"
              @click="shareCredential"
            >
              <div class="i-lucide-share w-5 h-5" />
            </button>
          </div>
        </div>

        <!-- Credential Details -->
        <div class="p-6">
          <h1 class="text-3xl font-bold mb-4">
            {{ credential.name || t('pub.cred.unnamed') }}
          </h1>

          <div class="prose max-w-none mb-6">
            <p>{{ credential.description }}</p>
          </div>

          <!-- Metadata Grid -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <!-- Dates -->
            <div class="space-y-4">
              <div>
                <div class="text-sm font-medium text-gray-500">
                  {{ t('pub.cred.issuedOn') }}
                </div>
                <div class="mt-1">
                  {{ formattedIssuanceDate }}
                </div>
              </div>
              <div>
                <div class="text-sm font-medium text-gray-500">
                  {{ t('pub.cred.expiresOn') }}
                </div>
                <div class="mt-1">
                  {{ formattedExpirationDate }}
                </div>
              </div>
              <!-- Recipient Name -->
              <div v-if="verificationResult?.rawCredential?.recipient?.name">
                <div class="text-sm font-medium text-gray-500">
                  {{ t('pub.cred.recipient') }}
                </div>
                <div class="mt-1">
                  {{ verificationResult?.rawCredential?.recipient?.name }}
                </div>
              </div>
            </div>

            <!-- Issuer -->
            <div v-if="credential.issuer" class="space-y-2">
              <div class="text-sm font-medium text-gray-500">
                {{ t('pub.cred.issuedBy') }}
              </div>
              <div class="flex items-center">
                <img
                  v-if="typeof credential.issuer.image === 'string'"
                  :src="credential.issuer.image"
                  :alt="credential.issuer.name"
                  class="w-10 h-10 rounded-full object-cover mr-3"
                >
                <div>
                  <div class="font-medium">
                    {{ credential.issuer.name }}
                  </div>
                  <a
                    v-if="safeUrl(credential.issuer.url)"
                    :href="safeUrl(credential.issuer.url)!"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-sm text-primary-500 hover:text-primary-600"
                  >
                    {{ t('pub.cred.visitWebsite') }}
                  </a>
                </div>
              </div>
            </div>

            <!-- Verify -->
            <div class="space-y-2">
              <div class="text-sm font-medium text-gray-500">
                {{ t('pub.cred.verify') }}
              </div>
              <img
                v-if="qrCodeDataUrl"
                :src="qrCodeDataUrl"
                :alt="t('pub.cred.qrAlt')"
                class="w-20 h-20"
              >
              <a
                :href="shareableUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="block text-sm text-primary-500 hover:text-primary-600 break-all"
              >
                {{ shareableUrl }}
              </a>
            </div>
          </div>
        </div>
      </div>

      <!-- Achievement Details -->
      <div
        v-if="credential.credentialSubject?.achievement"
        class="mb-8 p-6 rounded-2xl bg-white/80 backdrop-blur-lg border border-gray-200 shadow-xl"
      >
        <h2 class="text-2xl font-semibold mb-4">
          {{ t('pub.cred.achievement') }}
        </h2>

        <div class="prose max-w-none">
          <h3>{{ credential.credentialSubject.achievement.name }}</h3>
          <p>{{ credential.credentialSubject.achievement.description }}</p>

          <!-- Criteria -->
          <div v-if="credential.credentialSubject.achievement.criteria?.narrative" class="mt-6">
            <h4 class="font-medium mb-2">
              {{ t('pub.cred.criteria') }}
            </h4>
            <p>{{ credential.credentialSubject.achievement.criteria.narrative }}</p>
          </div>

          <!-- Alignments -->
          <div
            v-if="credential.credentialSubject.achievement.alignments?.length"
            class="mt-6"
          >
            <h4 class="font-medium mb-2">
              {{ t('pub.cred.alignments') }}
            </h4>
            <div class="space-y-4">
              <div
                v-for="alignment in credential.credentialSubject.achievement.alignments"
                :key="alignment.targetUrl"
                class="p-4 rounded-lg bg-gray-50"
              >
                <h5 class="font-medium">
                  {{ alignment.targetName }}
                </h5>
                <p v-if="alignment.targetDescription" class="text-sm">
                  {{ alignment.targetDescription }}
                </p>
                <div class="mt-2">
                  <a
                    v-if="safeUrl(alignment.targetUrl)"
                    :href="safeUrl(alignment.targetUrl)!"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-sm text-primary-500 hover:text-primary-600"
                  >
                    {{ t('pub.cred.learnMore') }}
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Evidence -->
      <div
        v-if="credential.evidence?.length"
        class="mb-8 p-6 rounded-2xl bg-white/80 backdrop-blur-lg border border-gray-200 shadow-xl"
      >
        <h2 class="text-2xl font-semibold mb-4">
          {{ t('pub.cred.evidence') }}
        </h2>
        <div class="space-y-4">
          <div
            v-for="item in (credential.evidence as Evidence[])"
            :key="item.id"
            class="p-4 rounded-lg bg-gray-50"
          >
            <h3 class="font-medium mb-2">
              {{ item.name }}
            </h3>
            <p v-if="item.description" class="text-gray-600">
              {{ item.description }}
            </p>
            <div v-if="item.narrative" class="mt-2 text-sm">
              {{ item.narrative }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
