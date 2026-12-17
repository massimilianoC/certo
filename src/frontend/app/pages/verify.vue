<!-- FORK: pagina Verifica in italiano, essenziale, con FAQ sul funzionamento reale -->
<script setup lang="ts">
const websiteUrl = useWebsiteUrl() // FORK: indirizzo del portale a runtime
const pageDescription = 'Verifica una credenziale Open Badges 3.0 emessa da questo servizio o da un altro emittente.'

const faqs = ref([
  {
    question: 'Come funziona la verifica?',
    answer: 'Il servizio legge la credenziale firmata e controlla la firma digitale con la chiave pubblicata dall\'emittente sul proprio dominio (identità did:web). Poi controlla lo stato di revoca nella lista pubblica dell\'emittente e le date di validità. Se un controllo non è superato, la pagina ne indica il motivo.',
    isOpen: false,
  },
  {
    question: 'Quali file posso verificare?',
    answer: 'Qui si verifica dall\'identificativo della credenziale (urn:uuid:…) o aprendo il QR stampato sull\'attestato. Per verificare un file (credential.jwt o badge.png del kit) usa il validatore ufficiale 1EdTech, verifybadge.org. Gli operatori del servizio, dopo l\'accesso, possono verificare qui tutti i formati.',
    isOpen: false,
  },
  {
    question: 'Posso verificare senza passare da questo servizio?',
    answer: 'Sì. Il validatore ufficiale 1EdTech (verifybadge.org) accetta il file .jwt e l\'immagine .png del kit e controlla la firma e la revoca in modo indipendente. Il PDF e lo ZIP sono contenitori: il validatore non li legge, ma contengono i file da caricare.',
    isOpen: false,
  },
  {
    question: 'Cosa registra il servizio quando verifico?',
    answer: 'Il registro delle verifiche dell\'applicazione contiene solo l\'esito, i controlli eseguiti, l\'identificativo della credenziale e, per i file caricati dagli operatori, un\'impronta del file: non il contenuto né l\'indirizzo IP. Il server web conserva i normali log di accesso.',
    isOpen: false,
  },
  {
    question: 'Quanto tempo richiede?',
    answer: 'Pochi secondi. La verifica deve raggiungere il dominio dell\'emittente per leggere la chiave pubblica e la lista di revoca.',
    isOpen: false,
  },
  {
    question: 'Cosa significa "revocata"?',
    answer: 'L\'emittente ha ritirato la credenziale, ad esempio perché emessa per errore. La firma resta integra, ma la credenziale non è più valida. Il motivo, se indicato dall\'emittente, è mostrato nel risultato.',
    isOpen: false,
  },
])

useSeoMeta({
  description: pageDescription,
  ogDescription: pageDescription,
  ogUrl: `${websiteUrl}/verify`,
})

useHead({
  title: 'Verifica una credenziale',
  link: [{ rel: 'canonical', href: `${websiteUrl}/verify` }],
})
</script>

<template>
  <div class="min-h-screen py-8">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="text-center mb-8">
        <h1 class="text-4xl font-bold text-text-primary">
          Verifica una credenziale
        </h1>
        <p class="mt-2 text-text-secondary">
          Inserisci l'identificativo della credenziale (urn:uuid:…) o apri il QR stampato sull'attestato.
        </p>
      </div>

      <div class="max-w-3xl mx-auto">
        <BadgeVerifier />
      </div>

      <div class="mt-16 max-w-3xl mx-auto">
        <h2 class="text-2xl font-bold text-text-primary mb-6">
          Domande frequenti
        </h2>
        <div class="space-y-4">
          <div
            v-for="(faq, index) in faqs"
            :key="index"
            class="bg-white/80 rounded-2xl shadow-md overflow-hidden"
          >
            <button
              class="w-full px-6 py-4 text-left flex items-center justify-between"
              :aria-expanded="faq.isOpen"
              @click="faq.isOpen = !faq.isOpen"
            >
              <span class="font-medium text-text-primary">{{ faq.question }}</span>
              <div class="w-5 h-5 i-heroicons-chevron-down transition-transform" :class="faq.isOpen ? 'rotate-180' : ''" />
            </button>
            <div v-show="faq.isOpen" class="px-6 pb-4 text-text-secondary">
              {{ faq.answer }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
