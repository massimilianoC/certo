// FORK: ammette solo http(s) assoluti o percorsi relativi "/..." (non "//"),
// per impedire javascript:/data: negli href presi da dati esterni.
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (!url) return null
  if (url.startsWith('/')) {
    return url.startsWith('//') || url.startsWith('/\\') ? null : url
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(url)) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? url : null
  }
  catch {
    return null
  }
}
