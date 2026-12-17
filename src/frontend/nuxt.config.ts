// https://nuxt.com/docs/api/configuration/nuxt-config
import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  compatibilityDate: '2025-06-12',
  devtools: { enabled: false },
  modules: [
    '@nuxtjs/color-mode',
    '@pinia/nuxt',
    '@una-ui/nuxt',
    '@unocss/nuxt',
    'nuxt-svgo',
    '@nuxt/image',
    '@nuxt/icon',

  ],
  // FORK: header di sicurezza. La Content-Security-Policy NON e' qui: la
  // imposta il proxy davanti al frontend (nginx), dove si conoscono le origini.
  routeRules: {
    '/**': {
      headers: {
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
      }
    }
  },
  svgo: {
    autoImportPath: './assets/svg/'
  },
  colorMode: {
    preference: 'light',
    fallback: 'light',
  },
  icon: {
    serverBundle: {
      collections: ['heroicons', 'lucide', 'radix-icons', 'simple-icons', 'tabler']
    }
  },
  unocss: {
    // UnoCSS configuration
    preflight: true,
    icons: {
      scale: 1.2,
      extraProperties: {
        'display': 'inline-block',
        'vertical-align': 'middle',
      },
    },
    safelist: [
      // Simple Icons for sponsors
      'i-simple-icons-slack',
      'i-simple-icons-netflix',
      'i-simple-icons-fitbit',
      'i-simple-icons-google',
      'i-simple-icons-airbnb',
      'i-simple-icons-uber',
    ]
  },
  app: {
    head: {
      // FORK: niente indicizzazione per ora (anche robots.txt)
      meta: [{ name: 'robots', content: 'noindex, nofollow' }],
      link: [
        { rel: 'icon', type: 'image/png', href: '/favicon.ico' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' },
        { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16x16.png' },
        { rel: 'manifest', href: '/site.webmanifest' },

      ],
      htmlAttrs: {
        // lang is updated dynamically per-request in app.vue via useHead()
        lang: 'it'
      }
    }
  },
  runtimeConfig: {
    // FORK: URL del backend usato solo lato server (SSR), es. http://127.0.0.1:1337
    apiUrlServer: process.env.NUXT_API_URL_SERVER || '',
    public: {
      // FORK: identità dell'installazione, sovrascrivibile a runtime con NUXT_PUBLIC_*
      apiUrl: process.env.NUXT_PUBLIC_API_URL || 'http://localhost:1337',
      // FORK: indirizzo pubblico del portale (QR, link, canonical); vuoto = origine della richiesta
      websiteUrl: process.env.NUXT_PUBLIC_WEBSITE_URL || '',
      brandName: process.env.NUXT_PUBLIC_BRAND_NAME || 'Open Badge',
      brandLogoUrl: process.env.NUXT_PUBLIC_BRAND_LOGO_URL || '/certo-logo.png',
      brandPrimaryColor: process.env.NUXT_PUBLIC_BRAND_PRIMARY_COLOR || '#5AB69F',
      orgName: process.env.NUXT_PUBLIC_ORG_NAME || '',
      orgUrl: process.env.NUXT_PUBLIC_ORG_URL || '',
      supportEmail: process.env.NUXT_PUBLIC_SUPPORT_EMAIL || '',
      sourceUrl: process.env.NUXT_PUBLIC_SOURCE_URL || '/sorgente/sorgente.tar.gz',
      // FORK: informativa privacy: '/privacy' (testo in public/brand/informativa-privacy.html) o un URL esterno
      privacyUrl: process.env.NUXT_PUBLIC_PRIVACY_URL || '',
    }
  },
  imports: {
    dirs: ['stores', 'constants'],
  },
  css: [
    '~/assets/css/main.css',
  ],
  hooks: {
    // FORK: upstream demo/promotional pages are not part of the service.
    // Removing their routes makes them 404 without touching the page files.
    'pages:extend': function (pages) {
      const demoRoutes = /^\/(?:docs(?:\/.*)?|get-started|register|linkedin)$/
      for (let i = pages.length - 1; i >= 0; i--) {
        if (demoRoutes.test(pages[i]!.path)) {
          pages.splice(i, 1)
        }
      }
    },
  },
  plugins: [
    '~/plugins/api.ts',
    '~/plugins/auth.ts',
    // The auth-init plugin is client-only and will be auto-imported
    // FORK: i18n.client.ts (browser language detection) removed, Italian is the default.
  ],
})
