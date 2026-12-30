# TeleDisk Web 1.0.0 beta 15

A beta 15 mostra a revisão instalada, as bibliotecas e o histórico de atualizações no painel de administração. Termina as transferências em curso antes de recarregar a página.

No site oficial, o GitHub Actions verifica diariamente as dependências npm e o PHPMailer às 07h23 UTC. A instalação automática requer uma tarefa cron no alojamento, PHP CLI 8.4 ou 8.5 com cURL e zlib, HTTPS de saída e permissões de escrita nas pastas da aplicação. O servidor só aceita o pacote do repositório oficial depois de verificar a execução dos testes e o respetivo SHA-256. A atualização não altera a base de dados nem private/config.php. As regras .htaccess e os restantes ficheiros são preservados.

No DirectAdmin, instala private/web-update.php fora de public_html. Confirma os caminhos de PHP e da pasta do domínio. Executa primeiro com --check, depois com --apply. Agenda o comando com --apply aos minutos 08 e 38 de cada hora. Mantém a tarefa de limpeza existente.

    /opt/alt/php84/usr/bin/php /home/u66544/domains/teledisk.antoniofradique.net/private/web-update.php --apply

O atualizador guarda as três últimas cópias dos ficheiros substituídos na pasta privada web-updates e verifica a página inicial, a sessão e o JavaScript. Se a verificação falhar, restaura os ficheiros anteriores. Para recuperação manual, desativa a tarefa e executa o comando com --rollback. As alterações da base de dados e as novas versões de base exigem revisão manual.

Na beta 14, seleciona vários itens na reciclagem ou usa «Selecionar tudo». Confirma o número antes de eliminar. As versões anteriores e as mensagens originais do Telegram mantêm-se.

A beta 13 compara o conteúdo das pastas por SHA-256 em blocos de 1 MiB, sem enviar o ficheiro ao alojamento. A comparação volta a ler os ficheiros locais de tamanho igual. Durante a mesma sessão de sincronização, uma alteração divergente no Telegram interrompe a cópia automática. Compara as versões antes de reativar a sincronização. Os nomes que só diferem em maiúsculas e minúsculas podem corresponder ao mesmo destino.

A percentagem representa o processamento do lote. A indicação de bytes confirmados exclui ficheiros ignorados. A gravação do catálogo tem uma indicação própria. Depois de o pedido de publicação seguir para o Telegram, cancelar já não o pode retirar.

Cliente Web independente para o catálogo TeleDisk v2. O guia INSTALAR-TELEDISK-WEB.txt descreve a instalação e os limites. Para alojar usa apenas public_html e private do ZIP DirectAdmin em diretórios irmãos.

## Desenvolvimento

Node.js 24, npm, PHP com PDO SQLite, PDO MySQL e OpenSSL e um Chrome ou Chromium local. Em Windows a rotina assume C:/PHP/ext e Chrome em Program Files. PHP_EXT, PHP e CHROME permitem alterar estes caminhos.

- npm ci --ignore-scripts
- npm run build
- npm test
- npm run ui
- node tests/telegram-browser.mjs

O último comando cria uma cópia temporária, arranca o servidor PHP em 127.0.0.1 numa porta dinâmica e abre o Chromium. O teste isola o correio, não envia mensagens e substitui o transporte Telegram por respostas locais. A preparação criptográfica do cliente Web é real. As capturas de teste ficam em tests/screens e não fazem parte do site. Para repetir a validação com MariaDB portátil no Windows, define MARIADB_HOME com a pasta da distribuição extraída e executa node tests/maria-local.mjs. A rotina cria e encerra uma instância local efémera sem instalar serviços. Não apontes as variáveis de teste para uma base de produção.

O ficheiro src/catalog.js é a adaptação em memória de index-store.js do TeleDisk Desktop 1.1.0. O servidor PHP gere identidades Web, configurações e eventos técnicos. Os ficheiros e o catálogo residem no canal privado do utilizador. Uma quota de 0 significa que o TeleDisk Web não impõe um limite aos ficheiros ativos da conta Telegram. As comunicações MTProto são executadas pelo navegador através de @mtcute/web. As dependências estão fixadas em package-lock.json. O compilador inclui as fontes, WebAssembly e JavaScript localmente. A lista de licenças está em public_html/assets/licenses.txt. PHPMailer 7.5.0 está em private/mailer, incluindo a licença, a partir da revisão 1e4667f4341d9c084a5ab1f1cb8399f99f5a6741 do projeto PHPMailer/PHPMailer.

