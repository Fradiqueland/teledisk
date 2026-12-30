# TeleDisk Desktop 1.4.6

[Download for your platform](https://github.com/Fradiqueland/teledisk/releases/tag/desktop-latest) · [PDF tutorial (ZIP)](https://github.com/Fradiqueland/teledisk/releases/download/desktop-latest/TeleDisk-PDF-Tutorial.zip) · [Português](README.pt-PT.md) · [Web client](../TeleDiskWeb/README.md)

In **History → Trash**, select entries or filter by name and choose **Select all**. **Delete selected** permanently removes those entries from the catalog after confirmation. Original Telegram messages and version history are kept.

Use **Files** to manage your Telegram catalog without installing a drive driver. Mounting is optional.

[Copy a permanent ZIP link](../README.md#downloads) to share a download. The [desktop download page](https://github.com/Fradiqueland/teledisk/releases/tag/desktop-latest) lists the version and SHA-256 checksums for the current packages.

## Installation

| Platform | Install | Optional virtual drive |
| --- | --- | --- |
| Linux x64 | Extract with permissions preserved. From the extracted directory, run `bash Install-TeleDisk.sh`, then `~/.local/opt/TeleDisk/TeleDisk`. Enable your desktop keyring. | FUSE 3 |
| Windows x64 | Extract the installer ZIP, close TeleDisk in the system tray and run the included setup executable. | WinFsp |
| Windows portable | Extract to a writable folder and run `TeleDisk.exe`. Keep `TeleDisk-data` beside it. | WinFsp |
| macOS | Choose the Apple Silicon or Intel ZIP. Extract it and open `Install-TeleDisk.command` to install in `~/Applications`. | macFUSE |

Check the archive against the release’s SHA256SUMS.txt before opening it. Use `sha256sum` on Linux, `shasum -a 256` on macOS or `Get-FileHash` in PowerShell. Windows builds lack Authenticode signatures and macOS builds lack Developer ID signing and notarization. Your system may block them. Keep security protections enabled.

## Update TeleDisk and its dependencies

From 1.4.5 onwards, select **Update** in the top bar to install the latest signed release with one click, even before signing in. To review versions first, use **Settings → Updates → Check**. Automatic notifications appear only for installable updates. In 1.4.4, select **Update → Update all** to upgrade. Keep the app open while it downloads and verifies the package. TeleDisk waits for active transfers to finish, installs the update and restarts. Settings → Updates lists the bundled versions, including indirect dependencies.

Beginning with 1.4.6, component revisions such as **r1** update the dependencies while keeping the same TeleDisk version. Daily checks use the same Update button as application releases. Settings shows the installed inventory. A full, compatible package is downloaded so the runtime and its libraries can be replaced together. The original download links remain available. A fresh installation can fetch newer revisions through Update.

A signed desktop package delivers the application, Electron, rclone, Teleproto and all bundled JavaScript libraries together. New upstream versions can appear before a compatible package has been tested and signed. An older Windows driver can be updated from the verified WinFsp installer after unmounting. Windows may ask for permission. Linux FUSE and macOS macFUSE are managed by the operating system.

**Upgrading from 1.4.2 or 1.4.3** — Open **Settings → Updates → Check**, then approve the update to 1.4.4. The legacy service delivers signed packages directly. Version 1.4.4 and later use GitHub for subsequent updates.

**Manual fallback** — If your edition lacks this option, download the ZIP and close TeleDisk. On Windows, run Setup over the existing installation. For portable Windows, extract into a fresh folder and copy your existing `TeleDisk-data` folder next to the executable. Keep the old copy until you have checked the new one. On macOS and Linux, run the installer in the extracted ZIP. It recognizes releases 1.4.2 through 1.4.5 and keeps a backup beside the app. If it detects an unknown folder or extra files, it stops without replacing them. Future in-app updates need a writable application directory and, on Linux, `/usr/bin/unzip`.

## First connection

1. Get your API ID and API hash from [Telegram](https://my.telegram.org/apps). Keep them private.
2. Sign in by QR code or phone. Keep the TeleDisk channel private and preserve its internal messages.
3. Upload a small test file in **Files**. Download and verify it before moving important data.
4. To use a virtual drive, install the driver for your system and open **Drive**. Unmount before changing encryption settings.

**Sync** copies local folders to Telegram every five minutes. It skips symbolic links and hidden names beginning with a dot. Deletions on your computer do not delete remote copies. If both copies change, compare them before resuming sync.

**Recovery** lets you restore deleted items or previous versions. Keep a separate backup. File encryption applies to new uploads, and catalog protection is a separate setting. Lost passphrases cannot be recovered.

## Development

Use Node.js 24. From this directory, run `npm ci`, `npm test` and `npm start`. For `npm run test:ui`, install Chrome or Chromium and set `CHROME` if needed.

The [Desktop packaging workflow](../.github/workflows/desktop.yml) documents the pinned runtime downloads, Windows helper build, installer checks and Linux/macOS packaging. Building from source requires a production dependency tree separate from the development installation. Keep signing keys outside the project.

[Original release history and technical notes in Portuguese](README.pt-PT.md) · [Third-party notices](NOTICE.txt)


## Publishing desktop updates

For a dependency refresh, bump the patch version, update the reviewed package pins, run `npm update --omit=dev --omit=optional --ignore-scripts` for compatible indirect libraries and regenerate the runtime inventory with `node build/components.cjs`. Review the native runtime hashes and include the previous application inventories. Run the tests on each target before signing.

On the maintainer's Windows machine, place the verified packages in `../Distribuicao` and run `node build/sign-release.cjs sign`. Keep the DPAPI key in the private signing directory. Attach the generated manifest as **updates.json** to the draft alongside the packages and checksums. The ZIP workflow verifies both signatures, the five targets, versioned URLs and file hashes before updating the permanent GitHub feed.

Publish a GitHub release tagged `vX.Y.Z` with the usual five files. The [ZIP workflow](../.github/workflows/desktop-latest.yml) wraps `TeleDisk-X.Y.Z-Setup.exe` and copies the original `TeleDisk-X.Y.Z-{Windows-x64,Linux-x64,macOS-Apple-Silicon,macOS-Intel}.zip` archives. It verifies each package against the GitHub SHA-256 digest and updates the permanent downloads and checksums under `desktop-latest`.

Each link follows the highest published version available for that platform. Drafts and pre-releases are excluded. For late uploads or releases created with `GITHUB_TOKEN`, run **Update desktop ZIP downloads** from GitHub Actions or wait for the daily check.

To publish a new guide, add `docs/TeleDisk PDF tutorial X.Y.Z.pdf` to `main`. The workflow packages the highest numbered guide as `TeleDisk-PDF-Tutorial.zip` and keeps the same download URL.
