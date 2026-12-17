export default {
  routes: [
    {
      method: 'GET',
      path: '/credentials/:credentialId/status',
      handler: 'revocation-list.checkStatus',
      config: {
        auth: { strategies: ['users-permissions'] }, // FORK: era auth: false (policy "solo iscritti")
      },
    },
  ],
} 