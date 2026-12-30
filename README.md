![TeleDisk · Your files on Telegram](.github/assets/teledisk.svg)

<p align="center">
  <a href="#downloads"><strong>Downloads</strong></a> ·
  <a href="TeleDisk/README.md">Desktop guide</a> ·
  <a href="TeleDiskWeb/README.md">Web guide</a> ·
  <a href="TeleDiskAndroid/README.md">Android</a> ·
  <a href="https://github.com/Fradiqueland/teledisk/releases/tag/desktop-latest">Desktop releases</a> ·
  <a href="https://github.com/Fradiqueland/teledisk/issues">Report an issue</a>
</p>

**TeleDisk** turns a private Telegram channel into a file manager. Organize folders, search your files and recover previous versions from the same catalog on Android, desktop and web. Use the optional desktop drive or open TeleDisk in Android Files to browse on demand, create folders and copy files in either direction.

## Downloads

| Platform | Download | Getting started |
| --- | --- | --- |
| **Linux x64** | [Linux ZIP](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-Linux-x64.zip) | Extract the archive and run `bash Install-TeleDisk.sh`. |
| **Windows x64** | [Installer ZIP](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-Windows-Setup.zip) | Extract the ZIP and run the installer. WinFsp is only needed to mount a drive. |
| **Windows portable x64** | [Portable ZIP](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-Windows-Portable.zip) | Extract all files and open `TeleDisk.exe`. Keep the `TeleDisk-data` folder. |
| **macOS · Apple Silicon** | [Apple Silicon ZIP](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-macOS-Apple-Silicon.zip) | For M-series Macs. Extract and open `Install-TeleDisk.command`. |
| **macOS · Intel** | [Intel ZIP](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-macOS-Intel.zip) | For Intel Macs. Extract and open `Install-TeleDisk.command`. |
| **TeleDisk PDF Tutorial** | [Tutorial ZIP](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-PDF-Tutorial.zip) | Extract the PDF and select your language on the cover. Use the Android and Trash shortcuts at the top of each chapter. |
| **Web** | [Open TeleDisk Web](https://teledisk.antoniofradique.net/) | Use a browser or [host your own instance](TeleDiskWeb/README.md). |
| **Android 10+** | [Download APK](https://github.com/Fradiqueland/teledisk/releases/download/android-latest/TeleDisk.apk) | [Background transfers](TeleDiskAndroid/README.md#background-transfers) · [Encrypted sync after restart](TeleDiskAndroid/README.md#encrypted-sync-after-restart) · [Android file manager](TeleDiskAndroid/README.md#use-the-android-file-manager) · [Check for updates](TeleDiskAndroid/README.md#check-for-updates) · 10 languages. |

The desktop builds are available for evaluation. [Check your download’s SHA-256 digest](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/SHA256SUMS.txt). Windows and macOS builds are unsigned, and the macOS builds are not notarized. Keep your system protections enabled.

<details>
<summary>Copy permanent ZIP links</summary>

Each link downloads the latest published ZIP for that edition or tutorial. You can bookmark it or use it as a redirect destination.

**Windows installer (x64)**

```text
https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-Windows-Setup.zip
```

**Windows portable (x64)**

```text
https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-Windows-Portable.zip
```

**Linux (x64)**

```text
https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-Linux-x64.zip
```

**macOS (Apple Silicon)**

```text
https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-macOS-Apple-Silicon.zip
```

**macOS (Intel)**

```text
https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-macOS-Intel.zip
```

**TeleDisk PDF Tutorial**

```text
https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-PDF-Tutorial.zip
```

</details>

![Drive overview showing indexed storage, folders and a transfer in progress](.github/assets/drive.png)

## Moving and recovering files

- **Android 0.8.0** · Get signed dependency revisions through the update button, even when the app version stays the same. Android asks before installing. [How to update](TeleDiskAndroid/README.md#check-for-updates)
- **Android 0.6.0** · Open a folder, tap **Android ⇄ TeleDisk**, then choose the direction and the items. To move files, select **Move** and wait for verification. Cancel the last prompt to keep both copies. See the [transfer guide](TeleDiskAndroid/README.md#copy-or-move-multiple-files-and-folders).
- **Desktop 1.4.6** · Select **Update** to install verified dependency revisions without changing the app version. On 1.4.4, choose **Update → Update all**. [How to upgrade from earlier releases](TeleDisk/README.md#update-teledisk-and-its-dependencies)
- **Web beta 15** · Daily dependency checks, tested upgrades with rollback and an [administrator update history](TeleDiskWeb/README.md#automatic-maintenance-on-the-official-site).
- **Desktop 1.4.3, Android 0.6.0 and Web beta 14** · In **Trash**, check individual entries or use **Select all**. Review the count before confirming **Delete selected**. This removes those entries from the shared catalog. Original Telegram messages and previous versions are kept.

## Your first upload

1. Create an application at [Telegram API tools](https://my.telegram.org/apps). Enter your **API ID** and **API hash** in TeleDisk. Keep both private.
2. Sign in with a QR code or phone number. TeleDisk opens or creates a private channel for your catalog.
3. Open **Files**, create a folder and upload a test file. On desktop, use **Verify** to check the original SHA-256 digest when available. On Android, tap the file to download it. Choose the destination first. TeleDisk checks the size and any stored hashes before writing the file.

![TeleDisk file manager showing sample folders, search and upload controls](.github/assets/files.png)

*Desktop screenshots use sample data.*

> [!IMPORTANT]
> Local folder sync is one-way. Deleting a local file keeps the remote copy. Keep an independent backup and store your encryption passphrase safely. TeleDisk cannot recover a lost passphrase.

## Development

Use Node.js 24 and npm. Run each set of commands from the repository root.

**[Desktop](TeleDisk/README.md)** · Electron

```sh
cd TeleDisk
npm ci
npm test
npm start
```

**[Web 1.0.0 beta 15](TeleDiskWeb/README.md)** · JavaScript and PHP

```sh
cd TeleDiskWeb
npm ci --ignore-scripts
npm run build
npm test
```

The web build requires Chrome or Chromium. Set `CHROME` to its executable path if needed. With both clients’ dependencies installed, run `node --test tests/interop.mjs` from `TeleDiskWeb` to test catalog compatibility using simulated Telegram transfers.

## Credits and license

TeleDisk is an independent client with no affiliation to Telegram. The desktop client is based on Xerife TeleDisco 0.9.2 by Xerife Tech.

[MIT license](LICENSE) · [Desktop notices](TeleDisk/NOTICE.txt) · [Web dependencies](TeleDiskWeb/public_html/assets/licenses.txt) · [PHPMailer](TeleDiskWeb/private/mailer/LICENSE)
