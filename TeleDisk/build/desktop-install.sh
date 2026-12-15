#!/bin/bash
# TeleDisk — optional per-user installation. No administrator access needed.
set -eu
set -o pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
cd -P -- "$(dirname -- "$0")"
sourceDir=$PWD
app='@APP@'
exe='@EXE@'
version='@VERSION@'
pt=0
case "${LC_ALL:-${LC_MESSAGES:-${LANG:-en}}}" in pt*) pt=1;; esac
trmsg() { if [ "$pt" = 1 ]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }
pause_exit() {
  if [ -t 0 ] && [ "${1:-}" != --yes ]; then
    printf '\n%s ' "$(trmsg 'Prime Enter para fechar.' 'Press Enter to close.')"
    read -r _ || true
  fi
}
mode=${1:-}
die() { printf '\n%s\n' "$1" >&2; pause_exit "$mode"; exit 1; }
draw() {
  local p=$1 n=$(( $1 * 32 / 100 )) bar='################################'
  printf '\r[%-32s] %3d%%  %-30s' "${bar:0:n}" "$p" "$2"
}
case "$HOME" in /*) ;; *) exit 1;; esac
[ "$HOME" != / ] || exit 1
[ "$(uname -s)" = '@OS@' ] || die "$(trmsg 'Sistema incompatível.' 'Unsupported operating system.')"
if [ '@OS@' = Darwin ]; then
  parent="$HOME/Applications"
  hash=(/usr/bin/shasum -a 256)
  verify=(/usr/bin/shasum -a 256 -c)
else
  parent="$HOME/.local/opt"
  hash=(sha256sum)
  verify=(sha256sum -c)
fi
dest="$parent/$app"
printf '\n  TeleDisk %s\n  %s\n\n' "$version" "$dest"
[ ! -L "$app" ] && [ -d "$app" ] && [ -x "$app/$exe" ] || die "$(trmsg 'Extrai o ZIP completo e conserva as permissões.' 'Extract the whole ZIP and preserve file permissions.')"
upgrade=0
recognized() {
  [ -d "$dest" ] && [ ! -L "$dest" ] && [ -f "$dest/$exe" ] && [ ! -L "$dest/$exe" ] || return 1
  binhash=$("${hash[@]}" "$dest/$exe" | cut -d' ' -f1) || return 1
  asarhash=-
  if [ -f "$dest/@ASAR@" ] && [ ! -L "$dest/@ASAR@" ]; then
    asarhash=$("${hash[@]}" "$dest/@ASAR@" | cut -d' ' -f1) || return 1
  fi
  files=$(find "$dest" ! -type d -print | wc -l | tr -d ' ') || return 1
  case "$binhash:$asarhash:$files" in
    @PRIOR@) return 0 ;;
    *) return 1 ;;
  esac
}
if [ -e "$dest" ] || [ -L "$dest" ]; then
  recognized || die "$(trmsg 'Instalação não reconhecida ou com ficheiros adicionais. A pasta foi mantida.' 'Unrecognized installation or extra files. The folder was kept.')"
  if [ '@OS@' = Linux ]; then
    for proc in /proc/[0-9]*/exe; do
      if [ "$proc" -ef "$dest/$exe" ]; then die "$(trmsg 'Fecha o TeleDisk.' 'Quit TeleDisk first.')"; fi
    done
  elif /usr/sbin/lsof -t "$dest/$exe" >/dev/null 2>&1; then
    die "$(trmsg 'Fecha o TeleDisk.' 'Quit TeleDisk first.')"
  fi
  upgrade=1
  trmsg 'Atualização com cópia de segurança. ' 'Upgrade with backup. '
fi
if [ "$mode" != --yes ]; then
  printf '%s ' "$(trmsg 'Instalar nesta pasta? [s/N]' 'Install in this folder? [y/N]')"
  read -r answer || exit 1
  case "$answer" in y|Y|s|S) ;; *) exit 0;; esac
fi
mkdir -p "$parent"
parent=$(cd -P "$parent" && pwd)
case "$parent/" in "$sourceDir/$app/"*) die "Invalid destination";; esac
stage=$(mktemp -d "$parent/.td-install.XXXXXXXX")
pid=''
backup=''
committed=0
cleanup() {
  if [ "$committed" = 0 ] && [ -n "$backup" ] && [ -d "$backup/$app" ] && [ ! -e "$dest" ] && [ ! -L "$dest" ]; then
    mv -n "$backup/$app" "$parent/" || printf '\n%s\n' "$backup" >&2
  fi
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  case "$stage" in "$parent"/.td-install.????????) if [ ! -L "$stage" ]; then rm -rf -- "$stage"; fi;; esac
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
copying=$(trmsg 'A copiar ficheiros…' 'Copying files…')
checking=$(trmsg 'A verificar ficheiros…' 'Verifying files…')
draw 0 "$copying"
total=$(du -sk "$app" | cut -f1)
if [ '@OS@' = Darwin ]; then
  /usr/bin/ditto "$app" "$stage/$app" &
else
  cp -a -- "$app" "$stage/" &
fi
pid=$!
last=0
while kill -0 "$pid" 2>/dev/null; do
  kb=$(du -sk "$stage" 2>/dev/null | cut -f1) || kb=0
  pc=$(( 70 * kb / (total+1) ))
  if [ "$pc" -gt 69 ]; then pc=69; fi
  if [ "$pc" -gt "$last" ]; then draw "$pc" "$copying"; last=$pc; fi
  sleep 0.12
done
if ! wait "$pid"; then pid=''; die "$(trmsg 'Falha ao copiar.' 'Copy failed.')"; fi
pid=''
draw 70 "$checking"
(
 cd "$stage" || exit 1
 [ -x "$app/$exe" ] || exit 1
 @LINKS@
 "${verify[@]}" <<'TELEDISK_DIGESTS' | {
@HASHES@
TELEDISK_DIGESTS
  n=0
  last=70
  while IFS= read -r line; do
    n=$((n+1))
    pc=$((70+28*n/@COUNT@))
    if [ "$pc" -gt "$last" ]; then draw "$pc" "$checking"; last=$pc; fi
  done
  [ "$n" -eq @COUNT@ ]
 }
) || die "$(trmsg 'Falha na verificação. Extrai novamente o ZIP.' 'Verification failed. Extract the ZIP again.')"
draw 99 "$(trmsg 'A concluir…' 'Finishing…')"
if [ "$upgrade" = 1 ]; then
  recognized || die "Installation changed"
  backup=$(mktemp -d "$parent/TeleDisk-backup.XXXXXXXX")
  printf '\n%s  %s\n' "$(trmsg 'Cópia anterior' 'Previous copy')" "$backup/$app"
  mv -n "$dest" "$backup/"
fi
[ ! -e "$dest" ] && [ ! -L "$dest" ] || die "Destination already exists"
mv -n "$stage/$app" "$parent/"
[ ! -e "$stage/$app" ] && [ -x "$dest/$exe" ] || die "Installation failed"
committed=1
draw 100 "$(trmsg 'Instalação concluída' 'Installation complete')"
if [ '@OS@' = Darwin ]; then printf '\n\n%s\n' "$dest"; else printf '\n\n%s\n' "$dest/$exe"; fi
pause_exit "$mode"

