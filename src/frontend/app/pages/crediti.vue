<!-- FORK: crediti, licenze e codice sorgente (AGPL-3.0 §13) -->
<script setup lang="ts">
const branding = useBranding()
const sourceIsArchive = /\.(?:tar\.gz|tgz|zip)$/i.test(branding.sourceUrl) // FORK: archivio o repository
useHead({ title: 'Crediti e licenze' })

const libraries = [
  { name: 'CERTo', by: 'Schroedinger Hat', license: 'AGPL-3.0', url: 'https://github.com/Schroedinger-Hat/certo', note: 'Software di base del servizio, modificato in questa versione (firma Open Badges 3.0, kit, verifica, revoca, interfaccia).' },
  { name: 'Strapi', by: 'Strapi Solutions', license: 'MIT (Community Edition)', url: 'https://strapi.io' },
  { name: 'Nuxt e Vue', by: 'Nuxt e Vue.js', license: 'MIT', url: 'https://nuxt.com' },
  { name: 'jose', by: 'Filip Skokan', license: 'MIT', url: 'https://github.com/panva/jose', note: 'Firma e verifica VC-JWT.' },
  { name: 'pdf-lib e @pdf-lib/fontkit', by: 'Andrew Dillon', license: 'MIT', url: 'https://pdf-lib.js.org', note: 'Attestato PDF/A-3.' },
  { name: '@signpdf', by: 'Valentin Serafimov e contributori', license: 'MIT', url: 'https://github.com/vbuch/node-signpdf', note: 'Firma PAdES dell\'attestato.' },
  { name: 'node-forge', by: 'Digital Bazaar', license: 'BSD-3-Clause (oppure GPL-2.0)', url: 'https://github.com/digitalbazaar/forge' },
  { name: 'sharp', by: 'Lovell Fuller', license: 'Apache-2.0', url: 'https://sharp.pixelplumbing.com' },
  { name: 'qrcode', by: 'Ryan Day', license: 'MIT', url: 'https://github.com/soldair/node-qrcode' },
  { name: 'nodemailer', by: 'Andris Reinman', license: 'MIT', url: 'https://nodemailer.com' },
  { name: 'Font Sarabun e IBM Plex Mono', by: 'Cadson Demak; IBM', license: 'SIL Open Font License 1.1', url: 'https://fonts.google.com' },
  { name: 'Profilo colore sRGB compatto', by: 'Clinton Ingram', license: 'CC0 1.0', url: 'https://github.com/saucecontrol/Compact-ICC-Profiles' },
]
</script>

<template>
  <div class="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-8">
    <h1 class="text-3xl font-bold">
      Crediti e licenze
    </h1>

    <section class="space-y-3">
      <h2 class="text-xl font-semibold">
        Codice sorgente
      </h2>
      <p>
        {{ branding.name }} è basato su CERTo, software libero distribuito con licenza
        <a class="underline" href="https://www.gnu.org/licenses/agpl-3.0.html" rel="noopener noreferrer">GNU Affero General Public License v3.0</a>.
        {{ branding.orgName || 'Il gestore del servizio' }} lo ha modificato. Come prevede la licenza, il codice sorgente della versione in esercizio è a disposizione di chi usa il servizio:
      </p>
      <!-- FORK: repository pubblico (NUXT_PUBLIC_SOURCE_URL) oppure archivio servito dal portale -->
      <p v-if="sourceIsArchive">
        <a class="inline-block px-5 py-2 rounded-full border border-gray-300 font-medium hover:border-[var(--brand-primary)]" :href="branding.sourceUrl" download>
          Scarica il codice sorgente (tar.gz)
        </a>
        <a class="ml-3 underline text-sm" href="/sorgente/VERSIONE.txt">versione</a>
      </p>
      <p v-else>
        <a class="inline-block px-5 py-2 rounded-full border border-gray-300 font-medium hover:border-[var(--brand-primary)]" :href="branding.sourceUrl" rel="noopener noreferrer">
          Codice sorgente di questa versione
        </a>
        <span class="ml-3 text-sm">
          oppure <a class="underline" href="/sorgente/sorgente.tar.gz" download>scarica l'archivio (tar.gz)</a>
          · <a class="underline" href="/sorgente/VERSIONE.txt">versione</a>
        </span>
      </p>
      <p class="text-sm text-text-secondary">
        Progetto originale: <a class="underline" href="https://github.com/Schroedinger-Hat/certo" rel="noopener noreferrer">github.com/Schroedinger-Hat/certo</a>.
      </p>
    </section>

    <section class="space-y-3">
      <h2 class="text-xl font-semibold">
        Componenti di terze parti
      </h2>
      <ul class="space-y-3">
        <li v-for="lib in libraries" :key="lib.name" class="border-b border-gray-100 pb-3">
          <a :href="lib.url" class="font-medium underline" rel="noopener noreferrer">{{ lib.name }}</a>
          <span class="text-text-secondary"> · {{ lib.by }} · {{ lib.license }}</span>
          <p v-if="lib.note" class="text-sm text-text-secondary">
            {{ lib.note }}
          </p>
        </li>
      </ul>
    </section>

    <section class="space-y-2">
      <h2 class="text-xl font-semibold">
        Standard
      </h2>
      <p class="text-sm">
        Le credenziali seguono lo standard Open Badges 3.0 di 1EdTech (formato VC-JWT, firma RS256, revoca con 1EdTech Revocation List). "Open Badges" è uno standard di 1EdTech Consortium; questo servizio non è certificato da 1EdTech.
      </p>
    </section>
  </div>
</template>
