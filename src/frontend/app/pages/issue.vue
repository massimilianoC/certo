<script setup lang="ts">
import type { Recipient } from '~/composables/useApiClient'
import type { PersonalIdInput, PersonalIdSettings } from '~/utils/personal-id'
import { DEFAULT_PERSONAL_ID_SETTINGS, expiryAfterMonths, normalizePersonalId, personalIdError, personalIdWarning } from '~/utils/personal-id'
import { parseRecipientsCsv } from '~/utils/recipients-csv'
const websiteUrl = useWebsiteUrl() // FORK: indirizzo del portale a runtime

const { t } = useI18n()
const pageDescription = ref('Issue badges utilizing Certo software')

useSeoMeta({
  description: pageDescription.value,
  ogDescription: pageDescription.value,
  ogUrl: `${websiteUrl}/issue`
})

useHead({
  title: t('issue.title'),
  link: [
    { rel: 'canonical', href: `${websiteUrl}/issue` }
  ]
})

definePageMeta({
  middleware: ['auth']
})

interface Template {
  id: string
  title: string
  description: string
  image?: {
    data?: {
      attributes?: {
        url?: string
      }
    }
  }
  type: 'badge' | 'certificate'
  defaultValidityMonths?: number | null // FORK: validità predefinita dell'achievement
  attributes?: {
    name?: string
    description?: string
    image?: {
      data?: {
        attributes?: {
          url?: string
        }
      }
    }
    creator?: {
      data?: {
        attributes?: {
          name?: string
        }
      }
    }
  }
}

const router = useRouter()
const authStore = useAuthStore()
const apiClient = useApiClient()
const templates = ref<Template[]>([])
const selectedTemplate = ref<Template | null>(null)
const recipients = ref<Recipient[]>([{ name: '', email: '', expirationDate: '' }])
const issueDate = ref(new Date().toISOString().split('T')[0])
const csvErrors = ref<string[]>([]) // FORK: righe del CSV scartate, con il motivo
const csvWarnings = ref<string[]>([]) // FORK: avvisi sulle righe importate (codice fiscale)

// FORK: destinatario singolo con nome, cognome, identificativo personale ed email
const idSettings = ref<PersonalIdSettings>({ ...DEFAULT_PERSONAL_ID_SETTINGS })
const manual = reactive({ givenName: '', familyName: '', email: '', idType: 'national' as 'national' | 'foreign', idNumber: '', idCountry: '' })
const manualPersonalId = computed<PersonalIdInput | undefined>(() => {
  const number = normalizePersonalId(manual.idNumber)
  if (!number) {
    return undefined
  }
  return manual.idType === 'foreign'
    ? { type: 'foreign', number, ...(manual.idCountry.trim() ? { country: manual.idCountry.trim().toUpperCase() } : {}) }
    : { type: 'national', number }
})
const manualIdError = computed(() => personalIdError(manualPersonalId.value))
const manualIdWarning = computed(() => personalIdWarning(manualPersonalId.value, idSettings.value))
const manualMissing = computed(() => {
  const missing: string[] = []
  if (!manual.givenName.trim()) {
    missing.push('nome')
  }
  if (!manual.familyName.trim()) {
    missing.push('cognome')
  }
  if (idSettings.value.mode === 'required' && !manualPersonalId.value) {
    missing.push(idSettings.value.label.toLowerCase())
  }
  if (!/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(manual.email.trim())) {
    missing.push('email valida')
  }
  return missing
})

