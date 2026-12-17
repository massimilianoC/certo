/**
 * Custom achievement routes
 */

export default {
  routes: [
    {
      method: 'GET',
      path: '/achievements/:id/credentials',
      handler: 'achievement.findWithCredentials',
      config: {
        auth: { strategies: ['users-permissions'] }, // FORK: era auth: false (policy "solo iscritti")
      },
    },
    {
      method: 'GET',
      path: '/achievements/creator/:creatorId',
      handler: 'achievement.findByCreator',
      config: {
        auth: { strategies: ['users-permissions'] }, // FORK: era auth: false (policy "solo iscritti")
      },
    },
  ],
} 