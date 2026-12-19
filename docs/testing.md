# Testing

Start the database and build first: `npm run db start`, `npm run build`. Every test makes its own database with invented people and removes it afterwards. None touches development or production data.

| Command | What it checks |
|---|---|
| `npm test` | The rules, then every backend workflow and permission on a real PostgreSQL |
| `npm run test:browser` | Each role's workflow, and every page at computer and phone size, light and dark, with automatic accessibility checks (WCAG 2.2 A and AA). Uses Microsoft Edge. |
| `npm run test:mobile` | Types, the Android and iOS bundles, and the app's screens against the real backend |
| `npm run test:security` | Known weaknesses in packages, secrets in the code, every route for every role, forged requests, password guessing, hostile input, uploads, video links, page protection, production rules |
| `npm run test:load` | 300 students at once for three minutes, including the same test at the same moment. `npm run test:load 500 300` runs 500 students for 300 seconds. |
| `npm run test:backup` | Makes a backup, restores it, and compares every record and file |

Each complete run writes a file in `test-results`. The Main Administrator sees them, with their dates, under **System and tests**, next to the live state of the database, storage, email, video and background jobs. The page shows only what these files say, so an area that was not tested is missing there.

## Limits of these tests

- The app's screens are tested in a browser. The camera, push messages, screenshot blocking, secure storage and the video room need a real phone.
- The browser test does not hold a real online class with several people.
- Load is measured on one computer, without the internet in between. Measure again on the real server.
- Automatic accessibility checks find only part of all problems. Test with a screen reader and with real students.
- The security test does not replace an independent penetration test.
