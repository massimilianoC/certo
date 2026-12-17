<!-- FORK: informativa privacy dell'installazione. Il testo non è nel codice: è un frammento
HTML fornito da chi installa il servizio in public/brand/informativa-privacy.html (come il
logo), scritto dall'ente e quindi fidato. Senza il file la pagina lo dice. -->
<script setup lang="ts">
const branding = useBranding()

useHead({ title: `Informativa privacy · ${branding.name}` })

const { data: content, error } = await useAsyncData('informativa-privacy', () =>
  $fetch<string>('/brand/informativa-privacy.html', { responseType: 'text' }))
</script>

<template>
  <div class="max-w-3xl mx-auto px-4 sm:px-6 py-10">
    <!-- eslint-disable-next-line vue/no-v-html -->
    <article v-if="content && !error" class="informativa bg-white/80 rounded-2xl p-6 sm:p-10 shadow-lg" v-html="content" />
    <div v-else class="bg-white/80 rounded-2xl p-6 shadow-lg space-y-2">
      <h1 class="text-2xl font-semibold">
        Informativa privacy
      </h1>
      <p>L'informativa di questo servizio non è ancora disponibile.{{ branding.supportEmail ? ` Per informazioni scrivi a ${branding.supportEmail}.` : '' }}</p>
    </div>
  </div>
</template>

<style scoped>
.informativa :deep(h1) { font-size: 1.75rem; font-weight: 700; line-height: 1.25; margin-bottom: 0.5rem; }
.informativa :deep(h2) { font-size: 1.2rem; font-weight: 600; margin-top: 2rem; margin-bottom: 0.5rem; }
.informativa :deep(p) { margin: 0.6rem 0; line-height: 1.6; }
.informativa :deep(ul) { list-style: disc; padding-left: 1.4rem; margin: 0.6rem 0; }
.informativa :deep(li) { margin: 0.3rem 0; line-height: 1.55; }
.informativa :deep(table) { width: 100%; border-collapse: collapse; margin: 1rem 0; font-size: 0.92rem; }
.informativa :deep(th), .informativa :deep(td) { border: 1px solid #d1d5db; padding: 0.5rem 0.6rem; text-align: left; vertical-align: top; }
.informativa :deep(th) { background: #f3f4f6; font-weight: 600; }
.informativa :deep(a) { text-decoration: underline; }
.informativa :deep(.aggiornata) { color: #6b7280; font-size: 0.9rem; }
</style>
