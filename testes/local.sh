#!/usr/bin/env bash
# Sobe o sistema em http://localhost:5050 com login e banco de mentira. Ctrl+C desliga.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p /c/tmp/jdk; export JAVA_TOOL_OPTIONS="-Djdk.net.unixdomain.tmpdir=C:/tmp/jdk"
firebase emulators:exec --only auth,firestore --project demo-pinga "node testes/servidor-local.js"
