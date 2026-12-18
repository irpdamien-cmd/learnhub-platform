# LearnHub: architecture, permissions, roadmap and compliance

## 1. Architecture

One backend and one database serve the website, all portals and both mobile apps.

```
Next.js web (public site + portals)  ─┐
Expo app (Android, iOS)              ─┼─► NestJS API ─► PostgreSQL
                                      │       ├─► job queue (pg-boss, in PostgreSQL)
Video player ◄── CDN ◄── S3 storage ◄─┘       ├─► worker: email, push, PDF, video transcoding
Online class ◄── LiveKit ◄── signed token ────┘
```

| Choice | Reason |
|---|---|
| TypeScript in every app | Shared validation and types across web, API and mobile |
| NestJS modular monolith | 300 concurrent users do not need microservices; modules keep boundaries clear |
| PostgreSQL + Prisma | Transactions and constraints for money and marks |
| pg-boss rather than Redis at launch | A job is queued in the same transaction as the record that caused it, and there is one service fewer to run. Redis can be added for caching if load tests show a need |
| S3-compatible storage | Private buckets and signed URLs; works with any provider, including one in Rwanda |
| HLS video, H.264, 240p to 720p | Suits phones on mobile data; video never passes through the API |
| LiveKit | Can be self-hosted; join and leave webhooks give real attendance durations |

Local development uses the same code with adapters: files on disk instead of S3, and captured email instead of SMTP. Adapters are chosen by environment variables. The demo role switcher is refused when the environment is production.

## 2. Data model

| Area | Tables |
|---|---|
| Access | users, roles, permissions, role_permissions, user_roles, sessions, auth_tokens, audit_logs, settings |
| Admission | applications, guardians, documents, application_events, students |
| Academic | academic_years, terms, subjects, combinations, combination_subjects, chapters, classes, enrolments, teachers, teacher_assignments |
| Content | materials, material_versions, material_reviews, video_assets, lesson_progress |
| Assessment | questions, answer_keys, assessments, assessment_questions, attempts, answers, grades, integrity_events, integrity_reviews |
| Finance | fee_structures, fee_items, payment_plans, instalments, student_accounts, payment_claims, ledger_entries, receipts, adjustment_requests |
| Operations | rooms, teacher_availability, lessons, attendance, meetings, meeting_participants, calendar_events |
| Output | reports, notification_templates, notifications, notification_deliveries |

Rules enforced by the database itself:

- `ledger_entries` and `audit_logs` reject update and delete by trigger.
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

## 4. Roadmap

| Phase | Delivers | Proof of completion |
|---|---|---|
| 1 Discovery | These documents, schema | Approved decisions |
| 2 Foundation | API, database, sign-in, roles, audit | Permission tests for every role |
| 3 Institution | Applications, documents, catalogue, calendar | Application to decision, end to end |
| 4 Learning | Content approval, library, video, assessments | Teacher to student, end to end |
| 5 Finance | Claims, ledger, receipts, reports | Restricted actions blocked in tests |
| 6 Academic | Timetable, attendance, meetings, notifications, reports | No conflicts; one reminder per lesson |
| 7 Advanced | Retakes, recommendations, integrity, analytics | Attempts preserved in tests |
| 8 Mobile | Android and iOS apps | Installable builds |
| 9 Quality | Security scans, 300-user load test, accessibility | Published results |
| 10 Delivery | Guides, test dashboard, GitHub push | Confirmed commit |

## 5. Compliance starting point

Nothing here claims certification. Each row needs confirmation by LearnHub or its adviser.

| Requirement | Source | Platform response |
|---|---|---|
| Personal data stored in Rwanda unless authorised | Law 058/2021, art. 50, per DLA Piper and PwC summaries | Host in Rwanda, or obtain the certificate from the National Cyber Security Authority (NCSA) first |
| Registration as data controller | Law 058/2021, NCSA | LearnHub action |
| Breach report within 48 hours | LearnHub procedure ICT-02 | Incident log and checklist |
| Electronic receipt for each payment | LearnHub compliance document 3.6, RRA | Platform receipt has a field for the RRA receipt number; it does not replace it |
| Verifiable records of marks | LearnHub compliance document 3.2, NESA | Preserved attempts and audit log |
| Annual security audit | LearnHub compliance document 3.5, RISA | Scan reports kept as input |
