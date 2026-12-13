![TeleDisk · Os teus ficheiros no Telegram](.github/assets/teledisk.svg)

<p align="center">
  <a href="TeleDisk/README.md"><strong>Desktop 1.4.2</strong></a> ·
  <a href="TeleDiskWeb/README.md"><strong>Web 1.0.0 beta 13</strong></a> ·
  <a href="https://antoniofradique.net/teledisk-pdf-tutorial">Tutorial em PDF</a> ·
  <a href="https://github.com/Fradiqueland/teledisk/issues">Reportar um problema</a>
</p>

O **TeleDisk** organiza ficheiros e pastas num canal privado da tua conta Telegram. Podes abrir o mesmo catálogo no computador e no navegador. No computador, também podes montar uma unidade virtual e usá-la no gestor de ficheiros do sistema.

![Painel da unidade com o espaço indexado, o número de ficheiros e as transferências](.github/assets/unidade.png)

## Escolhe a tua versão

| Versão | Quando usar | Como começar |
| --- | --- | --- |
| **Desktop** · avaliação | Para montar a unidade ou copiar automaticamente pastas locais para o Telegram em Windows, macOS ou Linux. | [Instalação e requisitos](TeleDisk/README.md#instalação) |
| **Web** · beta | Para gerir o catálogo no navegador a partir de uma instalação própria com HTTPS e PHP. | [Guia de alojamento](TeleDiskWeb/INSTALAR-TELEDISK-WEB.txt) |

## Primeiro acesso no computador

1. Cria uma aplicação em [my.telegram.org/apps](https://my.telegram.org/apps) e introduz o **API ID** e o **API hash** no TeleDisk. Guarda estes dados em privado.
2. Entra por QR ou telefone. O TeleDisk cria ou abre o canal privado que contém o catálogo.
3. Em **Ficheiros**, cria uma pasta e envia um ficheiro de teste. Usa **Guardar como** para recuperar uma cópia e **Verificar** para comparar o conteúdo com o original quando existir um resumo SHA-256.

![Gestor de ficheiros com pastas, pesquisa e ações de envio](.github/assets/ficheiros.png)

*Capturas do TeleDisk Desktop em português com dados de demonstração.*

> [!IMPORTANT]
> A sincronização de pastas locais é unidirecional. Apagar um ficheiro no computador mantém a cópia remota. Conserva uma cópia de segurança independente e, se ativares a cifragem, guarda a frase de acesso num local seguro. O TeleDisk não a consegue recuperar.

## Executar a partir do código

Usa Node.js 24 e npm. Os comandos abaixo partem da raiz do repositório. Mantém as duas pastas lado a lado para os testes de compatibilidade.

### Desktop

```sh
cd TeleDisk
npm ci
npm test
npm start
```

Para testar a interface com Chrome ou Chromium, executa `npm run test:ui`. Consulta os [requisitos de compilação](TeleDisk/README.md#desenvolvimento-e-verificação) para criar instaladores.

### Web

```sh
cd TeleDiskWeb
npm ci --ignore-scripts
npm run build
npm test
```

A compilação usa Chrome ou Chromium. Define `CHROME` com o caminho do executável se necessário. Segue o [guia de instalação](TeleDiskWeb/INSTALAR-TELEDISK-WEB.txt) para configurar o servidor. Apenas `public_html` deve ficar acessível pela Web. Mantém `private` fora da raiz pública.

Com as dependências das duas versões instaladas, executa `node --test tests/interop.mjs` em `TeleDiskWeb` para testar a leitura e escrita do catálogo entre clientes com o transporte Telegram simulado.

## Créditos e licença

O TeleDisk é um cliente independente, sem afiliação ao Telegram. A edição Desktop deriva do Xerife TeleDisco 0.9.2, de Xerife Tech.

[Licença MIT](LICENSE) · [Créditos e licenças Desktop](TeleDisk/NOTICE.txt) · [Componentes Web](TeleDiskWeb/public_html/assets/licenses.txt) · [PHPMailer](TeleDiskWeb/private/mailer/LICENSE)
