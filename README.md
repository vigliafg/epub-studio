# EPUB Studio

Lettore, editor e toolkit EPUB con l'interfaccia di Adobe Acrobat. Applicazione desktop
multipiattaforma (Windows, macOS, Linux) che riunisce i progetti EPUB dell'ecosistema Noesis
in un unico programma.

```
Electron (main)  ──stdio JSON-RPC──  sidecar/bridge.py  →  calibre.ebooks.oeb.polish.*
     │  IPC
Renderer React  ──  lettore epub.js · editor CodeMirror · engine EPUB integrato (JSZip)
```

## Avvio

```bash
npm install
npm run dev        # Vite + Electron con hot reload
npm run build      # compila main (tsc) e renderer (vite)
npm start          # avvia Electron sulla build
npm run dist       # pacchetto con electron-builder (dmg / nsis / AppImage)
```

In alternativa, il lanciatore `./start.sh` installa le dipendenze se mancano e avvia
l'app: `--build` per la build di produzione, `--web` per il solo renderer, `--help`
per le opzioni.

In `npm run dev` la finestra Electron si apre da sola. `npm run dev:web` avvia solo il renderer:
in quella modalità il bridge IPC è assente e viene usato uno shim (apertura file via input,
libreria in `localStorage`, libreria di esempio da `public/sample.epub`).

## Requisiti

| Componente | Note |
|---|---|
| Node 22.12+ | build e sviluppo |
| Calibre installato | **non richiesto**: se c'è, l'app lo usa; altrimenti usa il runtime incluso |

### Motore incluso nel pacchetto

Il pacchetto porta con sé un interprete Python 3.13 ridotto (~160 MB) con il motore OEB di
Calibre (`ebook-convert` 5.0.x, che incorpora `oeb/polish` completo a livello di codice) e le sue
dipendenze. Si genera una volta con:

```bash
npm run runtime      # scarica python-build-standalone + ebook-convert, poi riduce il runtime
```

Il risultato finisce in `sidecar/runtime/<piattaforma>-<architettura>/` (ignorato da git) e
`electron-builder` lo copia in `resources/sidecar/runtime` tramite `extraResources`.

Ordine di scelta a runtime, in `electron/main.ts`:

1. `calibre-debug` nel `PATH` (o nelle cartelle note) → motore **completo**: check book, politura,
   subset font, spell check, conversione;
2. runtime incluso → `python3 -u sidecar/bridge.py` con `PYTHONPATH` sul suo `site-packages`:
   conversione, aggiornamento a EPUB 3, elenco file, indice, metadati, report;
3. `python3` di sistema con `ebook-convert` importabile → come il punto 2.

Nessuno dei tre serve alla lettura, alla modifica, alla divisione, alla compressione immagini o
all'esportazione: quelle girano sul motore TypeScript interno (`src/core`).

## Struttura

```
electron/          main process: finestra, IPC, libreria, client del sidecar
electron/library.ts persistenza libreria (SQLite se node:sqlite è disponibile, altrimenti JSON)
sidecar/bridge.py  bridge JSON-lines verso il motore (Calibre o ebook-convert)
sidecar/runtime/   Python 3.13 + ebook-convert inclusi nel pacchetto (generato, non versionato)
scripts/fetch-runtime.mjs  download, installazione e riduzione del runtime
src/core/          engine EPUB integrato: opf, toc (NCX + Nav), path, immagini, archivio
src/state/         store, sessioni documento, bus pannelli↔viste
src/views/         LibraryView, ReaderView (epub.js), EditorView (CodeMirror 6)
src/ui/            shell Acrobat: menu, toolbar, tab, pannello sinistro, hub strumenti
src/tools/         strumenti sotto il contratto uniforme (pannello + azione + undo)
scripts/           generazione del libro di esempio
```

## Funzionalità

