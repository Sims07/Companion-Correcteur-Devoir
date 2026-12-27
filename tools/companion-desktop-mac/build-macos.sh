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
app="$temp/Compagnon.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
for arch in arm64 x86_64; do
  swiftc -swift-version 5 -parse-as-library -O -target "$arch-apple-macosx13.0" \
    "$root/tools/companion-desktop-poc/macos/ScanPayload.swift" "$here/DesktopApp.swift" -o "$temp/desktop-$arch"
done
lipo -create "$temp/desktop-arm64" "$temp/desktop-x86_64" -output "$app/Contents/MacOS/Compagnon"
lipo "$app/Contents/MacOS/Compagnon" -verify_arch arm64 x86_64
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
<key>CFBundleExecutable</key><string>Compagnon</string>
<key>CFBundleIdentifier</key><string>fr.compagnon.desktop</string>
<key>CFBundleName</key><string>Compagnon</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSFileQuarantineEnabled</key><true/>
<key>NSMicrophoneUsageDescription</key><string>Dicter les notes d’une copie.</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --deep --strict --all-architectures "$app"
ditto -c -k --sequesterRsrc --keepParent "$app" "$output/Compagnon-macOS.zip"
unzip -t "$output/Compagnon-macOS.zip"
mkdir "$temp/roundtrip"
ditto -x -k "$output/Compagnon-macOS.zip" "$temp/roundtrip"
codesign --verify --deep --strict --all-architectures "$temp/roundtrip/Compagnon.app"
# Build a separate test-only binary with local URL and synthetic pasteboard fixture.
testapp="$temp/Compagnon Smoke.app"
cp -R "$app" "$testapp"
swiftc -D DESKTOP_SMOKE -swift-version 5 -parse-as-library -O \
  "$root/tools/companion-desktop-poc/macos/ScanPayload.swift" "$here/DesktopApp.swift" -o "$testapp/Contents/MacOS/Compagnon"
/usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier fr.compagnon.desktop.smoke' "$testapp/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity dict' "$testapp/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSExceptionDomains dict' "$testapp/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSExceptionDomains:127.0.0.1 dict' "$testapp/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSExceptionDomains:127.0.0.1:NSExceptionAllowsInsecureHTTPLoads bool true' "$testapp/Contents/Info.plist"
codesign --force --sign - "$testapp"
npm run dev -- --host 127.0.0.1 --port 4173 --strictPort --base /Companion-Correcteur-Devoir/ > "$temp/vite.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; rm -rf "$temp"' EXIT
for n in {1..30}; do
  if curl -fsS http://127.0.0.1:4173/Companion-Correcteur-Devoir/ >/dev/null; then break; fi
  sleep 1
done
"$testapp/Contents/MacOS/Compagnon"
