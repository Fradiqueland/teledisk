# TeleDisk Web 1.0.0 beta 14

[Open TeleDisk Web](https://teledisk.antoniofradique.net/) · [Português](README.pt-PT.md) · [Desktop client](../TeleDisk/README.md)

The browser connects directly to Telegram for your files and catalog. The PHP server manages web accounts, settings and technical events. Use a modern browser with Web Crypto, WebAssembly and WebSockets.

In **Trash**, check individual entries or choose **Select all**, then **Delete selected**. Confirm the count before deleting. Previous versions and original Telegram messages are preserved.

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

The build also refreshes the shared creator panel in the adjacent desktop project. Run `node tests/telegram-browser.mjs` to exercise browser integration with simulated Telegram responses. Run `node --test tests/interop.mjs` with both clients installed to check encrypted catalog compatibility.

Beta 13 compares same-size files using SHA-256 in 1 MiB blocks. If a remote file changes independently during the same sync session, compare the two copies before resuming.
