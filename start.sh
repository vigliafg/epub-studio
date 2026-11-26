#!/usr/bin/env bash
#
# Lanciatore di EPUB Studio.
#
#   ./start.sh            sviluppo: Vite + electron con hot reload
#   ./start.sh --build    compila e avvia la build di produzione
#   ./start.sh --web      solo renderer web (senza IPC, shim su localStorage)
#   ./start.sh --install  forza npm install prima di avviare
#   ./start.sh --help     questo messaggio
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

MODE="dev"
FORCE_INSTALL=0

usage() {
  sed -n '3,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

for arg in "$@"; do
  case "$arg" in
    --dev) MODE="dev" ;;
    --build) MODE="build" ;;
    --web) MODE="web" ;;
    --install) FORCE_INSTALL=1 ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "Opzione non riconosciuta: $arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Errore: Node.js non è installato (richiesto Node 22.12+)." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Errore: npm non è disponibile nel PATH." >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Errore: serve Node 22.12 o superiore (trovato $(node -v))." >&2
  exit 1
fi

if [ "$FORCE_INSTALL" -eq 1 ] || [ ! -d node_modules ]; then
  echo "==> Installo le dipendenze"
  npm install
fi

if [ ! -d sidecar/runtime ] || [ -z "$(ls -A sidecar/runtime 2>/dev/null)" ]; then
  echo "Nota: runtime Python incluso assente (sidecar/runtime/)."
  echo "      L'app userà Calibre se installato, altrimenti python3 di sistema."
  echo "      Per generarlo: npm run runtime"
fi

case "$MODE" in
  dev)
    echo "==> Avvio in sviluppo (Vite + Electron)"
    exec npm run dev
    ;;
  web)
    echo "==> Avvio del solo renderer web"
    exec npm run dev:web
    ;;
  build)
    echo "==> Compilo la build di produzione"
    npm run build
    echo "==> Avvio Electron sulla build"
    exec npm start
    ;;
esac
