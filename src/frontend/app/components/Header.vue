<script setup lang="ts">
const branding = useBranding()
const { t } = useI18n() // FORK: voci pubbliche in italiano e inglese
// FORK deployment branding 2026-11-18
const router = useRouter()
// FORK: stato letto direttamente dallo store (reattivo su login/logout lato client).
// Prima si osservava solo il riferimento allo store e l'intestazione restava su
// "Accedi" fino al ricaricamento. `mounted` evita differenze con il render SSR.
const authStore = useAuthStore()
const mounted = ref(false)
const showUserMenu = ref(false)
const userMenuRef = ref<HTMLElement | null>(null)
onClickOutside(userMenuRef, () => {
  showUserMenu.value = false
})
onKeyStroke('Escape', () => {
  showUserMenu.value = false
})
const isAuthenticated = computed(() => mounted.value && !!authStore.isAuthenticated && !!authStore.user)
const userName = computed(() => {
  const user = authStore.user as any
  return user?.username || (user?.email ? String(user.email).split('@')[0] : '')
})
const userInitial = computed(() => (userName.value || '?').charAt(0).toUpperCase())
const WINDOW_VERTICAL_SCROLL_THRESHOLD = 20
const { y } = useWindowScroll()

const hasWindowScrolled = computed(() => {
  return y.value > WINDOW_VERTICAL_SCROLL_THRESHOLD
})

const isMobileMenuOpen = shallowRef(false)
const mobileMenuRef = useTemplateRef('mobile-menu')

onClickOutside(mobileMenuRef, () => isMobileMenuOpen.value = false)

// FORK: voci essenziali. Non autenticati: Home, Verifica (+ Accedi).
// Autenticati: Pannello di controllo, Emetti, Verifica (+ Esci).
const navLinks = computed(() => isAuthenticated.value
  ? [
      { label: 'Pannello di controllo', href: '/dashboard' },
      { label: 'Emetti', href: '/issue' },
      { label: 'Verifica', href: '/verify' },
    ]
  : [
      { label: t('pub.home'), href: '/' },
      { label: t('pub.verify'), href: '/verify' },
    ])

function handleLogout() {
  authStore.logout()
  showUserMenu.value = false
  isMobileMenuOpen.value = false
  router.push('/')
}

onMounted(() => {
  mounted.value = true
})
</script>

<template>
  <nav
    class="fixed top-0 left-0 right-0 z-50 transition-all duration-300"
    :class="{ 'bg-white/80 backdrop-blur-lg shadow-sm': hasWindowScrolled }"
  >
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="flex items-center justify-between h-16">
        <!-- Logo -->
        <NuxtLink to="/" class="flex items-center gap-2">
          <NuxtImg
            :src="branding.logoUrl"
            :alt="branding.orgName || branding.name"
            class="h-10 w-auto rounded-md bg-[#173d36] p-2"
          />
          <span class="font-semibold">{{ branding.name }}</span>
        </NuxtLink>

        <!-- Desktop Navigation (FORK: menu essenziale, solo italiano) -->
        <div class="hidden lg:flex items-center gap-6">
          <NuxtLink
            v-for="link in navLinks"
            :key="link.href"
            :to="link.href"
            class="text-text-secondary hover:text-text-primary transition-colors font-medium"
          >
            {{ link.label }}
          </NuxtLink>
          <div class="flex items-center gap-4 ml-6">
            <LangToggle />
            <!-- FORK: menu utente riconoscibile (pillola con iniziale) con Profilo ed Esci -->
            <div v-if="isAuthenticated" ref="userMenuRef" class="relative">
              <button
                type="button"
                class="flex items-center gap-2 pl-1 pr-3 py-1 rounded-full border border-gray-300 hover:border-gray-900 bg-white transition-colors"
                :aria-expanded="showUserMenu"
                aria-haspopup="menu"
                @click="showUserMenu = !showUserMenu"
              >
                <span class="w-7 h-7 rounded-full bg-[#111] text-[#ffff3d] text-sm font-bold flex items-center justify-center">{{ userInitial }}</span>
                <span class="text-sm font-medium text-text-primary">{{ userName }}</span>
                <div class="w-4 h-4 i-heroicons-chevron-down transition-transform" :class="{ 'rotate-180': showUserMenu }" />
              </button>
              <div
                v-if="showUserMenu"
                role="menu"
                class="absolute right-0 mt-2 w-48 bg-white rounded-lg shadow-lg border border-gray-100 py-1 z-50"
              >
                <p class="px-4 py-2 text-xs text-text-secondary border-b border-gray-100">
                  Collegato come <strong>{{ userName }}</strong>
                </p>
                <NuxtLink
                  to="/profile"
                  role="menuitem"
                  class="block px-4 py-2 text-sm text-text-primary hover:bg-gray-50"
                  @click="showUserMenu = false"
                >
                  Profilo
                </NuxtLink>
                <button
                  type="button"
                  role="menuitem"
                  class="block w-full text-left px-4 py-2 text-sm text-text-primary hover:bg-gray-50"
                  @click="handleLogout"
                >
                  Esci
                </button>
              </div>
            </div>
            <NuxtLink
              v-else
              to="/login"
              class="px-4 py-2 bg-[var(--brand-primary)] rounded-full font-medium hover:opacity-90 transition-colors text-text-primary"
            >
              {{ t('pub.login') }}
            </NuxtLink>
          </div>
        </div>

        <!-- Mobile Menu Button -->
        <button
          :aria-label="t('pub.menu')"
          :aria-expanded="isMobileMenuOpen"
          aria-controls="mobile-menu"
          class="lg:hidden p-2 rounded-lg hover:bg-gray-100"
          @click="isMobileMenuOpen = !isMobileMenuOpen"
        >
          <div v-if="!isMobileMenuOpen" class="w-6 h-6 i-heroicons-bars-3" />
          <div v-else class="w-6 h-6 i-heroicons-x-mark" />
        </button>
      </div>
    </div>

    <!-- Mobile Menu -->
    <div v-if="isMobileMenuOpen" id="mobile-menu" ref="mobile-menu" class="lg:hidden bg-white border-t">
      <div class="px-4 py-2 space-y-1">
        <NuxtLink
          v-for="link in navLinks"
          :key="link.href"
          :to="link.href"
          class="block py-2 text-text-secondary hover:text-text-primary transition-colors"
          @click="isMobileMenuOpen = false"
        >
          {{ link.label }}
        </NuxtLink>
        <LangToggle class="py-2" />
        <div class="pt-4 space-y-2">
          <template v-if="isAuthenticated">
            <p class="text-sm text-text-secondary text-center">
              Collegato come <strong>{{ userName }}</strong>
            </p>
            <NuxtLink
              to="/profile"
              class="block w-full py-2 text-center rounded-full border border-gray-300"
              @click="isMobileMenuOpen = false"
            >
              Profilo
            </NuxtLink>
            <button
              class="block w-full py-2 text-center rounded-full border border-gray-300"
              @click="handleLogout"
            >
              Esci
            </button>
          </template>
          <NuxtLink
            v-else
            to="/login"
            class="block w-full py-2 text-center bg-[var(--brand-primary)] text-text-primary rounded-full hover:opacity-90 transition-colors"
            @click="isMobileMenuOpen = false"
          >
            {{ t('pub.login') }}
          </NuxtLink>
        </div>
      </div>
    </div>
  </nav>
</template>
