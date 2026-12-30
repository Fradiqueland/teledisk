# TeleDisk 1.4.6 · versão de avaliação

## Atualizar a aplicação e as dependências

Carrega em **Atualizar** no topo da aplicação, mesmo antes de iniciares sessão. Desde a 1.4.5, um clique instala a versão assinada mais recente. O TeleDisk aguarda o fim das transferências e reinicia. Os avisos automáticos aparecem apenas quando há algo para instalar. Para consultar as versões antes de instalar, usa **Definições → Atualizações → Verificar**. Na 1.4.4, escolhe **Atualizar → Atualizar tudo**. Em Definições → Atualizações → Componentes incluídos podes consultar também as versões das bibliotecas indiretas.

A partir da 1.4.6, as revisões como **r1** atualizam as dependências sem mudar o número da versão da aplicação. O TeleDisk verifica se há revisões ao iniciar e diariamente, se a opção estiver ativa. Para instalar, carrega em **Atualizar**. O pacote inclui o ambiente de execução completo e as bibliotecas compatíveis. O Windows pode pedir autorização adicional para atualizar o WinFsp.

Na 1.4.2 e na 1.4.3, abre Definições → Atualizações → Verificar e confirma a atualização para a 1.4.4. O serviço anterior fornece o pacote assinado. A partir da 1.4.4, as atualizações vêm do GitHub.

Se a opção estiver indisponível, descarrega o ZIP e fecha o TeleDisk. No Windows, executa o instalador. Na edição portátil, extrai para uma nova pasta e copia a pasta TeleDisk-data para junto do executável. No Linux e macOS, executa o instalador do ZIP. Este reconhece as versões 1.4.2 a 1.4.5 e guarda uma cópia da instalação anterior. O FUSE e o macFUSE são geridos pelo sistema operativo.

## Atualizações no arranque

Ao abrir o TeleDisk, manualmente ou com o sistema, a aplicação consulta o npm e o GitHub em segundo plano. Repete a consulta diariamente enquanto estiver aberta. Verifica o Electron, o rclone, o Teleproto, o qrcode e o big-integer. No Windows, verifica também o WinFsp quando instalado. As consultas pedem apenas as versões públicas dos componentes. Não incluem dados da tua conta Telegram nem ficheiros.

Se houver uma versão mais recente, compara os números no aviso. Se a janela estiver oculta, clica na notificação ou abre o TeleDisk na área de notificação. Escolhe «Mais tarde» para manter a versão atual. Em Definições → Atualizações, podes desativar as consultas automáticas e usar «Verificar» quando quiseres. Se uma consulta falhar, tenta novamente com ligação à Internet.

Ao arrancar, a aplicação avisa quando encontra componentes mais recentes, mesmo que o serviço de pacotes assinados esteja indisponível. O Electron e as bibliotecas integradas são distribuídos em conjunto com o TeleDisk. Se ainda não houver uma edição compatível, o aviso é informativo. O WinFsp é opcional. Se for mais antigo do que o incluído, podes atualizar o controlador verificado após desmontar a unidade. O Windows pode pedir autorização.

Quando existir um pacote assinado mais recente, escolhe «Atualizar tudo». Podes continuar a trabalhar enquanto o TeleDisk descarrega e verifica o pacote em segundo plano. Deixa a aplicação aberta. Após terminar as operações e guardar o catálogo, o programa encerra, aplica a atualização e reinicia. A atualização requer espaço temporário para o pacote e para a sua extração. No Linux é necessário /usr/bin/unzip. Mantém a pasta TeleDisk ou TeleDisk.app intacta e num local com permissão de escrita.

Esta versão substitui o GramJS e a dependência indireta Yaeti pelo Teleproto 1.237.1. As sessões anteriores mantêm o mesmo formato. Atualiza a partir de 1.4.0 ou 1.3.4-r2 com a aplicação encerrada.

## Alterações em 1.4.0

- Numa pasta sincronizada, o conteúdo é comparado mesmo que a data do ficheiro tenha mudado. Se a cópia remota divergir da última versão vista durante a sessão, a sincronização é interrompida. Compara as duas versões antes de retomar.
- Antes de retomar um envio, o TeleDisk verifica o identificador, o tamanho e se o documento foi editado no Telegram. Uma parte alterada é enviada novamente a partir do original.
- A confirmação da frase secreta para a retoma corre em segundo plano. As leituras parciais evitam calcular um resumo global inutilizável.
- Ao guardar uma cópia, o gestor integrado verifica novamente a origem e protege os ficheiros que apareçam no destino durante a transferência.
- No Windows, fecha o TeleDisk na área de notificação antes de atualizar a partir de 1.3.4, incluindo a revisão 2. A edição portátil continua separada.


