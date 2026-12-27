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
trap 'rm -rf "$temp"' EXIT
app="$temp/Compagnon Services.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/Scan" "$app/Contents/Resources/Voice"
swiftc -swift-version 5 -parse-as-library "$here/ServiceCore.swift" "$here/CoreTests.swift" -o "$temp/core-tests"
"$temp/core-tests"
for arch in arm64 x86_64; do
  swiftc -swift-version 5 -parse-as-library -O -target "$arch-apple-macosx13.0" \
    "$here/ServiceCore.swift" "$here/ServiceModel.swift" "$here/CompagnonServices.swift" \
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
