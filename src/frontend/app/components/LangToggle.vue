<!-- FORK: scelta della lingua delle pagine pubbliche (italiano predefinito, inglese) -->
<script setup lang="ts">
const { t, locale, setLocale } = useI18n()
const LANGS = [
  { code: 'it', label: 'IT', name: 'Italiano' },
  { code: 'en', label: 'EN', name: 'English' },
] as const
</script>

<template>
  <div class="flex items-center gap-1 text-sm" role="group" :aria-label="t('pub.language')">
    <button
      v-for="(l, i) in LANGS"
      :key="l.code"
      type="button"
      :lang="l.code"
      :title="l.name"
      :aria-pressed="locale === l.code"
      class="px-1.5 py-0.5 rounded font-medium transition-colors"
      :class="[locale === l.code ? 'text-text-primary underline underline-offset-4' : 'text-text-secondary hover:text-text-primary', i > 0 ? 'border-l border-gray-300 rounded-none pl-2' : '']"
      @click="setLocale(l.code)"
    >
      {{ l.label }}
    </button>
  </div>
</template>
