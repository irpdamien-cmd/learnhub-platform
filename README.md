# LearnHub

E-learning and school management for private candidates in Rwanda. One backend and one database serve a public website, portals for six roles, and a student app for Android and iPhone.

| Part | Folder | Built with |
|---|---|---|
| Rules for fees, admission, marking and timetables | `packages/rules` | TypeScript |
| Backend and background jobs | `apps/api` | NestJS, Prisma, PostgreSQL |
| Website and portals | `apps/web` | Next.js |
| Student app | `apps/mobile` | Expo, React Native |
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
