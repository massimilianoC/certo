// Genera il documento did:web (did.json) dalla chiave RSA di firma OB3.
// Stampa SOLO la parte pubblica. Uso (come l'utente che può leggere la chiave):
//   node genera-did.js <chiave.pem> <did:web:...> [nome-chiave]
// Il file va pubblicato in https://<host>/<percorso>/did.json secondo did:web,
// con Content-Type application/did+json e CORS aperto.
const { createPrivateKey, createPublicKey } = require('node:crypto')
const { readFileSync } = require('node:fs')

const [file, did, keyName = 'key-1'] = process.argv.slice(2)
if (!file || !/^did:web:[^:#?/]+(:[^:#?/]+)*$/.test(did || '') || !/^[A-Za-z0-9._-]+$/.test(keyName)) {
  console.error('uso: node genera-did.js <chiave.pem> <did:web:...> [nome-chiave]')
  process.exit(2)
}
const priv = createPrivateKey(readFileSync(file, 'utf8'))
if (priv.asymmetricKeyType !== 'rsa' || (priv.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) {
  console.error('serve una chiave RSA di almeno 2048 bit')
  process.exit(1)
}
const { n, e } = createPublicKey(priv).export({ format: 'jwk' })
const id = `${did}#${keyName}`
const doc = {
  '@context': ['https://www.w3.org/ns/did/v1', 'https://w3id.org/security/suites/jws-2020/v1'],
  id: did,
  verificationMethod: [{ id, type: 'JsonWebKey2020', controller: did, publicKeyJwk: { e, key_ops: ['verify'], kty: 'RSA', n } }],
  assertionMethod: [id],
}
process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`)
