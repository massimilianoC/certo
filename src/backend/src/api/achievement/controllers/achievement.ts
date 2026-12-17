/**
 * achievement controller
 */

import { factories } from '@strapi/strapi'
import { achievementsCreatedTotal } from '../../../monitoring/metrics'

interface Achievement {
  id: any
  name: string
  description: string
  credentials?: any[]
  image?: any
  creator?: any
  tags?: any
}

// FORK: letture limitate agli achievement dei propri profili, con relazioni fisse.
// Con populate/filters dal client (upstream: populate=*) la lista portava con sé
// tutte le credenziali collegate (email dei destinatari) e il profilo completo
// del creatore (email, telefono, owner).
const ACHIEVEMENT_POPULATE = {
  image: true,
  criteria: true,
  alignment: true,
  skills: true,
  creator: { fields: ['name', 'url', 'profileType'] },
} as const

export default factories.createCoreController('api::achievement.achievement', ({ strapi }) => ({
  async find(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('You must be logged in')
    const profileIds = await strapi.service('api::profile.multi-tenancy').getUserProfileIds(ctx.state.user.id)
    const items = profileIds.length === 0 ? [] : await strapi.entityService.findMany('api::achievement.achievement', {
      filters: { creator: { id: { $in: profileIds } } } as any,
      populate: ACHIEVEMENT_POPULATE as any,
      sort: { createdAt: 'desc' } as any,
    })
    const list = (items as any[]) || []
    return { data: list, meta: { pagination: { page: 1, pageSize: list.length, pageCount: 1, total: list.length } } }
  },

  async findOne(ctx) {
    if (!ctx.state.user) return ctx.unauthorized('You must be logged in')
    const { id } = ctx.params
    const row: any = /^\d+$/.test(String(id))
      ? { id: Number(id) }
      : await strapi.db.query('api::achievement.achievement').findOne({ where: { documentId: id }, select: ['id'] })
    const allowed = row?.id && await strapi.service('api::profile.multi-tenancy').userCanAccessAchievement(ctx.state.user.id, row.id)
    if (!allowed) return ctx.notFound('Achievement not found')
    const item = await strapi.entityService.findOne('api::achievement.achievement', row.id, { populate: ACHIEVEMENT_POPULATE as any })
    if (!item) return ctx.notFound('Achievement not found')
    return { data: item }
  },

  // Custom controller method to handle creation with empty tags
  async create(ctx) {
    try {
      // Get the data from the request body
      const { data } = ctx.request.body;
      
      // Handle empty tags
      if (data.tags === '' || data.tags === undefined || data.tags === null) {
        data.tags = [];
      }
      
      // Use the core controller's create which enforces Strapi RBAC
      const response = await super.create(ctx);
      const entity = response.data ?? response;

      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'achievement.create',
        entityType: 'achievement',
        entityId: entity.id,
        actorId: ctx.state.user?.id,
        metadata: { name: entity.name },
      })
      achievementsCreatedTotal.inc()

      await strapi.service('api::webhook-subscription.dispatch').dispatch('achievement.created', {
        achievementId: entity.id,
        name: entity.name,
        actorId: ctx.state.user?.id,
      })

      // Return the created entity
      return response;
    } catch (error) {
      console.error('Error creating achievement:', error);
      return ctx.badRequest('Failed to create achievement', { error: error.message });
    }
  },
  
  // Custom method for public creation of achievements
  async createAchievement(ctx) {
    try {
      // Get the data from the request body
      const { data } = ctx.request.body;
      
      // Handle empty tags by ensuring it's a valid JSON array
      if (data.tags === '' || data.tags === undefined || data.tags === null) {
        data.tags = [];
      }
      
      // Use the core controller's create which enforces Strapi RBAC
      const response = await super.create(ctx);
      const achievement = response.data ?? response;

      const auditLog = strapi.service('api::audit-log-entry.audit-log')
      await auditLog.record({
        action: 'achievement.create',
        entityType: 'achievement',
        entityId: achievement.id,
        actorId: ctx.state.user?.id,
        metadata: { name: achievement.name },
      })
      achievementsCreatedTotal.inc()

      await strapi.service('api::webhook-subscription.dispatch').dispatch('achievement.created', {
        achievementId: achievement.id,
        name: achievement.name,
        actorId: ctx.state.user?.id,
      })
      
      return response;
    } catch (error) {
      console.error('Error in createAchievement:', error);
      return ctx.badRequest('Failed to create achievement', { error: error.toString() });
    }
  },
  
  // Custom method to find achievement with credentials
  async findWithCredentials(ctx) {
    try {
      const { id } = ctx.params
      
      const achievement = await strapi.entityService.findOne('api::achievement.achievement', id, {
        status: 'published',
        populate: ['credentials', 'credentials.recipient', 'image', 'creator']
      }) as Achievement
      
      if (!achievement) {
        return ctx.notFound('Achievement not found')
      }
      
      return { data: achievement }
    } catch (err) {
      console.error('Error fetching achievement:', err) // FORK (F-18): dettaglio nel log, non nella risposta
      ctx.badRequest('Error fetching achievement')
    }
  },
  
  // Custom method to find achievements by creator id
  async findByCreator(ctx) {
    try {
      const { creatorId } = ctx.params
      if (!creatorId) {
        return ctx.badRequest('Missing creatorId parameter')
      }
      const achievements = await strapi.entityService.findMany('api::achievement.achievement', {
        status: 'published',
        filters: { creator: { id: creatorId } },
        populate: '*',
      })
      return { data: achievements }
    } catch (err) {
      console.error('Error fetching achievements by creator:', err) // FORK (F-18)
      ctx.badRequest('Error fetching achievements by creator')
    }
  }
})) 