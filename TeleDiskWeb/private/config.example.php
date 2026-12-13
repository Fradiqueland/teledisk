<?php
// Copiar para config.php, fora de public_html. Não distribuir a cópia preenchida.
return [
    'url' => 'https://teledisk.antoniofradique.net',
    'dsn' => 'mysql:host=localhost;dbname=NOME_DA_BASE;charset=utf8mb4',
    'user' => 'UTILIZADOR_MYSQL',
    'password' => 'PALAVRA_PASSE_MYSQL',
    // Escolhe um segredo aleatório e exclusivo com pelo menos 32 caracteres.
    // Conserva-o mesmo após a instalação. É também usado para proteger o SMTP.
    'secret' => '',
    'from' => 'teledisk@antoniofradique.net',
];
