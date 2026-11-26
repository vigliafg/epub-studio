# Contribuire a EPUB Studio

Grazie per l'interesse. Il progetto è un'applicazione Electron + React + TypeScript;
il motore EPUB vive in `src/core` e il bridge Python in `sidecar/bridge.py`.

## Ambiente

```bash
npm install
npm run dev        # Vite + Electron con hot reload
npm run typecheck  # TypeScript renderer + main
npm run build      # build di produzione
```

Per provare la modalità solo-web senza IPC:

```bash
npm run dev:web
```

Il runtime Python incluso nel pacchetto (~160 MB) **non è versionato**: si genera con
`npm run runtime` e finisce in `sidecar/runtime/` (ignorato da git). Senza runtime
l'app usa Calibre se installato, altrimenti il `python3` di sistema.

## Prima di aprire una pull request

1. `npm run typecheck` e `npm run build` devono passare (la CI esegue gli stessi comandi).
2. Mantieni la struttura esistente: niente stili o dipendenze nuove se il codice presente basta.
3. Gli strumenti seguono il contratto di `src/tools/registry.ts`; non introdurre seconde
   interfacce accanto alla shell Acrobat.
4. Le modifiche al bridge (`sidecar/bridge.py`) devono restare compatibili sia con Calibre
   completo sia con il runtime ridotto: le capacità non disponibili vanno dichiarate, non
   simulate.
5. Aggiungi una descrizione chiara della modifica e, se tocca il comportamento utente,
   aggiorna il README.

## Licenza dei contributi

Con la pull request accetti che il contributo sia distribuito con la licenza del progetto,
GPL-3.0-or-later (vedi `LICENSE`). Il sidecar importa moduli di Calibre, anch'esso GPLv3:
non è possibile introdurre codice con licenza incompatibile.
