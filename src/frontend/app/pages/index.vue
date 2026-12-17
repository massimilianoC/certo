<!-- FORK: home del servizio (sostituisce la home promozionale upstream) -->
<script setup lang="ts">
const websiteUrl = useWebsiteUrl() // FORK: indirizzo del portale a runtime
const branding = useBranding()
const { t } = useI18n() // FORK: home in italiano e inglese
const org = { org: branding.orgName }
const router = useRouter()
const credentialId = ref('')
// FORK: da operatore collegato la home porta al pannello invece che al login
const authStore = useAuthStore()
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})
const loggedIn = computed(() => mounted.value && !!authStore.isAuthenticated)

function openCredential() {
  const id = credentialId.value.trim()
  if (id) {
    router.push(`/credentials/${encodeURIComponent(id)}`)
  }
}

useHead({
  title: () => t('pub.homePage.title'),
  link: [{ rel: 'canonical', href: websiteUrl }],
})
</script>

<template>
  <div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-10">
    <section class="space-y-4">
      <h1 class="text-4xl md:text-5xl font-bold">
        {{ branding.name }}
      </h1>
      <p class="text-lg text-text-secondary">
        {{ branding.orgName ? t('pub.homePage.introOrg', org) : t('pub.homePage.intro') }}
      </p>
    </section>

    <section class="bg-white/80 rounded-2xl p-6 shadow-lg space-y-4" aria-labelledby="verify-heading">
      <h2 id="verify-heading" class="text-2xl font-semibold">
        {{ t('pub.homePage.verifyTitle') }}
      </h2>
      <p class="text-text-secondary">
        {{ t('pub.homePage.verifyText') }}
      </p>
      <form class="flex flex-col sm:flex-row gap-3" @submit.prevent="openCredential">
        <label for="credential-id" class="sr-only">{{ t('pub.homePage.idLabel') }}</label>
        <input
          id="credential-id"
          v-model="credentialId"
          type="text"
          required
          placeholder="urn:uuid:…"
          class="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
        >
        <button type="submit" class="px-6 py-2 rounded-full bg-[var(--brand-primary)] font-medium hover:opacity-90">
          {{ t('pub.homePage.verifyButton') }}
        </button>
      </form>
      <p class="text-sm">
        {{ t('pub.homePage.fileQuestion') }} <NuxtLink to="/verify" class="underline">
          {{ t('pub.homePage.fileLink') }}
        </NuxtLink>.
      </p>
    </section>

    <section class="bg-white/80 rounded-2xl p-6 shadow-lg space-y-3" aria-labelledby="operators-heading">
      <h2 id="operators-heading" class="text-2xl font-semibold">
        {{ t('pub.homePage.operatorsTitle') }}
      </h2>
      <p class="text-text-secondary">
        {{ branding.orgName ? t('pub.homePage.operatorsTextOrg', org) : t('pub.homePage.operatorsText') }}
      </p>
      <NuxtLink v-if="loggedIn" to="/dashboard" class="inline-block px-6 py-2 rounded-full border border-gray-300 font-medium hover:border-[var(--brand-primary)]">
        {{ t('pub.homePage.toDashboard') }}
      </NuxtLink>
      <NuxtLink v-else to="/login" class="inline-block px-6 py-2 rounded-full border border-gray-300 font-medium hover:border-[var(--brand-primary)]">
        {{ t('pub.homePage.toLogin') }}
      </NuxtLink>
    </section>

    <!-- FORK: informativa privacy per chi riceve o verifica un riconoscimento -->
    <p v-if="branding.privacyUrl" class="text-sm text-text-secondary">
      {{ t('pub.homePage.privacyBefore') }}<NuxtLink :to="branding.privacyUrl" class="underline">
        {{ t('pub.homePage.privacyLink') }}
      </NuxtLink>.
    </p>
  </div>
</template>
