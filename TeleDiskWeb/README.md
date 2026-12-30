# TeleDisk Web 1.0.0 beta 15

[Open TeleDisk Web](https://teledisk.antoniofradique.net/) · [Português](README.pt-PT.md) · [Desktop client](../TeleDisk/README.md)

The browser connects directly to Telegram for your files and catalog. The PHP server manages web accounts, settings and technical events. Use a modern browser with Web Crypto, WebAssembly and WebSockets.

In **Trash**, check individual entries or choose **Select all**, then **Delete selected**. Confirm the count before deleting. Previous versions and original Telegram messages are preserved.

## Automatic maintenance on the official site

Beta 15 shows the installed revision, library inventory and update history in the administrator panel in all ten languages. Reload the page after finishing any active transfers to use the new browser bundle.

The [daily workflow](../.github/workflows/web.yml) checks stable npm and PHPMailer releases at 07:23 UTC and can also be started manually. It runs the browser, PHP, interoperability and rollback tests before publishing a package. A separate job attests the tested digest and updates the `build/web-stable` branch. The production environment is restricted to `main`.

The official server runs `private/web-update.php --apply` from cron. It verifies the HTTPS GitHub Actions run, repository, branch, successful test and publication jobs and the exact SHA-256 digest before changing files. A failed home page, session or JavaScript check restores the preceding files. The updater keeps three private snapshots and the latest 30 history entries. It excludes the database, private configuration, access rules, unrelated files and existing lazy-loaded chunks. No server passwords or long-lived deployment keys are stored in GitHub.

Use `--check` to validate a pending package or `--rollback` to restore the previous snapshot. Disable the cron job before manual recovery. Keep the signer and deployment permissions under review. The hosted updater is restricted to the official domain. Other installations should review and deploy releases independently.

## Self-hosting

1. Set up a dedicated HTTPS site with PHP 8.4 or 8.5, PDO MySQL, OpenSSL and sessions. Create an empty MariaDB 10.6+ or MySQL 8 database with InnoDB and utf8mb4.
2. Deploy `public_html` and `private` as sibling directories. Only `public_html` may be served by the web server. Preserve the access rules and disable caching for the home page, `index.php` and `api.php`.
3. Copy `private/config.example.php` to `private/config.php`. Set the HTTPS URL, database connection, mail sender and a unique random secret of at least 32 characters. Keep this secret backed up and restrict access to the configuration file.
4. Open the site, provide the installation secret and create the administrator account. Tables are created automatically. Public registration starts disabled.
5. Configure and test email delivery, enable two-factor authentication and store the recovery code securely.

For DirectAdmin setup and upgrade details, see the [Portuguese deployment guide](INSTALAR-TELEDISK-WEB.txt).

## Development

Use Node.js 24, npm, PHP with PDO SQLite, PDO MySQL and OpenSSL, and Chrome or Chromium. Set `PHP`, `PHP_EXT` and `CHROME` when the defaults do not match your system.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run ui
```

Set `TD_BUILD_DESKTOP=1` only when intentionally rebuilding the desktop creator panel. Run `node tests/telegram-browser.mjs` to exercise browser integration with simulated Telegram responses. Run `node --test tests/interop.mjs` with both clients installed to check encrypted catalog compatibility.

Beta 13 compares same-size files using SHA-256 in 1 MiB blocks. If a remote file changes independently during the same sync session, compare the two copies before resuming.
