<script setup lang="ts">
defineOptions({
  name: 'CertificateCard'
})

const props = defineProps({
  certificate: {
    type: Object,
    required: true
  },
  showRecipient: {
    type: Boolean,
    default: true
  }
})

const emit = defineEmits(['export', 'revoke', 'view', 'download'])

const isMenuOpen = ref(false)

// Extract properties from the certificate with fallbacks for different data structures
const {
  id,
  credentialId,
  achievement,
  issuer,
  recipient,
  issuanceDate,
  issuedOn,
  image,
  description
} = props.certificate

// Get derived values with fallbacks
const achievementName = achievement?.name || props.certificate.name || 'Unknown Achievement'
const achievementDescription = description || achievement?.description || props.certificate.description || 'No description available'
const issuerName = issuer?.name || props.certificate.issuerName || 'non indicato'
const formattedIssuanceDate = formatDate(issuanceDate || issuedOn)

// Helper function to format dates
function formatDate(dateString: string) {
  if (!dateString) {
    return 'Unknown'
  }

  try {
    const date = new Date(dateString)
    return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  }
  catch (error) {
    console.error('Error formatting date:', error)
    return dateString
  }
}

// Get the achievement image URL (badge) as the primary image for the card
const badgeImageUrl = computed(() => {
  const runtimeConfig = useRuntimeConfig()
  const apiUrl = runtimeConfig.public.apiUrl

  // Prefer achievement image
  if (achievement?.image?.url) {
    return achievement.image.url.startsWith('http')
      ? achievement.image.url
      : `${apiUrl}${achievement.image.url}`
  }
  // Fallbacks
  if (image?.url) {
    return image.url.startsWith('http')
      ? image.url
      : `${apiUrl}${image.url}`
  }
  if (props.certificate.imageUrl) {
    return props.certificate.imageUrl.startsWith('http')
      ? props.certificate.imageUrl
      : `${apiUrl}${props.certificate.imageUrl}`
  }
  if (achievement?.image?.data?.attributes?.url) {
    return `${apiUrl}${achievement.image.data.attributes.url}`
  }
  if (props.certificate.attributes?.image?.data?.attributes?.url) {
    return `${apiUrl}${props.certificate.attributes.image.data.attributes.url}`
  }
  if (props.certificate.attributes?.achievement?.data?.attributes?.image?.data?.attributes?.url) {
    return `${apiUrl}${props.certificate.attributes.achievement.data.attributes.image.data.attributes.url}`
  }
  // Fallback to placeholder
  return '/placeholder-badge.png'
})

const toast = useSimpleToast()

const { downloadKitFile } = useKitDownload()
const kitId = String(props.certificate.credentialId || id)

/*
async function handleRevoke() {
  if (!revocationReason.value.trim()) { return }

  isRevoking.value = true
  try {
    await apiClient.revokeCertificate(id, revocationReason.value)
    emit('revoke')
  }
  catch (error) {
    console.error('Error revoking certificate:', error)
  }
  finally {
    isRevoking.value = false
    revocationReason.value = ''
  }
}
*/

function getCredentialUrl() {
  // Use the browser's window.location to get the base URL
  const baseUrl = import.meta.client
    ? `${window.location.protocol}//${window.location.host}`
    : ''
  return `${baseUrl}/credentials/${encodeURIComponent(credentialId || id)}`
}

/*
function getVerificationUrl() {
  // Use the browser's window.location to get the base URL
  const baseUrl = import.meta.client
    ? `${window.location.protocol}//${window.location.host}`
    : ''
  return `${baseUrl}/verify?id=${encodeURIComponent(credentialId || id)}`
}
*/

function copyToClipboard() {
  if (!import.meta.client) {
    return
  }
  try {
    const fullUrl = `${window.location.origin}/credentials/${encodeURIComponent(credentialId || id)}`
    navigator.clipboard.writeText(fullUrl)
    toast.show('Credential link copied!', 'The credential link has been copied to your clipboard.', 'success')
    isMenuOpen.value = false
  }
  catch (error) {
    console.error('Error copying to clipboard:', error)
    toast.show('Failed to copy', 'Could not copy the credential link to clipboard.', 'error')
  }
}

