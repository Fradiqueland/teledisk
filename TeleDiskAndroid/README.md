# TeleDisk for Android

**0.8.0** · Android 10 or later · 10 languages

Browse the same private Telegram channel as TeleDisk Desktop and Web. The app bundles its interface, Telegram client and catalog code inside the APK. It uses Android System WebView to run them and connects directly to Telegram over secure WebSockets. No TeleDisk Web account or PHP server is required.

## Language

Tap the globe at the top to switch languages. The first launch follows your device’s language preferences when supported. TeleDisk saves your choice on the device. Changing languages preserves the current folder, search and sign-in form.

English · Português · Español · Français · हिन्दी · العربية · 中文 · বাংলা · Русский · Bahasa Indonesia

## Download the APK

[**Download the latest stable APK**](https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk) · [Current version and SHA-256](https://github.com/Fradiqueland/teledisk/releases/tag/android-latest)

Open the download link on your phone or scan this QR code from another screen.

<img src="../.github/assets/android.png" width="196" alt="QR code for the Android APK on GitHub">

Install over an official release from 0.1.0 through 0.7.0 to keep your saved session. Only the original preview has a separate app ID. Preview users need to sign in again and should disconnect the preview session before uninstalling it.

## Check for updates

Tap the circular arrows in the top bar, before or after signing in. The **About & links** panel also has **Check for updates**. To see the bundled libraries, expand **Included components**. The optional daily check runs when you open or return to the app. A dot on the update button indicates a newer release or component revision.

**What does r1 mean?** Android can now receive updated libraries while the app stays on 0.8.0. For example, 0.8.0 r1 replaces the original 0.8.0 and keeps your session, files and preferences. You can skip intermediate revisions. Enable daily checks in **About & links** to check on launch, on return and while the app stays open. Checks download only public release metadata.

Choose **Update all** to download the app and its bundled dependencies together. Finish transfers first. TeleDisk checks the stable GitHub release again, verifies the APK's SHA-256 digest, application ID, newer version code and signing certificate, then opens the Android installer for your confirmation. Android may ask you to allow TeleDisk to install apps. If you prefer, use **Download APK** and open the file in your browser's download list. Keep the existing app installed. System WebView updates are managed separately by Android.

**Coming from 0.6.0?** Tap the author photo, check for updates, download the APK and open it. Confirm **Update**. The new in-app installer is available from 0.7.0.

## Getting started

1. Use Android 10 or later with a current Android System WebView (Chromium 120 or newer). Open the official APK from Downloads. If Android asks for permission to install from this source, grant it only to the app you used for the download and disable it again afterwards.
2. Tap **ⓘ**. For a new sign-in, both methods require your own **API ID** and **API hash**. At [my.telegram.org/apps](https://my.telegram.org/apps), enter your international phone number and the code sent to Telegram. Under **API development tools**, choose your existing application or create one with a title and short name. Copy both values into TeleDisk. Never send anyone your keys, passwords or codes.
3. With one phone, choose **Phone number**, include the country code and enter the latest sign-in code. For QR sign-in, use another device with the correct Telegram account. Open **Settings → Devices → Link Desktop Device** there and scan the code on the Android screen. Enter your Telegram two-step verification password if requested.
4. TeleDisk finds your private channel automatically. If asked to create one when you already have files, check the Telegram account first. Keep the channel private, with no other members, linked discussion group or auto-delete. Preserve the channel name, description and messages. Enter your catalog passphrase if prompted.
5. Create a folder and upload a small test file. Tap it to download it and select a destination. TeleDisk checks the size and stored hashes before writing to the destination. Keep a separate backup. Finish transfers on one device and refresh on the other before editing.

If Telegram limits code requests, the timer shows how long to wait. When **Try again** becomes available, tap it to request a code. TeleDisk does not automatically request another code after this limit. A short wait while opening the file list resumes the interrupted read automatically.

The author panel also includes the [website](https://antoniofradique.net/), nine social links, PDF tutorial, six other editions, GitHub Releases and licenses. External links open outside the app.

## Using the Android file manager

**My files** opens the root. Tap a folder to enter it, or tap a file to download it. Use **⋯** beside an item to rename, copy, move or send it to **Trash**. Choose a destination and edit the name when copying within a folder. A name collision stops the operation instead of overwriting an existing item. **Recent** lists files by modification time.

**Trash** keeps deleted items and **Versions** keeps earlier copies of replaced files. Tap a record to restore it. If the original path is occupied, TeleDisk chooses a separate name. These operations change the shared Telegram catalog. Do not remove internal channel messages manually.

In **Trash**, check entries or tap **Select all** to select all matches across pages. Tap **Delete selected** and confirm the count. Deleting a folder entry includes the entire archived subtree. This removes the selected records permanently from the current catalog. It preserves original Telegram messages, older backups, live copies and **Versions**.

### Copy or move multiple files and folders

1. Open the source or destination folder in TeleDisk. Tap **Android ⇄ TeleDisk** and choose a direction.
2. In the system picker, choose an Android folder and grant access. For uploads, select the folder containing your items. For downloads, choose the destination. If Android blocks a storage root, choose a subfolder.
3. Check items or select all. Folder transfers include nested files and empty folders. Matching names stop the transfer. Choose an empty destination or rename the conflicting item. Use a single password per encrypted batch.
4. Leave **Move** unchecked for a copy. For a move, TeleDisk reads the destination back and checks the contents before offering to remove the originals. Cancel the last prompt to keep both copies. Removing phone originals is permanent. TeleDisk originals go to **Trash**.
5. Keep the connection available until completion. Verification can use additional data. Do not edit the selected folders during the operation. A failed transfer can leave partial copies. If Android interrupts cleanup, check both locations before retrying.

### Preview and verify

- Choose **⋯ → Preview** for images, audio, video and PDFs. Enter the file passphrase when asked. TeleDisk downloads and checks the file in private temporary storage before opening it. Keep enough free space for the complete file. Playback depends on your Android codecs. PDF pages and images are rendered at a bounded resolution.
- **⋯ → Verify file** reads the file without saving a copy. It checks size and any stored hashes, then displays the SHA-256 digest if available. Use a full download or verification for important files.

### Background transfers

Go to **Settings → Transfers and sync**. On Android 13 and later, allow notifications to see progress and use **Pause**, **Resume** and **Cancel** from the notification. Those controls also appear in TeleDisk. Pausing takes effect between blocks. During the final catalog write or destination copy, the app temporarily disables the controls.

| Setting | Default | Effect |
| --- | --- | --- |
| Run in the background | On | Uses an Android data sync foreground service for a transfer started in the app. You can turn the screen off. |
| Sync selected folders automatically | On | Rechecks the folder you confirm. Turn off for a single copy. |
| Sync only on Wi-Fi | On | Limits folder sync to Wi-Fi. Manual file transfers can use mobile data. |
| Sync only while charging | Off | Requires a charging phone for folder sync when enabled. |
| Resume after connection loss | On | Waits for connectivity and retries failed network requests during a live transfer. |
| Show progress notifications | On | Shows progress and controls without file names. Android still requires a service notice when disabled. |

Start the transfer while TeleDisk is visible. For a download, choose the destination before locking the screen. The app verifies the content in private temporary storage before copying it to the destination. If a transfer is cancelled or fails, the document picker may leave an empty destination. An editor or file manager that starts a write while TeleDisk is hidden can encounter Android's restrictions on starting foreground services. Return to TeleDisk if asked.

For a brief network outage, keep the transfer running. Uploads retry the interrupted part and downloads resume at the next missing block. If Android kills the process or you force stop the app, reopen it and restart a manual transfer. A saved folder watch can check for changes again. Keep independent backups.

### Sync a local folder

1. Open a destination folder and tap **Sync folder**. Select a folder in the Android system picker, check the destination and choose whether to encrypt uploads. Turn Wi-Fi on or adjust the sync settings.
2. The first run copies the folder and subfolders to Telegram. When automatic checks are enabled, the app checks every five minutes while visible and idle. In the background, Android WorkManager schedules checks at intervals of **at least 15 minutes**. Battery restrictions, Doze, charging and connectivity can delay them. No service is kept running between scans.
3. For automatic checks after a restart, save your Telegram session on a private device and explicitly enable the restart option when choosing the folder. This grants ongoing read access to that folder. TeleDisk encrypts the sync plan using Android Keystore and checks the account and channel on each restart. If the files or catalog are encrypted, choose how to protect the sync passwords below.
4. Changes create versions. Deleting a local file keeps the Telegram copy. The first run asks before replacing different content. A conflicting remote change stops the watch. Refresh and compare the copies before restarting.
5. Tap **Stop sync** to cancel future checks and release folder access. Disconnecting also clears the watch. Dot-prefixed entries and temporary Office files are skipped. A scan supports up to 10,000 entries and 64 directory levels. The folder provider must report file sizes.

### Encrypted sync after restart

1. Save your Telegram session when signing in on your own phone. In **Settings → Transfers and sync**, enable background transfers and automatic folder sync.
2. To protect file names, enable **Encrypt catalogue and names** in Settings. To protect file contents, select encryption when you choose **Sync folder**. You can use either option or both.
3. Select **Use my saved session and folder access to sync after restart**. Enter the requested passwords, choose a protection mode and let the first copy finish. Keep TeleDisk open for the Android prompt if you choose biometrics.

| Protection | What happens when Android restarts or ends the process |
| --- | --- |
| **Do not save keys** (default) | Set up the encrypted folder again and enter the passwords. They stay in memory during the session. |
| **Android Keystore** | Unlock the phone once. The next eligible background check resumes encrypted sync without opening TeleDisk. |
| **Biometrics** | Open TeleDisk, connect and authenticate with a supported strong biometric. Checks resume for the running session. A background task cannot answer the prompt. |

The saved modes encrypt the required sync passwords with a separate Android Keystore key on this phone. They are bound to your Telegram account and channel, folder, destination and encryption settings. A compromised device could expose them. Keep the original passwords somewhere safe. Changing enrolled biometrics can invalidate a key. If unlocking fails, check folder permissions and device security. You can clear the saved sign-in and set up sync again with the original passwords.

To change modes for an active encrypted folder, open **Settings → Sync keys → Change protection**. Choosing **Do not save keys** removes the saved folder plan and its key while keeping the Telegram sign-in. **Stop sync** also stops checks for the current session.

**Delete all saved keys** is available under **Sync keys** and on the saved sign-in screen. Confirm to stop sync and remove the saved keys and sign-in on this device. Your files stay on Telegram. To revoke the Telegram session, use **Settings → Devices** in Telegram.

### Use the Android file manager

1. Open **Settings → Show in Android Files**. Leave **Allow writing this session** off for read-only access. Turn it on to let other apps create folders and save changes through Android's document picker. Confirm and keep TeleDisk running.
2. Open Android **Files**, expand the location menu and select **TeleDisk**. A third-party file manager must support Android's Storage Access Framework. If TeleDisk is missing, use the system picker or the file buttons inside TeleDisk.
3. **Phone to TeleDisk** — select a local file, choose **Copy to**, then choose a TeleDisk folder. Use **New folder** to create a destination. Android may finish copying before Telegram confirms the upload. Return to TeleDisk and wait for confirmation. Keep the original until you verify the uploaded file.
4. **TeleDisk to phone** — select an unencrypted file in TeleDisk, tap **Copy to**, then choose a local folder such as Downloads. This creates a local copy. Apps can also open a document directly through the picker.
5. **Edit** — open a file from a compatible editor, make changes, save and close it. A changed file creates a version. If another device has changed the catalog, refresh and check the destination before trying again. File contents written through Android Files are **not encrypted by TeleDisk**. Use **Upload files** inside the app for file encryption. Encrypted files remain hidden in Android Files.
6. **Hide from Android Files** or disconnect to end the session. To change the access mode, hide the location and enable it again. Other apps can keep copies they have already made.

With writing enabled, compatible pickers can rename, copy, move and send items to **Trash** within TeleDisk. Folders containing hidden encrypted files are protected. Files by Google and manufacturer file managers decide which providers and actions to show. For transfers across providers, the external app controls when it deletes the source. Use **Android ⇄ TeleDisk** for verified moves, or **Copy** in the external app.

#### What takes up space on the phone?

Browsing lists names and sizes. It does not mirror file contents. The picker reads requested ranges on demand with a small memory buffer. The app, catalog metadata and Android itself still need some space.

- Copying or editing **into TeleDisk** uses a private temporary file. An editor requesting random writes may require space for the whole original. TeleDisk removes the temporary file once the upload is confirmed. A local source file you copied stays where it was.
- **Unconfirmed uploads** are kept in private app storage, excluded from Android backup. Sign in to the same account and channel, tap the local copy, choose **Download** and verify its contents before uploading again. An interrupted write may be incomplete. Choose **Delete local copy** to free space once it is safe. Uninstalling or clearing the app removes recovery copies.
- A download **to the phone** stays until you delete it. In-app previews use temporary space for the full file. Other apps may keep their own cache.

### Protect and recover the catalog

In **Settings**, choose **Encrypt catalogue and names** and keep the passphrase in a safe place. This protects future catalog messages. Previously published messages are unchanged. File contents have their own encryption option.

**Export catalogue** saves a JSON index or an encrypted TDC file. **Recover in a new folder** imports entries for the same Telegram account and channel into a separate folder. A catalog contains references to Telegram messages. Keep independent copies of the actual files as well.

## Feature comparison

| Task | Android 0.8.0 | Desktop 1.4.6 | Web 1.0.0 beta 14 |
| --- | --- | --- | --- |
| Ten languages, author links and connection help | Yes | Yes | Yes |
| Telegram phone or QR sign-in and two-step verification | Yes | Yes | Yes, after Web sign-in |
| API credentials | Personal | Personal | Personal or configured by the host |
| Shared private catalog, folders, search and file transfers | Yes | Yes | Yes |
| Encrypted uploads and opening an encrypted catalog | Yes | Yes | Yes |
| Rename, copy, move, trash and recover versions | Yes | Yes | Yes |
| Local folder sync | One-way with optional background checks | One-way | One-way in supported browsers while open |
| Virtual drive | On-demand reads, optional writes and folders | Optional system driver | No |
| Opening files | Preview supported media and PDFs or download | Download or use a mounted drive | Preview supported media and PDFs or download |
| App updates | In-app APK and library revisions, optional daily checks | Startup and manual checks | Managed by the site operator |

## Privacy and limitations

- The app uses Internet and network state access, a data sync foreground service, a temporary CPU wake lock and notifications. WorkManager can reschedule authorized folder checks after a restart. The Android file picker grants access to the documents you select.
- The installer permission is optional. Only update requests you start can open the system installer. Declining this permission leaves the browser download available. The optional update check uses GitHub and sends no Telegram account data.
- Saving your Telegram authorization is optional. Android Keystore protects the encryption key. Anyone with access to your unlocked device can use the saved session. Use **Disconnect** to sign out and check active sessions in Telegram under **Settings → Devices**.
- File encryption is optional for uploads. Catalog and file passphrases stay in memory unless you explicitly save them for [encrypted folder sync](#encrypted-sync-after-restart). An unencrypted catalog exposes file names. A verified download uses temporary private storage, so allow space for the file and its final copy.
- Android may stop long-running services. Android 15 and later generally allow six hours of background data sync service time per 24 hours, with the budget reset when you bring the app to the foreground. The APK is distributed through GitHub Releases. There is no Play Store release.

## Build a local test APK

Use Linux with Node.js 24, JDK 21, Python 3, curl, zip, unzip and the Android SDK. The build downloads and verifies Gradle 8.11.1 when needed. Gradle resolves AndroidX WorkManager and its dependencies. Set `ANDROID_HOME`, install `platforms;android-36` and `build-tools;36.0.0`, then run from the repository root.

```sh
npm ci --prefix TeleDiskWeb --ignore-scripts
cd TeleDiskAndroid
./build.sh
adb install -r out/TeleDisk-0.8.0.apk
```

The build generates a local development signing key in `out/`. Keep it private for updates to your test installation. Builds signed with another key cannot update it. For release signing, set `TD_ANDROID_KEYSTORE` and `TD_ANDROID_PASSWORD_FILE` to paths outside the repository.

## Maintaining the permanent download

Keep the `android-latest` release in place. Publish a stable release tagged `android-vX.Y.Z` with a signed `TeleDisk-X.Y.Z.apk` attached. The [download workflow](../.github/workflows/android-latest.yml) selects the highest published Android version and revision, checks its digest, package name, version and signing certificate, then updates `TeleDisk.apk`. Drafts, pre-releases and desktop releases are excluded.

The [component workflow](../.github/workflows/android-components.yml) compares the public APK with a fresh dependency resolution each day. It checks the bundled npm libraries, their compatible transitive dependencies and AndroidX WorkManager. System WebView, Android and build tools have separate update paths. A failed build, test, provenance check or signature check blocks promotion. The [signing guide](../.github/android/README.md) explains how revisions reach the same download URL.

The workflow runs on release events and checks daily for late uploads. If another workflow publishes with `GITHUB_TOKEN`, trigger **Update stable Android download** manually for an immediate refresh or wait for the daily check.

## Tests

```sh
node bundle.mjs
node --test tests/update.mjs
CHROME=/usr/bin/chromium node tests/ui.mjs
bash tests/smoke.sh
bash tests/native.sh
```

The browser test checks the production layout, localized setup guide, update results and author links in all ten languages. A separate test bundle simulates Telegram and Android messages to verify an encrypted file round trip. The smoke and native tests need a running Android emulator with adb. The native tests use a separate instrumentation APK and an emulator-only build with simulated Telegram responses. They turn off the screen, resume a paused upload, check its completion and verify service shutdown. They test Android Keystore recovery, rejection of changed folder and account details, the background biometric gate and key deletion. They exercise on-demand reads, folder creation, writing, appending, replacement, failed upload recovery, cleanup, folder access, image and PDF rendering. On the GitHub-hosted emulator the checks also reboot Android, verify that WorkManager reschedules the job and recover both encrypted passwords without an activity. Run these checks only on a test emulator. They replace the development installation with the fixture. The release always bundles the production client. A successful smoke test does not verify a real Telegram login.
