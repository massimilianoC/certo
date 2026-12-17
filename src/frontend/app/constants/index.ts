// FORK: WEBSITE_URL rimossa: era decisa alla build e nel browser valeva localhost.
// Usare useWebsiteUrl() (app/composables/useWebsiteUrl.ts).

export const HEADER_NAV_LINKS = [
  { name: 'Home',         href: '/',          i18nKey: 'home' },
  { name: 'About',        href: '/about',      i18nKey: 'about' },
  { name: 'Dashboard',    href: '/dashboard',  i18nKey: 'dashboard' },
  { name: 'Issue Badges', href: '/issue',      i18nKey: 'issue' },
  { name: 'Verify',       href: '/verify',     i18nKey: 'verify' },
]
