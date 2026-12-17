# Policy di sicurezza e privacy

Vale per ogni installazione di questo fork. Principio: **il servizio è riservato agli operatori iscritti; il pubblico può solo validare in lettura**. Nessun dato di contatto dei destinatari esce dal servizio, se non verso il destinatario stesso.

## Chi può fare cosa

| Chi | Può | Non può |
|---|---|---|
| Chiunque, senza login | verificare una credenziale per `urn:uuid` dal link o dal QR (pagina e API, in sola lettura), vedere l'anteprima dell'immagine del badge senza dati incorporati, leggere `did.json` e la lista di revoca | caricare file da verificare, validare JWT o JSON, scaricare il kit, leggere elenchi, usare id numerici, scrivere qualsiasi cosa. I file si verificano su verifybadge.org |
| Operatore con login | emettere, revocare e rinnovare le credenziali dei profili emittenti **di sua proprietà**, leggere i propri dati e il pannello, esportare in CSV il registro delle proprie credenziali, verificare file e JWT di qualunque formato, scaricare il kit | toccare profili, credenziali e achievement di altri; usare i profili senza proprietario; importare credenziali; scrivere direttamente sulle righe |
| Amministratore (CMS) | gestire achievement, profili, proprietari, utenti e ruoli | — |

## Come è applicata

1. **Nel codice, nega per default.** Il middleware `src/backend/src/middlewares/access-policy.ts` vale per tutto `/api`, anche per le rotte che il progetto originale aggiungerà. Il percorso viene confrontato nella forma che vede il router: senza distinzione tra maiuscole e minuscole, senza slash finale, con i doppi slash ridotti e l'alias `/api/v1` risolto.
   - **Pubbliche** solo: verifica per `urn:uuid`, anteprima `preview.png` per `urn:uuid`, login, recupero password, health. Verifica di file, validate e kit sono riservati agli operatori dalla versione 7.1, per ridurre la superficie anonima: sono i punti dove si analizzano file e dati arbitrari.
   - **Disattivate per tutti** (404): rotte che il portale non usa e che espongono dati o permettono scritture, cioè import, scritture dirette, achievement in scrittura, profili altrui, utenti, upload, webhook, endorsement, evidenze, metriche.
   - Per **il resto** serve un JWT valido di un utente non bloccato.
   Le rotte originali chiuse hanno anche perso `auth: false`, e il bootstrap non concede più i loro permessi.
2. **Proprietà, nei controller.**
   - Un operatore legge ed emette solo per i profili di cui è `owner`: credenziali emesse e ricevute, achievement (con relazioni fisse, niente `populate` dal client), emissioni programmate, revoca, rinnovo, export. Anche "il mio profilo", il pannello e l'export dei propri dati cercano il profilo per proprietario, non per email.
   - Un profilo senza `owner` non è di nessuno: si assegna dal CMS e non si "rivendica" modificandolo.
   - I profili si creano e si assegnano solo dal CMS: la creazione via API è chiusa dalla policy.
3. **Impostazioni di Strapi.** Registrazione chiusa, conferma email disattivata e link di reset verso il portale vengono scritti a ogni avvio nello store di users-permissions (`src/bootstrap/users-permissions-settings.ts`). Le impostazioni in `config/plugins.ts`, Strapi le ignora.
4. **Limiti.**
   - Rate limit per IP sul login e sugli endpoint pubblici costosi (verifica di file, kit, validate, verify): `RATE_LIMIT_*`.
   - L'IP si legge dall'hop aggiunto dal proxy fidato (`RATE_LIMIT_TRUSTED_PROXIES`, predefinito 1), non dal valore scritto dal client. Se il backend è esposto senza proxy va messo a 0, altrimenti un client può falsificare l'IP.
   - Le chiamate del frontend lato server in loopback senza `X-Forwarded-For` non vengono contate: il portale deve usare `NUXT_API_URL_SERVER` verso il backend locale.
   - Sessione operatore di 8 ore (`JWT_EXPIRES_IN`), cookie `secure` e `sameSite=strict`. Il token sta anche nella memoria locale del browser: un XSS lo potrebbe leggere, per questo gli URL presi dai dati passano da un filtro.
5. **Davanti al servizio, il proxy.** È una seconda barriera indipendente, non un sostituto del codice:
   - ripete la lista degli endpoint pubblici;
   - limita il resto di `/api` e il CMS alle reti degli operatori;
   - termina TLS e imposta CSP e `X-Forwarded-For`.

