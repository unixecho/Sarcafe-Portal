# The iOS and Android apps: decisions and road map (started 2027-01-01)

## The decision
**Capacitor 8, one shell for both phones, opening the live staff app** (`native/`). One codebase: a fix on the website is in the app at once, with no store review. React Native would mean writing every screen twice. Capacitor 9 is newer but needs Node 24 (this PC has 22); moving later is a small step.

It is for the **team**, not for customers. Apple can refuse an app that is only a website in a frame (guideline 4.2), so phase 2 adds what a website cannot do, and distribution starts private.

## State today (phase 1, done)
- `native/` has its own `package.json`; the website's install and build never touch it.
- Android: debug build made on the owner's PC (4.6 MB, target API 36, only the internet permission) and opened in the emulator: the live login online, a Hebrew "no connection" page offline.
- iOS: the Xcode project exists. **It was never compiled**: that needs a Mac.
- The site recognises the app by `SarcafeStaffApp/` in the user agent (`detectNativeApp`, `src/lib/staff/gate-rules.ts`) and hides the Google button (Google refuses sign-in in an app's web view), the "add to home screen" hints and the browser-alerts gate. This text can be faked, so it must never grant access to anything.
- `allowBackup` is off, so a login never lands in a cloud backup.

## Before anyone on the team gets it
1. **Alerts.** Web Push does not work inside the app, and the owner's rule is that nobody works without alerts. Needs: a Firebase project (Android), an Apple push key (iOS), a table for device tokens, and a second sender next to `src/lib/push/staff.ts`. Until then the app is for testing only.
2. **Owners.** The app signs in with the personal code, and a code never opens owner actions. Owners stay on the website until Google / Apple sign-in through the system browser is added. Offering Google on iPhone means also offering an equivalent private sign-in (guideline 4.8).
3. **Account removal and privacy.** The stores ask how a person deletes their account and for a privacy page that covers staff data.
4. Something native worth having: the camera for a photo of a shortage, a home-screen shortcut to "דיווח על חוסרים".

## What only the owner can do
| What | Why | Cost (check when paying) |
|---|---|---|
| Apple Developer account, as the business | TestFlight and the App Store; needs a D-U-N-S number | about $99 a year |
| Google Play developer account, as the business | internal testing and Play; a personal account has a longer test period | about $25 once |
| Approve the app id `app.sarcafe.staff` | it can never change after the first upload | |
| A way to build for iPhone | no Mac here: a cloud Mac builder | free tiers exist |

Distribution: Android → Play internal testing. iPhone → TestFlight, then an unlisted App Store app (a link, not in search).

## Store rules checked on 2027-01-01 (check again before uploading)
- Apple: built with Xcode 26 / the iOS 26 SDK today; **from April 2027 the iOS 27 SDK and iOS 15 as the minimum** ([Apple](https://developer.apple.com/news/upcoming-requirements/)).
- Google Play: target API 36 for new apps and updates since 2026-08-31 ([Google](https://developer.android.com/google/play/requirements/target-sdk)). The next level is expected around August 2027. The 16 KB page rule was not confirmed in this check.

## Building Android on this PC
Java fails with "Unable to establish loopback connection" when it runs from the Claude app, because that app's AppData is redirected. Give it a folder outside AppData:
```powershell
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21.0.7.6-hotspot'; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
New-Item -ItemType Directory -Force native\.tmp | Out-Null; $env:JAVA_TOOL_OPTIONS = "-Djdk.net.unixdomain.tmpdir=$PWD\native\.tmp"
cd native; npm install; npx cap sync android; cd android; .\gradlew.bat assembleDebug
```
The signing key for the Play upload does not exist yet. It must never be in the repository.
