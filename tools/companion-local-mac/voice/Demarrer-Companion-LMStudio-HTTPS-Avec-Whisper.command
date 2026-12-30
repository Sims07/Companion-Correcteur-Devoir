#!/bin/bash
set -Eeuo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SELF="$HERE/$(basename -- "${BASH_SOURCE[0]}")"
if [[ "$(uname -s)" != Darwin ]]; then
  printf '%s\n' 'Ce lanceur est prévu pour le Mac mini.' >&2
  exit 1
fi
if [[ "${1:-}" != --session ]]; then
  exec /usr/bin/caffeinate -i -s /bin/bash "$SELF" --session
fi

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
VOICE_DIR="$HOME/Library/Application Support/Companion-Voice"
CADDY_FILE="${COMPANION_CADDYFILE:-$HOME/Library/Application Support/Companion-LMStudio-HTTPS/Caddyfile}"
ROOT_CERT="${COMPANION_CADDY_ROOT_CERT:-$HOME/Library/Application Support/Caddy/pki/authorities/local/root.crt}"
HOST="${COMPANION_HTTPS_HOST:-$(/usr/sbin/scutil --get LocalHostName).local}"
HTTPS_PORT="${COMPANION_HTTPS_PORT:-8443}"
export COMPANION_VOICE_PORT="${COMPANION_VOICE_PORT:-8091}"
export COMPANION_WHISPER_PORT="${COMPANION_WHISPER_PORT:-8081}"
export COMPANION_VOICE_ORIGIN='https://sims07.github.io'
BYTES=487601967
HASH=1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b
MODEL="$VOICE_DIR/ggml-small.bin"
MODEL_URL='https://huggingface.co/ggerganov/whisper.cpp/resolve/fb5ed9369c26eaf08392504d8446da431e0fffb9/ggml-small.bin'
ROUTE='/v1/audio/transcriptions'
RUN=''
PIDS=()
cleanup() {
  local pid
  for pid in "${PIDS[@]+"${PIDS[@]}"}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${PIDS[@]+"${PIDS[@]}"}"; do wait "$pid" 2>/dev/null || true; done
  if [[ -n "$RUN" ]]; then /bin/rm -rf -- "$RUN"; fi
  PIDS=()
  RUN=''
}
die() {
  printf '\n%s\n' "$*" >&2
  cleanup
  if [[ -t 0 ]]; then read -r -p 'Entrée pour fermer… ' _ || true; fi
  exit 1
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'die "Installation ou lancement interrompu. Le Caddyfile d’origine n’a pas été modifié."' ERR

printf '\nCompanion Devoir · HTTPS et Whisper\n'
[[ -r "$CADDY_FILE" ]] || die 'Caddyfile introuvable. Lancez une fois le proxy HTTPS d’origine ou renseignez COMPANION_CADDYFILE.'
[[ -r "$HERE/relay.py" && -r "$HERE/prepare_caddy.py" ]] || die 'Décompressez l’archive entière et gardez les trois fichiers ensemble.'
command -v brew >/dev/null || die 'Homebrew est nécessaire et doit être installé au préalable (https://brew.sh).'
[[ "$HTTPS_PORT" =~ ^[0-9]{4,5}$ && "$COMPANION_VOICE_PORT" =~ ^[0-9]{4,5}$ &&
   "$COMPANION_WHISPER_PORT" =~ ^[0-9]{4,5}$ && "$HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]+$ ]] ||
  die 'Vérifiez le nom HTTPS et les ports configurés.'
for port in "$HTTPS_PORT" "$COMPANION_VOICE_PORT" "$COMPANION_WHISPER_PORT"; do
  if /usr/sbin/lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    die "Port $port occupé. Fermez l’ancien Terminal du proxy ou le service qui l’utilise, puis relancez."
  fi
done

lm_status="$(/usr/bin/curl --noproxy '*' -sS -o /dev/null -w '%{http_code}' --max-time 4 http://127.0.0.1:1234/v1/models || true)"
[[ "$lm_status" == 200 || "$lm_status" == 401 ]] || die 'Démarrez le serveur local dans LM Studio (127.0.0.1:1234), chargez le modèle texte et relancez.'
# Existing certificates and models are not replaced. Only the dedicated
# managed Whisper supervisor may explicitly upgrade whisper.cpp.
# Missing tools/models still require the separate setup action.
if [[ "${COMPANION_MANAGED_LAUNCH:-0}" == 1 ]]; then
  for tool in caddy whisper-server ffmpeg python3; do
    command -v "$tool" >/dev/null || die "Outil absent : $tool. Réutilisez le programme d’installation HTTPS/Whisper."
  done
  python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' || die 'Python 3.10+ requis.'
fi
export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_UPGRADE=1
command -v caddy >/dev/null || brew install caddy
command -v whisper-server >/dev/null || brew install whisper.cpp
command -v ffmpeg >/dev/null || brew install ffmpeg
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' >/dev/null 2>&1; then
  brew install python
  hash -r
fi
python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' || die 'Python 3.10+ doit être disponible sous la commande python3.'

mkdir -p -- "$VOICE_DIR"
RUN="$(mktemp -d "$VOICE_DIR/session.XXXXXXXX")"
(
  cd -- "$(dirname -- "$CADDY_FILE")"
  caddy adapt --config "$CADDY_FILE" --adapter caddyfile > "$RUN/original.json"
  python3 "$HERE/prepare_caddy.py" "$RUN/original.json" "$RUN/voice.json" "$HOST" "$HTTPS_PORT" "$COMPANION_VOICE_PORT"
  caddy validate --config "$RUN/voice.json"
)

verify_model() {
  [[ "$(wc -c < "$1" | tr -d '[:space:]')" == "$BYTES" &&
     "$(shasum -a 256 "$1" | cut -d ' ' -f 1)" == "$HASH" ]]
}
if [[ "${COMPANION_MANAGED_LAUNCH:-0}" != 1 ]]; then
  if [[ ! -e "$MODEL" ]]; then
    printf '\nPremier lancement : téléchargement de Whisper small multilingue (~488 Mo).\n'
    /usr/bin/curl --proto '=https' --proto-redir '=https' --fail --location --retry 2 --connect-timeout 10 --max-time 1200 \
      --output "$RUN/ggml-small.bin" "$MODEL_URL"
    verify_model "$RUN/ggml-small.bin" || die 'Le modèle téléchargé ne correspond pas au modèle de référence.'
    mv -n -- "$RUN/ggml-small.bin" "$MODEL"
  fi
  verify_model "$MODEL" || die 'Le fichier ggml-small.bin existant ne correspond pas au modèle attendu ; il n’a pas été écrasé.'
fi
export COMPANION_VOICE_TOKEN="$(python3 - "$VOICE_DIR/relay-token" <<'PY'
import os, re, secrets, stat, sys
name=sys.argv[1]
try:
    fd=os.open(name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
except FileExistsError:
    fd=os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'r', encoding='ascii') as handle:
        s=os.fstat(handle.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_mode & 0o077:
            sys.exit("Le jeton existant doit être un fichier privé (600).")
        token=handle.read(129).strip()
else:
    token=secrets.token_hex(32)
    with os.fdopen(fd, 'w', encoding='ascii') as handle:
        handle.write(token)
if not re.fullmatch(r'[A-Za-z0-9._~-]{32,128}', token):
    sys.exit("Jeton local invalide.")
print(token)
PY
)"
[[ -n "$COMPANION_VOICE_TOKEN" ]] || die 'Impossible de préparer le jeton du relais.'

printf '\nChargement de Whisper…\n'
WHISPER_WAIT=75
if [[ "${COMPANION_MANAGED_LAUNCH:-0}" == 1 ]]; then
  [[ -r "$HERE/whisper_update.py" ]] || die 'Superviseur Whisper absent de l’application.'
  UPDATE_ARGS=()
  [[ "${COMPANION_UPDATE_WHISPER:-1}" == 1 ]] && UPDATE_ARGS=(--update)
  WHISPER_WAIT=1700 # Téléchargement explicite (20 min), vérification, mise à jour et chargements.
  python3 "$HERE/whisper_update.py" --data "$VOICE_DIR" --model-id "${COMPANION_WHISPER_MODEL:-small}" --port "$COMPANION_WHISPER_PORT" "${UPDATE_ARGS[@]+"${UPDATE_ARGS[@]}"}" &
else
  whisper-server --host 127.0.0.1 --port "$COMPANION_WHISPER_PORT" --language fr --no-timestamps --model "$MODEL" &
fi
PIDS+=("$!")
for ((i=0;i<WHISPER_WAIT;i++)); do
  kill -0 "${PIDS[0]}" 2>/dev/null || die 'Whisper s’est arrêté avant de charger le modèle.'
  if /usr/bin/curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$COMPANION_WHISPER_PORT/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
[[ "$i" -lt "$WHISPER_WAIT" ]] || die 'Whisper n’a pas signalé qu’il était prêt.'

python3 "$HERE/relay.py" &
PIDS+=("$!")
(cd -- "$(dirname -- "$CADDY_FILE")"; exec caddy run --config "$RUN/voice.json") &
PIDS+=("$!")
CA=()
if [[ -f "$ROOT_CERT" ]]; then CA=(--cacert "$ROOT_CERT"); fi
for ((i=0;i<20;i++)); do
  for pid in "${PIDS[@]}"; do kill -0 "$pid" 2>/dev/null || die 'Un des services s’est arrêté pendant le démarrage.'; done
  if /usr/bin/curl --noproxy '*' "${CA[@]+"${CA[@]}"}" -fsS --max-time 2 --resolve "$HOST:$HTTPS_PORT:127.0.0.1" \
      -X OPTIONS -H "Origin: $COMPANION_VOICE_ORIGIN" -H 'Access-Control-Request-Method: POST' \
      -D "$RUN/voice-headers" -o /dev/null "https://$HOST:$HTTPS_PORT$ROUTE" 2>/dev/null &&
      grep -iq $'^access-control-allow-methods: POST\r$' "$RUN/voice-headers"; then break; fi
  sleep 1
done
[[ "$i" -lt 20 ]] || die 'La route HTTPS du relais ne répond pas avec un certificat valide. Le proxy d’origine est inchangé.'

printf '\nPrêt. Dans Companion > Carnet de correction > Connexion de dictée :\n'
printf 'Adresse du relais Whisper : https://%s:%s%s\n' "$HOST" "$HTTPS_PORT" "$ROUTE"
printf 'Jeton du relais Whisper   : %s\n' "$COMPANION_VOICE_TOKEN"
printf 'Gardez cette fenêtre ouverte. Ctrl+C arrête uniquement les trois services lancés ici ; LM Studio reste ouvert.\n'
# If any child stops, shut down the others instead of leaving a stale proxy.
while :; do
  for pid in "${PIDS[@]}"; do kill -0 "$pid" 2>/dev/null || die 'Un des services s’est arrêté.'; done
  sleep 2
done
