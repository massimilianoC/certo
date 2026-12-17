export default ({ env }) => ({
  // FORK: specifica API pubblica solo se richiesta (API_DOCS_ENABLED=true), mai di default
  documentation: {
    enabled: env.bool('API_DOCS_ENABLED', false),
    config: {
      info: {
        title: 'Certo API',
        description: 'Open Badges 3.0 / Verifiable Credentials API for issuing, managing, and verifying digital credentials.',
        version: '1.0.0',
      },
    },
  },
  'users-permissions': {
    config: {
      jwtSecret: env('JWT_SECRET'),
      jwt: {
        // FORK: sessione operatore breve (era 7d); JWT_EXPIRES_IN per cambiarla
        expiresIn: env('JWT_EXPIRES_IN', '8h'),
      },
      ratelimit: {
        interval: 60000,
        max: 100,
      },
      defaultRole: 'authenticated',
      public: {
        defaultRole: 'public',
      },
      advanced: {
        unique_email: true,
        allow_register: false,
        email_confirmation: false,
        // FORK: registrazione, conferma email e reset password li legge lo store del
        // plugin, non questo file: li imposta src/bootstrap/users-permissions-settings.ts.
        email_reset_password: null,
        email_confirmation_redirection: null,
        default_role: 'authenticated',
      },
    },
  },
  upload: {
    config: {
      // Local disk by default (see docs/self-hosting.md for the uploads
      // volume this needs). Set UPLOAD_PROVIDER=s3 to use an S3-compatible
      // bucket instead - required for more than one backend replica, since
      // a local-disk PVC can't be shared across pods on different nodes
      // (see docs/kubernetes.md). Works with real AWS S3 or any
      // S3-compatible service (MinIO, Cloudflare R2, etc.) via S3_ENDPOINT/
      // S3_FORCE_PATH_STYLE - see the @strapi/provider-upload-aws-s3
      // README's own "S3 compatible services" section for why those two
      // options are what make that work.
      provider: env('UPLOAD_PROVIDER', 'local') === 's3' ? 'aws-s3' : 'local',
      providerOptions: env('UPLOAD_PROVIDER', 'local') === 's3'
        ? {
            s3Options: {
              credentials: {
                accessKeyId: env('S3_ACCESS_KEY_ID'),
                secretAccessKey: env('S3_SECRET_ACCESS_KEY'),
              },
              region: env('S3_REGION', 'us-east-1'),
              endpoint: env('S3_ENDPOINT'),
              forcePathStyle: env.bool('S3_FORCE_PATH_STYLE', false),
              params: {
                Bucket: env('S3_BUCKET'),
                ACL: env('S3_ACL', 'public-read'),
              },
            },
          }
        : {},
      actionOptions: {
        upload: {},
        uploadStream: {},
        delete: {},
      },
      sizeLimit: 10 * 1024 * 1024, // 10MB in bytes
      settings: {
        // Make uploads accessible publicly
        accessControl: true,
        public: true,
      },
    },
  },
  email: {
    config: {
      provider: 'nodemailer',
      providerOptions: {
        // Falls back to Ethereal (a disposable test inbox) for dev when SMTP_* isn't set.
        host: env('SMTP_HOST', '127.0.0.1'),
        port: env.int('SMTP_PORT', 9),
        // FORK: un relay SMTP che autorizza per IP non vuole credenziali. Con SMTP_USERNAME vuoto
        // non si passa "auth": altrimenti nodemailer tenta AUTH PLAIN senza
        // credenziali e ogni invio fallisce ("Missing credentials for PLAIN").
        ...(env('SMTP_USERNAME', '')
          ? { auth: { user: env('SMTP_USERNAME'), pass: env('SMTP_PASSWORD', '') } }
          : {}),
        // Defaults suit both Ethereal (opportunistic STARTTLS on 587) and
        // Mailhog (plain SMTP, no TLS support) without extra config.
        secure: env.bool('SMTP_SECURE', false), // true for 465, false for other ports
        requireTLS: env.bool('SMTP_REQUIRE_TLS', false), // force STARTTLS; Mailhog can't do this
        ignoreTLS: false, // Don't ignore TLS
      },
      settings: {
        defaultFrom: env('SMTP_FROM', 'noreply@localhost'),
        defaultReplyTo: env('SMTP_REPLY_TO', env('SMTP_FROM', 'noreply@localhost')),
      },
    },
  },
});
