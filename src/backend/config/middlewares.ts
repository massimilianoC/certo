// Origins allowed in addition to the defaults below - a comma-separated list,
// e.g. CORS_ALLOWED_ORIGINS=https://badges.example.org,https://api.badges.example.org
// so self-hosters can deploy on their own domain without editing source.
// FORK: in produzione nessuna origine predefinita: le origini dell'installazione
// vanno in CORS_ALLOWED_ORIGINS. In sviluppo solo il frontend e il backend locali.
const DEFAULT_ALLOWED_ORIGINS = process.env.NODE_ENV === 'production'
  ? []
  : ['http://localhost:3000', 'http://localhost:1337'];

export default ({ env }) => {
  const extraAllowedOrigins = env
    .array('CORS_ALLOWED_ORIGINS', [])
    .map((origin: string) => origin.trim())
    .filter(Boolean);

  const isAllowedOrigin = (origin: string) =>
    DEFAULT_ALLOWED_ORIGINS.includes(origin) ||
    extraAllowedOrigins.includes(origin);

  return [
    // Rewrites /api/v1/* to /api/* before anything else sees the path -
    // see src/middlewares/api-version-alias.ts.
    'global::api-version-alias',
    // Next, so its AsyncLocalStorage context covers the entire request
    // lifecycle - including whatever strapi::errors catches. See
    // src/middlewares/request-id.ts and config/logger.ts.
    'global::request-id',
    // Rate limiting & brute-force protection on auth endpoints.
    // See src/middlewares/rate-limit.ts.
    'global::rate-limit',
    'strapi::errors',
    {
      name: 'strapi::security',
      config: {
        contentSecurityPolicy: {
          useDefaults: true,
          directives: {
            'connect-src': ["'self'", 'https:', 'http:'],
            'img-src': ["'self'", 'data:', 'blob:', 'market-assets.strapi.io', 'res.cloudinary.com', 'localhost:1337', '*'],
            'media-src': ["'self'", 'data:', 'blob:', 'market-assets.strapi.io', 'res.cloudinary.com', 'localhost:1337', '*'],
            upgradeInsecureRequests: null,
          },
        },
      },
    },
    {
      name: 'strapi::cors',
      config: {
        origin: (ctx) => {
          const origin = ctx.request.header.origin
          // '' (not false) is the sentinel @strapi/core's cors middleware
          // expects for "no match" - it does `originList.split(',')`
          // unconditionally on whatever this returns, so returning false
          // throws `originList.split is not a function` on every request
          // from a non-whitelisted origin.
          if (!origin || !isAllowedOrigin(origin)) return ''
          return origin
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
        headers: ['Content-Type', 'Authorization', 'Origin', 'Accept'],
        keepHeaderOnError: true,
        credentials: true,
      }
    },
    // FORK: policy "solo iscritti" (src/middlewares/access-policy.ts). Dopo strapi::cors,
    // così anche i 401/404 della policy hanno gli header CORS.
    'global::access-policy',
    'strapi::poweredBy',
    'strapi::logger',
    'strapi::query',
    // FORK: limiti espliciti (default Strapi: 200 MB per file). Sotto /api solo
    // /api/ob3/verify accetta file (access-policy rifiuta il multipart altrove), fino a 15 MB.
    {
      name: 'strapi::body',
      config: {
        jsonLimit: '1mb',
        formLimit: '1mb',
        textLimit: '1mb',
        formidable: { maxFileSize: 15 * 1024 * 1024 },
      },
    },
    // FORK (F-03): cancella a fine richiesta ogni file temporaneo, qualunque sia il campo.
    'global::upload-cleanup',
    // FORK: registro degli accessi (login, recupero e cambio password) con esito e IP.
    'global::auth-audit',
    'strapi::session',
    'strapi::favicon',
    'strapi::public',
  ];
};
