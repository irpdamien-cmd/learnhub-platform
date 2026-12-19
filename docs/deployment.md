# Putting LearnHub on a server

The container files have not been run yet, because the computer where LearnHub was built has no Docker. Try them on a test server first.

## Before real students use it

- Choose hosting. Law 058/2021 asks for personal data to be stored in Rwanda unless the National Cyber Security Authority authorises otherwise. See the [compliance matrix](compliance.md).
- Have a domain, an email account that can send by SMTP, and a Jitsi-compatible video server.
- Keep the test server and the real server apart, with their own databases and secrets.

A server with 4 processor cores, 8 GB of memory and a fast disk is a reasonable start for 300 students at once. Measure it with `npm run test:load`. An hour of video needs roughly 1 to 2 GB on disk for all quality levels together with the original.

## First start

1. Install Docker with Compose. Copy the code to the server.
2. Create `.env.production`:

```
APP_ENV=production
APP_SECRET=        # 64 hex characters, from: openssl rand -hex 32
WEB_ORIGIN=https://learnhub.example
API_PROCESSES=4
MAIL_DRIVER=smtp
MAIL_FROM=LearnHub <info.learnhub@gmail.com>
SMTP_URL=smtps://USER:PASSWORD@smtp.example:465
```

3. Create `.env` for Compose itself:

```
DOMAIN=learnhub.example
POSTGRES_PASSWORD=  # long, letters and digits only
BACKUP_PATH=/mnt/backup-disk/learnhub
```

`BACKUP_PATH` must be on another disk and writable by user 1000.

4. Point the domain to the server and run `docker compose up -d --build`. The certificate for https is made automatically.
5. Create the first Main Administrator:

```
docker compose run --rm api node dist/seed.js admin EMAIL "FULL NAME"
```

6. On the website, choose "I forgot my password" with that email. At the first sign-in, set up the code app.
7. In **Settings**, set where students pay (bank, account, name and the code they press; or the PAYMENT_ lines in `.env` before the first start), the instalments, the documents and the video server. Add the school year, then the schools and staff.

For Gmail, SMTP needs an app password, and Gmail limits the number of messages per day. A school with hundreds of students needs a mail service made for this.

## A new version

Make a backup, get the new code, and run `docker compose up -d --build`. Database changes are applied before the new backend starts. To go back, use the old code and, if the database changed, restore the backup.

## Watching it

`/api/system/health` answers when the backend and the database work; let a monitoring service call it every minute. **System and tests** shows background jobs, waiting emails and failed videos. `docker compose logs api` shows errors with the reference that the user saw.

## More than one server

Sessions, limits and jobs are in the database, so several backends can share it. Turn `RUN_WORKER` on in one only, and give all of them the same `STORAGE_DIR` on a shared disk.