O separador «Ficheiros» permite gerir os ficheiros do Telegram na aplicação, sem instalação de controladores, sem montar uma unidade e sem abrir uma porta de rede local. A montagem é opcional. O TeleDisk tenta montar a unidade ao ligar ao Telegram quando deteta o controlador necessário e a opção está ativa. É um cliente independente. O TeleDisk usa um canal privado próprio e dados separados do Xerife TeleDisco. Não altera nem migra automaticamente os índices e sessões da aplicação antiga. Para trazer documentos antigos, conserva o original e copia primeiro um pequeno conjunto para o TeleDisk. Não uses uma única conta ou unidade como única cópia dos teus dados.

## Instalação

### Instaladores com progresso · 1.4.0

- Windows. Fecha o TeleDisk na área de notificação. Depois de confirmar o plano, a janela mostra a percentagem da extração e da verificação dos ficheiros. Seguem-se o registo, a limpeza e, se escolhido, o WinFsp. Se o Windows pedir autorização, responde ao pedido. No final, consulta o resultado do controlador e escolhe «Abrir o TeleDisk» ou «Fechar».
- macOS. Extrai o ZIP correspondente à arquitetura e abre Install-TeleDisk.command na pasta extraída. Confirma a instalação em ~/Applications/TeleDisk.app. A barra aparece no Terminal. Mantém a janela aberta até à conclusão.
- Linux. Extrai o ZIP, abre um terminal nessa pasta e executa bash Install-TeleDisk.sh. Confirma para instalar em ~/.local/opt/TeleDisk. Depois, executa ~/.local/opt/TeleDisk/TeleDisk.
- Em macOS e Linux, a barra mostra a cópia, a verificação SHA-256 e a conclusão. Os instaladores opcionais preservam pastas de destino já existentes. Se já instalaste a mesma versão, não é preciso reinstalar. Não usam permissões de administrador. As instruções de instalação manual e utilização portátil continuam válidas.

### Instalação manual e requisitos

- Windows x64. Abre TeleDisk-1.4.0-Setup.exe para instalar no perfil atual ou extrai todo o ZIP para uma pasta pessoal com permissão de escrita e abre TeleDisk.exe. Não uses os dois em simultâneo. A versão portátil cria TeleDisk-data junto ao executável. A proteção do sistema pode exigir nova autenticação ao mudar de computador. O gestor integrado aceita ficheiros grandes. Para montar uma unidade no Explorador, instala o WinFsp. O gestor integrado funciona sem este controlador.
- macOS. Escolhe Apple Silicon ou Intel. Extrai o ZIP, move TeleDisk.app para Aplicações e abre a aplicação. A opção de montar no Finder requer macFUSE. Esta versão de teste não está assinada com Developer ID nem notarizada. O sistema pode impedir a abertura. Não desatives as proteções do sistema.
- Linux x64. Extrai o ZIP preservando as permissões, ativa um porta-chaves seguro do ambiente gráfico. Executa ./TeleDisk/TeleDisk. A opção de montagem Linux precisa de FUSE 3. No Linux e macOS usa «Abrir unidade» para aceder à montagem.
- As versões Windows não têm assinatura Authenticode. O instalador cria um atalho no menu Iniciar. Podes optar por apagar as sessões e as definições locais ao desinstalar. Para revogar a autorização no Telegram, abre Definições → Dispositivos no Telegram.

## Primeiro acesso