// FORK: download dal kit del server: il file contiene sempre la credenziale firmata
const DOWNLOADS = [
  { file: 'attestato.pdf', label: 'Scarica attestato (PDF firmato)' },
  { file: 'badge.png', label: 'Scarica badge (PNG con credenziale)' },
  { file: 'credential.jwt', label: 'Scarica credenziale firmata (JWT)' },
  { file: 'kit.zip', label: 'Scarica kit completo (ZIP)' },
] as const
const busyFile = ref<string | null>(null)
async function downloadFile(file: typeof DOWNLOADS[number]['file']) {
  if (!import.meta.client || busyFile.value) {
    return
  }
  busyFile.value = file
  try {
    await downloadKitFile(kitId, file)
    toast.show('Download completato', `File scaricato: ${file}`, 'success')
    isMenuOpen.value = false
    emit(file === 'credential.jwt' ? 'export' : 'download')
  }
  catch (error: any) {
    toast.show('Download non riuscito', error?.message || 'Errore sconosciuto', 'error')
  }
  finally {
    busyFile.value = null
  }
}
</script>

<template>
  <div class="bg-white/80 backdrop-blur-lg rounded-2xl p-6 shadow-lg hover:shadow-xl transition-all">
    <div class="flex items-start justify-between">
      <div class="flex-1">
        <!-- Certificate Icon -->
        <div class="w-12 h-12 bg-[#00E5C5]/10 rounded-lg flex items-center justify-center mb-4">
          <div class="w-6 h-6 i-heroicons-document-text text-[#5AB69F]" />
        </div>

        <!-- Certificate Info -->
        <h3 class="text-lg font-medium text-text-primary mb-1">
          {{ achievementName }}
        </h3>
        <p class="text-text-secondary text-sm mb-4">
          {{ achievementDescription }}
        </p>

        <!-- Metadata -->
        <div class="space-y-2">
          <div class="flex items-center text-sm text-text-secondary">
            <div class="w-4 h-4 i-heroicons-calendar mr-2" />
            {{ formattedIssuanceDate }}
          </div>
          <!-- FORK: etichette esplicite e icone corrette (prima erano invertite) -->
          <div class="flex items-center text-sm text-text-secondary">
            <div class="w-4 h-4 i-heroicons-building-office mr-2" />
            Emittente: {{ issuerName }}
          </div>
          <div v-if="showRecipient" class="flex items-center text-sm text-text-secondary">
            <div class="w-4 h-4 i-heroicons-user mr-2" />
            Destinatario: {{ props.certificate.recipientName || recipient?.name || recipient?.email || 'non indicato' }}
          </div>
          <!-- FORK: email del destinatario ed esito dell'invio (solo nel pannello dell'operatore) -->
          <div v-if="showRecipient && (props.certificate.recipientEmail || recipient?.email)" class="flex items-center text-sm text-text-secondary">
            <div class="w-4 h-4 i-heroicons-envelope mr-2" />
            {{ props.certificate.recipientEmail || recipient?.email }}
            <span v-if="props.certificate.emailStatus" class="ml-1" :class="props.certificate.emailStatus === 'failed' ? 'text-red-700' : ''">
              · email {{ props.certificate.emailStatus === 'sent' ? 'inviata' : props.certificate.emailStatus === 'failed' ? 'NON inviata' : props.certificate.emailStatus }}
            </span>
          </div>
        </div>
      </div>

      <!-- Dropdown Menu for Actions -->
      <div class="relative">
        <button
          class="p-2 rounded-full hover:bg-gray-100"
          @click.stop="isMenuOpen = !isMenuOpen"
        >
          <div class="w-5 h-5 i-heroicons-ellipsis-vertical text-gray-500" />
        </button>

        <!-- Dropdown Content -->
        <transition name="fade">
          <div
            v-if="isMenuOpen"
            class="absolute right-0 mt-2 w-48 bg-white rounded-md shadow-lg z-10"
          >
            <!-- FORK: ogni voce dice il formato e scarica davvero il file (con la credenziale firmata) -->
            <a
              :href="getCredentialUrl()"
              target="_blank"
              class="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
            >
              Apri la pagina di verifica
            </a>
            <button
              v-for="item in DOWNLOADS"
              :key="item.file"
              :disabled="busyFile !== null"
              class="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-50"
              @click="downloadFile(item.file)"
            >
              {{ busyFile === item.file ? 'Download in corso…' : item.label }}
            </button>
            <button
              class="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
              @click="copyToClipboard"
            >
              Copia il link di verifica
            </button>
          </div>
        </transition>
      </div>
    </div>

    <!-- Badge Image Preview (Achievement Image) -->
    <div class="mt-4 aspect-[16/9] bg-gray-100 rounded-lg flex items-center justify-center overflow-hidden">
      <img :src="badgeImageUrl" alt="Credential Badge Image" class="w-full h-full object-contain">
    </div>

    <!-- FORK: extra actions provided by the parent (e.g. dashboard) -->
    <slot name="actions" />
  </div>
</template>
