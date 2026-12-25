# LearnHub

E-learning and school management in Rwanda, for primary and secondary students, private candidates and professional courses. One backend and one database serve a public website, portals for six roles, and an app for students and teachers on Android and iPhone.

| Part | Folder | Built with |
|---|---|---|
| Rules for fees, admission, marking and timetables | `packages/rules` | TypeScript |
| Backend and background jobs | `apps/api` | NestJS, Prisma, PostgreSQL |
| Website and portals | `apps/web` | Next.js |
| Phone app | `apps/mobile` | Expo, React Native |
| Tests and tools | `e2e`, `scripts` | Node.js, Playwright |

## Start it on this computer

After the first setup, double-click **Start LearnHub.cmd** in this folder. Keep its window open while you use LearnHub.

The first setup, or a setup on another computer:

You need Node.js 26 or newer. On the computer where LearnHub was built, Node.js and Git are in `.tools`; add them to the path first:

```powershell
$env:Path = "$PWD\.tools\node;$PWD\.tools\git\cmd;$env:Path"
```

Then, in this folder:

```powershell
npm ci
```
```powershell
npm run setup
```
```powershell
npm run db start
```
```powershell
npm run build
```
```powershell
npm run migrate
```
```powershell
npm run seed demo
```

Start the backend and the website, each in its own window:

```powershell
npm start -w apps/api
```
```powershell
npm start -w apps/web
```

Open http://localhost:3000/login. In the demo, buttons under the sign-in form open each of the six roles. All people and results in the demo are invented. The buttons do not exist on a production server.

### Removing the demo students

Every invented student has an account ending in `@demo.learnhub.test`. The Main Administrator removes them all under **System and tests**, with the button **Remove demo students** (it asks to type REMOVE DEMO STUDENTS). The same from the command line:

```powershell
npm run seed remove-demo
```

This removes those students with their applications, papers, payments, tests, attendance, personal sessions and files. Real students, staff, lessons and the change history stay, and the change history records the removal. Payment lines of real students can still never be deleted. The demo staff accounts stay; block them under **Staff accounts** when they are no longer needed.

### Creating the real accounts

Real people and their first passwords are kept in a file that never goes to GitHub, such as `.data/accounts.json` (the `.data` folder is ignored by git). The file lists new schools, staff with their role, school, email and first password, the subjects a teacher teaches, and, on a test computer only, test students. See `apps/api/src/accounts.ts` for the format. Then:

```powershell
npm run seed accounts .data/accounts.json
```

People who already have an account are left as they are, so the command can be run again, for example after classes are added so that teachers are given them. Each new person must choose their own password at the first sign-in, and staff other than teachers also set up a sign-in code. The Main Administrator can later change anyone's email under **Staff accounts**. Test students use the `@demo.learnhub.test` domain, so **Remove demo students** deletes them; they are refused in production.

Every portal page has a **User manual** for the person's role. Teachers find the PowerPoint and Word lesson templates on their Home page and in the manual; the files are in `apps/web/public/templates`.

## Guides

- [Requirements and catalogue](docs/01-requirements-and-catalogue.md)
- [Architecture and permissions](docs/02-architecture-and-permissions.md)
- [Development, database and settings](docs/development.md)
- [Testing](docs/testing.md)
- [API](docs/api.md)
- [Mobile app](docs/mobile.md)
- [Putting LearnHub on a server](docs/deployment.md)
- [Backup and recovery](docs/backup.md)
- [Compliance matrix](docs/compliance.md)
- [What is not finished](docs/open-points.md)
