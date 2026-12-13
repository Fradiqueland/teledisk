# TeleDisk for Android

**0.1.1** · Android 10 or later · 10 languages

Browse the same private Telegram channel as TeleDisk Desktop and Web. The app bundles its interface, Telegram client and catalog code inside the APK. It uses Android System WebView to run them and connects directly to Telegram over secure WebSockets. No TeleDisk Web account or PHP server is required.

## Language

Tap the globe at the top to switch languages. The first launch follows your device’s language preferences when supported. TeleDisk saves your choice on the device. Changing languages preserves the current folder, search and sign-in form.

English · Português · Español · Français · हिन्दी · العربية · 中文 · বাংলা · Русский · Bahasa Indonesia

## Download the APK

[**Download the latest stable APK**](https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk) · [Current version and SHA-256](https://github.com/Fradiqueland/teledisk/releases/tag/android-latest)

Open the download link on your phone or scan this QR code from another screen.

<img src="../.github/assets/android.png" width="196" alt="QR code for the Android APK on GitHub">

Install this APK over version 0.1.0 to keep your saved session. The release installs separately from the earlier test app. Sign in again in the new app. Disconnect the old session before uninstalling the test app.

## Getting started

1. Use a current Android System WebView (Chromium 120 or newer). Download the APK above and open it from Downloads.
2. Open the **ⓘ** guide. Enter your own API ID and API hash from [Telegram](https://my.telegram.org/apps). Sign in by phone or use another device to scan the QR code. Telegram may also request your two-step verification password.
3. Open an existing private TeleDisk channel or confirm creation of a new one. Test with disposable files first. Keep an independent backup and avoid editing the catalog from two devices at once.
4. Create folders, search by name and select files using the Android document picker. Tap a file to download it. TeleDisk checks its size and any stored hashes before showing the system save dialog.

Tap **Antonio Fradique** or his photo on either screen for the shared author panel, [website](https://antoniofradique.net/), social profiles, PDF tutorial, other editions and GitHub Releases. These links open outside the app. Some legacy download and tutorial URLs may be unavailable.

## Privacy and limitations

- The app requests Internet access. The Android file picker grants access to the documents you select.
- Saving your Telegram authorization is optional. Android Keystore protects the encryption key. Anyone with access to your unlocked device can use the saved session. Use **Disconnect** to sign out and check active sessions in Telegram under **Settings → Devices**.
- File encryption is optional for uploads. Catalog and file passphrases stay in memory. An unencrypted catalog exposes file names. A verified download uses temporary private storage, so allow space for the file and its final copy.
- Keep the app in the foreground during transfers. This version has no background sync, system drive mount or recovery editor. The APK is distributed through GitHub Releases. There is no Play Store release.

## Build a local test APK

Use Linux with Node.js 24, JDK 21, Python 3, zip and the Android SDK. Set `ANDROID_HOME`, install `platforms;android-36` and `build-tools;36.0.0`, then run from the repository root.

```sh
npm ci --prefix TeleDiskWeb --ignore-scripts
cd TeleDiskAndroid
./build.sh
adb install -r out/TeleDisk-0.1.1.apk
```

The build generates a local development signing key in `out/`. Keep it private for updates to your test installation. Builds signed with another key cannot update it. For release signing, set `TD_ANDROID_KEYSTORE` and `TD_ANDROID_PASSWORD_FILE` to paths outside the repository.

## Maintaining the permanent download

Keep the `android-latest` release in place. Publish a stable release tagged `android-vX.Y.Z` with a signed `TeleDisk-X.Y.Z.apk` attached. The [download workflow](../.github/workflows/android-latest.yml) selects the highest published Android version, checks its digest, package name, version and signing certificate, then updates `TeleDisk.apk`. Drafts, pre-releases and desktop releases are excluded.

The workflow runs on release events and checks daily for late uploads. If another workflow publishes with `GITHUB_TOKEN`, trigger **Update stable Android download** manually for an immediate refresh or wait for the daily check.

## Tests

```sh
node bundle.mjs
CHROME=/usr/bin/chromium node tests/ui.mjs
bash tests/smoke.sh
```

The browser test checks the production layout and author links. A separate test bundle simulates Telegram and Android messages to verify an encrypted file round trip. The smoke test needs a running Android emulator with adb. A successful smoke test does not verify a real Telegram login.
