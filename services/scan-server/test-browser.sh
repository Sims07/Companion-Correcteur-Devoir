#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
rust_pid="" caddy_pid=""
cleanup() {
  [[ -z "$caddy_pid" ]] || kill "$caddy_pid" 2>/dev/null || true
  [[ -z "$rust_pid" ]] || kill "$rust_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT
export SCAN_RELAY_TEST_URL="https://127.0.0.1:9443"
export SCAN_RELAY_TEST_TOKEN="$(openssl rand -hex 32)"
export SCAN_ADMIN_TOKEN="$SCAN_RELAY_TEST_TOKEN" SCAN_PUBLIC_URL="$SCAN_RELAY_TEST_URL" SCAN_ALLOWED_ORIGIN="http://127.0.0.1:4173"
export XDG_DATA_HOME="$work/data" XDG_CONFIG_HOME="$work/config"
cat > "$work/Caddyfile" <<'CADDY'
{
 admin off
 auto_https disable_redirects
 skip_install_trust
}
https://127.0.0.1:9443 {
 bind 127.0.0.1
 tls internal
 reverse_proxy 127.0.0.1:8766
}
CADDY
services/scan-server/target/debug/companion-scan-server > "$work/rust.log" 2>&1 &
rust_pid=$!
"${CADDY_BIN:-caddy}" run --config "$work/Caddyfile" --adapter caddyfile > "$work/caddy.log" 2>&1 &
caddy_pid=$!
for i in $(seq 1 30); do
  if curl --silent --fail --insecure --max-time 1 "$SCAN_RELAY_TEST_URL/health" >/dev/null; then break; fi
  sleep 1
done
# Only this isolated synthetic test bypasses validation of its ephemeral self-signed CA.
if ! curl --silent --fail --insecure --max-time 3 "$SCAN_RELAY_TEST_URL/health"; then
  cat "$work/caddy.log"; exit 1
fi
npx playwright test tests/e2e/continuity-scan-probe.spec.ts "$@"