### Perché serve

Il CERTo originale dichiara `auth: false` su molte rotte, e con `auth: false` Strapi non applica i permessi di ruolo:
- letture con dati personali: credenziali con destinatari, profili con email e telefono;
- `create`/`update`/`delete` degli achievement.

La sua documentazione (`docs/security.md`) dice che il ruolo pubblico "legge achievement, profili e credenziali". Altrove afferma che le scritture passano da users-permissions, ma per gli achievement il router lo smentisce. Sono scelte da vetrina pubblica, non adatte a un servizio che tratta dati di persone.

## Dati personali

| Dato | Dove sta | Chi lo vede |
|---|---|---|
| Nome del destinatario | DB, credenziale firmata, attestato | pubblico, nella verifica: serve a sapere a chi è stato rilasciato il badge |
| Email del destinatario | DB, solo per l'invio | operatore proprietario. Nella credenziale firmata c'è solo un **hash salato** (`OB3_RECIPIENT_HASH`, attivo per default). Il sale è nella credenziale, come prevede Open Badges: chi conosce già un'email può controllare se è quella del destinatario, ma non può ricavarla |
| Nome e cognome separati | DB (profilo e credenziale) | operatore proprietario. Nella credenziale firmata c'è il nome completo in chiaro (`IdentityObject` di tipo `name`), come sull'attestato |
| Identificativo personale (codice fiscale o documento estero, se `OB3_PERSONAL_ID` non è `off`) | DB (profilo e credenziale, campi `private`), registro CSV, archivio, backup | operatore proprietario. Nella credenziale firmata solo **hash con sale** (`nationalIdentityNumber` o `identifier`): chi conosce il dato può verificare a chi appartiene il badge. **Il codice fiscale però si ricostruisce a tentativi**: con nome e cognome in chiaro restano da provare data, sesso e comune di nascita (circa 6·10⁸ combinazioni, minuti di calcolo). Un'installazione che lo tiene nel badge come prova d'identità del titolare deve dirlo nell'informativa; chi non lo vuole usa `OB3_PERSONAL_ID=off`. Sull'attestato solo se l'achievement ha `printPersonalId`. Mai nella verifica pubblica |
| Esito dell'invio email | DB | operatore proprietario |
| Email e telefono dei profili | DB | operatore proprietario e amministratore |
| Motivo della revoca | DB, lista di revoca pubblica | pubblico, per scelta: va scritto senza dati personali |
| Archivio di processo (se `OB3_ARCHIVE_DIR`) | cartella sul server, permessi 700/600 | chi amministra il server. Contiene nome, identificativo personale ed email dei destinatari e gli utenti degli operatori ([archivio.md](archivio.md)) |

**La risposta pubblica di verifica non contiene mai** email, hash dell'email con il suo sale, `sub`, il JWT firmato, telefoni, esito dell'invio, `owner` o id numerici. Per le credenziali revocate non c'è neppure il nome del destinatario: la lista di revoca pubblica ne elenca gli identificativi. Ci sono un test dedicato (`openbadges/ob3/__tests__/public.test.ts`) e un filtro che toglie il `mailto:` anche dalle credenziali nel vecchio formato.

## Registro delle azioni

Tabella `audit_log_entries`, consultabile dal CMS. **Non si modifica né si cancella**, né da API né dal CMS: l'unica eccezione è l'oscuramento dei dati personali nei metadati per il diritto alla cancellazione.

| Azione | Quando | Cosa registra |
|---|---|---|
| `credential.issue`, `credential.batch-issue`, `credential.renew` | emissione, multipla, rinnovo | operatore, achievement, destinatario (id), esiti |
| `credential.revoke` | revoca | operatore, motivo |
| `scheduled_issuance.issued` | emissione programmata | id della credenziale |
| `auth.login`, `auth.forgot-password`, `auth.reset-password`, `auth.change-password` (e `-failed`) | accessi degli operatori | utente, IP, esito; per i tentativi falliti l'identificativo usato, mai la password |
| `cms.create`, `cms.update`, `cms.delete` | modifiche dal CMS a credenziali, profili, achievement e utenti | amministratore, nomi dei campi cambiati (non i valori) |

L'archivio di processo ([archivio.md](archivio.md)) riprende per ogni credenziale l'operatore e la data dal registro.

## File caricati per la verifica

