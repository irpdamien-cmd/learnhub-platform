# API

This page is made from the code with `npm run docs:api`. The website and the app use the same routes. Input and output are JSON, except for files.

## Signing in

`POST /api/auth/login` with `{ "email", "password" }` sets a cookie for browsers. Apps add `"client": "mobile"`, receive a `token`, and send it as `Authorization: Bearer TOKEN`. Browser requests that change something also need the header `x-learnhub: 1`; this stops requests forged by other websites.

A 403 answer with `"code": "MFA_SETUP"` or `"MFA_REQUIRED"` means that the second sign-in step is missing. Use `/api/auth/mfa/setup` and `/api/auth/mfa/verify`.

## Answers

| Status | Meaning |
|---|---|
| 400 | The input is not valid. `fields` lists each problem as `{ "path", "message" }` |
| 401 | Not signed in |
| 403 | Not allowed |
| 404 | Not found, or not yours |
| 409 | The state does not allow it, for example a clash in the timetable |
| 429 | Too many attempts |
| 500 | A fault. `reference` helps to find it in the server log |

Times are ISO 8601 in UTC. Days are `YYYY-MM-DD` in Kigali. Money is in whole Rwandan francs.

## Routes

The last column is the permission that is needed. The table of roles is in [architecture and permissions](02-architecture-and-permissions.md). Staff of a school only reach records of that school.

### public

| Method | Address | Needs |
|---|---|---|
| GET | `/api/public/site` | Everyone |
| POST | `/api/public/contact` | Everyone |
| GET | `/api/public/enquiries` | `applications.review` or `settings.manage` |
| POST | `/api/public/enquiries/:id/handled` | `applications.review` or `settings.manage` |

### admin

| Method | Address | Needs |
|---|---|---|
| GET | `/api/admin/schools` | `schools.manage` or `users.manage` or `classes.manage` |
| POST | `/api/admin/schools` | `schools.manage` |
| PATCH | `/api/admin/schools/:id` | `schools.manage` |
| GET | `/api/admin/users` | `users.manage` |
| POST | `/api/admin/users` | `users.manage` |
| PATCH | `/api/admin/users/:id` | `users.manage` |
| GET | `/api/admin/settings` | `settings.manage` |
| PUT | `/api/admin/settings/:key` | `settings.manage` |
| GET | `/api/admin/audit` | `audit.view` |

### catalogue

| Method | Address | Needs |
|---|---|---|
| GET | `/api/catalogue` | Anyone signed in |
| POST | `/api/catalogue/subjects` | `catalogue.manage` |
| POST | `/api/catalogue/subjects/:id/chapters` | `catalogue.manage` |
| POST | `/api/catalogue/combinations` | `catalogue.manage` |
| PATCH | `/api/catalogue/combinations/:id` | `catalogue.manage` |
| POST | `/api/catalogue/years` | `settings.manage` |

### classes

| Method | Address | Needs |
|---|---|---|
| GET | `/api/classes` | Anyone signed in |
| POST | `/api/classes` | `classes.manage` |
| POST | `/api/classes/:id/teachers` | `classes.manage` |
| POST | `/api/classes/assignments/:id/remove` | `classes.manage` |
| GET | `/api/classes/teachers` | `classes.manage` or `teachers.view` or `timetable.manage` |

### students

| Method | Address | Needs |
|---|---|---|
| GET | `/api/students` | `students.view` or `marks.view` |
| PATCH | `/api/students/:id` | `students.manage` |
| POST | `/api/students/:id/registration-number` | `students.correct_number` |

### application

| Method | Address | Needs |
|---|---|---|
| GET | `/api/application` | `learn` |
| PATCH | `/api/application` | `learn` |
| POST | `/api/application/documents` | `learn` |
| DELETE | `/api/application/documents/:id` | `learn` |
| GET | `/api/application/documents/:id` | `learn` |
| POST | `/api/application/submit` | `learn` |

