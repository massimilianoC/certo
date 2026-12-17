/**
 * Rate limiting & brute-force protection middleware.
 *
 * Protects authentication endpoints (and other high-risk paths) from
 * brute-force and credential-stuffing attacks by limiting requests per
 * IP address within a sliding time window.
 *
 * In-memory only (per-instance). For multi-instance/single-process
 * horizontal scaling (Phase 6), replace the Map with a Redis-backed
 * store — the interface stays the same.
 *
 * Config (env):
 *   RATE_LIMIT_WINDOW_MS  — window length in milliseconds (default 15 min)
 *   RATE_LIMIT_MAX        — max requests per window per IP (default 50)
 *   RATE_LIMIT_WHITELIST  — comma-separated IPs to exempt (e.g. monitoring IPs)
 *   RATE_LIMIT_PUBLIC_MAX — FORK: limite per gli endpoint pubblici costosi (default 120)
 *   RATE_LIMIT_TRUSTED_PROXIES — FORK: proxy fidati davanti al backend (default 1)
 */
import type { Context, Next } from 'koa';
import { canonicalPath } from './access-policy';

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitEntry>();

// Default: 15-minute window, 50 requests per window per IP for auth paths.
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_REQUESTS = 50;

// Auth endpoints are sensitive and get a tighter default limit.
const AUTH_PATHS = [
  '/api/auth/local',
  '/api/auth/local/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/email-confirmation',
  '/api/auth/send-email-confirmation',
];

// FORK: endpoint pubblici costosi (verifica di file, generazione di PDF firmato e
// ZIP, validate con risoluzione did:web): limite proprio, per IP e per gruppo.
const PUBLIC_HEAVY: Array<[string, RegExp]> = [
  ['ob3-verify', /^\/api\/ob3\/verify$/],
  ['ob3-kit', /^\/api\/ob3\/credentials\/[^/]+\/[^/]+$/],
  ['validate', /^\/api\/credentials\/validate$/],
  ['verify', /^\/api\/credentials\/[^/]+\/verify$/],
];

/**
 * FORK: IP del client. X-Forwarded-For si legge da destra: il primo valore è
 * scritto dal client e si falsifica; l'ultimo lo aggiunge il proxy più vicino.
 * RATE_LIMIT_TRUSTED_PROXIES = numero di proxy fidati davanti al backend
 * (predefinito 1; 0 = ignora l'header e usa l'IP della connessione).
 */
function isLoopback(ip?: string): boolean {
  return !!ip && (ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.'));
}

export function getClientIp(ctx: Context): string {
  const hops = Math.max(0, parseInt(process.env.RATE_LIMIT_TRUSTED_PROXIES ?? '1', 10) || 0);
  const forwarded = ctx.request.header['x-forwarded-for'];
  if (hops > 0 && forwarded) {
    const list = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded).split(',').map((s) => s.trim()).filter(Boolean);
    const candidate = list[Math.max(0, list.length - hops)];
    if (candidate) return candidate;
  }
  return ctx.request.ip || ctx.ip || 'unknown';
}

function cleanup(now: number) {
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt <= now) {
      store.delete(key);
    }
  }
}

export default (config: any = {}, { strapi }: { strapi: any }) => {
  const windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS || '', 10) || DEFAULT_WINDOW_MS;
  const maxRequests = parseInt(process.env.RATE_LIMIT_MAX || '', 10) || DEFAULT_MAX_REQUESTS;
  const whitelist = new Set(
    (process.env.RATE_LIMIT_WHITELIST || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const publicMax = parseInt(process.env.RATE_LIMIT_PUBLIC_MAX || '', 10) || 120;

  return async (ctx: Context, next: Next) => {
    // FORK: stessa forma canonica dell'access-policy ("/API/auth/local/" = "/api/auth/local")
    const path = canonicalPath(ctx.request.path);

    // Only apply rate limiting to auth endpoints by default.
    // Can be extended with RATE_LIMIT_PATHS env var (comma-separated).
    const extraPaths = (process.env.RATE_LIMIT_PATHS || '').split(',').map((s) => canonicalPath(s.trim())).filter((s) => s !== '/');
    const heavy = PUBLIC_HEAVY.find(([, re]) => re.test(path));
    const isSensitivePath = AUTH_PATHS.includes(path) || extraPaths.includes(path) || !!heavy;

    if (!isSensitivePath) {
      return next();
    }
    const limit = heavy ? publicMax : maxRequests;
    const bucket = heavy ? heavy[0] : path;

    // FORK: chiamate del frontend lato server sulla stessa macchina (loopback, senza
    // X-Forwarded-For): non sono un visitatore, contarle farebbe un tetto unico per tutti.
    if (!ctx.request.header['x-forwarded-for'] && isLoopback(ctx.request.ip || ctx.ip)) {
      return next();
    }
    const ip = getClientIp(ctx);

    // Whitelisted IPs (e.g. monitoring/health checks) are exempt.
    if (whitelist.has(ip)) {
      return next();
    }

    const now = Date.now();
    cleanup(now);

    const key = `${ip}:${bucket}`;
    const entry = store.get(key);

    if (!entry || entry.resetAt <= now) {
      store.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      if (entry.count >= limit) {
        const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
        ctx.set('Retry-After', String(retryAfter));
        ctx.status = 429;
        ctx.body = {
          statusCode: 429,
          error: 'Too Many Requests',
          message: `Rate limit exceeded. Try again in ${retryAfter} seconds.`,
        };
        return;
      }
      entry.count += 1;
    }

    // Add rate limit headers.
    const current = store.get(key);
    if (current) {
      ctx.set('X-RateLimit-Limit', String(limit));
      ctx.set('X-RateLimit-Remaining', String(Math.max(0, limit - current.count)));
      ctx.set('X-RateLimit-Reset', String(Math.ceil(current.resetAt / 1000)));
    }

    await next();
  };
};