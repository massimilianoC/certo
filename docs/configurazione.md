# Configurazione di un'installazione

Il codice di questo fork non contiene valori di un ente o di un server. Ogni installazione si descrive con variabili d'ambiente. I segreti (chiave di firma, `JWT_SECRET`, credenziali SMTP e del database) restano fuori dal repository.

## Backend (Strapi)

| Variabile | Obbligatoria | A cosa serve |
|---|---|---|
| `PUBLIC_URL` | sì | URL pubblico del backend |
| `FRONTEND_URL` | sì | URL del portale: link nelle email, QR e kit. Predefinito `http://localhost:3000` |
| `CORS_ALLOWED_ORIGINS` | sì in produzione | Origini ammesse, separate da virgole. In produzione non ce n'è nessuna predefinita |
| `OB3_ISSUER_DID` | sì | Identità dell'emittente, `did:web:…` |
| `OB3_ISSUER_NAME` | sì | Nome dell'emittente nelle credenziali, nelle email e nel kit |
| `OB3_ISSUER_URL` | no | Sito dell'emittente (https) |
| `OB3_ISSUER_EMAIL` | no | Contatto dell'emittente |
| `OB3_SERVICE_NAME` | no | Nome del servizio (email, PDF, kit). Predefinito `Open Badge` |
| `OB3_SIGNING_KEY_FILE` | sì | File della chiave RSA di firma (segreto, permessi 600) |
| `OB3_ENVIRONMENT` | sì | `test` o `production` |
| `OB3_STATUS_URL`, `OB3_STATUS_FILE` | sì | Lista di revoca 1EdTech: URL pubblico e file locale servito dal proxy |
| `OB3_MARK_TEST` | no | `true` marca le credenziali come prova |
| `OB3_RECIPIENT_HASH` | no | Predefinito: email del destinatario con hash salato. `false` la scrive in chiaro |
| `OB3_ASSETS_DIR` | no | Cartella di font e profilo ICC del PDF. Predefinita `assets/` |
| `SMTP_*` | sì per le email | Server, mittente (`SMTP_FROM`) e risposta (`SMTP_REPLY_TO`) |
| `OB3_MAIL_COPY_TO` | no | Indirizzi dell'ente (separati da virgole) che ricevono una copia di ogni email di emissione, con gli allegati. Senza, nessuna copia |
| `OB3_MAIL_COPY_MODE` | no | `bcc` (predefinito: il destinatario non vede la copia) oppure `cc` (copia visibile) |
| `OB3_IMAGE_BASE_URL` | no | Base pubblica delle immagini dei badge da inserire nella credenziale firmata. Se manca, la credenziale non ha immagine |
| `JWT_EXPIRES_IN` | no | Durata della sessione operatore. Predefinita `8h` |
| `API_DOCS_ENABLED` | no | `true` pubblica la documentazione API di Strapi. Predefinito: spenta |
| `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS` | no | Limite per IP sul login (predefiniti 50 in 15 minuti) |
| `RATE_LIMIT_PUBLIC_MAX` | no | Limite per IP sugli endpoint pubblici costosi (predefinito 120 in 15 minuti) |
| `RATE_LIMIT_TRUSTED_PROXIES` | no | Numero di proxy fidati davanti al backend, per leggere l'IP del client da `X-Forwarded-For`. Predefinito 1; 0 se il backend è esposto direttamente |
| `RATE_LIMIT_WHITELIST` | no | IP esenti dai limiti (monitoraggio), separati da virgole |
| `RATE_LIMIT_PATHS` | no | Percorsi aggiuntivi con il limite del login, separati da virgole |
| `OB3_BRAND_DARK`, `OB3_BRAND_ACCENT` | no | Colori dell'ente (`#rrggbb`) per le email e per il badge segnaposto quando l'achievement non ha immagine. Predefiniti neutri `#1f2937` e `#ffffff`; valori non validi sono ignorati |
| `OB3_ISSUER_COUNTRY`, `OB3_ISSUER_LOCATION` | no | Paese (ISO 3166-1, due lettere) del certificato di firma dell'attestato e luogo della firma. Predefiniti `IT` e `Italia` |
| `OB3_PRIVACY_URL` | no | URL https dell'informativa privacy, in fondo all'email di emissione |
| `OB3_PERSONAL_ID` | no | Identificativo personale del destinatario nel modulo e nel CSV: `optional` (predefinito), `required` (codice fiscale o documento estero obbligatorio), `off` (campo nascosto e ignorato) |
| `OB3_PERSONAL_ID_LABEL` | no | Nome dell'identificativo nazionale nel modulo e nel registro. Predefinito `Codice fiscale` |
| `OB3_PERSONAL_ID_FORMAT` | no | `it-cf` (predefinito): controllo formale del codice fiscale italiano, che dà solo un avviso. `none`: nessun controllo oltre ai caratteri ammessi |
| `OB3_ARCHIVE_DIR` | no | Cartella dell'archivio di processo delle credenziali ([archivio.md](archivio.md)). Senza, l'archivio è spento. Deve essere scrivibile solo dall'utente del backend |
| `BATCH_ISSUE_MAX` | no | Destinatari massimi in un'emissione multipla (predefinito 50). Le emissioni girano a gruppi di 4: con un proxy che chiude la richiesta dopo 60 secondi non alzarlo senza misurare. Il portale ha lo stesso tetto fisso nel caricamento del CSV |

