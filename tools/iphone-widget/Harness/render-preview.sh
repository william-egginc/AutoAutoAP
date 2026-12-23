#!/bin/sh
# Draws the app's Widget preview (the REAL widget views, small and medium, light and dark, every made-up state) to PNG files on a Mac, without Xcode:
# the same SwiftUI code the phone runs, rendered with ImageRenderer on macOS (system fonts differ a little from the phone's, so a line that is tight here is tight there).
# Usage: sh Harness/render-preview.sh [output folder]   (default: ../preview-renders). Writes light.png and dark.png (opaque card) and light-translucent.png and dark-translucent.png.
set -e
cd "$(dirname "$0")/.."
out=${1:-../preview-renders}
mkdir -p "$out"
tmp=$(mktemp -d)
cp App/WidgetPreviewView.swift "$tmp/WidgetPreviewView.swift"
cp Harness/RenderMain.swift "$tmp/main.swift"
swiftc -parse-as-library -o "$tmp/render" "$tmp/WidgetPreviewView.swift" Shared/*.swift "$tmp/main.swift" 2>&1 | grep -v "warning" || true
"$tmp/render" "$out"
echo "wrote $out/light.png and dark.png (opaque card, plain background) and light-translucent.png and dark-translucent.png (a sample wallpaper behind)"