**Lettura** — rendition epub.js, pagina singola / scorrimento / doppia pagina, zoom 50–300%,
indice gerarchico, posizione persistente per libro (CFI), ricerca full-text su tutto il testo,
evidenziazioni in quattro colori, note, pannello commenti, temi chiaro/scuro.

**Editing** — albero dei file con creazione, rinomina (con riscrittura dei riferimenti) ed
eliminazione, editor CodeMirror 6 con syntax highlighting per XHTML/CSS/OPF/NCX/XML, anteprima
live con CSS e immagini inline, find & replace su tutti i file testuali, metadati OPF completi,
check book strutturale.

**Trasformazioni** — compattazione immagini (Canvas, qualità 10–90%, JPEG/PNG/WebP), splitter di
un capitolo con i sotto-capitoli in un EPUB autonomo (OPF, manifest, spine e nav rigenerati),
politura del motore (compressione, subset font, CSS inutilizzati), aggiornamento a EPUB 3.

**Esportazione** — sito statico autonomo (`index.html` + una pagina per capitolo + asset),
testo, Markdown, HTML unico, JSON strutturato, annotazioni in Markdown/JSON.

**Libreria** — copertine, metadati, data di importazione, riapertura in lettura o modifica.

## Strumenti sotto contratto uniforme

Ogni strumento è dichiarato in `src/tools/registry.ts` (id, nome, gruppo, icona, requisiti) e
implementato come pannello che usa i servizi condivisi di `src/core`. La UI dei progetti
originali non viene riprodotta: si riporta la logica dentro un'unica cornice Acrobat, così
nessuno strumento porta con sé una seconda interfaccia.

## Progetti di origine

| Progetto | Cosa è stato ripreso |
|---|---|
| `noesis-reader` | modello di lettura e annotazione, autosalvataggio della posizione, estrazione capitoli |
| `epubsplitter` / `noesis-epub-tools` | parsing container/OPF/NCX/Nav, splitter con riscrittura asset, slimmer |
| `epub2site` | export del sito statico con reader dedicato |
| `noesis-editor` | catena estrazione → modifica → esportazione |
| Calibre | motore headless `oeb/polish`, CLI `ebook-convert` / `ebook-polish`, editor esterno opzionale |

## Limiti noti

- L'editor di Calibre è integrato come **motore**, non come widget Qt: il 28k righe di
  `gui2/tweak_book` non è embeddabile in una finestra Electron. Le funzioni corrispondenti sono
  riportate nell'editor CodeMirror e nei tool; con Calibre installato il menu Documento espone
  anche «Apri nell'editor di Calibre», che lo avvia come applicazione separata.
- Il runtime incluso è la distribuzione **ebook-convert** di Calibre: contiene `oeb/polish` ma non
  il riscrittore ZIP (`ebooks/tweak`). Può quindi leggere, analizzare e convertire, non riscrivere
  il container. Di conseguenza, senza Calibre installato: la compressione immagini resta affidata
  allo Slimmer interno, mentre subset font e CSS inutilizzati sono dichiarati non disponibili
  invece di fallire silenziosamente. Check book e spell check richiedono Calibre completo.
- La voce «Apri nell'editor di Calibre» compare solo se `ebook-edit` è presente.
- epubcheck richiede Java (comando `epubcheck` o `epubcheck.jar`).
- La libreria usa SQLite solo se il runtime espone `node:sqlite` (Electron 45); altrimenti un file JSON
  scritto atomicamente in `userData`. Al primo avvio con SQLite i libri del vecchio `library.json`
  vengono importati una volta sola e il file resta come `library.json.migrated`.

## Licenza

GPL-3.0-or-later (Calibre è GPLv3 e il sidecar ne importa i moduli) — vedi [`LICENSE`](LICENSE).

## Contribuire

Istruzioni per ambiente, controlli richiesti e regole sulle pull request sono in
[`CONTRIBUTING.md`](CONTRIBUTING.md). La CI esegue `npm run typecheck` e `npm run build`.
