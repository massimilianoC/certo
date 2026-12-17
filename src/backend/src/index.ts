import type { Core } from '@strapi/strapi';
import { seedDevelopmentData } from './bootstrap/seed-data';
import { setupPermissions } from './bootstrap/permissions-setup';
import { enforceUsersPermissionsSettings } from './bootstrap/users-permissions-settings'; // FORK
import { warnIfDefaultAdminCredentials } from './bootstrap/default-credentials-warning';
import { registerMonitoringRoutes } from './monitoring/routes';
import { createEventBus } from './utils/event-bus';
import { publishRevocationList } from './openbadges/ob3/revocation'; // FORK
import { archiveDir, reconcileArchive } from './openbadges/archive/archive'; // FORK: archivio di processo
import { registerCmsAudit } from './openbadges/audit/audit'; // FORK: registro delle modifiche dal CMS

/**
 * Main entry point for the Strapi application
 */

export default {
  /**
   * An asynchronous register function that runs before
   * your application is initialized.
   *
   * This gives you an opportunity to extend code.
   */
  register({ strapi }) {
    // Must happen here, not in bootstrap(): Strapi finalizes routing
    // (server.initRouting()) partway through its own bootstrap(), before
    // this app's bootstrap({ strapi }) hook runs - see monitoring/routes.ts.
    registerMonitoringRoutes(strapi);
  },

  /**
   * An asynchronous bootstrap function that runs before
   * your application gets started.
   *
   * This gives you an opportunity to set up your data model,
   * run jobs, or perform some special logic.
   */
  async bootstrap({ strapi }) {
    // FORK: allinea la 1EdTechRevocationList pubblica al database all'avvio.
    // Senza configurazione OB3 si segnala e si prosegue (l'emissione fallirà comunque).
    try {
      const list = await publishRevocationList(strapi);
      strapi.log.info(`[ob3] lista di revoca pubblicata: ${list.revokedCredentials.length} revocate`);
    } catch (error: any) {
      strapi.log.error(`[ob3] lista di revoca non pubblicata: ${error.message}`);
    }

    // Initialize event bus (in-memory by default, Redis can be configured via EVENT_BUS_PROVIDER=redis)
    const eventBus = await createEventBus({
      provider: process.env.EVENT_BUS_PROVIDER as 'memory' | 'redis' | undefined,
    });

    // Attach to strapi singleton for access from services
    (strapi as any).eventBus = eventBus;

    // Subscribe webhook dispatcher to all domain events
    const setupWebhookConsumer = async () => {
      const webhookDispatcher = strapi.service('api::webhook-subscription.dispatch');
      const webhookEvents = [
        'credential.created',
        'credential.issued',
        'credential.updated',
        'credential.expired',
        'credential.revoked',
        'credential.renewed',
        'credential.deleted',
        'badge.created',
        'badge.updated',
        'badge.deleted',
        'issuer.created',
        'issuer.updated',
        'achievement.created',
      ];

      for (const eventName of webhookEvents) {
        eventBus.subscribe(eventName, async (event) => {
          try {
            await webhookDispatcher.dispatchEvent(eventName, event.data);
          } catch (error: any) {
            strapi.log.error(`[event-bus] webhook dispatch failed for ${eventName}:`, error.message);
            throw error; // Re-throw so event bus retries
          }
        });
      }

      // Start the consumer (processes events from queue/stream)
      await eventBus.startConsumer();
      strapi.log.info('[event-bus] webhook consumer started');
    };

    try {
      await setupWebhookConsumer();
    } catch (error: any) {
      strapi.log.error('[bootstrap] event bus setup failed:', error.message);
    }

    // Seed development data (only creates data if it doesn't exist)
    // FORK: le modifiche fatte dal CMS finiscono nel registro delle azioni.
    registerCmsAudit(strapi);

    // FORK deployment: seed is never executed.

    // Setup all permissions (public, authenticated roles)
    await setupPermissions(strapi);
    // FORK: registrazione chiusa e reset password davvero configurati (lo store prevale su plugins.ts)
    await enforceUsersPermissionsSettings(strapi);

    // Warn on every boot if the default admin credentials are still active,
    // regardless of environment (see bootstrap/default-credentials-warning.ts)
    await warnIfDefaultAdminCredentials(strapi);

    // Schedule daily credential expiration scan.
    // Run once at startup (30s delay to let Strapi fully settle) and then every 24h.
    const runExpirationCheck = async () => {
      try {
        const scanner = strapi.service('api::credential.expiration-scanner');
        await scanner.runDailyCheck();
      } catch (err: any) {
        strapi.log.error('[bootstrap] Expiration scanner error:', { error: err.message });
      }
    };

    setTimeout(runExpirationCheck, 30_000);
    setInterval(runExpirationCheck, 24 * 60 * 60 * 1000);

    // Schedule daily check for pending scheduled issuances.
    // Runs on startup (30s delay) then every 24h — processes any issuances due today.
    const runScheduledIssuanceCheck = async () => {
      try {
        const scanner = strapi.service('api::scheduled-issuance.scheduled-issuance-scanner');
        await scanner.runDailyCheck();
      } catch (err: any) {
        strapi.log.error('[bootstrap] Scheduled issuance scanner error:', { error: err.message });
      }
    };

    setTimeout(runScheduledIssuanceCheck, 35_000);
    setInterval(runScheduledIssuanceCheck, 24 * 60 * 60 * 1000);

    // FORK: archivio di processo (OB3_ARCHIVE_DIR). Recupero dei pacchetti mancanti
    // all'avvio e ogni 6 ore: copre gli errori di scrittura e le credenziali già emesse.
    if (archiveDir()) {
      const runArchiveReconcile = async () => {
        try {
          const out = await reconcileArchive(strapi);
          if (out.created || out.failed) strapi.log.info(`[ob3-archive] recupero: ${out.created} pacchetti creati, ${out.failed} non riusciti su ${out.checked} credenziali`);
        } catch (err: any) {
          strapi.log.error(`[ob3-archive] recupero non riuscito: ${err.message}`);
        }
      };
      setTimeout(runArchiveReconcile, 40_000);
      setInterval(runArchiveReconcile, 6 * 60 * 60 * 1000);
    }
  },
};
