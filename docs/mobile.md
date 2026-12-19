# Mobile app

A native app for students, for Android and iPhone, in `apps/mobile`. It uses the same backend as the website. Staff are sent to the website.

| Area | What the app does |
|---|---|
| Sign-in | Email and password, and a code if it is on. The session key is in the phone's secure store. |
| Lessons | Video streaming without download, PDF notes, progress. Notes that the teacher marked as downloadable can be kept for reading without a connection. |
| Tests | All eight question types, saving while you write, the server's clock, the same results and retakes as the website |
| Classes | Timetable, calendar, online class inside the app with attendance |
| Fees | Balance, where to pay, sending payment details, receipts |
| Other | Reports, attendance, messages, push notifications, profile, password, light and dark |

Home, lessons and the timetable show the last saved copy when there is no connection. Signing out removes everything saved on the phone.

Screenshots are blocked during video and tests on Android. On iPhone the picture is hidden while recording. This makes copying harder; it cannot stop someone filming the screen with another phone.

During an exam with a camera, the app shows the student their own picture and reports if the camera stops or if the student leaves the app. It does not look for faces or poor light; only the website does that. The same four warnings and review by a person apply.

A web view is used in two places only: to draw PDF pages, with a page that ships inside the app, and for the video room of the meeting server.

## Build it for phones

You need a free Expo account, a Google Play developer account and an Apple developer account. iPhone apps can be built with Expo's service, without a Mac.

1. In `apps/mobile`, run `npx eas-cli login` and `npx eas-cli init`. This adds the project id that push notifications need.
2. Put the addresses of the test and real server in `eas.json`.
3. For push on Android, create a Firebase project and upload its key with `npx eas-cli credentials`.
4. `npx eas-cli build --profile test --platform android` makes an APK that you can install directly.
5. `npx eas-cli build --profile production` makes the files for the stores.

The app identifier is `rw.learnhub.student`. Change it before the first store release if you want another one; it cannot change later.

## Work on it

```powershell
npm ci
```
```powershell
$env:EXPO_PUBLIC_SERVER_URL = "http://YOUR-COMPUTER-ADDRESS:3000"; npm start
```

After updating `pdfjs-dist`, run `npm run viewer`.

## Lettering

The website, the PDFs and the iPhone app use Times New Roman. Android phones do not have it and it may not be copied into an app without a licence, so Android uses Tinos, a free typeface with the same letter widths and nearly the same shapes.
