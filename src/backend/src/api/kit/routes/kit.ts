/**
 * FORK: kit della credenziale e verifica di file. Pubblici come la verifica
 * (per urn:uuid: lo impone src/middlewares/access-policy.ts).
 */
export default {
  routes: [
    {
      // FORK: dettagli per l'operatore (email del destinatario, esito invio), solo proprietario.
      // Va prima di /:id/:file: altrimenti "operator" veniva preso come nome di file (404).
      method: 'GET',
      path: '/ob3/credentials/:id/operator',
      handler: 'kit.operator',
      config: { auth: { strategies: ['users-permissions'] }, policies: [] },
    },
    {
      // FORK: registro CSV delle credenziali emesse dai profili dell'operatore
      method: 'GET',
      path: '/ob3/registry.csv',
      handler: 'kit.registry',
      config: { auth: { strategies: ['users-permissions'] }, policies: [] },
    },
    {
      // FORK: impostazioni del modulo di emissione (identificativo personale)
      method: 'GET',
      path: '/ob3/settings',
      handler: 'kit.settings',
      config: { auth: { strategies: ['users-permissions'] }, policies: [] },
    },
    {
      method: 'GET',
      path: '/ob3/credentials/:id/:file',
      handler: 'kit.file',
      config: { auth: false, policies: [] },
    },
    {
      method: 'POST',
      path: '/ob3/verify',
      handler: 'kit.verify',
      config: { auth: false, policies: [] },
    },
  ],
}
