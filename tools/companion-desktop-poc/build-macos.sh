#!/bin/bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
output="${1:?Dossier de sortie requis}"
mkdir -p "$output"
output="$(cd "$output" && pwd)"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
cd "$root"
node node_modules/vitest/vitest.mjs run tests/native/continuityBridge.test.ts
node node_modules/typescript-compiler/bin/tsc --noEmit -p "$here/tsconfig.json"
npx --no-install vite build --config "$here/vite.config.ts"
node "$here/pack-web.mjs"
app="$temp/Compagnon Continuite POC.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/Web"
cp "$here/dist/index.html" "$app/Contents/Resources/Web/"
for arch in arm64 x86_64; do
  swiftc -swift-version 5 -parse-as-library -O -target "$arch-apple-macosx13.0" \
    "$here/macos/ScanPayload.swift" "$here/macos/LoopbackWebHost.swift" "$here/macos/ContinuityApp.swift" -o "$temp/continuity-$arch"
done
lipo -create "$temp/continuity-arm64" "$temp/continuity-x86_64" -output "$app/Contents/MacOS/CompagnonContinuite"
lipo "$app/Contents/MacOS/CompagnonContinuite" -verify_arch arm64 x86_64
iconset="$temp/AppIcon.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$root/public/icons/icon-192.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  doubled=$((size*2))
  sips -z "$doubled" "$doubled" "$root/public/icons/icon-192.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$app/Contents/Resources/AppIcon.icns"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>CompagnonContinuite</string>
<key>CFBundleIdentifier</key><string>fr.compagnon.continuity.poc</string>
<key>CFBundleName</key><string>Compagnon Continuité POC</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSFileQuarantineEnabled</key><true/>
<key>NSAppTransportSecurity</key><dict>
  <key>NSExceptionDomains</key><dict>
    <key>127.0.0.1</key><dict><key>NSExceptionAllowsInsecureHTTPLoads</key><true/></dict>
  </dict>
</dict>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --deep --strict --all-architectures "$app"
ditto -c -k --sequesterRsrc --keepParent "$app" "$output/Compagnon-Continuite-POC-macOS.zip"
unzip -t "$output/Compagnon-Continuite-POC-macOS.zip"
mkdir "$temp/roundtrip"
ditto -x -k "$output/Compagnon-Continuite-POC-macOS.zip" "$temp/roundtrip"
codesign --verify --deep --strict --all-architectures "$temp/roundtrip/Compagnon Continuite POC.app"
# Exercises the same public pasteboard receiver and real WKWebView code with
# a synthetic two-page PDF. Does not claim an iPhone or discovery was tested.
executable="$temp/roundtrip/Compagnon Continuite POC.app/Contents/MacOS/CompagnonContinuite"
"$executable" --self-test-write "$temp/expected.json"
# An independent process and new WebView, stable origin despite a new path.
"$executable" --self-test-read "$temp/expected.json"
