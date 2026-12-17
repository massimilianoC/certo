<!-- FORK: footer essenziale con crediti e sorgente (AGPL-3.0); identità dalla configurazione -->
<script setup lang="ts">
const branding = useBranding()
const { t } = useI18n() // FORK: piè di pagina in italiano e inglese
const org = { org: branding.orgName }
// FORK: il sorgente può essere un archivio del portale (download) o un repository pubblico (link)
const sourceIsArchive = /\.(?:tar\.gz|tgz|zip)$/i.test(branding.sourceUrl)
// FORK: indirizzo di supporto composto solo al clic (non leggibile dai raccoglitori di email)
const [supportUser, supportDomain] = branding.supportEmail ? branding.supportEmail.split('@') : ['', '']
const supportLabel = supportUser ? `${supportUser} [at] ${supportDomain}` : ''
function writeSupport() {
  window.location.href = `mailto:${supportUser}@${supportDomain}?subject=${encodeURIComponent(`Supporto ${branding.name}`)}`
}
</script>

<template>
  <footer class="border-t border-gray-200 bg-white py-10">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
      <div class="flex flex-wrap items-center gap-4">
        <component :is="branding.orgUrl ? 'a' : 'span'" :href="branding.orgUrl || undefined" class="inline-flex items-center rounded-lg bg-[#111] p-3" :aria-label="branding.orgName ? t('pub.footer.siteOf', org) : undefined">
          <img :src="branding.logoUrl" :alt="branding.orgName || branding.name" class="h-10 w-auto">
        </component>
        <p class="text-lg font-semibold">
          {{ branding.name }}
        </p>
      </div>
      <p>{{ branding.orgName ? t('pub.footer.taglineOrg', org) : t('pub.footer.tagline') }}</p>
      <nav class="flex flex-wrap gap-5 text-sm" :aria-label="t('pub.footer.links')">
        <NuxtLink to="/verify">
          {{ t('pub.verify') }}
        </NuxtLink>
        <a v-if="branding.orgUrl" :href="branding.orgUrl">{{ branding.orgName ? t('pub.footer.backToSiteOrg', org) : t('pub.footer.backToSite') }}</a>
        <a v-if="supportLabel" href="#" @click.prevent="writeSupport">{{ t('pub.footer.support') }}: {{ supportLabel }}</a>
        <NuxtLink v-if="branding.privacyUrl" :to="branding.privacyUrl">
          {{ t('pub.footer.privacy') }}
        </NuxtLink>
        <NuxtLink to="/crediti">
          {{ t('pub.footer.credits') }}
        </NuxtLink>
      </nav>
      <p class="text-xs text-gray-600">
        {{ t('pub.footer.softwareBefore') }} <a class="underline" href="https://github.com/Schroedinger-Hat/certo" rel="noopener noreferrer">CERTo</a> {{ t('pub.footer.softwareAfter') }}
        <a class="underline" :href="branding.sourceUrl" :download="sourceIsArchive || undefined" :rel="sourceIsArchive ? undefined : 'noopener noreferrer'">{{ t('pub.footer.source') }}</a>.
      </p>
    </div>
  </footer>
</template>
