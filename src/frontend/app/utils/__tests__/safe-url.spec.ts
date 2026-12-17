import { describe, expect, it } from 'vitest'
import { safeUrl } from '../safe-url'

describe('safeUrl', () => {
  it('ammette http(s) e percorsi relativi', () => {
    expect(safeUrl('https://example.org/a?b=1')).toBe('https://example.org/a?b=1')
    expect(safeUrl('http://example.org')).toBe('http://example.org')
    expect(safeUrl('/credentials/1')).toBe('/credentials/1')
  })
  it('rifiuta schemi pericolosi', () => {
    for (const u of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', 'mailto:a@b.c']) {
      expect(safeUrl(u)).toBeNull()
    }
  })
  it('rifiuta protocol-relative e valori non validi', () => {
    expect(safeUrl('//evil.example')).toBeNull()
    expect(safeUrl('/\\evil.example')).toBeNull()
    expect(safeUrl('relativo/senza/slash')).toBeNull()
    expect(safeUrl('')).toBeNull()
    expect(safeUrl(null)).toBeNull()
    expect(safeUrl(undefined)).toBeNull()
    expect(safeUrl(42)).toBeNull()
  })
})
