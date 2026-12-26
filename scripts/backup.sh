#!/bin/sh
# Makes and restores backups. Docker runs it in the "backup" container.
#
#   docker compose run --rm backup now             make a backup now
#   docker compose run --rm backup list            show all backups
#   docker compose run --rm backup restore FILE    put a backup back
#   (no word)                                      make one every night, and keep 14 days
#
# One backup is one file in the "backups" folder. It has the whole database and all pictures.
set -eu
umask 077
KEEP_DAYS=14
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT

make_backup() { # $1 = the first part of the file name
  name="$1-$(date +%Y-%m-%d-%H%M%S).tar.gz"
  mkdir "$work/new"
  # Logins are left out, so nobody can use a stolen backup to stay logged in.
  pg_dump --no-owner --no-privileges --exclude-table-data=sessions --file "$work/new/database.sql"
  cp -r /uploads "$work/new/uploads"
  # First under another name, so a half-finished file never looks like a good backup.
  tar -czf /backups/unfinished.tmp -C "$work/new" database.sql uploads
  gzip -t /backups/unfinished.tmp
  # The person who owns the folder also gets the file.
  chown "$(stat -c %u:%g /backups)" /backups/unfinished.tmp
  mv /backups/unfinished.tmp "/backups/$name"
  echo "Backup saved: backups/$name"
}

restore_backup() { # $1 = the file name
  file="/backups/$(basename "$1")"
  [ -f "$file" ] || { echo "There is no backup with this name. See: docker compose run --rm backup list"; exit 1; }
  mkdir "$work/old"
  tar -xzf "$file" -C "$work/old"
  [ -s "$work/old/database.sql" ] && [ -d "$work/old/uploads" ] || { echo "This file is not a complete backup."; exit 1; }

  if nc -z -w 3 app 3000 2> /dev/null; then
    echo "The app is still running. Stop it first: docker compose stop app"
    exit 1
  fi

  # If this was the wrong file, you can go back.
  make_backup before-restore

  # Everything in one step: if something fails, the database stays as it was.
  { echo 'SET client_min_messages = warning;'
    echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION pg_database_owner;'
    cat "$work/old/database.sql"; } > "$work/restore.sql"
  psql -q -v ON_ERROR_STOP=1 --single-transaction --file "$work/restore.sql" > /dev/null

  find /uploads -mindepth 1 -delete
  cp -r "$work/old/uploads/." /uploads/
  chown -R 1000:1000 /uploads # The "node" user of the app.
  echo "Restored: $(basename "$file"). Start the app now: docker compose up -d"
}

every_night() {
  echo "A backup is made every night after 03:00."
  while true; do
    if [ "$(date +%H)" -ge 3 ] && ! ls /backups/cafe-"$(date +%Y-%m-%d)"-* > /dev/null 2>&1; then
      # Old files are deleted only after a new backup worked.
      if sh "$0" now; then
        find /backups -name '*.tar.gz' -mtime +"$KEEP_DAYS" -delete
      else
        echo "BACKUP FAILED. It is tried again in 10 minutes."
      fi
    fi
    sleep 600 &
    wait $!
  done
}

case "${1:-}" in
  now) make_backup cafe ;;
  list) ls -lh /backups | awk '/tar.gz/ { print $5 "\t" $NF }' ;;
  restore) [ -n "${2:-}" ] || { echo "Write the file name after the word restore."; exit 1; }
    restore_backup "$2" ;;
  '') trap 'exit 0' TERM; every_night ;;
  *) echo "Use: now, list, or restore FILE"; exit 1 ;;
esac
