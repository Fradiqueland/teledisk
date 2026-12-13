# TeleDisk for Android

**0.1.2** · Android 10 or later · 10 languages

Browse the same private Telegram channel as TeleDisk Desktop and Web. The app bundles its interface, Telegram client and catalog code inside the APK. It uses Android System WebView to run them and connects directly to Telegram over secure WebSockets. No TeleDisk Web account or PHP server is required.

## Language

Tap the globe at the top to switch languages. The first launch follows your device’s language preferences when supported. TeleDisk saves your choice on the device. Changing languages preserves the current folder, search and sign-in form.

English · Português · Español · Français · हिन्दी · العربية · 中文 · বাংলা · Русский · Bahasa Indonesia

## Download the APK

[**Download the latest stable APK**](https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk) · [Current version and SHA-256](https://github.com/Fradiqueland/teledisk/releases/tag/android-latest)

Open the download link on your phone or scan this QR code from another screen.

<img src="../.github/assets/android.png" width="196" alt="QR code for the Android APK on GitHub">

Install this APK over the official 0.1.0 or 0.1.1 build to keep your saved session. The release installs separately from the earlier test app. Sign in again in the new app. Disconnect the old session before uninstalling the test app.

## Check for updates

Tap **Antonio Fradique** or his photo, then **Check for updates**. This works before and after signing in. The panel shows your installed version. With a newer stable release, tap **Download APK**, open the download and choose **Update**. Leave the existing app installed. Users on older builds need to install 0.1.2 or later once to get this button.

The check contacts GitHub only on request and sends no Telegram account data. It reads the stable Android release and checks that its version and checksum match the published download metadata. An unavailable or inconsistent response shows a retry message. The app never installs updates automatically.

## Getting started

1. Use Android 10 or later with a current Android System WebView (Chromium 120 or newer). Open the official APK from Downloads. If Android asks for permission to install from this source, grant it only to the app you used for the download and disable it again afterwards.
2. Tap **ⓘ**. For a new sign-in, both methods require your own **API ID** and **API hash**. At [my.telegram.org/apps](https://my.telegram.org/apps), enter your international phone number and the code sent to Telegram. Under **API development tools**, choose your existing application or create one with a title and short name. Copy both values into TeleDisk. Never send anyone your keys, passwords or codes.
3. With one phone, choose **Phone number**, include the country code and enter the latest sign-in code. For QR sign-in, use another device with the correct Telegram account. Open **Settings → Devices → Link Desktop Device** there and scan the code on the Android screen. Enter your Telegram two-step verification password if requested.
4. TeleDisk finds your private channel automatically. If asked to create one when you already have files, check the Telegram account first. Keep the channel private, with no other members, linked discussion group or auto-delete. Preserve the channel name, description and messages. Enter your catalog passphrase if prompted.
5. Create a folder and upload a small test file. Tap it to download it and select a destination. TeleDisk checks the size and stored hashes before the Android save dialog. Keep a separate backup. Finish transfers on one device and refresh on the other before editing.

The author panel also includes the [website](https://antoniofradique.net/), nine social links, PDF tutorial, six other editions, GitHub Releases and licenses. External links open outside the app.

## Feature comparison

| Task | Android 0.1.2 | Desktop 1.4.2 | Web 1.0.0 beta 13 |
| --- | --- | --- | --- |
| Ten languages, author links and connection help | Yes | Yes | Yes |
| Telegram phone or QR sign-in and two-step verification | Yes | Yes | Yes, after Web sign-in |
| API credentials | Personal | Personal | Personal or configured by the host |
| Shared private catalog, folders, search and file transfers | Yes | Yes | Yes |
| Encrypted uploads and opening an encrypted catalog | Yes | Yes | Yes |
| Rename, copy, move, trash and recover versions | No | Yes | Yes |
| Local folder sync | Manual transfers only | One-way | One-way in supported browsers while open |
| Virtual drive | No | Optional system driver | No |
| Opening files | Download to Android | Download or use a mounted drive | Preview supported media and PDFs or download |
| App updates | Manual GitHub check | Startup and manual checks | Managed by the site operator |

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
adb install -r out/TeleDisk-0.1.2.apk
```

The build generates a local development signing key in `out/`. Keep it private for updates to your test installation. Builds signed with another key cannot update it. For release signing, set `TD_ANDROID_KEYSTORE` and `TD_ANDROID_PASSWORD_FILE` to paths outside the repository.

## Maintaining the permanent download

Keep the `android-latest` release in place. Publish a stable release tagged `android-vX.Y.Z` with a signed `TeleDisk-X.Y.Z.apk` attached. The [download workflow](../.github/workflows/android-latest.yml) selects the highest published Android version, checks its digest, package name, version and signing certificate, then updates `TeleDisk.apk`. Drafts, pre-releases and desktop releases are excluded.

The workflow runs on release events and checks daily for late uploads. If another workflow publishes with `GITHUB_TOKEN`, trigger **Update stable Android download** manually for an immediate refresh or wait for the daily check.

## Tests

```sh
node bundle.mjs
node --test tests/update.mjs
CHROME=/usr/bin/chromium node tests/ui.mjs
bash tests/smoke.sh
```

The browser test checks the production layout, localized setup guide, update results and author links in all ten languages. A separate test bundle simulates Telegram and Android messages to verify an encrypted file round trip. The smoke test needs a running Android emulator with adb. A successful smoke test does not verify a real Telegram login.