// FORK: scadenza in evidenza, con scelte rapide e la validità predefinita dell'achievement
const expiryChoice = ref<'none' | '12' | '24' | '36' | '60' | 'date'>('none')
const expiryDate = ref('')
const EXPIRY_OPTIONS = [
  { value: 'none', label: 'Nessuna' },
  { value: '12', label: '1 anno' },
  { value: '24', label: '2 anni' },
  { value: '36', label: '3 anni' },
  { value: '60', label: '5 anni' },
  { value: 'date', label: 'Data…' },
] as const
const globalExpiry = computed(() => {
  if (expiryChoice.value === 'none') {
    return ''
  }
  if (expiryChoice.value === 'date') {
    return expiryDate.value
  }
  return expiryAfterMonths(Number(expiryChoice.value))
})
const issuedWarnings = ref<string[]>([])
const minExpiration = (() => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()
const isLoading = ref(false)
const isSuccess = ref(false)
const error = ref<string | null>(null)
const submissionError = ref<string | null>(null)
const isLoadingTemplates = ref(false)
const csvUploaded = ref(false)
const batchResults = ref<any[]>([])

// Load available badges
async function loadTemplates() {
  isLoadingTemplates.value = true
  error.value = null

  try {
    // Wait for auth store to be ready
    if (authStore.isLoading) {
      await new Promise<void>((resolve) => {
        const unwatch = watch(
          () => authStore.isLoading,
          (loading) => {
            if (!loading) {
              unwatch()
              resolve()
            }
          },
          { immediate: true }
        )
      })
    }

    // Check authentication using Pinia store
    if (!authStore.isAuthenticated) {
      router.push('/login')
      return
    }

    // Check if user is an issuer
    if (!authStore.isIssuer) {
      router.push('/dashboard')
      return
    }

    const response = await apiClient.getAvailableBadges(authStore.profile?.id?.toString())

    if (response?.data) {
      templates.value = response.data.map((badge: any) => {
        return {
          id: String(badge.id),
          title: badge.name || '',
          description: badge.description || '',
          image: {
            data: {
              attributes: {
                url: badge.image?.url,
              },
            },
          },
          type: 'badge',
          defaultValidityMonths: badge.defaultValidityMonths ?? null,
          attributes: {
            name: badge.name || '',
            description: badge.description || '',
            image: {
              data: {
                attributes: {
                  url: badge.image?.url,
                },
              },
            },
            creator: badge.creator,
          },
        }
      })
    }
    else {
      console.warn('No data in response:', response)
      error.value = 'Nessun badge disponibile'
    }
  }
  catch (err) {
    console.error('Error loading templates:', err)
    if (err instanceof Error) {
      if (err.message === 'Authentication required' || err.message === 'Authentication failed') {
        router.push('/login')
        return
      }
      error.value = err.message
    }
    else {
      error.value = 'Impossibile caricare i badge disponibili'
    }
  }
  finally {
    isLoadingTemplates.value = false
  }
}

onMounted(async () => {
  await loadTemplates()
  const settings = await apiClient.getIssueSettings()
  if (settings?.personalId) {
    idSettings.value = settings.personalId
  }
})

function selectTemplate(template: Template) {
  selectedTemplate.value = template
  // FORK: scadenza proposta dalla validità predefinita dell'achievement
  const months = Number(template.defaultValidityMonths || 0)
  if (!months) {
    expiryChoice.value = 'none'
  }
  else if (['12', '24', '36', '60'].includes(String(months))) {
    expiryChoice.value = String(months) as '12' | '24' | '36' | '60'
  }
  else {
    expiryChoice.value = 'date'
    expiryDate.value = expiryAfterMonths(months)
  }
}

// Helper function to get image URL
function getImageUrl(template: Template): string {
  const config = useRuntimeConfig()
  const apiUrl = config.public.apiUrl

  let url: string | undefined

  // Check all possible image URL paths
  if (template.attributes?.image?.data?.attributes?.url) {
    url = template.attributes.image.data.attributes.url
  }
  else if (template.image?.data?.attributes?.url) {
    url = template.image.data.attributes.url
  }
  else if (typeof template.image === 'string') {
    url = template.image
  }

  if (!url) {
    console.warn('No image URL found in template. Template data:', template)
    return '/placeholder-badge.png'
  }

  // Handle different URL formats
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url
  }

  // Ensure we have an API URL
  if (!apiUrl) {
    console.warn('No API URL configured, using default')
  }

  // Handle relative URLs
  const finalUrl = url.startsWith('/') ? `${apiUrl}${url}` : `${apiUrl}/${url}`
  return finalUrl
}

