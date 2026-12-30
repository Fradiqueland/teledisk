<?php
header("Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' wss://*.web.telegram.org; media-src 'self' blob:; worker-src 'self'; manifest-src 'self'; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');
header('Cache-Control: no-store');
header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
?>
<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>TeleDisk Web</title><meta name="teledisk-release" content="beta15-89586b47eb9ae8a0"><meta name="theme-color" content="#103f35">
<meta name="description" content="Organise, encrypt and recover files in your own private Telegram channel with TeleDisk Web.">
<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="assets/icon.svg"><link rel="apple-touch-icon" href="assets/icon-192.png">
<link rel="stylesheet" href="assets/style.css?v=beta15-89586b47eb9ae8a0"><link rel="stylesheet" href="assets/creator.css?v=beta15-89586b47eb9ae8a0"></head>
<body><div id="app"><div class="loading">TeleDisk …</div></div>
<dialog id="dialog"></dialog><div id="toast" role="status" aria-live="polite" hidden></div>
<section id="transfer" hidden><strong></strong><output aria-hidden="true"></output><progress max="1"></progress><button data-act="stop" type="button">×</button></section>
<noscript>TeleDisk Web requires JavaScript.</noscript><script type="module" src="assets/app.js?v=beta15-89586b47eb9ae8a0"></script></body></html>
