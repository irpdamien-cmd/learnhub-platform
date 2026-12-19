# Development, database and settings

## Settings file

`npm run setup` copies `.env.example` to `.env` and fills in random secrets. `.env` is never committed. Environment variables win over the file.

| Name | Meaning |
|---|---|
| `APP_ENV` | `development`, `demo` or `production`. Without it, the strict production rules apply. |
| `DATABASE_URL` | PostgreSQL address |
| `APP_SECRET` | 32 random bytes in hex. It encrypts sign-in secrets and signs video links. If it is lost, staff must set up their sign-in codes again. |
| `API_HOST`, `API_PORT` | Where the backend listens |
| `API_PROCESSES` | Number of backend processes. Use 1 for development, and about half the processor threads on a server. |
| `TRUST_PROXY` | Which web servers in front may report the visitor's address |
| `WEB_ORIGIN` | Public address of the website, used in emails |
| `STORAGE_DIR` | Folder of uploaded files and videos |
| `MAIL_DRIVER` | `capture` writes emails to `MAIL_DIR`; `smtp` sends them through `SMTP_URL` |
| `MAIL_FROM` | Sender of the emails |
| `RUN_WORKER` | `false` turns background jobs off in this process |
| `BACKUP_DIR`, `BACKUP_KEEP_DAYS` | See [backup](backup.md) |

School rules, such as instalments, pass mark, required documents and the payment account, are not in this file. The Main Administrator changes them under **Settings**, and each change is in the audit log.

## Database

`npm run db start`, `npm run db stop` and `npm run db status` manage a local PostgreSQL 18 on port 54329, with its data in `.data/postgres`.

To change the structure, edit `apps/api/prisma/schema.prisma`, then run this in `apps/api` and commit the new folder in `prisma/migrations`:

```powershell
npx prisma migrate dev --name short_description
```

Never edit a migration that has run on a server. `npm run migrate` applies new ones.

`npm run seed` loads the catalogue and fees, and is safe on any server. `npm run seed demo` adds invented people and is refused in production.

## Ways of working

- `main` holds released code, `develop` the next release. Work on `feature/name` and merge into `develop`.
- Every route needs a signed-in user. Mark exceptions with `@Public()`, and name the needed permission with `@Need()`. The security test finds a route that breaks this.
- Money and marks change only through `packages/rules` and the ledger. A balance is always calculated.
- Anything a school can decide is a setting in `apps/api/src/settings.ts`. If the school has not decided it, the default is empty and the screen says so.
- Messages are rows in the database with a key that can exist once, so a repeated job cannot send a message twice.

## Papers and records

- `records.ts`: photos, registration forms and signed agreements. `agreements.ts` holds the first texts.
- `office.ts`: office documents, certificates and the monthly class.
- `weekly.ts`: the weekly report of each role. It is calculated when it is opened, so nothing is stored.
- `reports.ts`: `/reports/live` shows the school report while the term is running, from the same marks as the signed one.
- `pdf.ts`: the layout of every PDF. A certificate keeps the details of the day it was issued.
