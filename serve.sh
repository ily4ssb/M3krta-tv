#!/usr/bin/env bash
# M3EKRTA TV — start the site locally
# Usage: ./serve.sh [port]   (default 8080)
set -e
cd "$(dirname "$0")"
PORT="${1:-8080}"

# rebuild pages from the data in site/build.mjs
node site/build.mjs

echo ""
echo "  M3EKRTA TV is running:"
echo "  → http://localhost:${PORT}/"
echo "  → http://localhost:${PORT}/player.html"
echo "  → http://localhost:${PORT}/channels.json"
echo ""
echo "  Press Ctrl+C to stop."
echo ""
exec python3 -m http.server "${PORT}" --directory site