Não distribuas private/config.php preenchido, bases locais, sessões, segredos TOTP, códigos de recuperação, links reais ou mensagens de teste. A compilação inclui executáveis WebAssembly necessários ao cliente. O código de teste não é carregado na versão distribuída.

## Idiomas e menu

Numa primeira utilização, a aplicação abre em inglês. O seletor conserva o idioma escolhido entre inglês, português, espanhol, francês, hindi, árabe, chinês simplificado, bengali, russo e indonésio. O menu lateral inclui o perfil de Antonio Fradique, os nove canais sociais e o acesso ao tutorial em https://antoniofradique.net/teledisk-pdf-tutorial. O destino do tutorial é gerido pelo autor.

## Outras versões

No ecrã de entrada ou no menu lateral, abre «Outras versões» para escolher uma das restantes edições. O TeleDisk distingue a instalação Windows da versão portátil e os pacotes macOS Apple Silicon e Intel. As ligações abrem no navegador.

O botão «i» no ecrã de entrada explica a ligação ao Telegram. A ajuda mostra os passos de configuração da API quando necessários e as alternativas de QR e telefone. Fecha com o botão × ou a tecla Esc.

## Revisão beta 8

A atualização da beta 8 para a beta 9 contém apenas os ficheiros públicos alterados. Extrai o ZIP de atualização na pasta que contém public_html. Mantém a configuração, os dados e os ficheiros privados existentes. Atualiza os separadores abertos antes de voltar a trabalhar.

Para executar também o ensaio de compatibilidade, coloca as pastas TeleDisk e TeleDiskWeb lado a lado, com as dependências de ambas preparadas. Em TeleDiskWeb executa `node --test tests/interop.mjs`. O ensaio usa os motores de ambas as aplicações e simula o transporte Telegram. Não requer uma conta.

Ao mudares de dispositivo, termina as transferências e guarda o índice no Desktop. Na outra aplicação usa a mesma conta Telegram e atualiza a lista. Evita alterações simultâneas. A sincronização de pastas envia ficheiros locais para o Telegram. Para guardar uma cópia local noutro dispositivo, usa a descarga.

Transferências diretas na versão beta 6

Os conteúdos seguem entre o navegador e o Telegram. O alojamento mantém a aplicação, as contas Web e os dados de autenticação. Não é preciso criar uma pasta para ficheiros de utilizadores no servidor. O navegador e o sistema operativo podem usar memória virtual e espaço local para as descargas escolhidas pelo utilizador.

Se o envio for interrompido, mantém o separador aberto e volta a selecionar o mesmo original. Fechares o separador elimina a informação temporária de retoma. Para proteger o catálogo, atualiza primeiro todos os clientes para Desktop 1.3.0 e Web beta 6 ou posteriores. Exporta o catálogo para um local seguro e guarda a frase de desbloqueio. Não é possível recuperá-la. O catálogo contém referências e não substitui uma cópia dos ficheiros. A proteção do catálogo é independente da cifragem dos novos conteúdos e não altera mensagens antigas.


TeleDisk Web 1.0.0 beta 7

A pesquisa do canal privado inclui as conversas arquivadas e tolera contactos eliminados ou incompletos. Uma pesquisa inconclusiva impede a criação de outro canal. O TeleDisk verifica a propriedade e a privacidade do canal antes de abrir o catálogo.
Se o Telegram aceitar a autenticação e a leitura falhar por um problema temporário, escolhe Tentar novamente no mesmo separador. Cancelar pede ao Telegram que encerre essa sessão. Para confirmar as sessões ativas, abre Telegram → Definições → Dispositivos.
Sem ativar a opção de manter a ligação, a sessão Telegram é temporária. A aplicação também termina a sessão após 30 minutos sem atividade se não houver uma tarefa em curso.


TeleDisk Web 1.0.0 beta 8

Se o Telegram pedir uma pausa ao abrir a unidade, mantém este separador aberto. O contador apresenta o tempo que falta, incluindo um segundo de margem. Nas primeiras duas pausas de até dois minutos por leitura, o TeleDisk retoma automaticamente o pedido interrompido. Em esperas maiores ou repetidas, o botão Tentar novamente fica disponível no final da contagem. Podes cancelar a qualquer momento. A retoma automática aplica-se apenas a leituras. Não envia códigos nem cria canais.


