/**
 * Permission setup for Strapi v5
 * Creates and enables permissions for authenticated users
 */

// Permissions to enable for authenticated users
// FORK: niente permessi per le azioni che il portale non usa e che la policy chiude
// (scritture dirette, import, achievement in scrittura, evidenze, endorsement,
// webhook, cron manuali). Il bootstrap aggiunge e non toglie: quelli già concessi
// vanno rimossi dal CMS; src/middlewares/access-policy.ts li chiude comunque.
const AUTHENTICATED_PERMISSIONS = [
  // Profile permissions
  // FORK (F-15): niente profile.create (rotta chiusa) né azioni inesistenti
  'api::profile.profile.find',
  'api::profile.profile.findOne',
  'api::profile.profile.me',
  'api::profile.profile.findIssuedCredentials',
  'api::profile.profile.findReceivedCredentials',
  'api::profile.profile.exportMyData',
  'api::profile.profile.dashboardStats',

  // Achievement permissions
  'api::achievement.achievement.find',
  'api::achievement.achievement.findOne',
  
  // Credential permissions
  'api::credential.credential.find',
  'api::credential.credential.issue',
  'api::credential.credential.verify',
  'api::credential.credential.validate',
  'api::credential.credential.revoke',
  'api::credential.credential.export',
  'api::credential.credential.renew',
  // FORK: dettagli per l'operatore (il controller verifica la proprietà dell'emittente)
  'api::kit.kit.operator',
  // FORK: registro CSV delle proprie credenziali
  'api::kit.kit.registry',
  // FORK: impostazioni del modulo di emissione
  'api::kit.kit.settings',
  
  // Scheduled issuance permissions
  'api::scheduled-issuance.scheduled-issuance.create',
  'api::scheduled-issuance.scheduled-issuance.find',
  'api::scheduled-issuance.scheduled-issuance.cancel',

  // Evidence permissions
  
  // Endorsement permissions

  // Webhook subscription management
];

// Permissions to enable for the issuer role
const ISSUER_PERMISSIONS = [
  // Webhook subscription management

  // Credential permissions
  'api::credential.credential.find',
  'api::credential.credential.issue',
  'api::credential.credential.validate',
  'api::credential.credential.verify',
  'api::credential.credential.export',
  'api::credential.credential.revoke',
  'api::credential.credential.renew',
  'api::profile.profile.find',
  'api::profile.profile.findOne',
  'api::profile.profile.me',
  'api::profile.profile.findIssuedCredentials',
  'api::profile.profile.findReceivedCredentials',
  'api::profile.profile.exportMyData',
  'api::profile.profile.dashboardStats',

  // Achievement permissions
  'api::achievement.achievement.find',
  'api::achievement.achievement.findOne',
];

// Permissions to enable for the reviewer role: read/verify everything,
// no create/update/delete.
const REVIEWER_PERMISSIONS = [
  'api::profile.profile.find',
  'api::profile.profile.findOne',

  'api::achievement.achievement.find',
  'api::achievement.achievement.findOne',

  'api::credential.credential.find',
  'api::credential.credential.verify',
  'api::credential.credential.validate',

];

// Permissions to enable for the viewer role: read-only, narrower than
// reviewer (no evidence, no verify beyond what's already public).
const VIEWER_PERMISSIONS = [
  'api::profile.profile.find',
  'api::profile.profile.findOne',

  'api::achievement.achievement.find',
  'api::achievement.achievement.findOne',

  'api::credential.credential.find',
];

// Permissions to enable for public users
// FORK: policy "solo iscritti": il ruolo Public serve solo alla validazione in
// lettura (più login e recupero password, permessi del plugin users-permissions). Il bootstrap aggiunge e non toglie: i permessi già concessi nel DB
// vanno rimossi dal CMS (Impostazioni > Ruoli > Public). Le rotte non elencate
// sono comunque chiuse da src/middlewares/access-policy.ts.
const PUBLIC_PERMISSIONS = [
  'api::credential.credential.verify',
  'api::credential.credential.validate',
];

/**
 * Setup permissions for a specific role
 */
async function setupRolePermissions(strapi: any, roleType: string, permissions: string[]): Promise<void> {
  strapi.log.info(`[Permissions] Setting up ${roleType} permissions...`);
  
  // Get the role
  const role = await strapi
    .query('plugin::users-permissions.role')
    .findOne({ where: { type: roleType } });

  if (!role) {
    strapi.log.error(`[Permissions] ${roleType} role not found`);
    return;
  }

  // FORK (F-15): una riga di permesso per ruolo, creata con il query engine. Prima si
  // cercava solo per action e si collegava la stessa riga a più ruoli con SQL diretto:
  // togliendo un permesso a un ruolo dal CMS lo perdevano anche gli altri (incidente
  // del 2026-11-20). Il bootstrap non cancella nulla.
  let created = 0;

  for (const action of permissions) {
    try {
      const existing = await strapi.db.query('plugin::users-permissions.permission').findOne({
        where: { action, role: { id: role.id } },
      });
      if (!existing) {
        await strapi.db.query('plugin::users-permissions.permission').create({ data: { action, role: role.id } });
        created++;
      }
    } catch (error) {
      strapi.log.warn(`[Permissions] Could not set ${action}: ${error instanceof Error ? error.message : error}`);
    }
  }

  strapi.log.info(`[Permissions] ${roleType}: ${created} permessi aggiunti`);
}

/**
 * Main permission setup function
 */
export async function setupPermissions(strapi: any): Promise<void> {
  strapi.log.info('[Permissions] Starting permission setup...');
  
  try {
    // Setup authenticated permissions
    await setupRolePermissions(strapi, 'authenticated', AUTHENTICATED_PERMISSIONS);

    // Setup public permissions
    await setupRolePermissions(strapi, 'public', PUBLIC_PERMISSIONS);

    // Setup issuer permissions (no-ops with a log message if no 'issuer' role exists yet)
    await setupRolePermissions(strapi, 'issuer', ISSUER_PERMISSIONS);

    // Reviewer/viewer: same no-op-until-the-role-exists caveat as issuer -
    // these lists are inert until an admin creates matching roles in the
    // admin panel (Settings > Users & Permissions > Roles). See
    // docs/known-issues-and-dev-notes.md and docs/security.md.
    await setupRolePermissions(strapi, 'reviewer', REVIEWER_PERMISSIONS);
    await setupRolePermissions(strapi, 'viewer', VIEWER_PERMISSIONS);

    strapi.log.info('[Permissions] Permission setup complete');
  } catch (error) {
    strapi.log.error(`[Permissions] Error setting up permissions: ${error instanceof Error ? error.message : error}`);
  }
}

export default setupPermissions;
