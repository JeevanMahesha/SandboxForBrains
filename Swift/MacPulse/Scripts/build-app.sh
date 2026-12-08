#!/usr/bin/env bash
# Builds MacPulse.app into ./build using only SwiftPM (no Xcode needed).
set -euo pipefail

cd "$(dirname "$0")/.."

swift build -c release
BIN="$(swift build -c release --show-bin-path)/MacPulse"

APP="build/MacPulse.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/MacPulse"
cp Resources/Info.plist "$APP/Contents/Info.plist"
cp Resources/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"   # regenerate with: swift Scripts/make-icon.swift

# Ad-hoc sign so notifications and launch-at-login work for a local app.
codesign --force --sign - "$APP"

echo "Built $APP"
echo "Run:      open $APP"
echo "Install:  cp -R $APP /Applications/   (needed for launch-at-login)"
