/**
 * FORK (F-03): cancella a fine richiesta tutti i file temporanei scritti da
 * strapi::body, per ogni nome di campo e anche negli array. Strapi cancella da solo
 * solo quelli del campo `files`. Va registrato subito dopo strapi::body.
 */
import { promises as fs } from 'node:fs'
import type { Context, Next } from 'koa'

export function uploadedPaths(files: unknown): string[] {
  const out: string[] = []
  const visit = (value: any) => {
    if (!value) return
    if (Array.isArray(value)) return value.forEach(visit)
    if (typeof value !== 'object') return
    const p = value.filepath ?? value.path
    if (typeof p === 'string' && p) out.push(p)
  }
  if (files && typeof files === 'object') Object.values(files as Record<string, unknown>).forEach(visit)
  return out
}

export default () => {
  return async (ctx: Context, next: Next) => {
    try {
      await next()
    } finally {
      const paths = uploadedPaths((ctx.request as any).files)
      await Promise.all(paths.map((p) => fs.unlink(p).catch(() => undefined)))
    }
  }
}