TeleDisk Web 1.0.0 beta 9

Em Ligar Telegram, seleciona “Manter o Telegram ligado neste navegador” apenas no teu dispositivo pessoal. Autoriza por QR ou telefone uma vez e aguarda a abertura dos ficheiros. Podes fechar o navegador. Ao voltares, usa o mesmo perfil e, se necessário, entra na mesma conta TeleDisk. O navegador tenta recuperar a ligação. Se estiver aberta noutro separador, fecha esse separador e escolhe Tentar novamente. A sincronização e os envios não continuam com o navegador fechado.

A autorização do Telegram fica cifrada no IndexedDB do navegador. A recuperação requer a chave local do navegador e um fator calculado pelo PHP para a conta autenticada. Os códigos, a palavra-passe e as frases de cifragem não são guardados por esta opção. Não são enviados ficheiros nem a autorização Telegram ao PHP. Volta a introduzir a frase de um catálogo protegido quando pedida.
Em Definições → Contas, Desligar remove a ligação escolhida. Terminar sessão remove as ligações guardadas dessa conta neste navegador. Se necessário, revoga sessões antigas no Telegram em Definições → Dispositivos. Limpar dados do site, usar navegação privada, mudar a palavra-passe do TeleDisk ou revogar a sessão no Telegram pode exigir nova autorização.
Para atualizar da beta 8, extrai o pacote de atualização no diretório que contém public_html. Inclui api.php, o novo módulo JavaScript, app.js e index.php. Preserva private/config.php. Não é necessária uma migração da base de dados.


TeleDisk Web 1.0.0 beta 10

Abre um áudio, vídeo, imagem ou PDF em Os meus ficheiros. A pré-visualização privada usa os intervalos pedidos pelo leitor do navegador. Podes avançar e recuar num vídeo compatível antes de receberes o ficheiro completo. O limite de 256 MiB foi retirado. Os blocos são lidos do Telegram no navegador. O TeleDisk guarda até quatro blocos recentes em memória por pré-visualização e não adiciona conteúdos pessoais à cache persistente. O navegador e o sistema operativo gerem os seus próprios buffers e podem utilizar espaço temporário. Um leitor pode pedir o ficheiro todo.

Usa HTTPS e um navegador com service workers ativos. Se um formato ou codec não for suportado, usa Descarregar para guardar uma cópia local. A integridade de ficheiros inteiros é verificada ao descarregar. A pré-visualização de um intervalo isolado não calcula o hash do ficheiro completo. Os blocos cifrados são autenticados individualmente. Fechar a janela da pré-visualização invalida a leitura. Não há links públicos nem códigos para incorporar ficheiros.

Para atualizar da beta 9, extrai a atualização no diretório que contém public_html. Mantém a configuração e a base de dados. Recarrega o TeleDisk depois de concluíres transferências em curso. Para os testes adicionais usa node tests/audio.mjs e node tests/media.mjs. O teste de vídeo requer FFmpeg com libvpx-vp9.


TeleDisk Web 1.0.0 beta 11

Se a leitura normal falhar, o leitor tenta abrir MP4 com MediaSource no próprio navegador. Este modo requer um ficheiro MP4 convencional com índice e codecs compatíveis. Não converte os codecs nem cria ficheiros no alojamento. Os blocos, o índice e os segmentos de reprodução usam memória. O navegador pode usar espaço temporário.

Para atualizar a beta 10, extrai o pacote de atualização na pasta que contém public_html e recarrega a página após as transferências. O teste de MP4 requer FFmpeg com libx264 e AAC. Executa node tests/media.mjs também com TD_NO_SW=1 para verificar o segundo leitor.

TeleDisk Web 1.0.0 beta 12

Menu acessível por teclado no telemóvel e limpeza das caches antigas da interface. PHPMailer 7.5.0, Lucide 1.90.0 e Playwright 1.66.0. Para atualizar a beta 11, extrai o pacote de atualização na pasta que contém public_html e private. Mantém private/config.php. Termina as transferências e recarrega os separadores abertos.

Se a sessão estiver aberta noutro separador, fecha-o e escolhe Tentar novamente. A aplicação pode esperar até três segundos pela libertação da sessão. Se o outro separador continuar a usá-la, a sessão mantém-se nesse separador.