### applications

| Method | Address | Needs |
|---|---|---|
| GET | `/api/applications` | `applications.review` |
| GET | `/api/applications/:id` | `applications.review` |
| GET | `/api/applications/documents/:id` | `applications.review` |
| POST | `/api/applications/documents/:id/review` | `applications.review` |
| POST | `/api/applications/:id/decide` | `applications.review` |

### assessments

| Method | Address | Needs |
|---|---|---|
| GET | `/api/assessments/questions` | `assessments.create` |
| POST | `/api/assessments/questions` | `assessments.create` |
| GET | `/api/assessments` | `assessments.create` or `marks.view` |
| POST | `/api/assessments` | `assessments.create` |
| POST | `/api/assessments/:id/publish` | `assessments.create` |
| POST | `/api/assessments/:id/release` | `assessments.create` |
| GET | `/api/assessments/:id/attempts` | `assessments.create` or `marks.view` or `integrity.review` |
| GET | `/api/assessments/attempts/:id` | `assessments.create` or `marks.view` or `integrity.review` |
| PUT | `/api/assessments/attempts/:id/grades` | `assessments.create` |
| POST | `/api/assessments/attempts/:id/override` | `results.override` |
| GET | `/api/assessments/integrity/queue` | `integrity.review` |
| POST | `/api/assessments/integrity/:id/decide` | `integrity.review` |

### my/assessments

| Method | Address | Needs |
|---|---|---|
| GET | `/api/my/assessments` | `learn` |
| POST | `/api/my/assessments/:id/start` | `learn` |
| GET | `/api/my/assessments/attempts/:id` | `learn` |
| PUT | `/api/my/assessments/attempts/:id/answers` | `learn` |
| POST | `/api/my/assessments/attempts/:id/submit` | `learn` |
| POST | `/api/my/assessments/attempts/:id/integrity` | `learn` |
| GET | `/api/my/assessments/attempts/:id/result` | `learn` |

### auth

| Method | Address | Needs |
|---|---|---|
| POST | `/api/auth/register` | Everyone |
| POST | `/api/auth/verify` | Everyone |
| POST | `/api/auth/login` | Everyone |
| GET | `/api/auth/me` | Anyone signed in |
| POST | `/api/auth/logout` | Anyone signed in |
| GET | `/api/auth/sessions` | Anyone signed in |
| DELETE | `/api/auth/sessions/:id` | Anyone signed in |
| POST | `/api/auth/mfa/setup` | Anyone signed in |
| POST | `/api/auth/mfa/verify` | Anyone signed in |
| POST | `/api/auth/forgot` | Everyone |
| POST | `/api/auth/reset` | Everyone |
| POST | `/api/auth/password` | Anyone signed in |
| POST | `/api/auth/demo` | Everyone |

### content

| Method | Address | Needs |
|---|---|---|
| GET | `/api/content` | `content.create` or `content.approve` |
| POST | `/api/content/chapters` | `content.create` |
| POST | `/api/content` | `content.create` |
| POST | `/api/content/:id/youtube` | `content.create` |
| POST | `/api/content/:id/versions` | `content.create` |
| POST | `/api/content/:id/submit` | `content.create` |
| GET | `/api/content/versions/:id/preview` | `content.create` or `content.approve` |
| GET | `/api/content/versions/:id/file` | `content.create` or `content.approve` |
| POST | `/api/content/versions/:id/review` | `content.approve` |
| PATCH | `/api/content/:id` | `content.approve` |

### library

| Method | Address | Needs |
|---|---|---|
| GET | `/api/library` | `learn` |
| GET | `/api/library/:id/open` | `learn` |
| GET | `/api/library/:id/file` | `learn` |
| POST | `/api/library/:id/progress` | `learn` |

### media

| Method | Address | Needs |
|---|---|---|
| GET | `/api/media/:version/:user/:expires/:signature/:file` | Everyone |

