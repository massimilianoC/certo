/**
 * Custom route for creating achievements with proper tag handling
 */

export default {
  routes: [
    {
      method: 'POST',
      path: '/achievements/create',
      handler: 'achievement.createAchievement',
      config: {
        auth: { strategies: ['users-permissions'] }, // FORK: era auth: false (policy "solo iscritti")
      },
    },
  ],
} 