function handleFileUpload(event: Event) {
  const input = event.target as HTMLInputElement
  if (!input.files?.length) {
    return
  }

  const file = input.files[0]
  const reader = new FileReader()
  reader.onload = () => {
    // FORK: parser tollerante (";" o ",", intestazioni italiane o inglesi, date gg/mm/aaaa)
    const { recipients: parsed, errors, warnings } = parseRecipientsCsv(String(reader.result || ''), undefined, idSettings.value)
    csvErrors.value = errors
    csvWarnings.value = warnings
    if (parsed.length === 0) {
      error.value = errors[0] || 'Il file non contiene destinatari validi.'
      recipients.value = [{ name: '', email: '', expirationDate: '' }]
      csvUploaded.value = false
      return
    }
    recipients.value = parsed
    csvUploaded.value = true
    error.value = null
  }
  reader.onerror = () => {
    console.error('Error reading file:', reader.error)
    error.value = 'Impossibile leggere il file CSV'
    csvUploaded.value = false
  }
  reader.readAsText(file)
}

function clearCsvRecipients() {
  csvErrors.value = []
  csvWarnings.value = []
  recipients.value = [{ name: '', email: '', expirationDate: '' }]
  csvUploaded.value = false
}

// FORK: destinatari da inviare: CSV (la scadenza della riga vale sulla scelta generale) o modulo
function recipientsToSend(): Recipient[] {
  if (csvUploaded.value) {
    return recipients.value.map(r => ({ ...r, expirationDate: r.expirationDate || globalExpiry.value }))
  }
  const givenName = manual.givenName.replace(/\s+/g, ' ').trim()
  const familyName = manual.familyName.replace(/\s+/g, ' ').trim()
  return [{
    name: `${givenName} ${familyName}`,
    givenName,
    familyName,
    email: manual.email.trim().toLowerCase(),
    expirationDate: globalExpiry.value,
    ...(manualPersonalId.value ? { personalId: manualPersonalId.value } : {}),
  }]
}

const canIssue = computed(() => {
  if (isLoading.value || !selectedTemplate.value) {
    return false
  }
  if (expiryChoice.value === 'date' && (!expiryDate.value || expiryDate.value < minExpiration)) {
    return false
  }
  return csvUploaded.value ? recipients.value.length > 0 : manualMissing.value.length === 0 && !manualIdError.value
})

async function handleIssue() {
  if (!selectedTemplate.value || !canIssue.value) {
    console.warn('Cannot issue: missing template or recipients')
    return
  }
  const toSend = recipientsToSend()
  issuedWarnings.value = []

  isLoading.value = true
  submissionError.value = null
  isSuccess.value = false
  batchResults.value = []

  try {
    const response = await apiClient.batchIssueBadges(
      selectedTemplate.value.id,
      toSend
    )
    // FORK: prima clearForm() azzerava subito esito e risultati, quindi nessun feedback.
    // Tutto riuscito: si torna al pannello con la notifica. Errori: restano i risultati.
    const results: Array<{ success: boolean, recipient?: string, warnings?: string[] }> = response && Array.isArray(response.results) ? response.results : []
    const allOk = results.length === 0 || results.every(r => r.success)
    // FORK: avvisi del server (stesso identificativo con un altro nome, ...): restano a schermo
    const warnings = results.flatMap(r => (r.warnings || []).map(w => (results.length > 1 && r.recipient ? `${r.recipient}: ${w}` : w)))
    if (allOk && warnings.length === 0) {
      const count = results.length || toSend.length
      clearForm()
      await router.push({ path: '/dashboard', query: { emesse: String(count) } })
      return
    }
    if (allOk) {
      issuedWarnings.value = warnings
      isSuccess.value = true
      selectedTemplate.value = null
      resetRecipients()
      return
    }
    issuedWarnings.value = warnings
    batchResults.value = results
    isSuccess.value = false
    submissionError.value = `${results.filter(r => !r.success).length} emissioni non riuscite su ${results.length}: vedi la tabella.`
  }
  catch (err) {
    console.error('Error issuing badges:', err)
    if (err instanceof Error) {
      submissionError.value = err.message
    }
    else {
      submissionError.value = 'Failed to issue credentials'
    }
    isSuccess.value = false
  }
  finally {
    isLoading.value = false
  }
}