1. Clica em «Obter chaves» e abre API development tools em https://my.telegram.org/apps. Usa o API ID e o API hash de uma aplicação tua. Não publiques nem envies estes valores. As chaves da aplicação de origem não são distribuídas.
2. Escolhe QR ou indica o número com o indicativo internacional. O início de sessão cria ou abre um canal privado TeleDisk. Mantém o canal privado e sem outros administradores. Não removas as mensagens internas. «+ Conta» cria um perfil separado. Muda de perfil no seletor superior.
3. Abre «Ficheiros». Usa «Enviar ficheiros» para escolher um ou vários e «Nova pasta» para organizar o conteúdo. Se um nome já existir, o envio recebe outro nome. Clica numa pasta para a abrir ou nos três pontos para ver as ações. Seleciona «Copiar» ou «Mover», navega até ao destino e confirma. Para descarregar, escolhe «Guardar como». «Verificar» volta a ler o conteúdo e compara o SHA-256, se existir um valor original. «Atualizar» procura alterações de outros dispositivos. A pesquisa abrange a pasta atual e cada página mostra até 100 itens. Para montar opcionalmente uma unidade, abre «Unidade». No Windows, fechar a janela mantém o TeleDisk na área de notificação. Usa «Sair» quando terminar. O controlador pode repetir uma transferência cancelada que ainda esteja na fila local.
4. Em Sincronização, seleciona as conversas que queres importar e guarda. São referências às mensagens e podem ficar indisponíveis se forem eliminadas no Telegram. A opção de criar canais para novas pastas da raiz começa desligada.
5. «Adicionar pasta» copia a pasta local para /Computador e volta a verificar alterações a cada cinco minutos. A sincronização é unidirecional. Não propaga eliminações locais. Ignora ligações simbólicas e nomes que começam por ponto. «Desligar» interrompe cópias futuras.
6. Recuperação permite repor um ficheiro ou pasta e recuperar uma versão substituída. Se o nome já estiver ocupado, surge uma cópia. Retirar um item da unidade conserva os originais no Telegram. A reciclagem e o histórico não têm limpeza automática. Guardar o índice não substitui uma cópia independente do conteúdo.
7. Em Definições, os limites têm unidades MiB/s e 0 desativa o limite. Os outros valores vão de 0,001 a 500. Aplicam-se aos dados principais, excluindo pré-visualizações, metadados e tráfego de controlo. A pausa e o cancelamento atuam entre blocos. Os blocos já enviados podem permanecer no canal.
8. Desmonta a unidade antes de mudar a frase ou a opção de cifragem, para evitar alterar a proteção de um envio na fila. A opção de cifragem usa AES-256-GCM com uma chave derivada por scrypt, por parte, para ficheiros novos. Introduz duas vezes a frase e guarda. Reintroduz a frase em cada sessão para abrir esses conteúdos. Não há recuperação da frase. A proteção do catálogo é uma opção separada. A cifragem não se aplica aos originais locais. Usa uma pasta e computador privados.
9. A instalação em segundo plano requer um manifesto HTTPS com assinatura Ed25519 e validação SHA-256 do pacote. Em caso de falha, utiliza Verificar para tentar novamente.
10. Se a cópia do índice no Telegram falhar ao sair, podes voltar à aplicação ou guardar o índice localmente e sair. Neste último caso, volta a abrir o mesmo perfil com acesso à Internet para concluir a cópia antes de o utilizares noutro computador. A opção não interrompe transferências em curso.

## Instalação no Windows

Ao iniciar o instalador, podes ver as versões do Electron, rclone, WinFsp, telegram, qrcode e big-integer. O instalador compara os componentes da instalação reconhecida com os que acompanham o pacote e consulta as versões estáveis publicadas no npm e no GitHub. As consultas HTTPS são iguais para todos os utilizadores e não incluem contas, ficheiros ou versões locais. Podes saltar a consulta e usar o pacote sem Internet. Se uma fonte estiver indisponível, essa linha indica que a consulta online falhou.

Confirma a lista de alterações antes de clicar em **Instalar**. O Electron, o rclone e as bibliotecas fazem parte do TeleDisk e são substituídos em conjunto. Uma versão mais recente encontrada apenas online é indicada em separado. Para a instalar é necessária uma edição do TeleDisk que a inclua. A consulta não descarrega nem executa programas externos. A atualização da aplicação é independente do canal de atualizações das Definições.

Se o WinFsp estiver em falta ou for mais antigo, o instalador seleciona a respetiva instalação ou atualização. Podes desmarcar a opção. O Windows pode pedir autorização de administrador para o controlador. O instalador mantém um controlador igual, mais recente ou de versão desconhecida. Se recusares a autorização, podes utilizar o gestor integrado e instalar o controlador mais tarde. O instalador não reinicia o computador automaticamente.

## Atualização de uma versão anterior

Encerra a aplicação no menu de notificação e deixa terminar os envios. Para atualizar uma instalação do TeleDisk, usa o instalador. Para a edição portátil, extrai o ZIP para uma nova pasta, preserva a pasta TeleDisk-data anterior e copia-a integralmente para junto do novo TeleDisk.exe, com ambas as versões fechadas. Não apagues a cópia original até confirmares o acesso. Os dados da edição instalada ficam no perfil do sistema. O TeleDisk não é um serviço oficial do Telegram.

## Desenvolvimento e verificação

Usa Node.js 24 e npm ci para instalar a partir do ficheiro de bloqueio. Executa npm test e npm start. Para as verificações da interface, usa npm run test:ui com uma instalação local do Chrome ou Chromium, definindo CHROME se necessário. O Playwright é uma ferramenta de teste. Não é necessário ao utilizador final.

