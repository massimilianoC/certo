<script setup lang="ts">
import { apiClient } from '~/api/api-client'
const websiteUrl = useWebsiteUrl() // FORK: indirizzo del portale a runtime

// FORK: notifica di emissione riuscita (arrivo da /issue?emesse=N)
const route = useRoute()
const issuedNotice = ref<number>(Number(route.query.emesse) || 0)
function dismissIssuedNotice() {
  issuedNotice.value = 0
  navigateTo({ path: '/dashboard' }, { replace: true })
}

const { t } = useI18n()
definePageMeta({
  middleware: ['auth']
})

interface Certificate {
  id: string
  credentialId?: string
  revoked?: boolean
  revocationReason?: string
  expirationDate?: string
  achievement?: { name?: string }
  title: string
  description: string
  issueDate: string
  recipientCount: number
  status: 'active' | 'draft' | 'archived'
  type?: string
  recipient?: {
    name: string
    email: string
  }
  issuer?: {
    name: string
    url: string
  }
}

const authStore = useAuthStore()
const loading = ref(false)
const error = ref<string | null>(null)
const pageDescription = ref('Your Certo dashboard: manage your issued and received digital credentials')

const receivedCertificates = ref<Certificate[]>([])
const issuedCertificates = ref<Certificate[]>([])

// FORK: counters computed from the issued credentials already loaded
function isExpired(cert: Certificate) {
  return !!cert.expirationDate && new Date(cert.expirationDate) < new Date()
}

const issuedStats = computed(() => {
  const byBadge = new Map<string, { total: number, revoked: number }>()
  let revoked = 0
  let expired = 0
  for (const cert of issuedCertificates.value) {
    const name = cert.achievement?.name || cert.title || 'Senza nome'
    const entry = byBadge.get(name) ?? { total: 0, revoked: 0 }
    entry.total++
    if (cert.revoked) {
      entry.revoked++
      revoked++
    }
    else if (isExpired(cert)) {
      expired++
    }
    byBadge.set(name, entry)
  }
  const total = issuedCertificates.value.length
  return {
    total,
    revoked,
    expired,
    active: total - revoked - expired,
    byBadge: [...byBadge.entries()].sort((a, b) => b[1].total - a[1].total),
  }
})

const issuedCounters = computed(() => [
  { label: t('dashboard.totalCredentials'), value: issuedStats.value.total },
  { label: t('dashboard.activeCredentials'), value: issuedStats.value.active },
  { label: t('dashboard.revokedCredentials'), value: issuedStats.value.revoked },
  { label: t('dashboard.expiredCredentials'), value: issuedStats.value.expired },
])

// FORK: per-credential actions already exposed by the backend (export, revoke, renew)
const pendingAction = ref<{ id: string, kind: 'revoke' | 'renew' } | null>(null)
const actionInput = ref('')
const actionBusy = ref(false)
const actionMessage = ref<{ id: string, text: string, error: boolean } | null>(null)
// FORK: domani in ora locale, ricalcolato a ogni apertura del modulo (prima: UTC al caricamento)
function localTomorrow() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const tomorrow = ref(localTomorrow())

function startAction(cert: Certificate, kind: 'revoke' | 'renew') {
  tomorrow.value = localTomorrow()
  pendingAction.value = { id: cert.id, kind }
  actionInput.value = ''
  actionMessage.value = null
}

// FORK: scarica il kit completo dal server (PDF/A firmato, PNG baked, JWT, LEGGIMI)
const { downloadKitFile, downloadRegistry } = useKitDownload()
// FORK: registro CSV delle credenziali emesse (verbale di un corso o di un'attività)
const registryError = ref<string | null>(null)
async function exportRegistry() {
  registryError.value = null
  try {
    await downloadRegistry()
  }
  catch (err: any) {
    registryError.value = `Esportazione non riuscita: ${err?.message || err}`
  }
}
async function exportCredential(cert: Certificate) {
  actionMessage.value = null
  try {
    await downloadKitFile(String(cert.credentialId || cert.id), 'kit.zip')
  }
  catch (err: any) {
    actionMessage.value = { id: cert.id, text: `Download non riuscito: ${err?.message || err}`, error: true }
  }
}