### dashboard

| Method | Address | Needs |
|---|---|---|
| GET | `/api/dashboard` | Anyone signed in |

### system

| Method | Address | Needs |
|---|---|---|
| GET | `/api/system/health` | Everyone |
| GET | `/api/system/status` | `system.view` |

### admin/demo

| Method | Address | Needs |
|---|---|---|
| GET | `/api/admin/demo` | `settings.manage` |
| POST | `/api/admin/demo/remove` | `settings.manage` |

### finance

| Method | Address | Needs |
|---|---|---|
| GET | `/api/finance/mine` | `learn` |
| POST | `/api/finance/claims` | `learn` |
| GET | `/api/finance/claims` | `finance.view` |
| GET | `/api/finance/claims/:id/evidence` | `finance.view` |
| POST | `/api/finance/students/:id/payments` | `finance.record` |
| POST | `/api/finance/claims/:id/verify` | `finance.verify` |
| POST | `/api/finance/claims/:id/reject` | `finance.verify` |
| GET | `/api/finance/students` | `finance.view` |
| GET | `/api/finance/students/:id` | `finance.view` |
| GET | `/api/finance/receipts/:id` | `finance.view` or `learn` |
| GET | `/api/finance/overview` | `finance.totals` |
| GET | `/api/finance/export.csv` | `finance.view` |
| POST | `/api/finance/adjustments` | `finance.request_adjustment` |
| GET | `/api/finance/adjustments` | `finance.adjust` or `finance.request_adjustment` |
| POST | `/api/finance/adjustments/:id/decide` | `finance.adjust` |
| GET | `/api/finance/fees` | `finance.view` or `fees.manage` |
| PUT | `/api/finance/fees` | `fees.manage` |
| DELETE | `/api/finance/fees/:id` | `fees.manage` |
| POST | `/api/finance/terms/:id/bill` | `fees.manage` |

### notifications

| Method | Address | Needs |
|---|---|---|
| GET | `/api/notifications` | Anyone signed in |
| POST | `/api/notifications/read` | Anyone signed in |
| POST | `/api/notifications/devices` | Anyone signed in |
| DELETE | `/api/notifications/devices/:token` | Anyone signed in |
| GET | `/api/notifications/templates` | `settings.manage` |
| PUT | `/api/notifications/templates/:key` | `settings.manage` |
| GET | `/api/notifications/deliveries` | `system.view` |

### documents

| Method | Address | Needs |
|---|---|---|
| GET | `/api/documents` | Anyone signed in |
| POST | `/api/documents` | `documents.manage` |
| PATCH | `/api/documents/:id` | `documents.manage` |
| GET | `/api/documents/people` | `documents.manage` |
| POST | `/api/documents/:id/share` | `documents.manage` |
| POST | `/api/documents/:id/unshare` | `documents.manage` |
| GET | `/api/documents/:id/file` | Anyone signed in |
| GET | `/api/documents/samples/:name` | `documents.view` or `documents.manage` |

### certificates

| Method | Address | Needs |
|---|---|---|
| GET | `/api/certificates/students/:id` | `certificates.manage` |
| GET | `/api/certificates` | `certificates.manage` |
| POST | `/api/certificates` | `certificates.manage` |
| POST | `/api/certificates/:id/withdraw` | `certificates.manage` |
| GET | `/api/certificates/mine` | `learn` |
| GET | `/api/certificates/:id/pdf` | `learn` or `certificates.manage` |

### office-classes

| Method | Address | Needs |
|---|---|---|
| GET | `/api/office-classes` | Anyone signed in |
| POST | `/api/office-classes` | `calendar.manage` |
| POST | `/api/office-classes/:id/cancel` | `calendar.manage` |
| GET | `/api/office-classes/:id/register` | `attendance.record` or `attendance.view` or `calendar.manage` |
| PUT | `/api/office-classes/:id/register` | `attendance.record` or `calendar.manage` |