Para compilar no Windows são necessários Python 3 e o compilador .NET Framework 4. Usa uma cópia de package.json e package-lock.json numa pasta temporária e executa npm ci --omit=dev --omit=optional --ignore-scripts nessa pasta. Define TD_MODULES com o caminho absoluto do respetivo node_modules. Define TD_RUNTIME com a pasta dos arquivos oficiais do Electron 45.8.3 e rclone 1.76.1 para as arquiteturas pretendidas e TD_VENDOR com a pasta do winfsp.msi 2.2.26323 e LICENSE-winfsp.txt. Os scripts verificam os resumos criptográficos dos binários. Executa npm run dist e depois npm run dist:unix. O segundo comando usa o app.asar produzido pelo primeiro. O ficheiro de código-fonte não inclui dependências instaladas, binários pré-compilados, perfis, chaves ou sessões.

No Windows, npm run test:cycles repete 10 vezes os testes de código, interface, gestor, rclone, instalador e arranque do Electron. TD_DIST aponta para a pasta de distribuição descompactada e TD_REPORT escolhe um ficheiro JSON de saída. O ensaio com rclone usa apenas 127.0.0.1 e dados fictícios. A rotina de teste do instalador não altera o registo. Os testes de integração usam a biblioteca Telegram com respostas simuladas. Não há testes de publicação, sessão pessoal, instalação de controladores ou montagem real nesta validação.

Para publicar uma atualização, mantém a identidade Ed25519 das edições anteriores e gera o manifesto no computador de compilação com node build/sign-release.cjs sign. A chave de assinatura está protegida pelo Windows para a conta que a criou, fora do projeto distribuído. Nunca publiques a chave privada. As edições Windows instalada e portátil usam o mesmo instalador para a atualização, com alvos assinados distintos. O ZIP portátil continua a ser usado para a primeira instalação. Publica os quatro pacotes da versão primeiro, sem redirecionamentos, e o manifesto como latest.json em último lugar. As versões seguintes devem reconhecer o inventário dos ficheiros da versão anterior no instalador.

Os testes locais não substituem testes com uma conta autorizada, plataformas físicas e recuperação em máquinas diferentes. Para validação, usa ficheiros dispensáveis e confirma os conteúdos recuperados antes de confiar dados importantes à unidade.
## Idiomas e menu

Numa primeira utilização, a aplicação abre em inglês. O seletor conserva o idioma escolhido entre inglês, português, espanhol, francês, hindi, árabe, chinês simplificado, bengali, russo e indonésio. O menu lateral inclui o perfil de Antonio Fradique, os nove canais sociais e o acesso ao tutorial em https://antoniofradique.net/teledisk-pdf-tutorial. O destino do tutorial é gerido pelo autor.

## Outras versões

No ecrã de entrada ou no menu lateral, abre «Outras versões» para escolher uma das restantes edições. O TeleDisk distingue a instalação Windows da versão portátil e os pacotes macOS Apple Silicon e Intel. As ligações abrem no navegador.

O botão «i» no ecrã de entrada explica a ligação ao Telegram. A ajuda mostra os passos de configuração da API quando necessários e as alternativas de QR e telefone. Fecha com o botão × ou a tecla Esc.

## Revisão 1.3.0

Em Ficheiros, usa Ctrl+F (⌘ F no Mac) para pesquisar, Esc para limpar a pesquisa, Alt+Seta para cima para subir uma pasta e F5 para atualizar o catálogo. Na primeira ligação, o TeleDisk procura o canal privado identificado por #teledisk-v2 em todas as conversas. Se encontrar vários canais com esta marca, interrompe a operação para não misturar os catálogos. Conserva os canais enquanto verificas a origem dos dados.

## Transferências diretas

Para guardar um ficheiro no Telegram, usa o gestor integrado ou copia-o para a unidade montada. O TeleDisk envia blocos de 16 MiB em memória, sem guardar outra cópia em disco. Espera pela confirmação do envio e verifica se consegues abrir o ficheiro antes de decidires o que fazer com o original. O TeleDisk não apaga o original. Evita editar diretamente na unidade com programas que precisem de escrita aleatória. Usa o gestor integrado quando a montagem não estiver disponível.

Se um envio do gestor parar, conserva o original no mesmo local. Ao voltares a ligar a conta, o TeleDisk pode retomar o envio com as partes já confirmadas. Se usaste cifragem, desbloqueia primeiro a sessão. Se a cópia pela unidade for interrompida, volta a copiar o mesmo original. A limpeza preserva dados antigos cuja entrega não foi possível confirmar.