async function confirmAction(cert: Certificate) {
  const action = pendingAction.value
  if (!action || actionBusy.value) {
    return
  }
  actionBusy.value = true
  try {
    if (action.kind === 'revoke') {
      const reason = actionInput.value.trim()
      await apiClient.revokeCertificate(cert.id, reason)
      cert.revoked = true
      cert.revocationReason = reason
      actionMessage.value = { id: cert.id, text: 'Credenziale revocata.', error: false }
    }
    else {
      if (!actionInput.value || actionInput.value < tomorrow.value) {
        throw new Error('La nuova scadenza deve essere una data da domani in poi')
      }
      await apiClient.renewCredential(cert.id, actionInput.value)
      // renew issues a new credential (the original is not revoked): reload the list
      issuedCertificates.value = (await apiClient.getIssuedCertificates()).data || []
      actionMessage.value = { id: cert.id, text: 'Rinnovo emesso come nuova credenziale; quella originale resta valida fino a revoca o scadenza.', error: false }
    }
    pendingAction.value = null
  }
  catch (err: any) {
    actionMessage.value = { id: cert.id, text: err?.message || 'Operazione non riuscita', error: true }
  }
  finally {
    actionBusy.value = false
  }
}

useSeoMeta({
  description: pageDescription.value,
  ogDescription: pageDescription.value
})

useHead({
  title: t('dashboard.title'),
  link: [
    { rel: 'canonical', href: `${websiteUrl}/dashboard` }
  ]
})

