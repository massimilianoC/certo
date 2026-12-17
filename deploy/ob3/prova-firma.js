// Prova della chiave di firma OB3 senza toccare il database: costruisce e firma una
// credenziale di prova con la configurazione del servizio, poi la verifica come farebbe
// un terzo (did:web risolto via HTTPS, lista di revoca). Non salva e non invia nulla.
// Uso, nella cartella src/backend della release con l'ambiente del servizio:
//   node prova-firma.js
const path = require('node:path')
const d = (m) => require(path.join(process.cwd(), 'dist/src/openbadges/ob3', m))
const { loadOb3Config } = d('config')
const { buildOb3Credential } = d('credential')
const { loadSigningKey, signOb3Credential } = d('sign')
const { verifyExternalJwt } = d('external')

;(async () => {
  const config = loadOb3Config(process.env)
  const key = loadSigningKey(config.signingKeyFile)
  const cred = buildOb3Credential({
    credentialId: `urn:uuid:${require('node:crypto').randomUUID()}`,
    issuanceDate: new Date(),
    recipientEmail: 'prova@example.org',
    recipientName: 'Prova Firma',
    achievement: { id: 0, name: 'Prova della chiave di firma' },
  }, config)
  const { jwt } = await signOb3Credential(cred, key)
  const r = await verifyExternalJwt(jwt)
  console.log(JSON.stringify({
    did: config.issuerDid,
    ambiente: config.environment,
    bit: key.privateKey.asymmetricKeyDetails.modulusLength,
    verificata: r.verified,
    controlli: r.checks.map((c) => `${c.check}:${c.result}`),
  }))
  process.exit(r.verified ? 0 : 1)
})().catch((e) => { console.error('ERRORE', e.message); process.exit(1) })
