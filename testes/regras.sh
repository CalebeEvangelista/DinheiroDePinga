#!/usr/bin/env bash
# Testa firestore.rules no emulador local. Precisa de Java e do Firebase CLI.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd -W)"
# Java no Windows: o socket local do emulador falha com a pasta temporária padrão
mkdir -p /c/tmp/jdk; export JAVA_TOOL_OPTIONS="-Djdk.net.unixdomain.tmpdir=C:/tmp/jdk"
LIBS="${LOCALAPPDATA:-$HOME/AppData/Local}/financeiro-testes"
if [ ! -d "$LIBS/node_modules/@firebase/rules-unit-testing" ]; then
  mkdir -p "$LIBS" && (cd "$LIBS" && npm init -y >/dev/null && npm install --no-audit --no-fund @firebase/rules-unit-testing@4 firebase@11 >/dev/null)
fi
cd "$RAIZ"
NODE_PATH="$LIBS/node_modules" firebase emulators:exec --only firestore --project demo-pinga "node --test testes/regras.test.js"