onMounted(async () => {
  if (!authStore.isAuthenticated) {
    return
  }

  loading.value = true
  error.value = null

  try {
    const [receivedResponse, issuedResponse] = await Promise.all([
      apiClient.getReceivedCertificates(),
      authStore.isIssuer ? apiClient.getIssuedCertificates() : Promise.resolve({ data: [] })
    ])

    receivedCertificates.value = receivedResponse.data || []
    issuedCertificates.value = issuedResponse.data || []
  }
  catch (err) {
    console.error('Error fetching dashboard data:', err)
    error.value = 'Failed to load dashboard data. Please try again.'
  }
  finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="container mx-auto px-4 py-8">
    <!-- Loading State -->
    <div v-if="loading" class="flex justify-center items-center py-12">
      <div class="w-8 h-8 border-4 border-[#00E5C5] border-t-transparent rounded-full animate-spin" />
    </div>

    <!-- Error State -->
    <div v-else-if="error" class="bg-red-50 border border-red-200 rounded-lg p-4 mb-8">
      <p class="text-red-800">
        {{ error }}
      </p>
      <button
        class="mt-2 text-sm text-red-600 hover:text-red-800"
        @click="$router.go(0)"
      >
        Try Again
      </button>
    </div>

    <template v-else>
      <!-- FORK: esito dell'emissione -->
      <div v-if="issuedNotice" class="mb-8 rounded-lg bg-green-50 border border-green-200 p-4 flex items-start gap-3" role="status">
        <div class="w-5 h-5 i-heroicons-check-circle text-green-600 mt-0.5" />
        <p class="flex-1 text-green-900">
          {{ issuedNotice === 1 ? '1 credenziale emessa' : `${issuedNotice} credenziali emesse` }}. Il destinatario riceve l'email con il link alla verifica e al kit.
        </p>
        <button class="text-green-700 hover:text-green-900" aria-label="Chiudi" @click="dismissIssuedNotice">
          <div class="w-5 h-5 i-heroicons-x-mark" />
        </button>
      </div>

      <!-- Received Certificates Section -->
      <div class="mb-12">
        <div class="flex items-center justify-between mb-6">
          <h2 class="text-2xl font-semibold">
            {{ t('dashboard.received') }}
          </h2>
        </div>
        <div v-if="receivedCertificates.length === 0" class="text-center py-12 bg-gray-50 rounded-lg">
          <div class="i-heroicons-inbox w-12 h-12 mx-auto text-gray-400 mb-3" />
          <h3 class="text-lg font-medium mb-2">
            {{ t('dashboard.noCredentials') }}
          </h3>
          <p class="text-gray-600">
            You haven't received any certificates yet.
          </p>
        </div>
        <div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <CertificateCard
            v-for="cert in receivedCertificates"
            :key="cert.id"
            :certificate="cert"
            :show-recipient="false"
          />
        </div>
      </div>

      <!-- Issued Certificates Section (Only for issuers) -->
      <div v-if="authStore.isIssuer">
        <div class="flex items-center justify-between mb-6">
          <h2 class="text-2xl font-semibold">
            {{ t('dashboard.issued') }}
          </h2>
          <div class="flex items-center gap-4">
            <button
              v-if="issuedCertificates.length"
              class="px-4 py-2 border border-gray-300 rounded-full hover:bg-gray-50 transition-colors"
              @click="exportRegistry"
            >
              Esporta registro (CSV)
            </button>
            <NuxtLink
              to="/issue"
              class="px-4 py-2 bg-[#5AB69F] text-black rounded-full hover:bg-[#5AB69F]/90 transition-colors"
            >
              Issue New
            </NuxtLink>
          </div>
        </div>
        <p v-if="registryError" class="mb-4 text-sm text-red-700" role="alert">
          {{ registryError }}
        </p>
        <div v-if="issuedCertificates.length === 0" class="text-center py-12 bg-gray-50 rounded-lg">
          <div class="i-heroicons-document-plus w-12 h-12 mx-auto text-gray-400 mb-3" />
          <h3 class="text-lg font-medium mb-2">
            {{ t('dashboard.noCredentials') }}
          </h3>
          <p class="text-gray-600 mb-4">
            You haven't issued any certificates yet.
          </p>
          <NuxtLink
            to="/issue"
            class="inline-flex items-center px-4 py-2 bg-[#5AB69F] text-black rounded-full hover:bg-[#5AB69F]/90 transition-colors"
          >
            <div class="i-heroicons-plus w-5 h-5 mr-2" />
            Issue Your First Certificate
          </NuxtLink>
        </div>
        <template v-else>
          <!-- FORK: counters -->
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
            <div
              v-for="stat in issuedCounters"
              :key="stat.label"
              class="bg-white/80 rounded-xl p-4 shadow"
            >
              <div class="text-sm text-text-secondary">
                {{ stat.label }}
              </div>
              <div class="text-2xl font-semibold">
                {{ stat.value }}
              </div>
            </div>
          </div>
          <div class="bg-white/80 rounded-xl p-4 shadow mb-6">
            <div class="text-sm font-medium mb-2">
              Per badge
            </div>
            <ul class="text-sm space-y-1">
              <li v-for="[name, count] in issuedStats.byBadge" :key="name" class="flex justify-between gap-4">
                <span>{{ name }}</span>
                <span class="text-text-secondary">{{ count.total }} emesse<template v-if="count.revoked">, {{ count.revoked }} revocate</template></span>
              </li>
            </ul>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <CertificateCard
              v-for="cert in issuedCertificates"
              :key="cert.id"
              :certificate="cert"
            >
              <template #actions>
                <div class="mt-4 border-t border-gray-100 pt-3 space-y-2">
                  <div class="flex flex-wrap items-center gap-2 text-sm">
                    <span
                      class="px-2 py-0.5 rounded-full text-xs font-semibold"
                      :class="cert.revoked ? 'bg-red-100 text-red-700' : isExpired(cert) ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'"
                    >
                      {{ cert.revoked ? 'Revocata' : isExpired(cert) ? 'Scaduta' : 'Valida' }}
                    </span>
                    <NuxtLink :to="`/credentials/${encodeURIComponent(cert.credentialId || cert.id)}`" class="underline">
                      Apri
                    </NuxtLink>
                    <button class="underline" @click="exportCredential(cert)">
                      Scarica kit (ZIP)
                    </button>
                    <button v-if="!cert.revoked" class="underline text-red-700" @click="startAction(cert, 'revoke')">
                      Revoca
                    </button>
                    <button class="underline" @click="startAction(cert, 'renew')">
                      Rinnova
                    </button>
                  </div>
                  <form
                    v-if="pendingAction?.id === cert.id"
                    class="flex flex-wrap items-center gap-2 text-sm"
                    @submit.prevent="confirmAction(cert)"
                  >
                    <input
                      v-if="pendingAction.kind === 'revoke'"
                      v-model="actionInput"
                      type="text"
                      required
                      placeholder="Motivo (pubblico, senza dati personali)"
                      class="flex-1 min-w-0 border border-gray-300 rounded-lg px-2 py-1"
                    >
                    <input
                      v-else
                      v-model="actionInput"
                      type="date"
                      required
                      :min="tomorrow"
                      aria-label="Nuova scadenza"
                      class="border border-gray-300 rounded-lg px-2 py-1"
                    >
                    <button
                      type="submit"
                      :disabled="actionBusy"
                      class="px-3 py-1 rounded-lg text-white disabled:opacity-50"
                      :class="pendingAction.kind === 'revoke' ? 'bg-red-600' : 'bg-gray-800'"
                    >
                      {{ pendingAction.kind === 'revoke' ? 'Conferma revoca' : 'Emetti rinnovo' }}
                    </button>
                    <button type="button" class="text-text-secondary" @click="pendingAction = null">
                      Annulla
                    </button>
                  </form>
                  <p v-if="pendingAction?.id === cert.id && pendingAction.kind === 'revoke'" class="text-xs text-red-700">
                    La revoca è definitiva. Il motivo è pubblico: compare nella verifica e nella lista di revoca letta dai validatori. Non inserire dati personali.
                  </p>
                  <p v-if="cert.revoked && cert.revocationReason" class="text-xs text-text-secondary">
                    Motivo: {{ cert.revocationReason }}
                  </p>
                  <p v-if="actionMessage?.id === cert.id" class="text-xs" :class="actionMessage.error ? 'text-red-700' : 'text-green-700'">
                    {{ actionMessage.text }}
                  </p>
                </div>
              </template>
            </CertificateCard>
          </div>
        </template>
      </div>
    </template>
  </div>
</template>
