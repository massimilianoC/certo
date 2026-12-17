<script setup>
import { apiClient } from '~/api/api-client'

// FORK (v7.1): la verifica di file e JSON è riservata agli operatori; il pubblico
// verifica dall'identificativo (o dal QR) e i file su verifybadge.org.
const authStore = useAuthStore()
const authHeader = () => (authStore.token ? { Authorization: `Bearer ${authStore.token}` } : {})

const props = defineProps({
  initialIdentifier: {
    type: String,
    default: ''
  },
  autoVerify: {
    type: Boolean,
    default: false
  }
})

const identifier = ref(props.initialIdentifier)
const badge = ref(null)
const rawCredential = ref(null)
const loading = ref(false)
const error = ref(null)
const isVerified = ref(null)
const verificationChecks = ref(null)
const jsonInput = ref('')
const verifyMode = ref('id') // 'id' or 'json'
const fileError = ref(null)
const uploadedFileName = ref('')
// FORK: file del kit (JWT, JSON, PNG, SVG, PDF, ZIP) verificato dal server
const uploadedFile = ref(null)
const config = useRuntimeConfig()
const sourceInfo = ref('')
// FORK (F-07): dominio verificato e se l'emittente è questo servizio (solo per i file)
const issuerDomain = ref(null)
const ownIssuer = ref(null)
const SOURCE_LABEL = { jwt: 'JWT', json: 'JSON', png: 'PNG', svg: 'SVG', pdf: 'PDF', zip: 'ZIP' }

// Auto-verify on mount if autoVerify is true and initialIdentifier is provided
onMounted(() => {
  if (props.autoVerify && props.initialIdentifier) {
    verifyById()
  }
})

// Update identifier when initialIdentifier prop changes
watch(() => props.initialIdentifier, (newVal) => {
  identifier.value = newVal
})

function setVerifyMode(mode) {
  verifyMode.value = mode
  error.value = null
  fileError.value = null
  isVerified.value = null
  badge.value = null
  rawCredential.value = null
  verificationChecks.value = null
  jsonInput.value = ''
  uploadedFileName.value = ''
  uploadedFile.value = null
  sourceInfo.value = ''
  issuerDomain.value = null
  ownIssuer.value = null
}

async function handleFileUpload(event) {
  fileError.value = null
  const file = event.target.files && event.target.files[0]
  if (!file) {
    return
  }
  uploadedFileName.value = file.name
  // FORK: qualunque file consegnato dal servizio; il riconoscimento del formato è nel server
  if (file.size > 15 * 1024 * 1024) {
    fileError.value = 'File troppo grande (max 15 MB).'
    uploadedFile.value = null
    return
  }
  uploadedFile.value = file
  jsonInput.value = file.name
}

function handleVerify() {
  if (verifyMode.value === 'id') {
    verifyById()
  }
  else {
    verifyByJson()
  }
}

async function verifyById() {
  if (!identifier.value.trim()) {
    error.value = 'Inserisci l\'identificativo della credenziale'
    return
  }

  loading.value = true
  error.value = null
  badge.value = null
  rawCredential.value = null
  isVerified.value = null
  verificationChecks.value = null

  try {
    const result = await apiClient.verifyBadge(identifier.value)
    isVerified.value = result.verified
    badge.value = result.credential || null
    rawCredential.value = result.rawCredential || null
    verificationChecks.value = result.checks || null

    if (!result.verified && result.error) {
      error.value = result.error
    }
  }
  catch (err) {
    console.error('Error verifying badge:', err)
    error.value = 'Verifica non riuscita: controlla l\'identificativo e riprova.'
    isVerified.value = false
  }
  finally {
    loading.value = false
  }
}

