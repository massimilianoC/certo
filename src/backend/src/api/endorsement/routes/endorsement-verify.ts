export default {
  routes: [
    {
      method: 'GET',
      path: '/endorsements/:id/verify',
      handler: 'endorsement.verifyEndorsement',
      config: {
        auth: { strategies: ['users-permissions'] }, // FORK: era auth: false (policy "solo iscritti")
      },
    },
  ],
} 