### records

| Method | Address | Needs |
|---|---|---|
| GET | `/api/records/photo` | Anyone signed in |
| POST | `/api/records/photo` | Anyone signed in |
| GET | `/api/records/students/:id/photo` | `students.records` |
| GET | `/api/records/registration-form` | `learn` |
| GET | `/api/records/students/:id/registration-form` | `students.records` |
| GET | `/api/records/applications/:id/registration-form` | `applications.review` |
| GET | `/api/records/agreement` | Anyone signed in |
| POST | `/api/records/agreement/sign` | Anyone signed in |
| GET | `/api/records/agreement/pdf` | Anyone signed in |
| GET | `/api/records/agreements` | `students.records` |
| GET | `/api/records/agreements/:userId/pdf` | `students.records` |
| POST | `/api/records/agreements` | `settings.manage` |

### reports

| Method | Address | Needs |
|---|---|---|
| GET | `/api/reports` | `reports.prepare` or `reports.approve` |
| POST | `/api/reports/prepare` | `reports.prepare` |
| PATCH | `/api/reports/:id` | `reports.prepare` |
| POST | `/api/reports/approve` | `reports.approve` |
| GET | `/api/reports/mine` | `learn` |
| GET | `/api/reports/live` | `marks.view` or `reports.prepare` |
| GET | `/api/reports/live/mine` | `learn` |
| GET | `/api/reports/live/mine/pdf` | `learn` |
| GET | `/api/reports/live/:studentId/pdf` | `reports.prepare` or `students.records` |
| GET | `/api/reports/:id/pdf` | `learn` or `reports.prepare` or `reports.approve` |

### schedule

| Method | Address | Needs |
|---|---|---|
| GET | `/api/schedule` | Anyone signed in |
| POST | `/api/schedule/events` | `calendar.manage` |
| DELETE | `/api/schedule/events/:id` | `calendar.manage` |
| GET | `/api/schedule/rooms` | `timetable.manage` |
| POST | `/api/schedule/rooms` | `timetable.manage` |
| GET | `/api/schedule/availability` | Anyone signed in |
| PUT | `/api/schedule/availability` | Anyone signed in |
| POST | `/api/schedule/lessons` | `timetable.manage` |
| POST | `/api/schedule/lessons/:id/cancel` | `timetable.manage` |
| POST | `/api/schedule/lessons/:id/move` | `timetable.manage` |
| GET | `/api/schedule/lessons/:id/register` | `attendance.view` or `attendance.record` |
| PUT | `/api/schedule/lessons/:id/register` | `attendance.record` |
| GET | `/api/schedule/attendance/mine` | `learn` |
| POST | `/api/schedule/lessons/:id/join` | Anyone signed in |
| POST | `/api/schedule/visits/:id` | `learn` |
| POST | `/api/schedule/lessons/:id/end` | Anyone signed in |
| GET | `/api/schedule/terms` | `timetable.manage` |

### sessions

| Method | Address | Needs |
|---|---|---|
| GET | `/api/sessions` | Anyone signed in |
| GET | `/api/sessions/options` | `learn` |
| GET | `/api/sessions/times` | `learn` |
| POST | `/api/sessions` | `learn` |
| POST | `/api/sessions/:id/admit` | Anyone signed in |
| POST | `/api/sessions/:id/decline` | Anyone signed in |
| POST | `/api/sessions/:id/cancel` | Anyone signed in |
| POST | `/api/sessions/:id/join` | Anyone signed in |
| POST | `/api/sessions/:id/end` | Anyone signed in |

### weekly-reports

| Method | Address | Needs |
|---|---|---|
| GET | `/api/weekly-reports` | Anyone signed in |
| GET | `/api/weekly-reports/:week` | Anyone signed in |
| GET | `/api/weekly-reports/:week/pdf` | Anyone signed in |
