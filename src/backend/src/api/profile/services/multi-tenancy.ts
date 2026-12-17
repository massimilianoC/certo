/**
 * Multi-tenancy service
 *
 * Provides utilities for enforcing data isolation based on user ownership
 * Scopes queries to the authenticated user's owned profiles and related data
 */

export default () => ({
  /**
   * Get all profiles accessible to a user.
   * - Profiles owned by the user (owner.id = userId)
   * FORK: i profili senza owner non sono più accessibili a tutti (policy "solo
   * proprietario", docs/sicurezza-privacy.md): vanno assegnati dal CMS.
   */
  async getUserProfiles(userId: number) {
    return strapi.entityService.findMany('api::profile.profile', {
      filters: { owner: { id: userId } } as any,
    });
  },

  /**
   * Get profile IDs owned by a user for use in subqueries
   */
  async getUserProfileIds(userId: number) {
    const profiles = await this.getUserProfiles(userId);
    return profiles.map((p: any) => p.id);
  },

  /**
   * Get all achievements created by user's profiles
   */
  async getUserAchievements(userId: number, filters?: any) {
    const profileIds = await this.getUserProfileIds(userId);

    return strapi.entityService.findMany('api::achievement.achievement', {
      filters: {
        ...filters,
        creator: { id: { $in: profileIds } },
      } as any,
    });
  },

  /**
   * Get all credentials issued by user's profiles or received by user's profiles
   * Filters by both issuer and recipient for complete visibility
   */
  async getUserCredentials(userId: number, filters?: any) {
    const profileIds = await this.getUserProfileIds(userId);
    // FORK: i profili destinatario nascono senza owner; contarli come "dell'utente"
    // mostrava a ogni operatore tutte le credenziali. Per il destinatario vale
    // solo la proprietà effettiva.
    const ownedIds = ((await strapi.entityService.findMany('api::profile.profile', {
      filters: { owner: { id: userId } } as any,
    })) as any[]).map((p: any) => p.id);

    return strapi.entityService.findMany('api::credential.credential', {
      filters: {
        ...filters,
        $or: [
          { issuer: { id: { $in: profileIds } } },
          { recipient: { id: { $in: ownedIds } } },
        ],
      } as any,
      populate: ['achievement', 'issuer', 'recipient'] as any,
    });
  },

  /**
   * Check if a user can access a profile.
   * Returns true if the user owns it, or if the profile has no owner (legacy resource).
   */
  async userOwnsProfile(userId: number, profileId: number): Promise<boolean> {
    if (!userId || !profileId) return false; // FORK: senza id non si cerca (findOne(undefined) è ambiguo)
    // FORK: senza populate la relazione owner non viene letta e il controllo
    // passava sempre ("nessun proprietario" = accesso per tutti).
    const profile = (await strapi.entityService.findOne('api::profile.profile', profileId, {
      populate: ['owner'],
    } as any)) as any;
    if (!profile) return false;
    // FORK: un profilo senza owner non appartiene a nessuno (prima: accessibile a tutti)
    return !!profile.owner && profile.owner.id === userId;
  },

  /**
   * Check if a user can access a credential (owns issuer or recipient profile, or those profiles are unowned).
   * A profile with no owner is a legacy resource accessible to any authenticated user.
   */
  async userCanAccessCredential(userId: number, credentialId: number): Promise<boolean> {
    // FORK: populate annidato di owner (prima non veniva letto e l'accesso era sempre concesso).
    const credential = (await strapi.entityService.findOne('api::credential.credential', credentialId, {
      populate: { issuer: { populate: ['owner'] }, recipient: { populate: ['owner'] } },
    } as any)) as any;

    if (!credential) return false;

    // FORK: emittente senza owner = nessun accesso (prima: accessibile a tutti)
    const issuerAccessible = !!credential.issuer?.owner && credential.issuer.owner.id === userId;
    // FORK: i profili destinatario sono creati all'emissione senza proprietario;
    // un destinatario senza owner non deve aprire la credenziale a ogni utente.
    const recipientAccessible = !!credential.recipient?.owner && credential.recipient.owner.id === userId;

    return issuerAccessible || recipientAccessible;
  },

  /**
   * Check if a user can access an achievement (owns creator profile, or creator has no owner).
   * A creator profile with no owner is a legacy resource accessible to any authenticated user.
   */
  async userCanAccessAchievement(userId: number, achievementId: number): Promise<boolean> {
    // FORK: populate annidato di owner (prima non veniva letto e l'accesso era sempre concesso).
    const achievement = (await strapi.entityService.findOne('api::achievement.achievement', achievementId, {
      populate: { creator: { populate: ['owner'] } },
    } as any)) as any;

    if (!achievement) return false;

    // FORK: creatore senza owner = nessun accesso (prima: accessibile a tutti)
    return !!achievement.creator?.owner && achievement.creator.owner.id === userId;
  },

  /**
   * Get all evidence for a user's credentials
   */
  async getUserEvidence(userId: number) {
    const credentials = await this.getUserCredentials(userId);
    const credentialIds = credentials.map((c: any) => c.id);

    if (credentialIds.length === 0) {
      return [];
    }

    return strapi.entityService.findMany('api::evidence.evidence', {
      filters: { credential: { id: { $in: credentialIds } } } as any,
    });
  },
});
