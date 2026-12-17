# Verifica locale degli export CERTo

Banco di collaudo indipendente, senza servizio, Docker o chiavi private. Dati reali e report vanno nelle directory `input/` e `reports/`, ignorate da git. Non modificare né rigenerare l'export per superare una verifica. Conservare i byte originali; il report registra SHA-256.

Serve Python 3.13. Le librerie stanno soltanto nel venv del progetto.

```sh
cd tools/ob3-verifica
python3.13 -m venv .venv
.venv/bin/python -m pip --isolated --disable-pip-version-check --no-cache-dir install --index-url https://pypi.org/simple --require-hashes -r requirements.lock
.venv/bin/python verify.py input/export.json --public-key input/issuer-public.pem --issuer 'https://emittente.example' > reports/esito.json
.venv/bin/python -m unittest -v test_verify.py
```

Usare la chiave **pubblica PEM** ottenuta e attribuita all'emittente tramite un canale affidabile: una chiave presente nello stesso badge non stabilisce da sola fiducia. `--issuer` è obbligatorio; `--recipient` consente di vincolare il destinatario, altrimenti il risultato non ne certifica la corrispondenza alla persona attesa. Non inserire dati personali nella history se non necessario.

Il wrapper legge JSON Data Integrity `eddsa-rdfc-2022`, JWT-VC nativo, SVG o PNG con credenziale OB3 incorporata. Un PDF o un'immagine priva di credenziale incorporata non sono un badge firmato. Una prova CERTo etichettata `Ed25519Signature2020` contenente un JWT è segnalata `UNSUPPORTED`: non viene estratto il JWT interno fingendo di validare il documento esterno.

Rete disabilitata anche a livello socket. Nessun URL nell'input viene visitato; contesti LDP solo inclusi dalla libreria. Prima si controllano firma/struttura/date; poi si richiede esplicitamente `check_status=True` e firma della lista. Stato non dichiarato, non disponibile o non supportato resta indeterminato: questo wrapper offline **non restituisce mai VALID**, né certifica assenza attuale di revoca. Per completare la verifica occorrerà autorizzare separatamente endpoint di stato precisi o snapshot firmati con provenienza/data, senza abilitare fetch arbitrari.

Codici: `1` rifiutato; `2` firma verificata ma stato indeterminato; `3` formato/prova non supportati; `4` errore di input/ambiente. Il report omette contenuto, issuer, destinatario e messaggi di eccezione per evitare copie di dati personali; resta un hash correlabile, conservare privatamente. Il successo crittografico non attesta conformità completa schema OB3/VC, accreditamento, fiducia sociale/legale o certificazione 1EdTech.

Fonte fissata: [PyPI 4.6.3](https://pypi.org/project/openbadgeslib/4.6.3/), [codice commit 6a2eb112](https://github.com/luisgf/openbadgeslib/tree/6a2eb11229de94f96b6d4501c5e256ff883b0cc9). `requirements.lock` fissa versioni e SHA-256 delle wheel macOS ARM64 / CPython 3.13 scaricate dal PyPI pubblico; include PyLD richiesto da `[ldp]`. Per altre piattaforme occorre generare/revisionare hash delle wheel corrispondenti. Due test sintetici eseguiti con successo.
