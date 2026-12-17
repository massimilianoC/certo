# Chiave di firma e did:web

- `genera-did.js`: dal file della chiave RSA genera `did.json` (solo la parte pubblica).
- `prova-firma.js`: firma una credenziale di prova con la configurazione del servizio e la verifica come un terzo (did:web via HTTPS, lista di revoca). Non scrive nel database.

Passaggio a una chiave nuova (come root, con l'utente del servizio `certo`):

1. backup della cartella pubblica OB3, della cartella delle chiavi e del file d'ambiente;
2. `sudo -u certo sh -c 'umask 077; openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out <chiave.pem>'`;
3. `sudo -u certo node genera-did.js <chiave.pem> <did:web:…> <nome-chiave> > did.json`, pubblicato nel percorso del did:web (`did:web:host:a:b` → `https://host/a/b/did.json`) con `Content-Type: application/did+json` e CORS aperto;
4. `OB3_ISSUER_DID`, `OB3_SIGNING_KEY_FILE`, `OB3_ENVIRONMENT=production`; riavvio;
5. `node prova-firma.js` nella cartella `src/backend` della release, con l'ambiente del servizio: deve dire `verificata: true`.

Un DID nuovo (percorso nuovo) evita che i validatori usino una copia in cache del `did.json` precedente. Le credenziali restano legate al DID e alla chiave con cui sono firmate: il `did.json` va servito finché devono restare verificabili, e la chiave va custodita con una copia cifrata fuori dal server.
