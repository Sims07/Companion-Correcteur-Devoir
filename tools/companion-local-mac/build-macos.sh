#!/bin/bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
scan_binary="${1:?Binaire universel Scan requis}"
output="${2:?Dossier de sortie requis}"
build="${3:?Numéro de build requis}"
[[ "$build" =~ ^[0-9]+$ ]]
mkdir -p "$output"
output="$(cd "$output" && pwd)"
temp="$(mktemp -d)"
smoke_pid=""
cleanup() {
  if [[ -n "$smoke_pid" ]]; then kill "$smoke_pid" 2>/dev/null || true; wait "$smoke_pid" 2>/dev/null || true; fi
  rm -rf "$temp"
}
trap cleanup EXIT
app="$temp/Compagnon Services.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/Scan" "$app/Contents/Resources/Voice"
swiftc -swift-version 5 -parse-as-library "$here/ServiceCore.swift" "$here/CoreTests.swift" -o "$temp/core-tests"
"$temp/core-tests"
for arch in arm64 x86_64; do
  swiftc -swift-version 5 -parse-as-library -O -target "$arch-apple-macosx13.0" \
    "$here/ServiceCore.swift" "$here/ServiceModel.swift" "$here/ServerMode.swift" "$here/CompagnonServices.swift" \
    -o "$temp/CompagnonServices-$arch"
done
lipo -create "$temp/CompagnonServices-arm64" "$temp/CompagnonServices-x86_64" -output "$app/Contents/MacOS/CompagnonServices"
lipo "$app/Contents/MacOS/CompagnonServices" -verify_arch arm64 x86_64
cp "$scan_binary" "$app/Contents/Resources/Scan/companion-scan-server"
cp "$root/services/scan-server/macos/Demarrer-Companion-Scan.command" "$app/Contents/Resources/Scan/"
cp "$here/voice/"* "$app/Contents/Resources/Voice/"
cp "$root/tools/voice-relay/relay.py" "$app/Contents/Resources/Voice/"
chmod +x "$app/Contents/MacOS/CompagnonServices" "$app/Contents/Resources/Scan/companion-scan-server"
iconset="$temp/AppIcon.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$root/public/icons/icon-192.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  doubled=$((size*2))
  sips -z "$doubled" "$doubled" "$root/public/icons/icon-192.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$app/Contents/Resources/AppIcon.icns"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>CompagnonServices</string>
<key>CFBundleIdentifier</key><string>fr.compagnon.services-locaux</string>
<key>CFBundleName</key><string>Compagnon Services</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>$build</string>
<key>ScanBuildNumber</key><string>$build</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSFileQuarantineEnabled</key><true/>
<key>NSLocalNetworkUsageDescription</key><string>Vérifier et piloter les services du Compagnon sur ce Mac et son réseau local.</string>
<key>NSAppTransportSecurity</key><dict>
  <key>NSExceptionDomains</key><dict>
    <key>127.0.0.1</key><dict><key>NSExceptionAllowsInsecureHTTPLoads</key><true/></dict>
  </dict>
</dict>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
# Sign nested executable first. Signing is ad hoc for the personal test,
# never notarized automatically and never disables Gatekeeper.
codesign --verify --strict --all-architectures "$app/Contents/Resources/Scan/companion-scan-server"
codesign --force --sign - "$app"
codesign --verify --deep --strict --all-architectures "$app"
ditto -c -k --sequesterRsrc --keepParent "$app" "$output/Compagnon-Services-macOS.zip"
unzip -t "$output/Compagnon-Services-macOS.zip"
mkdir "$temp/roundtrip"
ditto -x -k "$output/Compagnon-Services-macOS.zip" "$temp/roundtrip"
codesign --verify --deep --strict --all-architectures "$temp/roundtrip/Compagnon Services.app"
# Validate the contained launcher's syntax and bundled bits.
bash -n "$temp/roundtrip/Compagnon Services.app/Contents/Resources/Scan/Demarrer-Companion-Scan.command"
bash -n "$temp/roundtrip/Compagnon Services.app/Contents/Resources/Voice/Demarrer-Companion-LMStudio-HTTPS-Avec-Whisper.command"
# Test the exact bundled updater and its localhost readiness/rollback, without
# installing/upgrading Homebrew packages or changing the signed app.
COMPANION_WHISPER_UPDATE_SCRIPT="$temp/roundtrip/Compagnon Services.app/Contents/Resources/Voice/whisper_update.py" \
  python3 -B "$root/tests/python/test_companion_whisper_update.py"

# Exercise the exact executable and launcher embedded in the signed .app,
# with isolated data and the SCAN_BINARY override used by SwiftUI.
bundle="$temp/roundtrip/Compagnon Services.app"
plutil -lint "$bundle/Contents/Info.plist"
mkdir -p "$temp/smoke-home"
token="$(openssl rand -hex 32)"
HOME="$temp/smoke-home" SCAN_HOST=localhost SCAN_ADMIN_TOKEN="$token" \
  SCAN_BINARY="$bundle/Contents/Resources/Scan/companion-scan-server" \
  bash "$bundle/Contents/Resources/Scan/Demarrer-Companion-Scan.command" > "$temp/scan.log" 2>&1 &
smoke_pid=$!
ca="$temp/smoke-home/Library/Application Support/Companion Scan/data/caddy/pki/authorities/local/root.crt"
ready=false
for attempt in {1..30}; do
  kill -0 "$smoke_pid" 2>/dev/null || { echo "Packaged Scan stopped"; exit 1; }
  if [[ -f "$ca" ]] && curl --noproxy '*' --silent --fail --max-time 2 --cacert "$ca" https://localhost:9443/health > "$temp/health.json"; then
    ready=true
    break
  fi
  sleep 1
done
[[ "$ready" == true ]]
python3 -c 'import json,sys; v=json.load(open(sys.argv[1])); assert v["service"]=="companion-scan-server" and v["batchApi"]==2' "$temp/health.json"
test "$(curl --noproxy '*' --silent --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:8766/v2/metrics)" = "401"
printf 'header = "Authorization: Bearer %s"\n' "$token" | curl --config - --noproxy '*' --silent --fail --max-time 2 http://127.0.0.1:8766/v2/metrics > "$temp/metrics.json"
python3 -c 'import json,sys; v=json.load(open(sys.argv[1])); assert v=={"filesReceived":0,"pdfsReceived":0,"bytesReceived":0,"activeBatches":0,"activeSessions":0}' "$temp/metrics.json"
kill "$smoke_pid"
wait "$smoke_pid" || true
smoke_pid=""
for attempt in {1..10}; do
  if ! curl --noproxy '*' --silent --fail --max-time 1 http://127.0.0.1:8766/health >/dev/null && ! curl --noproxy '*' --silent --fail --max-time 1 --cacert "$ca" https://localhost:9443/health >/dev/null; then
    echo "Embedded relay startup, private metrics and shutdown verified"
    exit 0
  fi
  sleep 1
done
echo "Packaged relay did not stop"
exit 1
