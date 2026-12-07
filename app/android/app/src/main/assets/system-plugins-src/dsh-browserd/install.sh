#!/bin/bash
# Prepare the token-free local Chromium engine. The APK already contains browserd.
set -u
ROOT=/opt/dsh/node_modules/dsh-browserd
CACHE=/root/.cache/dsh-browserd
CHROME=$CACHE/chromium/chrome-linux/chrome
MIRRORS="https://cdn.playwright.dev/dbazure/download/playwright/builds/chromium/1200/chromium-linux-arm64.zip https://registry.npmmirror.com/-/binary/playwright/builds/chromium/1200/chromium-linux-arm64.zip"
PORT="${BROWSERD_PORT:-3099}"
say() { printf '[browserd] %s\n' "$*"; }

if ! ldconfig -p 2>/dev/null | grep -q libglib-2.0.so.0; then
  say 'Installing Chromium runtime libraries'
  export DEBIAN_FRONTEND=noninteractive
  apt-get update >/dev/null 2>&1 || true
  apt-get install -y --no-install-recommends \
    libglib2.0-0t64 libnss3 libnspr4 libdbus-1-3 libatk1.0-0t64 libatk-bridge2.0-0t64 \
    libcups2t64 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
    libgbm1 libpango-1.0-0 libcairo2 libasound2t64 libatspi2.0-0t64 libx11-6 libxcb1 \
    libxext6 libexpat1 libfontconfig1 fonts-liberation unzip || true
fi

mkdir -p "$CACHE"
if [ ! -x "$CHROME" ]; then
  say 'Downloading ARM64 Chromium (one time; the APK does not carry the 589MB engine)'
  downloaded=''
  for MIRROR in $MIRRORS; do
    if node "$ROOT/fetch-chromium.mjs" "$MIRROR" "$CACHE/chromium-linux-arm64.zip"; then downloaded=1; break; fi
  done
  [ -n "$downloaded" ] || exit 1
  /opt/python/bin/python3 - "$CACHE/chromium-linux-arm64.zip" "$CACHE/chromium" <<'PY'
import sys, zipfile, os
src, dest = sys.argv[1], sys.argv[2]
os.makedirs(dest, exist_ok=True)
zipfile.ZipFile(src).extractall(dest)
PY
  chmod -R +x "$CACHE/chromium"
fi
say "$($CHROME --version 2>&1 | head -1)"

cd "$ROOT" || exit 1
if [ ! -d node_modules/puppeteer-core ]; then
  npm i puppeteer-core@26.0.0 --no-audit --no-fund --registry=https://registry.npmmirror.com || exit 1
fi
if ! node -e "fetch('http://127.0.0.1:$PORT/status',{signal:AbortSignal.timeout(800)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
  mkdir -p "$CACHE"
  nohup node "$ROOT/server.mjs" > "$CACHE/browserd.log" 2>&1 &
  sleep 2
fi
node -e "fetch('http://127.0.0.1:$PORT/status').then(r=>r.json()).then(v=>console.log(JSON.stringify(v))).catch(e=>{console.error(e.message);process.exit(1)})"