## Frontend (Nuxt)

Le chiavi `NUXT_PUBLIC_*` si leggono anche all'avvio, senza ricostruire.

| Variabile | A cosa serve |
|---|---|
| `NUXT_PUBLIC_API_URL` | URL del backend visto dal browser |
| `NUXT_PUBLIC_WEBSITE_URL` | URL pubblico del portale (QR e link della pagina di verifica, canonical, anteprime). Letta all'avvio; se manca si usa l'origine della richiesta |
| `NUXT_PUBLIC_BRAND_NAME` | Nome del servizio. Predefinito `Open Badge` |
| `NUXT_PUBLIC_BRAND_LOGO_URL` | Logo: percorso locale o URL http(s) |
| `NUXT_PUBLIC_BRAND_PRIMARY_COLOR` | Colore principale, `#rrggbb` |
| `NUXT_PUBLIC_ORG_NAME` | Ente che gestisce il servizio. Se è vuoto, le frasi non citano un nome |
| `NUXT_PUBLIC_ORG_URL` | Sito dell'ente |
| `NUXT_PUBLIC_SUPPORT_EMAIL` | Contatto di supporto nel footer |
| `NUXT_PUBLIC_SOURCE_URL` | Sorgente AGPL della versione in esercizio: un repository pubblico fermo su quella versione (per esempio l'URL di un tag su GitHub) oppure un archivio. Predefinito `/sorgente/sorgente.tar.gz`: il file va messo in `public/sorgente/` prima della build (per esempio `git archive --format=tar.gz -o src/frontend/public/sorgente/sorgente.tar.gz HEAD`), altrimenti il link non funziona. Con un repository, crediti e piè di pagina mostrano un link e l'archivio resta come alternativa |
| `NUXT_API_URL_SERVER` | URL del backend usato solo lato server (SSR), es. `http://127.0.0.1:1337`. Consigliato: evita il giro dal proxy e il limite di frequenza condiviso tra tutti i visitatori |

## Cosa resta fuori dal codice

- **Risorse grafiche dell'ente** (logo e simili): si aggiungono in `public/brand/` al momento della build, oppure si servono da un URL.
- **Proxy e rete**: TLS, limiti per IP, percorsi pubblici, file `did.json` statici. Vedi [sicurezza-privacy.md](sicurezza-privacy.md).
- **Sorgente AGPL**: chi installa il servizio deve offrire agli utenti il sorgente della versione in esercizio, per esempio con l'archivio servito su `NUXT_PUBLIC_SOURCE_URL`.

## Informativa privacy

`NUXT_PUBLIC_PRIVACY_URL` (frontend) aggiunge il link "Informativa privacy" nel piè di pagina e nella home. Con `/privacy` la pagina del portale mostra il frammento HTML `public/brand/informativa-privacy.html`, fornito da chi installa (come il logo, prima della build); con un URL esterno il link porta lì. Il testo è dell'ente: il codice non ne contiene uno.

## Campi dell'achievement (dal CMS)

- `defaultValidityMonths`: validità predefinita in mesi. Il modulo di emissione propone la scadenza corrispondente; l'operatore può cambiarla o toglierla.
- `printPersonalId`: stampa l'identificativo personale sull'attestato PDF sotto il nome (per corsi formali che lo richiedono). Spento di norma: l'attestato viene spesso condiviso.

