#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Install Node.js first from https://nodejs.org then run this again."; exit 1; }
[ -d node_modules ] || npm install --omit=dev
npm start
