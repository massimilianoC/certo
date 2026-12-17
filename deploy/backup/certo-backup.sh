#!/bin/bash
# Backup giornaliero di un'installazione CERTo: database, upload, archivio di processo,
# chiavi di firma, file pubblici OB3 (did.json, lista di revoca) e configurazione.
# Gira come root (timer systemd certo-backup.timer). Configurazione facoltativa in
# /etc/certo/backup.conf (variabili BACKUP_*). Il backup contiene segreti e dati personali:
# cartella root 700, file 600. Non sostituisce una copia fuori dal server.
set -euo pipefail
umask 077
CONF=${CERTO_BACKUP_CONF:-/etc/certo/backup.conf}
[ -r "$CONF" ] && . "$CONF"
DEST=${BACKUP_DIR:-/var/backups/certo}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-30}
DB=${BACKUP_DB:-certo}
PATHS=${BACKUP_PATHS:-"/opt/certo/shared/uploads /var/lib/certo-archive /var/lib/certo-ob3 /var/www/certo-ob3-public /etc/certo /etc/systemd/system/certo-backend.service.d /etc/systemd/system/certo-frontend.service.d"}

STAMP=$(date -u +%Y%m%d-%H%M%S)
TMP=$DEST/.in-corso-$STAMP
install -d -m 700 "$DEST"
rm -rf "$DEST"/.in-corso-* "$DEST"/.fuori-*
install -d -m 700 "$TMP"

# Database (formato custom), poi lettura dell'indice come controllo minimo
(cd / && runuser -u postgres -- pg_dump -Fc "$DB") > "$TMP/db.dump"
pg_restore -l "$TMP/db.dump" > /dev/null

# File: solo i percorsi presenti
existing=()
for p in $PATHS; do [ -e "$p" ] && existing+=("${p#/}"); done
tar -C / --numeric-owner -czf "$TMP/file.tar.gz" "${existing[@]}"
tar -tzf "$TMP/file.tar.gz" > /dev/null

(cd "$TMP" && sha256sum db.dump file.tar.gz > SHA256SUMS)
mv "$TMP" "$DEST/$STAMP"

# Conservazione
find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '2*' -mtime +"$KEEP_DAYS" -exec rm -rf {} +
echo "backup $DEST/$STAMP $(du -sh "$DEST/$STAMP" | cut -f1), percorsi: ${existing[*]}"

# Copia fuori dal server (facoltativa): il pacchetto del giorno cifrato con una chiave
# pubblica GPG (la privata non sta su questo server) e spedito con rsync via ssh.
# Si attiva con BACKUP_GPG_RECIPIENT (impronta) e BACKUP_RSYNC_DEST (utente@host:cartella).
# Se la copia fallisce il backup locale resta, ma il servizio esce con errore.
if [ -n "${BACKUP_GPG_RECIPIENT:-}" ] && [ -n "${BACKUP_RSYNC_DEST:-}" ]; then
  GNUPG=${BACKUP_GPG_HOME:-/etc/certo/backup-gnupg}
  SSH_KEY=${BACKUP_SSH_KEY:-/etc/certo/backup-ssh/id_ed25519}
  KNOWN=${BACKUP_SSH_KNOWN_HOSTS:-/etc/certo/backup-ssh/known_hosts}
  OUT=$DEST/.fuori-$STAMP
  install -d -m 700 "$OUT"
  PKG=$OUT/certo-$STAMP.tar.gpg
  tar -C "$DEST" -cf - "$STAMP" \
    | gpg --homedir "$GNUPG" --batch --yes --trust-model always --recipient "$BACKUP_GPG_RECIPIENT" --encrypt --output "$PKG"
  if rsync -t -e "ssh -i $SSH_KEY -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$KNOWN -o ConnectTimeout=20" \
      "$PKG" "$BACKUP_RSYNC_DEST"; then
    echo "copia fuori dal server: $(basename "$PKG") $(du -h "$PKG" | cut -f1) -> ${BACKUP_RSYNC_DEST%%:*}"
    rm -rf "$OUT"
  else
    rm -rf "$OUT"
    echo "ERRORE: copia fuori dal server non riuscita (il backup locale c'è)" >&2
    exit 1
  fi
fi