O programa, a sessão, o índice, as definições e os registos de retoma usam espaço local. A verificação de espaço reserva 64 MiB de margem, sem criar um ficheiro desse tamanho. As pré-visualizações do TeleDisk ficam em memória. Uma descarga explícita cria uma cópia no destino escolhido. O sistema operativo e outros programas podem usar paginação ou guardar miniaturas e temporários próprios. O modo económico reduz o uso de memória.

Atualiza todos os dispositivos antes de proteger o catálogo. Exporta uma cópia do índice e guarda-a em segurança. Essa cópia contém referências aos ficheiros e não substitui uma cópia dos conteúdos. A importação para a mesma conta cria uma pasta de recuperação. Guarda a frase de desbloqueio em local seguro. Não é possível recuperá-la. A proteção não apaga mensagens ou índices anteriores.

## Arranque e montagem desde a versão 1.3.2

A unidade vazia permanece montada quando o WinFsp confirma a existência da raiz e o rclone não indica erros. A montagem fica ativa por predefinição nos perfis novos e antigos sem escolha anterior, assim que for detetado o WinFsp no Windows, o macFUSE no macOS ou o FUSE no Linux. Se instalares o controlador depois, volta a abrir o TeleDisk. Para mudar esta opção por conta, abre Definições → Montar ao iniciar e guarda as alterações.

Na primeira abertura, o TeleDisk pede ao sistema que arranque a aplicação em segundo plano quando inicias sessão, se ainda não tiveres escolhido outra opção. Para o desativar, desmarca Iniciar com o sistema no ecrã de ligação, ou abre Definições, desmarca a opção e guarda. Esta preferência aplica-se a todas as contas desta instalação. As atualizações respeitam opções desativadas. Na versão portátil, mantém a pasta no mesmo local e desativa o arranque antes de mover ou apagar a pasta.

Num VPS, o TeleDisk arranca quando o utilizador entra no Windows. Para manter a unidade disponível ao fechar o Ambiente de Trabalho Remoto, desliga a ligação sem terminar a sessão do Windows. Se o catálogo estiver protegido, pode ser necessário desbloqueá-lo antes da montagem.


No Linux, guarda a pasta extraída numa localização estável. O TeleDisk regista uma entrada na pasta autostart da configuração XDG do utilizador. É necessário que o ambiente gráfico suporte o arranque XDG. A montagem requer acesso a /dev/fuse e o utilitário fusermount3. O gestor de ficheiros da aplicação continua disponível sem montagem. Antes de remover a aplicação, desativa Iniciar com o sistema.

No macOS, move a aplicação para Aplicações antes da primeira abertura. Se o arranque precisar de autorização, abre Definições do Sistema → Geral → Itens de início de sessão. Verifica a opção do TeleDisk e volta à aplicação. A caixa só aparece marcada depois de o sistema confirmar o registo. Se o macOS recusar o registo, podes abrir o TeleDisk manualmente. A montagem depende da instalação e aprovação do macFUSE.


## Cópias no Explorador do Windows · 1.3.3

Conclui as operações em curso e encerra o TeleDisk na área de notificação antes de atualizar. Mantém o original até confirmares o tamanho e o conteúdo no destino. Se uma cópia antiga ficou incompleta, usa um nome novo para a repetir.

A unidade aceita blocos próximos que o Explorador entregue fora de ordem. Reserva até 16 MiB de RAM por ficheiro para os reordenar, com um limite global de 64 MiB para esses blocos. O envio continua com a cache de ficheiros em disco desativada. Se faltarem blocos intermédios ou o tamanho final declarado pelo Windows não for atingido, a unidade interrompe a gravação. Sem um tamanho previamente declarado, uma interrupção após um prefixo contínuo pode parecer um ficheiro completo. Evita editar diretamente vídeos e outros formatos que reescrevam blocos ou leiam o ficheiro ainda aberto para escrita. Para lotes grandes, usa o envio em Ficheiros.

Para compilar a extensão no Windows x64 usa Go 1.27.4 e python build/stream_mount.py CAMINHO/stream.exe. Define TD_STREAM com o caminho do executável antes de executar build/windows.py. Para verificar a unidade, define TD_RCLONE com esse mesmo caminho e executa node tests/windows-stream.cjs com o WinFsp instalado e Q: livre. O teste usa dados sintéticos e um servidor local.

## TeleDisk 1.3.4

Electron 45.8.3 e rclone 1.76.1. No Windows, compila primeiro o módulo de escrita com Go 1.27.5 e python build/stream_mount.py, indicando o ficheiro de saída definido em TD_STREAM. No Linux, o registo de arranque aceita pastas XDG sem suporte para ligações físicas e preserva entradas criadas por outras aplicações.