async function verifyByJson() {
  if (!jsonInput.value.trim()) {
    error.value = 'Scegli un file da verificare'
    return
  }

  loading.value = true
  error.value = null
  badge.value = null
  rawCredential.value = null
  isVerified.value = null
  verificationChecks.value = null

  try {
    // FORK: il server estrae la credenziale (JWT, JSON, PNG, SVG, PDF, ZIP), verifica
    // la firma con il did:web dell'emittente e lo stato di revoca.
    let response
    if (uploadedFile.value) {
      const form = new FormData()
      form.append('file', uploadedFile.value)
      response = await fetch(`${config.public.apiUrl}/api/ob3/verify`, { method: 'POST', body: form, credentials: 'omit', headers: authHeader() })
    }
    else {
      response = await fetch(`${config.public.apiUrl}/api/ob3/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader() },
        body: JSON.stringify({ credential: jsonInput.value.trim() }),
        credentials: 'omit',
      })
    }
    if (!response.ok) {
      throw new Error(`Verifica non riuscita (HTTP ${response.status})`)
    }
    const result = await response.json()
    sourceInfo.value = result.source
      ? `Formato letto: ${SOURCE_LABEL[result.source] || result.source}${result.via ? ` (file interno: ${result.via})` : ''}`
      : ''
    issuerDomain.value = typeof result.issuerDomain === 'string' ? result.issuerDomain : null
    ownIssuer.value = typeof result.ownIssuer === 'boolean' ? result.ownIssuer : null
    isVerified.value = result.verified
    badge.value = result.credential || null
    rawCredential.value = result.rawCredential || null
    verificationChecks.value = result.checks || null

    if (!result.verified && result.error) {
      error.value = result.error
    }
  }
  catch (err) {
    console.error('Error validating badge:', err)
    error.value = err instanceof Error ? err.message : 'Verifica non riuscita.'
    isVerified.value = false
  }
  finally {
    loading.value = false
  }
}

/*
function handleShare() {
  if (!badge.value) { return }

  // Create share data
  const shareData = {
    title: `${badge.value.name || 'Achievement Badge'}`,
    text: `Check out my badge: ${badge.value.name}`,
    url: window.location.href,
  }

  try {
    if (navigator.share) {
      navigator.share(shareData)
    }
    else {
      // Fallback - copy to clipboard
      navigator.clipboard.writeText(window.location.href)
      // FORK: niente alert (blocca la pagina)
    }
  }
  catch (err) {
    console.error('Error sharing:', err)
  }
}
*/
</script>

<template>
  <div class="bg-white/80 backdrop-blur-lg rounded-2xl p-8 shadow-lg">
    <div class="text-center mb-8">
      <h2 class="text-2xl font-bold text-text-primary">
        Verify Certificate
      </h2>
      <p class="mt-2 text-text-secondary">
        Verify the authenticity of a certificate or badge
      </p>
    </div>

    <!-- Verification Mode Tabs -->
    <div class="flex justify-center mb-6 gap-4">
      <button
        type="button"
        class="px-4 py-2 rounded-full text-sm font-medium transition-colors" :class="[verifyMode === 'id' ? 'bg-[#5AB69F] text-black' : 'bg-gray-100 text-text-secondary hover:text-text-primary']"
        @click="setVerifyMode('id')"
      >
        Da identificativo
      </button>
      <button
        v-if="authStore.isAuthenticated"
        type="button"
        class="px-4 py-2 rounded-full text-sm font-medium transition-colors" :class="[verifyMode === 'json' ? 'bg-[#5AB69F] text-black' : 'bg-gray-100 text-text-secondary hover:text-text-primary']"
        @click="setVerifyMode('json')"
      >
        Da file (JWT, PNG, PDF, ZIP…)
      </button>
    </div>

    <p v-if="!authStore.isAuthenticated" class="text-sm text-text-secondary text-center mb-6">
      Per verificare un file (credential.jwt o badge.png) usa il validatore ufficiale
      <a class="underline" href="https://verifybadge.org" rel="noopener noreferrer" target="_blank">verifybadge.org</a>.
    </p>

    <!-- Verification Form -->
    <form class="space-y-6" @submit.prevent="handleVerify">
      <!-- Certificate ID Input -->
      <div v-if="verifyMode === 'id'">
        <label for="certificateId" class="block text-sm font-medium text-text-primary">
          Identificativo della credenziale
        </label>
        <div class="mt-1">
          <input
            id="certificateId"
            v-model="identifier"
            type="text"
            required
            class="appearance-none block w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent"
            placeholder="urn:uuid:…"
          >
        </div>
      </div>

      <!-- File Upload & Preview -->
      <div v-if="verifyMode === 'json'">
        <label for="file-upload" class="block text-sm font-medium text-text-primary mb-2">
          File della credenziale
        </label>
        <div class="flex flex-col items-center justify-center px-6 py-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-[#00E5C5] transition-colors">
          <div class="w-12 h-12 bg-[#00E5C5]/10 rounded-full flex items-center justify-center mb-4">
            <div class="w-6 h-6 i-heroicons-cloud-arrow-up text-[#5AB69F]" />
          </div>
          <label class="relative cursor-pointer rounded-md font-medium text-[#5AB69F] hover:text-[#5AB69F]/80 focus-within:outline-none">
            <span>Scegli un file</span>
            <input
              id="file-upload"
              name="file-upload"
              type="file"
              class="sr-only"
              accept=".jwt,.json,.png,.svg,.pdf,.zip,.txt"
              @change="handleFileUpload"
            >
          </label>
          <p class="pl-1">
            oppure trascinalo qui
          </p>
          <p class="text-xs text-text-secondary mt-2">
            Accetta tutti i file del kit: credential.jwt, credential.json, badge.png, SVG, attestato.pdf e lo ZIP. Funziona anche con badge Open Badges 3.0 di altri emittenti (VC-JWT con did:web).
          </p>
          <div v-if="uploadedFileName" class="mt-2 text-xs text-text-secondary">
            Selezionato: {{ uploadedFileName }}
          </div>
          <div v-if="fileError" class="mt-2 text-xs text-red-600">
            {{ fileError }}
          </div>
        </div>
        <!-- Preview -->
        <div v-if="(uploadedFileName || jsonInput) && !fileError" class="mt-4 bg-gray-50 rounded-lg p-4 text-xs font-mono overflow-x-auto">
          <pre>{{ uploadedFileName || jsonInput }}</pre>
        </div>
      </div>

      <!-- Submit Button -->
      <div>
        <button
          type="submit"
          :disabled="loading || (verifyMode === 'id' ? !identifier : !jsonInput || fileError)"
          class="w-full flex justify-center py-2 px-4 border border-transparent rounded-full shadow-sm text-black bg-[#5AB69F] hover:bg-[#5AB69F]/90 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#00E5C5] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span v-if="!loading">Verifica</span>
          <div v-else class="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
        </button>
      </div>
    </form>

    <!-- Verification Result -->
    <div v-if="loading">
      <div class="flex justify-center py-8">
        <div class="i-lucide-loader animate-spin w-8 h-8" />
      </div>
    </div>

    <template v-else-if="error">
      <NAlert variant="error" class="mb-4">
        {{ error }}
      </NAlert>
    </template>

    <template v-else-if="isVerified !== null">
      <div class="mt-8">
        <div
          class="p-6 rounded-lg"
          :class="{
            'bg-green-50': isVerified,
            'bg-red-50': !isVerified,
          }"
        >
          <!-- Result Header -->
          <div class="flex items-center">
            <div
              class="w-12 h-12 rounded-full flex items-center justify-center"
              :class="{
                'bg-green-100': isVerified,
                'bg-red-100': !isVerified,
              }"
            >
              <div
                class="w-6 h-6"
                :class="{
                  'i-heroicons-check-circle text-green-600': isVerified,
                  'i-heroicons-x-circle text-red-600': !isVerified,
                }"
              />
            </div>
            <div class="ml-4">
              <h3
                class="text-lg font-medium"
                :class="{
                  'text-green-800': isVerified,
                  'text-red-800': !isVerified,
                }"
              >
                {{ verificationTitle(isVerified, ownIssuer) }}
              </h3>
              <p
                class="text-sm"
                :class="{
                  'text-green-600': isVerified,
                  'text-red-600': !isVerified,
                }"
              >
                {{ verificationSummary(isVerified, verificationChecks, error) }}
              </p>
              <!-- FORK (F-07): per gli emittenti esterni il nome dichiarato non prova nulla -->
              <p v-if="isVerified && ownIssuer === false" class="mt-2 text-sm text-amber-800 bg-amber-50 rounded px-2 py-1">
                {{ EXTERNAL_ISSUER_WARNING }}
              </p>
              <!-- FORK: tutti i controlli, con esito e motivo -->
              <p v-if="sourceInfo" class="mt-1 text-xs text-text-secondary">
                {{ sourceInfo }}
              </p>
              <ul v-if="verificationChecks && verificationChecks.length" class="mt-3 space-y-1 text-sm">
                <li v-for="(check, i) in verificationChecks" :key="i" class="flex gap-2">
                  <span
                    class="shrink-0 px-2 rounded text-xs leading-5"
                    :class="check.result === 'success' ? 'bg-green-100 text-green-800' : check.result === 'warning' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'"
                  >{{ resultLabel(check) }}</span>
                  <span><strong>{{ checkLabel(check) }}</strong>: {{ checkText(check) }}</span>
                </li>
              </ul>
            </div>
          </div>

          <!-- Certificate Details -->
          <div v-if="isVerified" class="mt-6 space-y-4">
            <div class="flex items-center justify-between text-sm">
              <span class="text-text-secondary">Emittente</span>
              <span class="font-medium text-text-primary">{{ badge?.issuer?.name || 'non indicato' }}</span>
            </div>
            <div v-if="issuerDomain" class="flex items-center justify-between text-sm">
              <span class="text-text-secondary">Identità verificata</span>
              <span class="font-medium text-text-primary">{{ issuerDomain }}</span>
            </div>
            <div class="flex items-center justify-between text-sm">
              <span class="text-text-secondary">Data di emissione</span>
              <span class="font-medium text-text-primary">{{ (badge?.issuanceDate || badge?.validFrom) ? new Date(badge.issuanceDate || badge.validFrom).toLocaleDateString('it-IT') : 'non indicata' }}</span>
            </div>
            <div v-if="badge?.expirationDate || badge?.validUntil" class="flex items-center justify-between text-sm">
              <span class="text-text-secondary">Scadenza</span>
              <span class="font-medium text-text-primary">{{ new Date(badge.expirationDate || badge.validUntil).toLocaleDateString('it-IT') }}</span>
            </div>
            <div class="flex items-center justify-between text-sm">
              <span class="text-text-secondary">ID</span>
              <span class="font-medium text-text-primary">{{ badge?.id }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
