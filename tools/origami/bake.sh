#!/bin/sh
# Folds the geometry out of the page's own code and lights it in Blender. Run after changing a cluster or the look.
set -e
cd "$(dirname "$0")/../.."
BLENDER="${BLENDER:-$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)}"
work="$(mktemp -d)"
node tools/origami/export.mjs "$work"
"$BLENDER" --background --factory-startup --python tools/origami/bake.py -- "$work" "${1:-384}" "${2:-1024}" | grep -E "clúster| s$|Error|Trace|line "
rm -rf "$work"