function resetRecipients() {
  recipients.value = [{ name: '', email: '', expirationDate: '' }]
  csvUploaded.value = false
  csvErrors.value = []
  csvWarnings.value = []
  Object.assign(manual, { givenName: '', familyName: '', email: '', idType: 'national', idNumber: '', idCountry: '' })
}

function clearForm() {
  selectedTemplate.value = null
  resetRecipients()
  issuedWarnings.value = []
  isSuccess.value = false
  error.value = null
  submissionError.value = null
  batchResults.value = []
}

function formatDate(date: string) {
  // FORK: date in italiano
  return new Date(date).toLocaleDateString('it-IT', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  })
}
</script>

<template>
  <div class="min-h-screen bg-gradient-to-b from-white to-[#FFE5AE]/20 py-8">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <!-- Header -->
      <div class="mb-8">
        <h1 class="text-4xl font-bold text-text-primary">
          {{ t('issue.title') }}
        </h1>
        <p class="mt-2 text-text-secondary">
          {{ t('issue.subtitle') }}
        </p>
      </div>

      <!-- Main Content -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <!-- Form Section -->
        <div class="lg:col-span-2">
          <div class="bg-white/80 backdrop-blur-lg rounded-2xl p-8 shadow-lg">
            <!-- Loading State -->
            <div v-if="isLoadingTemplates" class="text-center py-8">
              <div class="w-12 h-12 border-4 border-[#00E5C5] border-t-transparent rounded-full animate-spin mx-auto" />
              <p class="mt-4 text-text-secondary">
                Loading available templates...
              </p>
            </div>

            <!-- Error State -->
            <div v-else-if="error" class="text-center py-8">
              <div class="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <div class="w-6 h-6 i-heroicons-exclamation-triangle text-red-500" />
              </div>
              <p class="text-red-500">
                {{ error }}
              </p>
              <button
                class="mt-4 text-[#00E5C5] hover:text-[#00E5C5]/80"
                @click="loadTemplates"
              >
                Try Again
              </button>
            </div>

            <!-- Content -->
            <form v-else class="space-y-6" @submit.prevent="handleIssue">
              <!-- Template Selection -->
              <div>
                <label class="block text-sm font-medium text-text-primary mb-2">
                  Certificate Template
                </label>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div
                    v-for="template in templates"
                    :key="template.id"
                    class="relative border rounded-lg p-4 cursor-pointer transition-all"
                    :class="[
                      selectedTemplate?.id === template.id
                        ? 'border-[#00E5C5] bg-[#00E5C5]/5'
                        : 'border-gray-200 hover:border-[#00E5C5]/50',
                    ]"
                    @click="selectTemplate(template)"
                  >
                    <div class="flex items-start">
                      <div class="w-16 h-16 bg-white rounded-lg flex items-center justify-center overflow-hidden">
                        <img
                          v-if="getImageUrl(template)"
                          :src="getImageUrl(template)"
                          :alt="template.title"
                          class="max-w-full max-h-full object-contain"
                        >
                        <div v-else class="w-8 h-8 i-heroicons-document-text text-[#00E5C5]" />
                      </div>
                      <div class="ml-4">
                        <h3 class="text-sm font-medium text-text-primary">
                          {{ template.title }}
                        </h3>
                        <p class="text-xs text-text-secondary mt-1">
                          {{ template.description }}
                        </p>
                        <p v-if="template.attributes?.creator?.data?.attributes?.name" class="text-xs text-[#00E5C5] mt-1">
                          By {{ template.attributes.creator.data.attributes.name }}
                        </p>
                      </div>
                    </div>
                    <div
                      v-if="selectedTemplate?.id === template.id"
                      class="absolute top-2 right-2 w-5 h-5 bg-[#00E5C5] rounded-full flex items-center justify-center"
                    >
                      <div class="w-3 h-3 i-heroicons-check text-white" />
                    </div>
                  </div>
                </div>

                <!-- Empty State -->
                <div v-if="templates.length === 0" class="text-center py-8">
                  <div class="w-16 h-16 bg-[#00E5C5]/10 rounded-full flex items-center justify-center mx-auto mb-4">
                    <div class="w-8 h-8 i-heroicons-document-text text-[#00E5C5]" />
                  </div>
                  <p class="text-text-secondary">
                    No templates available
                  </p>
                  <button
                    class="mt-4 text-[#00E5C5] hover:text-[#00E5C5]/80"
                    @click="loadTemplates"
                  >
                    Refresh
                  </button>
                </div>
              </div>

              <!-- Recipients -->
              <div>
                <label class="block text-sm font-medium text-text-primary mb-2">
                  Destinatari
                </label>
                <!-- FORK: per più destinatari si consiglia il CSV (nome ed email per riga) -->
                <p class="text-xs text-text-secondary mb-2">
                  Per più destinatari usa il file CSV (una riga per persona). Per un solo destinatario compila i campi sotto.
                </p>
                <div class="space-y-4">
                  <!-- CSV Upload -->
                  <div class="border-2 border-dashed border-gray-300 rounded-lg p-6 hover:border-[#00E5C5] transition-colors">
                    <div class="flex flex-col items-center">
                      <div class="w-12 h-12 bg-[#00E5C5]/10 rounded-full flex items-center justify-center mb-4">
                        <div class="w-6 h-6 i-heroicons-cloud-arrow-up text-[#00E5C5]" />
                      </div>
                      <div class="text-sm text-text-secondary">
                        <label
                          for="csv-upload"
                          class="relative cursor-pointer rounded-md font-medium text-[#00E5C5] hover:text-[#00E5C5]/80 focus-within:outline-none"
                        >
                          <span>Carica CSV</span>
                          <input
                            id="csv-upload"
                            name="csv-upload"
                            type="file"
                            class="sr-only"
                            accept=".csv"
                            :disabled="csvUploaded"
                            @change="handleFileUpload"
                          >
                        </label>
                        <p class="pl-1">
                          o trascinalo qui
                        </p>
                      </div>
                      <p class="text-xs text-text-secondary mt-2">
                        <a href="/modello-destinatari.csv" download class="font-medium underline text-text-primary">Scarica il modello CSV</a> (colonne nome; cognome; codice_fiscale; paese_documento solo per i documenti esteri; email; scadenza facoltativa gg/mm/aaaa. Si apre con Excel)
                      </p>
                    </div>
                  </div>

                  <!-- If CSV uploaded, show summary and clear button -->
                  <div v-if="csvUploaded" class="bg-gray-50 border border-gray-200 rounded-lg p-4 mt-2">
                    <div class="flex items-center justify-between mb-2">
                      <span class="font-medium text-text-primary">{{ recipients.length }} destinatari caricati dal CSV</span>
                      <button type="button" class="text-red-500 hover:text-red-600 text-sm" @click="clearCsvRecipients">
                        Svuota
                      </button>
                    </div>
                    <ul class="max-h-32 overflow-y-auto text-xs text-gray-600">
                      <li v-for="(recipient, i) in recipients" :key="i">
                        {{ recipient.name }}<span v-if="recipient.personalId" class="text-gray-400"> · {{ recipient.personalId.country ? `${recipient.personalId.country} ` : '' }}{{ recipient.personalId.number }}</span> &lt;{{ recipient.email }}&gt;
                        <span v-if="recipient.expirationDate" class="ml-2 text-gray-400">
                          (scade il {{ formatDate(recipient.expirationDate) }})
                        </span>
                      </li>
                    </ul>
                  </div>

                  <!-- FORK: righe scartate dal CSV -->
                  <div v-if="csvErrors.length" class="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
                    <p class="font-medium mb-1">
                      {{ csvErrors.length }} righe non importate:
                    </p>
                    <ul class="list-disc pl-5 max-h-32 overflow-y-auto">
                      <li v-for="(msg, i) in csvErrors" :key="i">
                        {{ msg }}
                      </li>
                    </ul>
                  </div>

                  <!-- FORK: avvisi sulle righe importate (non scartate) -->
                  <div v-if="csvWarnings.length" class="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
                    <p class="font-medium mb-1">
                      Da controllare ({{ csvWarnings.length }}), le righe sono comunque importate:
                    </p>
                    <ul class="list-disc pl-5 max-h-32 overflow-y-auto">
                      <li v-for="(msg, i) in csvWarnings" :key="i">
                        {{ msg }}
                      </li>
                    </ul>
                  </div>

                  <!-- FORK: destinatario singolo: nome, cognome, identificativo personale, email -->
                  <div v-if="!csvUploaded" class="space-y-4">
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label for="recipient-given-name" class="block text-xs font-medium text-text-secondary mb-1">Nome</label>
                        <input id="recipient-given-name" v-model="manual.givenName" type="text" class="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent" placeholder="Nome" autocomplete="off" name="recipient-given-name">
                      </div>
                      <div>
                        <label for="recipient-family-name" class="block text-xs font-medium text-text-secondary mb-1">Cognome</label>
                        <input id="recipient-family-name" v-model="manual.familyName" type="text" class="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent" placeholder="Cognome" autocomplete="off" name="recipient-family-name">
                      </div>
                    </div>
                    <div v-if="idSettings.mode !== 'off'" class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label for="recipient-id-type" class="block text-xs font-medium text-text-secondary mb-1">Tipo di identificativo</label>
                        <select id="recipient-id-type" v-model="manual.idType" class="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent">
                          <option value="national">
                            {{ idSettings.label }}
                          </option>
                          <option value="foreign">
                            Documento estero
                          </option>
                        </select>
                      </div>
                      <div :class="manual.idType === 'foreign' ? '' : 'sm:col-span-2'">
                        <label for="recipient-id-number" class="block text-xs font-medium text-text-secondary mb-1">
                          {{ manual.idType === 'foreign' ? 'Numero del documento' : idSettings.label }}{{ idSettings.mode === 'required' ? '' : ' (facoltativo)' }}
                        </label>
                        <input id="recipient-id-number" v-model="manual.idNumber" type="text" class="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent uppercase" :placeholder="manual.idType === 'foreign' ? 'Passaporto o carta d\'identità' : idSettings.label" autocomplete="off" name="recipient-id-number">
                      </div>
                      <div v-if="manual.idType === 'foreign'">
                        <label for="recipient-id-country" class="block text-xs font-medium text-text-secondary mb-1">Paese (due lettere)</label>
                        <input id="recipient-id-country" v-model="manual.idCountry" type="text" maxlength="2" class="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent uppercase" placeholder="es. FR" autocomplete="off" name="recipient-id-country">
                      </div>
                    </div>
                    <p v-if="manualIdError" class="text-xs text-red-600">
                      {{ manualIdError }}
                    </p>
                    <p v-else-if="manualIdWarning" class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                      {{ manualIdWarning }} Puoi comunque emettere.
                    </p>
                    <div>
                      <label for="recipient-email" class="block text-xs font-medium text-text-secondary mb-1">Email (per la consegna)</label>
                      <input id="recipient-email" v-model="manual.email" type="email" class="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent" placeholder="Email del destinatario" autocomplete="off" name="recipient-email">
                    </div>
                    <p class="text-xs text-text-secondary">
                      Nome e cognome compaiono sull'attestato e nella credenziale firmata. L'identificativo e l'email restano nel registro dell'ente: nella credenziale c'è solo la loro impronta, che permette a chi li conosce di verificare a chi appartiene il badge.
                    </p>
                  </div>
                </div>
              </div>

              <!-- FORK: scadenza in evidenza -->
              <div class="rounded-xl border-2 border-[#00E5C5]/40 bg-[#00E5C5]/5 p-4">
                <label class="block text-sm font-medium text-text-primary mb-2">
                  Scadenza della credenziale
                </label>
                <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Scadenza della credenziale">
                  <button
                    v-for="opt in EXPIRY_OPTIONS"
                    :key="opt.value"
                    type="button"
                    role="radio"
                    :aria-checked="expiryChoice === opt.value"
                    class="px-3 py-1.5 rounded-full border text-sm"
                    :class="expiryChoice === opt.value ? 'bg-[#00E5C5] border-[#00E5C5] text-white' : 'bg-white border-gray-300 text-text-primary hover:border-[#00E5C5]'"
                    @click="expiryChoice = opt.value"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <input
                  v-if="expiryChoice === 'date'"
                  id="recipient-expiration"
                  v-model="expiryDate"
                  :min="minExpiration"
                  type="date"
                  class="mt-3 w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00E5C5] focus:border-transparent sm:w-60"
                  aria-label="Data di scadenza"
                >
                <p class="text-sm mt-3" :class="globalExpiry ? 'text-text-primary' : 'text-text-secondary'">
                  <template v-if="globalExpiry">
                    Valida fino al <strong>{{ formatDate(globalExpiry) }}</strong>: dopo quella data la verifica la mostra come scaduta.
                  </template>
                  <template v-else>
                    Non scade.
                  </template>
                  <span v-if="selectedTemplate?.defaultValidityMonths" class="block text-xs text-text-secondary mt-1">
                    Proposta dalla validità predefinita del badge ({{ selectedTemplate.defaultValidityMonths }} mesi).
                  </span>
                  <span v-if="csvUploaded" class="block text-xs text-text-secondary mt-1">
                    Con il CSV vale per le righe senza una propria scadenza.
                  </span>
                </p>
              </div>

              <!-- FORK: la data di emissione è sempre quella del giorno (il campo modificabile non veniva usato) -->
              <p class="text-sm text-text-secondary">
                Data di emissione: <strong>{{ formatDate(issueDate) }}</strong> (oggi, automatica)
              </p>

              <!-- Success & Error Messages -->
              <div class="space-y-4">
                <!-- Success Message -->
                <div v-if="isSuccess" class="rounded-lg bg-green-50 p-4">
                  <div class="flex">
                    <div class="flex-shrink-0">
                      <div class="w-5 h-5 i-heroicons-check-circle text-green-400" />
                    </div>
                    <div class="ml-3">
                      <p class="text-sm font-medium text-green-800">
                        Credenziali emesse.
                      </p>
                      <!-- FORK: avvisi del server da controllare -->
                      <ul v-if="issuedWarnings.length" class="mt-2 list-disc pl-5 text-xs text-amber-800">
                        <li v-for="(w, i) in issuedWarnings" :key="i">
                          {{ w }}
                        </li>
                      </ul>
                      <NuxtLink v-if="issuedWarnings.length" to="/dashboard" class="mt-2 inline-block text-sm underline text-green-800">
                        Vai al pannello
                      </NuxtLink>
                    </div>
                    <div class="ml-auto pl-3">
                      <div class="-mx-1.5 -my-1.5">
                        <button type="button" class="inline-flex bg-green-50 rounded-md p-1.5 text-green-500 hover:bg-green-100 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-green-50 focus:ring-green-600" @click="isSuccess = false">
                          <span class="sr-only">Dismiss</span>
                          <div class="w-5 h-5 i-heroicons-x-mark" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Batch Results Table -->
                <div v-if="batchResults.length > 0" class="rounded-lg bg-gray-50 p-4">
                  <h3 class="font-medium mb-2">
                    Batch Issuance Results
                  </h3>
                  <div class="overflow-x-auto">
                    <table class="min-w-full text-sm border rounded-lg">
                      <thead>
                        <tr class="bg-gray-100">
                          <th class="px-4 py-2 text-left">
                            Email
                          </th>
                          <th class="px-4 py-2 text-left">
                            Status
                          </th>
                          <th class="px-4 py-2 text-left">
                            Error
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(row, idx) in batchResults" :key="row.recipient ?? idx">
                          <td class="px-4 py-2">
                            {{ row.recipient }}
                          </td>
                          <td class="px-4 py-2">
                            <span v-if="row.success" class="text-green-600">Success</span>
                            <span v-else class="text-red-600">Failed</span>
                          </td>
                          <td class="px-4 py-2 text-xs text-red-500">
                            {{ row.error || '' }}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <!-- Error Message -->
                <div v-if="submissionError" class="rounded-lg bg-red-50 p-4">
                  <div class="flex">
                    <div class="flex-shrink-0">
                      <div class="w-5 h-5 i-heroicons-x-circle text-red-400" />
                    </div>
                    <div class="ml-3">
                      <p class="text-sm font-medium text-red-800">
                        {{ submissionError }}
                      </p>
                    </div>
                    <div class="ml-auto pl-3">
                      <div class="-mx-1.5 -my-1.5">
                        <button type="button" class="inline-flex bg-red-50 rounded-md p-1.5 text-red-500 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-red-50 focus:ring-red-600" @click="submissionError = null">
                          <span class="sr-only">Dismiss</span>
                          <div class="w-5 h-5 i-heroicons-x-mark" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Submit Button -->
              <div>
                <button
                  type="submit"
                  :disabled="!canIssue"
                  class="w-full flex justify-center py-2 px-4 border border-transparent rounded-full shadow-sm text-white bg-[#00E5C5] hover:bg-[#00E5C5]/90 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#00E5C5] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span v-if="!isLoading">Emetti</span>
                  <div v-else class="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                </button>
              </div>
            </form>
          </div>
        </div>

        <!-- Preview Section -->
        <div class="lg:col-span-1">
          <div class="bg-white/80 backdrop-blur-lg rounded-2xl p-8 shadow-lg">
            <h2 class="text-lg font-medium text-text-primary mb-4">
              Preview
            </h2>

            <div v-if="selectedTemplate" class="space-y-4">
              <div class="aspect-[3/4] bg-white rounded-lg shadow-md p-4 flex items-center justify-center">
                <img
                  :src="getImageUrl(selectedTemplate)"
                  :alt="selectedTemplate.title"
                  class="max-w-full max-h-full object-contain"
                  @error="(e) => console.error('Image failed to load:', (e.target as HTMLImageElement)?.src)"
                  @load="() => console.log('Image loaded successfully')"
                >
              </div>

              <div class="space-y-2">
                <div class="flex items-center justify-between text-sm">
                  <span class="text-text-secondary">Template</span>
                  <span class="font-medium text-text-primary">{{ selectedTemplate.title }}</span>
                </div>
                <div class="flex items-center justify-between text-sm">
                  <span class="text-text-secondary">Destinatari</span>
                  <span class="font-medium text-text-primary">{{ recipients.length }}</span>
                </div>
                <div class="flex items-center justify-between text-sm">
                  <span class="text-text-secondary">Data di emissione</span>
                  <span class="font-medium text-text-primary">{{ formatDate(issueDate) }}</span>
                </div>
                <div v-if="recipients[0].expirationDate" class="flex items-center justify-between text-sm">
                  <span class="text-text-secondary">Scadenza</span>
                  <span class="font-medium text-text-primary">{{ formatDate(recipients[0].expirationDate) }}</span>
                </div>
                <div v-if="selectedTemplate.attributes?.creator?.data?.attributes?.name" class="flex items-center justify-between text-sm">
                  <span class="text-text-secondary">Emittente</span>
                  <span class="font-medium text-text-primary">{{ selectedTemplate.attributes.creator.data.attributes.name }}</span>
                </div>
              </div>
            </div>

            <div v-else class="text-center py-8">
              <div class="w-16 h-16 bg-[#00E5C5]/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <div class="w-8 h-8 i-heroicons-document-text text-[#00E5C5]" />
              </div>
              <p class="text-text-secondary">
                Select a template to preview
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
