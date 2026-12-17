# Archivio di processo delle credenziali

Serve a documentare il processo di certificazione: chi ha emesso, cosa, a chi, quando, con quale esito dell'invio, e chi ha revocato e perché. È una copia di processo, non conservazione a norma.

## Attivazione

`OB3_ARCHIVE_DIR` = cartella dell'archivio, scrivibile solo dall'utente del backend. Senza la variabile l'archivio è spento. Cartelle create con permessi 700, file 600: l'archivio contiene dati personali (nome ed email dei destinatari, utenti degli operatori).

## Contenuto

```
<OB3_ARCHIVE_DIR>/
  index.jsonl                     una riga per pacchetto: data, evento, credentialId, file, sha256
  AAAA/MM/<uuid>.zip              emissione (mese della data di emissione)
  AAAA/MM/<uuid>-revoca.zip       revoca, accanto all'originale
```

Pacchetto di **emissione**:

| File | Contenuto |
|---|---|
| `verbale.txt` | sintesi leggibile: badge, date, emittente, destinatario, operatore, esito dell'email, impronta |
| `credenziale.jwt` | la credenziale firmata (i byte esatti consegnati) |
| `credenziale.json` | il payload decodificato |
| `attestato.pdf`, `badge.png` | attestato firmato e badge con la credenziale incorporata, generati al momento dell'archiviazione |
| `metadati.json` | record del servizio: credenziale, achievement, profilo emittente, destinatario, esito dell'email, operatore (dal registro delle azioni), release |
| `manifest.sha256` | impronte SHA-256 di tutti i file del pacchetto |

Pacchetto di **revoca**: `verbale.txt`, `credenziale.jwt`, `metadati.json` (data, motivo, operatore, riferimento al pacchetto di emissione) e `manifest.sha256`.

## Garanzie

- **Immutabile:** un pacchetto non viene mai sovrascritto (scrittura in un temporaneo e collegamento atomico che fallisce se il file esiste). L'indice riceve solo aggiunte.
- **Non blocca l'emissione:** l'archivio si scrive dopo la risposta; un errore finisce nel log.
- **Recupero:** all'avvio e ogni 6 ore il servizio crea i pacchetti mancanti, anche per le credenziali emesse prima dell'attivazione e per le revoche già fatte.
- **Verifica:** `sha256sum` del pacchetto confrontato con `index.jsonl`; dentro il pacchetto, `sha256sum -c manifest.sha256` dopo l'estrazione.

## Copia fuori dal server

L'archivio sta sul disco del server: da solo non protegge dalla perdita della macchina. Va copiato altrove con uno strumento di sincronizzazione (ad esempio `rclone` verso un Drive condiviso o uno storage a oggetti), con queste regole:

- solo aggiunte: la destinazione non deve cancellare né sovrascrivere (`rclone copy`, non `sync`);
- credenziali di servizio con il permesso minimo (caricare senza cancellare);
- retention e accessi decisi dall'ente titolare del trattamento.
