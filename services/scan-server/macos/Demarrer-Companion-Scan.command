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
if [[ ! -x ./companion-scan-server ]]; then
  echo "Exécutable companion-scan-server absent ou non exécutable."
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
./companion-scan-server &
rust_pid=$!
caddy run --config "$conf" --adapter caddyfile &
caddy_pid=$!
echo "Relais : $SCAN_PUBLIC_URL"
echo "CA locale (à approuver sur les appareils de test) :"
echo "$state/data/caddy/pki/authorities/local/root.crt"
echo "Gardez cette fenêtre ouverte, Ctrl+C pour arrêter."
while kill -0 "$rust_pid" 2>/dev/null && kill -0 "$caddy_pid" 2>/dev/null; do sleep 1; done
echo "Un des services s'est arrêté. Vérifiez le message ci-dessus."
exit 1
