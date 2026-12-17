/**
 * scheduled-issuance controller
 */
import { factories } from '@strapi/strapi';

export default factories.createCoreController('api::scheduled-issuance.scheduled-issuance' as any, ({ strapi }) => ({

  /**
   * Schedule a credential for future issuance.
   */
  async create(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('You must be logged in');

    const { achievementId, recipientEmail, recipientName, scheduledDate, expirationDate, note } = ctx.request.body?.data ?? {};

    if (!achievementId) return ctx.badRequest('achievementId is required');
    if (!recipientEmail) return ctx.badRequest('recipientEmail is required');
    if (!scheduledDate) return ctx.badRequest('scheduledDate is required');

    const parsed = new Date(scheduledDate);
    if (isNaN(parsed.getTime())) return ctx.badRequest('scheduledDate must be a valid date');
    if (parsed <= new Date()) return ctx.badRequest('scheduledDate must be in the future');

    const achievement = await strapi.entityService.findOne('api::achievement.achievement', achievementId);
    if (!achievement) return ctx.notFound('Achievement not found');
    // FORK: si programma solo per achievement dei propri profili (lo scanner poi firma a nome dell'emittente)
    const canUse = await strapi.service('api::profile.multi-tenancy').userCanAccessAchievement(ctx.state.user.id, Number(achievementId));
    if (!canUse) return ctx.forbidden('Not your achievement');

    const item = await strapi.entityService.create('api::scheduled-issuance.scheduled-issuance' as any, {
      data: {
        status: 'pending',
        achievementId,
        recipientEmail,
        recipientName: recipientName ?? null,
        scheduledDate: parsed,
        expirationDate: expirationDate ? new Date(expirationDate) : null,
        note: note ?? null,
        scheduledById: ctx.state.user.id,
        scheduledByEmail: ctx.state.user.email,
      } as any,
    });

    strapi.log.info(`[scheduled-issuance] Scheduled #${item.id} on ${parsed.toISOString()}`); // FORK (F-14): senza email
    return { data: item };
  },

  /**
   * List scheduled issuances. FORK: everyone sees only their own (upstream:
   * any issuer saw all, with other tenants' recipient emails).
   */
  async find(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('You must be logged in');

    const filters: any = { scheduledById: ctx.state.user.id };
    if (typeof ctx.query.status === 'string') filters.status = ctx.query.status;

    const items = await strapi.entityService.findMany('api::scheduled-issuance.scheduled-issuance' as any, {
      filters,
      sort: { scheduledDate: 'asc' },
    });

    return { data: items };
  },

  /**
   * Cancel a pending scheduled issuance.
   */
  async cancel(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('You must be logged in');

    const { id } = ctx.params;
    const { cancelReason } = ctx.request.body ?? {};

    const item = await strapi.entityService.findOne('api::scheduled-issuance.scheduled-issuance' as any, id) as any;
    if (!item) return ctx.notFound('Scheduled issuance not found');
    if (item.status !== 'pending') return ctx.badRequest(`Cannot cancel — status is already '${item.status}'`);

    // FORK: solo chi l'ha programmata (upstream: anche qualunque emittente)
    if (item.scheduledById !== ctx.state.user.id) {
      return ctx.forbidden('You can only cancel your own scheduled issuances');
    }

    await strapi.entityService.update('api::scheduled-issuance.scheduled-issuance' as any, id, {
      data: { status: 'cancelled', cancelReason: cancelReason ?? null } as any,
    });

    return { data: { status: 'cancelled' } };
  },

  /**
   * Manually trigger the scheduled-issuance daily check (admin/issuer only).
   */
  async runCheck(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('You must be logged in');

    const scanner = strapi.service('api::scheduled-issuance.scheduled-issuance-scanner');
    const result = await scanner.runDailyCheck();
    return { data: result };
  },
}));
