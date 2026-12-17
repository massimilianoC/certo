# Backup locale

`certo-backup.sh` salva ogni notte, in `/var/backups/certo/<AAAAMMGG-hhmmss>/`:

- `db.dump`: database (`pg_dump -Fc`), con lettura dell'indice come controllo;
- `file.tar.gz`: upload, archivio di processo, chiavi di firma, file pubblici OB3, `/etc/certo` e drop-in systemd;
- `SHA256SUMS`.

Conservazione di 30 giorni. Cartella root 700: contiene segreti (chiave di firma, variabili d'ambiente) e dati personali.

Installazione (root):

```sh
install -m 755 certo-backup.sh /usr/local/sbin/certo-backup.sh
install -m 644 certo-backup.service certo-backup.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now certo-backup.timer
systemctl start certo-backup.service && journalctl -u certo-backup -n 5
```

Percorsi diversi: `/etc/certo/backup.conf` con `BACKUP_DIR`, `BACKUP_KEEP_DAYS`, `BACKUP_DB`, `BACKUP_PATHS` (separati da spazi).

Il backup sullo stesso server protegge da errori e dati alterati, non dalla perdita del server.

## Copia fuori dal server

Facoltativa, in `/etc/certo/backup.conf`:

| Variabile | Significato |
|---|---|
| `BACKUP_GPG_RECIPIENT` | impronta della chiave pubblica GPG con cui cifrare. La chiave privata **non** va su questo server |
| `BACKUP_RSYNC_DEST` | destinazione rsync via ssh, es. `utente@host:` (lato ricevente conviene `rrsync -wo`: solo scrittura) |
| `BACKUP_GPG_HOME` | portachiavi GPG dedicato, predefinito `/etc/certo/backup-gnupg` (700) |
| `BACKUP_SSH_KEY`, `BACKUP_SSH_KNOWN_HOSTS` | chiave ssh dedicata e host noti, predefiniti in `/etc/certo/backup-ssh/` |

Dopo il backup locale la cartella del giorno diventa `certo-<AAAAMMGG-hhmmss>.tar.gpg`, viene spedita e cancellata in locale. Se la spedizione fallisce il servizio esce con errore e il backup locale resta. La conservazione sul lato ricevente è a carico di chi riceve.

Preparazione (root):

```sh
install -d -m 700 /etc/certo/backup-gnupg /etc/certo/backup-ssh
ssh-keygen -t ed25519 -N '' -C certo-backup -f /etc/certo/backup-ssh/id_ed25519
gpg --homedir /etc/certo/backup-gnupg --import chiave-pubblica.asc
ssh-keyscan -t ed25519 <host> > /etc/certo/backup-ssh/known_hosts   # confrontare l'impronta con quella del ricevente
```

Ripristino da una copia: `gpg --decrypt certo-<data>.tar.gpg | tar -x` sulla macchina che ha la chiave privata, poi come sotto.

Ripristino: `pg_restore -d <db> --clean --if-exists db.dump` a servizi fermi; `tar -C / -xzf file.tar.gz <percorso>` per i file.
