#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [[ "$(uname -s)" != Darwin ]]; then
  echo "Ce lanceur est prévu pour macOS."
  exit 1
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v caddy >/dev/null; then
  echo "Caddy est requis (le même logiciel que pour le proxy HTTPS LM Studio)."
  echo "Installez-le ou ajoutez-le au PATH, puis relancez."
  exit 1
fi
scan_binary="${SCAN_BINARY:-$PWD/companion-scan-server}"
if [[ ! -x "$scan_binary" ]]; then
  echo "Exécutable companion-scan-server absent ou non exécutable."
  exit 1
fi
if ! codesign --verify --strict "$scan_binary"; then
  echo "Signature du binaire Companion Scan invalide. Téléchargez le dernier ZIP vérifié."
  echo "Ne désactivez pas les protections macOS."
  exit 1
fi
host="${SCAN_HOST:-$(scutil --get LocalHostName).local}"
if [[ ! "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]]; then
  echo "Nom d'hôte invalide."
  exit 1
fi
state="$HOME/Library/Application Support/Companion Scan"
mkdir -p "$state/data" "$state/config"
export XDG_DATA_HOME="$state/data" XDG_CONFIG_HOME="$state/config"
export SCAN_PUBLIC_URL="https://$host:9443"
export SCAN_BIND="127.0.0.1:8766"
conf="$(mktemp -t companion-scan-caddy)"
rust_pid="" caddy_pid=""
cleanup() {
  [[ -z "$caddy_pid" ]] || kill "$caddy_pid" 2>/dev/null || true
  [[ -z "$rust_pid" ]] || kill "$rust_pid" 2>/dev/null || true
  rm -f "$conf"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
cat > "$conf" <<CADDY
{
    admin off
    auto_https disable_redirects
    skip_install_trust
}
https://$host:9443 {
    tls internal
    reverse_proxy 127.0.0.1:8766
}
CADDY
caddy validate --config "$conf" --adapter caddyfile
"$scan_binary" &
rust_pid=$!
# Only start the public HTTPS endpoint after the local backend responds.
ready=false
for attempt in {1..15}; do
  if ! kill -0 "$rust_pid" 2>/dev/null; then
    rust_exit=0
    wait "$rust_pid" || rust_exit=$?
    echo "Le backend Rust s'est arrêté au démarrage (code $rust_exit)."
    if [[ "$rust_exit" == 137 ]]; then
      echo "macOS a interrompu le processus (SIGKILL). Vérifiez la signature ou les journaux système."
    fi
    exit 1
  fi
  if curl --silent --fail --max-time 1 http://127.0.0.1:8766/health >/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo "Le backend Rust ne répond pas sur le port local 8766."
  exit 1
fi
caddy run --config "$conf" --adapter caddyfile &
caddy_pid=$!
echo "Relais : $SCAN_PUBLIC_URL"
echo "CA locale (à approuver sur les appareils de test) :"
echo "$state/data/caddy/pki/authorities/local/root.crt"
echo "Gardez cette fenêtre ouverte, Ctrl+C pour arrêter."
while kill -0 "$rust_pid" 2>/dev/null && kill -0 "$caddy_pid" 2>/dev/null; do sleep 1; done
echo "Un des services s'est arrêté. Vérifiez le message ci-dessus."
exit 1
