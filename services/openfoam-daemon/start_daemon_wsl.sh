#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "==> Starting Vertical 3 OpenFOAM Local Daemon in WSL2..."
exec node "$SCRIPT_DIR/server.mjs" "$@"
