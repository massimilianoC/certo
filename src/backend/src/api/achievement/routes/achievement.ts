/**
 * achievement router
 */

import { factories } from '@strapi/strapi'

// FORK: upstream dichiarava find/findOne/create/update/delete con auth: false
// (scritture anonime). Ora valgono autenticazione e permessi di ruolo; le
// scritture via API sono chiuse anche da src/middlewares/access-policy.ts:
// gli achievement si gestiscono dal CMS.
export default factories.createCoreRouter('api::achievement.achievement', {
  only: ['find', 'findOne'],
})