- Si accettano in `POST /api/ob3/verify`, fino a 15 MB (limite di `strapi::body` e del proxy).
- È l'unica rotta di `/api` che accetta `multipart`: sulle altre la policy risponde 415 prima di leggere il corpo. Il file temporaneo si legge in memoria e **si cancella sempre** a fine richiesta, anche in caso di errore; un middleware dopo `strapi::body` cancella i temporanei di ogni campo e di ogni rotta. Non viene salvato, registrato o copiato.
- Nel registro delle verifiche dell'applicazione finiscono id della credenziale, emittente, formato, esito, controlli e impronta SHA-256 del file. Non ci finiscono il contenuto né l'IP di chi verifica; il server web conserva i normali log di accesso (IP e percorso). Nei log del backend non ci sono email dei destinatari: al loro posto id della credenziale o numero di riga.
- ZIP e PDF hanno un tetto ai byte decompressi: 40 MB per lo ZIP; per il PDF 4 MB per stream e 20 MB in tutto. Il PDF caricato non viene interpretato da una libreria: si scorrono i suoi stream cercando il JWT o il PNG allegato. Gli SVG oltre 2 MB sono rifiutati e si leggono senza espressioni regolari con ripetizioni.
- Oggi il file si verifica sul server: il confronto con la credenziale registrata e la lettura dei formati contenitore (PDF, ZIP, PNG) avvengono lì. Spostare nel browser i formati che non richiedono il server è un miglioramento possibile, non ancora fatto.

## Richieste verso l'esterno (verifica di badge di terzi)

La risoluzione `did:web` e le liste di revoca di terzi passano da `src/backend/src/utils/safe-fetch.ts`:
- solo https sulla porta 443;
- vengono rifiutati gli host che risolvono a indirizzi privati, loopback, link-local o riservati;
- nessun redirect, timeout di 5 s, al massimo 256 KB;
- errori generici verso chi chiama.

Lo stesso fetch protetto vale per la chiave remota delle credenziali nel vecchio formato (`validate`). I webhook (rotte chiuse dalla policy) controllano solo la destinazione, senza tetto di byte.

## Rischi residui e limiti noti

- **DNS rebinding** tra la risoluzione e la connessione: il rischio è piccolo, perché la richiesta è solo https sulla porta 443 con verifica del certificato (un servizio interno dovrebbe presentare un certificato valido per il nome scelto dall'attaccante). Si chiude del tutto con un proxy in uscita o un firewall che neghi le reti interne al processo del backend.
- **Logout**: è solo lato client. Un JWT sottratto resta valido fino alla scadenza (8 ore).
- **CSP del portale**: non la imposta l'applicazione, va configurata nel proxy. L'applicazione imposta `X-Frame-Options`, `nosniff`, `Referrer-Policy` e `Permissions-Policy`.
- **Permessi già presenti nel database**: il bootstrap ne aggiunge e non ne toglie. Su un'installazione esistente vanno ripuliti dal CMS. Il middleware chiude comunque le rotte.
- **CMS di Strapi (`/admin`)**: ha un'autenticazione propria, ma va esposto solo alle reti degli amministratori.

## Chiave di firma

File fuori dal repository, leggibile solo dal processo del backend: permessi 600, che il codice non controlla. Il contenuto non va mai nei log né nelle risposte. Senza configurazione OB3 il servizio non emette: non c'è un ripiego sulla firma originale. Le credenziali con la firma originale CERTo **non** risultano verificate.

## Checklist prima di aprire un'installazione al pubblico

- [ ] `NODE_ENV=production`, `CORS_ALLOWED_ORIGINS` con le sole origini del servizio.
- [ ] Ogni profilo emittente ha un `owner` (CMS).
- [ ] Ruolo Public nel CMS ridotto a `credential.verify`, `credential.validate` e, per il login e il recupero password, `auth.callback`, `auth.forgotPassword`, `auth.resetPassword`. Il bootstrap aggiunge permessi, non li toglie.
- [ ] Proxy: endpoint pubblici come sopra, il resto di `/api` e il CMS solo dalle reti degli operatori, CSP, `X-Forwarded-For` aggiunto dal proxy (e `RATE_LIMIT_TRUSTED_PROXIES` uguale al numero di proxy).
- [ ] Segreti generati per l'installazione: `.env.example` e `docker-compose.yml` non ne contengono.
- [ ] Sorgente AGPL raggiungibile dal portale.
- [ ] Informativa privacy dell'ente: base giuridica, conservazione, contatti.
