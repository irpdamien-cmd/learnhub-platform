# LearnHub: architecture, permissions, roadmap and compliance

## 1. Architecture

One backend and one database serve the website, all portals and both mobile apps.

```
Website and portals (Next.js) ──┐
                                ├──► API (NestJS) ──► PostgreSQL
Student app (Expo)            ──┘        │
                                         ├──► files and video on disk
                                         └──► background jobs: email, push, reminders, video conversion

Online classes: a Jitsi-compatible video server, chosen in Settings
```

| Choice | Reason |
|---|---|
| TypeScript in every app | Shared validation and types across web, API and mobile |
| NestJS modular monolith | 300 concurrent users do not need microservices; modules keep boundaries clear |
| PostgreSQL + Prisma | Transactions and constraints for money and marks |
| Jobs, limits and sessions in PostgreSQL | A message is saved in the same transaction as its cause, and there is no second service to run. The load test shows that this is enough for 300 students |
| Files on the server's disk | Private, only reached through a permission check, and part of the backup. Cloud storage can be added later behind `apps/api/src/storage.ts` |
| HLS video, H.264, 240p to 720p | Suits phones on mobile data. Each piece needs a signed address that names the student and expires after two hours |
| Jitsi-compatible meetings | Can be self-hosted. LearnHub records joining and staying itself, so attendance does not depend on the video server |

Local development uses the same code, with captured email instead of SMTP. The demo role switcher is refused when the environment is production.

## 2. Data model

The tables are described in `apps/api/prisma/schema.prisma`. Rules enforced by the database itself:

- `LedgerEntry` and `AuditLog` reject update and delete by trigger.
- A payment reference is unique per channel, so one MoMo message cannot be credited twice.
- Balance is always the sum of ledger entries and is never typed in.
- Exclusion constraints stop a teacher, class or room from being booked twice at one time.
- Answer keys sit in their own table, which the student-facing queries never join.
- Each notification has a unique key, so a retry cannot send it twice.
- Money is stored as whole francs.

## 3. Permissions matrix

Y: allowed. O: only for own or assigned records. A: request only, needs Main Administrator approval. Blank: refused.

| Action | Main Admin | Head of School | Accountant | Student Affairs | Teacher | Student |
|---|---|---|---|---|---|---|
| Manage accounts, roles, settings | Y | | | | | |
| View audit log and security reports | Y | | | | | |
| Review and decide applications | Y | | | Y | | |
| Open identity documents | Y | | | Y | | O |
| Change a registration number | Y | | | | | |
| Manage catalogue and calendar | Y | Y | | | | |
| Change fee structure | Y | | | | | |
| View student balances | Y | | Y | | | O |
| Submit payment claim | | | | | | O |
| Verify payment | Y | | Y | | | |
| Reverse, refund or adjust | Y | | A | | | |
| Create content | | | | | O | |
| Approve content | Y | Y | | | | |
| Create and grade assessments | | | | | O | |
| Override an examination result | Y | | | | | |
| Confirm misconduct | Y | Y | | | | |
| Record attendance | | | | Y | O | |
| Build timetable | Y | Y | | | | |
| Approve academic reports | Y | Y | | | | |
| View marks | Y | Y | | | O | O |

The user who records a payment manually cannot be the one who verifies it. Head of School sees totals collected, not individual transactions.

## 4. Further reading

What is open is in [open points](open-points.md), and the legal points are in the [compliance matrix](compliance.md).
