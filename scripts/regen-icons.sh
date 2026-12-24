#!/usr/bin/env bash
# Regenerate all app + tray icons from the SVGs in src-tauri/icons.
# Requires only the Tauri CLI v2. TAURI_CLI names another copy of it, for
# example the one from npm: TAURI_CLI="npx @tauri-apps/cli" scripts/regen-icons.sh
set -euo pipefail
cd "$(dirname "$0")/.."

ICONS="src-tauri/icons"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# Full cross-platform app icon set (png sizes, .ico, .icns, Square* logos).
${TAURI_CLI:-cargo tauri} icon "$ICONS/app-icon.svg" -o "$ICONS"

# Tray icon = 128px render; unread = the same with a red badge.
cp "$ICONS/128x128.png" "$ICONS/tray.png"

render() { # name, pixels
  ${TAURI_CLI:-cargo tauri} icon "$ICONS/$1.svg" -p "$2" -o "$WORK"
  mv "$WORK/$2x$2.png" "$ICONS/$1.png"
}
render tray-unread 128
# macOS menu bar: monochrome template images, 36px = 18pt @2x.
render tray-macos-template 36
render tray-macos-template-unread 36

echo "Icons regenerated in $ICONS"
