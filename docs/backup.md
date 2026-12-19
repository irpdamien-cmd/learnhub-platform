# Backup and recovery

`node scripts/backup.mjs` copies the whole database, from one moment in time, and every uploaded file that is not in the backup yet. With Docker Compose it runs each day.

- `BACKUP_DIR` must be on another disk or server. A backup on the same disk is lost with it.
- Daily copies older than `BACKUP_KEEP_DAYS` (30) are removed. Files are kept.
- A backup contains identity documents and marks. Encrypt the disk and limit who can open it.
- Keep `APP_SECRET` in a password manager, not with the backup. Without it, staff must set up their sign-in codes again.

## Recover

1. Stop the backend.
2. Create an empty database, and use the code of the same version as the backup.
3. Run `npm run migrate`. Do not load the catalogue.
4. Run `node scripts/restore.mjs FOLDER_OF_THE_BACKUP`. It checks every table and changes nothing if one is damaged. The database user must be a superuser for this step.
5. Start the backend, sign in, and compare the finance totals with the last export.

With Docker Compose, after creating the empty database:

```
docker compose run --rm migrate npx --no-install prisma migrate deploy
docker compose run --rm -w /app backup node scripts/restore.mjs /data/backups/FOLDER
```

The `backup` service can only read the files volume. To restore files as well, remove `:ro` from it for this step.

## Practise

`npm run test:backup` makes a backup of invented data, restores it and compares every record and file. Once a term, also restore the real backup on a test server and write down how long it took.
