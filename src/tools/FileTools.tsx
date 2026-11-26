import { useEffect, useState } from 'react';
import {
  Archive,
  FileDown,
  FileSearch,
  Info,
  Keyboard,
  Layers,
  PencilLine,
  Stethoscope,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { Dialog, Field } from '../ui/Dialog';
import { activeArchive, activeBook, closeTool, saveActive } from '../actions';
import { bridge } from '../bridge';
import { store, useStore } from '../state/store';
import { basename, dirname, extname, isText, slugify } from '../core/paths';
import { editorBus } from '../state/bus';

/* ---------------------------------------------------------------- replace */

export function ReplaceTool() {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [scope, setScope] = useState<'html' | 'css' | 'all'>('html');
  const [report, setReport] = useState<string | null>(null);

  const run = async (all: boolean) => {
    const ctx = await activeArchive();
    if (!ctx || !query) return;
    const done = await store.busy('Sostituzione…', async () => {
      let files = 0;
      let hits = 0;
      for (const file of [...ctx.archive.structure.files]) {
        if (!isText(file)) continue;
        const ext = extname(file);
        if (scope === 'html' && !['xhtml', 'html', 'htm'].includes(ext)) continue;
        if (scope === 'css' && ext !== 'css') continue;
        const text = await ctx.archive.readText(file);
        if (!text.includes(query)) continue;
        const parts = text.split(query);
        const found = parts.length - 1;
        const next = all ? parts.join(replacement) : text.replace(query, replacement);
        ctx.archive.writeText(file, next);
        files += 1;
        hits += all ? found : 1;
      }
      return { files, hits };
    });
    if (!done) return;
    setReport(`${done.hits} sostituzioni in ${done.files} file`);
    store.setTabDirty(ctx!.docId, true);
    editorBus.handler?.openFile(editorBus.handler.activeFile() ?? ctx!.archive.structure.spine[0]);
  };

  return (
    <Dialog
      title="Trova e sostituisci"
      subtitle="su tutti i file testuali dell’archivio"
      icon={<FileSearch size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="mono" style={{ color: 'var(--muted)' }}>
            {report}
          </span>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn" onClick={() => void run(false)} disabled={!query}>
            Sostituisci primo
          </button>
          <button className="btn primary" onClick={() => void run(true)} disabled={!query}>
            Sostituisci tutto
          </button>
        </>
      }
    >
      <div className="row">
        <Field label="Cerca">
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="testo esatto" />
        </Field>
        <Field label="Sostituisci con">
          <input type="text" value={replacement} onChange={(e) => setReplacement(e.target.value)} />
        </Field>
      </div>
      <Field label="Ambito">
        <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
          <option value="html">Documenti HTML/XHTML</option>
          <option value="css">Fogli di stile</option>
          <option value="all">Tutti i file testuali</option>
        </select>
      </Field>
      <div className="note">
        La ricerca è letterale (nessuna espressione regolare): più prevedibile sui contenuti editoriali. Le modifiche
        restano in memoria finché non salvi l’EPUB.
      </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- rename */

export function RenameTool() {
  const [files, setFiles] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [target, setTarget] = useState('');
  const [report, setReport] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const ctx = await activeArchive();
      if (!ctx) return;
      const list = [...ctx.archive.structure.files].sort();
      setFiles(list);
      setSelected(list[0] ?? '');
      setTarget(list[0] ? basename(list[0]) : '');
    })();
  }, []);

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx || !selected || !target) return;
    const newPath = selected.includes('/') ? `${dirname(selected)}/${target}` : target;
    const done = await store.busy('Rinomina…', () => ctx.archive.rename(selected, newPath));
    if (done === null) return;
    setReport(`${newPath} · ${done} file aggiornati`);
    store.setTabDirty(ctx.docId, true);
    const list = [...ctx.archive.structure.files].sort();
    setFiles(list);
    setSelected(newPath);
  };

  return (
    <Dialog
      title="Rinomina file"
      subtitle="riscrive i riferimenti"
      icon={<PencilLine size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="mono" style={{ color: 'var(--muted)' }}>
            {report}
          </span>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={!selected}>
            Rinomina
          </button>
        </>
      }
    >
      <Field label="File">
        <select
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            setTarget(basename(e.target.value));
          }}
        >
          {files.map((file) => (
            <option key={file} value={file}>
              {file}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Nuovo nome" hint={selected ? `cartella: ${dirname(selected) || '(radice)'}` : undefined}>
        <input type="text" value={target} onChange={(e) => setTarget(e.target.value)} />
      </Field>
      <div className="note">
        Il contenuto viene copiato nel nuovo percorso, i riferimenti nei documenti vengono riscritti e l’OPF aggiornato
        al prossimo Check book.
      </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- add file */

const TEMPLATES: Record<string, string> = {
  xhtml: `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="it">
<head><title>Nuovo documento</title></head>
<body>
  <h1>Nuovo documento</h1>
  <p>Scrivi qui il contenuto.</p>
</body>
</html>
`,
  css: `/* Nuovo foglio di stile */
body { font-family: Georgia, serif; line-height: 1.6; }
`,
  xml: `<?xml version="1.0" encoding="UTF-8"?>
<root/>
`,
};

export function AddFileTool() {
  const [path, setPath] = useState('');
  const [kind, setKind] = useState<'xhtml' | 'css' | 'xml'>('xhtml');
  const [addToSpine, setAddToSpine] = useState(false);

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx || !path) return;
    const clean = path.replace(/^\/+/, '');
    ctx.archive.writeText(clean, TEMPLATES[kind]);
    await ctx.archive.addToManifest(clean);
    store.setTabDirty(ctx.docId, true);
    store.toast(`Aggiunto: ${clean}`);
    editorBus.handler?.openFile(clean);
    closeTool();
  };

  return (
    <Dialog
      title="Aggiungi file"
      subtitle="nuovo documento nell’archivio"
      icon={<Upload size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Annulla
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={!path}>
            Crea
          </button>
        </>
      }
    >
      <Field label="Percorso" hint="relativo alla radice dell’archivio, es. OEBPS/text/nuovo.xhtml">
        <input type="text" value={path} onChange={(e) => setPath(e.target.value)} placeholder="OEBPS/text/nuovo.xhtml" />
      </Field>
      <Field label="Tipo">
        <select
          value={kind}
          onChange={(e) => {
            const next = e.target.value as typeof kind;
            setKind(next);
            if (path) setPath(path.replace(/\.[^.]+$/, `.${next === 'xml' ? 'xml' : next}`));
          }}
        >
          <option value="xhtml">Documento XHTML</option>
          <option value="css">Foglio di stile CSS</option>
          <option value="xml">Documento XML</option>
        </select>
      </Field>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 11.5, color: 'var(--text-2)' }}>
        <input type="checkbox" checked={addToSpine} onChange={(e) => setAddToSpine(e.target.checked)} />
        (aggiungi anche allo spine — disponibile dopo il salvataggio, via Calibre)
      </label>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- remove file */

export function RemoveFileTool() {
  const [files, setFiles] = useState<string[]>([]);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    void (async () => {
      const ctx = await activeArchive();
      if (!ctx) return;
      const list = [...ctx.archive.structure.files].sort();
      setFiles(list);
      setSelected(list[0] ?? '');
    })();
  }, []);

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx || !selected) return;
    await store.busy('Rimozione…', async () => {
      await ctx.archive.removeFromManifest(selected);
      ctx.archive.remove(selected);
    });
    store.setTabDirty(ctx.docId, true);
    store.toast(`Rimosso: ${selected}`);
    closeTool();
  };

  return (
    <Dialog
      title="Elimina file"
      subtitle="rimuove dall’archivio e dal manifest"
      icon={<Trash2 size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Annulla
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={!selected}>
            Elimina
          </button>
        </>
      }
    >
      <Field label="File">
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          {files.map((file) => (
            <option key={file} value={file}>
              {file}
            </option>
          ))}
        </select>
      </Field>
      <div className="note warn">
        Operazione irreversibile nell’archivio in memoria: verifica i riferimenti con il Check book prima di salvare.
      </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- export */

export function ExportTool() {
  const [format, setFormat] = useState<'txt' | 'md' | 'html' | 'json'>('md');
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState('');

  const build = async () => {
    const ctx = await activeArchive();
    if (!ctx) return null;
    const chapters = await ctx.archive.fullText();
    const meta = ctx.archive.structure.metadata;
    if (format === 'txt') return chapters.map((c) => `${c.label}\n\n${c.text}`).join('\n\n\n');
    if (format === 'md') return `# ${meta.title}\n\n_${meta.authors.join(', ')}_\n\n` + chapters.map((c) => `## ${c.label}\n\n${c.text}`).join('\n\n');
    if (format === 'html')
      return `<!doctype html><html lang="${meta.language}"><head><meta charset="utf-8"><title>${meta.title}</title></head><body>${chapters
        .map((c) => `<h2>${c.label}</h2><p>${c.text}</p>`)
        .join('')}</body></html>`;
    return JSON.stringify({ metadata: meta, chapters }, null, 2);
  };

  const run = async () => {
    setRunning(true);
    const content = await build();
    setRunning(false);
    if (!content) return;
    setPreview(content.slice(0, 1400));
    const ctx = await activeArchive();
    const name = `${slugify(ctx?.archive.structure.metadata.title ?? 'libro')}.${format}`;
    const path = await bridge.saveFile(name, format, new TextEncoder().encode(content));
    if (path) store.toast(`Esportato: ${path}`);
  };

  return (
    <Dialog
      title="Esporta documento"
      subtitle="testo e formati strutturati"
      icon={<FileDown size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={running}>
            {running ? 'Preparazione…' : 'Esporta'}
          </button>
        </>
      }
    >
      <Field label="Formato">
        <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
          <option value="md">Markdown</option>
          <option value="txt">Testo semplice</option>
          <option value="html">HTML unico</option>
          <option value="json">JSON strutturato</option>
        </select>
      </Field>
      {preview && (
        <pre className="mono" style={{ maxHeight: 260, overflow: 'auto', background: 'var(--chrome)', padding: 10, borderRadius: 5 }}>
          {preview}
        </pre>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- annotations */

export function AnnotationsTool() {
  const book = activeBook();
  const [format, setFormat] = useState<'json' | 'md'>('md');

  const run = async () => {
    if (!book) return;
    const highlights = book.highlights ?? [];
    const notes = book.notes ?? [];
    let content = '';
    if (format === 'json') content = JSON.stringify({ title: book.title, highlights, notes }, null, 2);
    else {
      content = `# ${book.title}\n\n## Evidenziazioni\n\n` +
        highlights.map((h) => `- [${h.color}] ${h.text}\n  \`${h.cfi}\``).join('\n') +
        `\n\n## Note\n\n` +
        notes.map((n) => `- **${n.comment}**\n  > ${n.text}\n  \`${n.cfi}\``).join('\n');
    }
    const path = await bridge.saveFile(`${slugify(book.title)}-annotazioni.${format}`, format, new TextEncoder().encode(content));
    if (path) store.toast(`Annotazioni esportate: ${path}`);
  };

  return (
    <Dialog
      title="Esporta annotazioni"
      subtitle={book?.title ?? ''}
      icon={<Archive size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={!book}>
            Esporta
          </button>
        </>
      }
    >
      <Field label="Formato">
        <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
          <option value="md">Markdown</option>
          <option value="json">JSON</option>
        </select>
      </Field>
      <div className="note">
        {(book?.highlights ?? []).length} evidenziazioni · {(book?.notes ?? []).length} note. Le annotazioni sono
        agganciate a CFI: restano valide finché il contenuto del capitolo non viene riscritto in modo sostanziale.
      </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- calibre */

export function UpgradeTool() {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState('');

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx?.archive.source.path) {
      store.toast('Serve un libro aperto da disco');
      return;
    }
    setRunning(true);
    const data = await store.busy('Salvataggio prima della conversione…', () => ctx.archive.save());
    if (data) await bridge.writeBack(ctx.archive.source.path, data);
    const result = (await store.busy('ebook-convert…', () =>
      bridge.calibre.invoke('upgrade', { path: ctx.archive.source.path, epub_version: '3' }),
    )) as { out?: string; stdout?: string; stderr?: string; code?: number } | null;
    setRunning(false);
    if (result) setLog(`uscita: ${result.out}\ncodice: ${result.code}\n\n${result.stderr || result.stdout || ''}`);
  };

  return (
    <Dialog
      title="Aggiorna a EPUB 3"
      subtitle="pipeline Calibre (ebook-convert)"
      icon={<Layers size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={running}>
            {running ? 'Conversione…' : 'Converti'}
          </button>
        </>
      }
    >
      <div className="note">
        Il libro viene prima salvato su disco, poi convertito in un nuovo file <span className="mono">-v3.epub</span>{' '}
        accanto all’originale. L’originale non viene sovrascritto.
      </div>
      {log && (
        <pre className="mono" style={{ maxHeight: 260, overflow: 'auto', background: 'var(--chrome)', padding: 10, borderRadius: 5 }}>
          {log}
        </pre>
      )}
    </Dialog>
  );
}

export function PolishTool() {
  const [options, setOptions] = useState({ compress: true, subset: false, embed: false, unusedCss: true, smarten: false });
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState('');

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx?.archive.source.path) {
      store.toast('Serve un libro aperto da disco');
      return;
    }
    setRunning(true);
    const data = await store.busy('Salvataggio…', () => ctx.archive.save());
    if (data) await bridge.writeBack(ctx.archive.source.path, data);
    const result = (await store.busy('Politura…', () => bridge.calibre.invoke('polish', { path: ctx.archive.source.path, ...options }))) as
      | { out?: string | null; stdout?: string; stderr?: string; code?: number; flags?: string[]; mode?: string; note?: string }
      | null;
    setRunning(false);
    if (result) {
      setLog(
        result.mode === 'unsupported'
          ? result.note ?? 'operazione non disponibile con questo motore'
          : `${(result.flags ?? []).join(' ')}\n\nuscita: ${result.out}\ncodice: ${result.code}\n\n${result.stderr || result.stdout || ''}`,
      );
    }
  };

  const toggle = (key: keyof typeof options) => setOptions((c) => ({ ...c, [key]: !c[key] }));

  return (
    <Dialog
      title="Politura Calibre"
      subtitle="ebook-polish"
      icon={<Wand2 size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={running}>
            {running ? 'In corso…' : 'Esegui'}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 7 }}>
        {[
          ['compress', 'Comprimi immagini (--compress-images)'],
          ['unusedCss', 'Rimuovi CSS inutilizzati (--remove-unused-css)'],
          ['subset', 'Riduci i font al sottoinsieme usato (--subset-fonts)'],
          ['embed', 'Incorpora i font dichiarati (--embed-fonts)'],
          ['smarten', 'Punteggiatura tipografica (--smarten-punctuation)'],
        ].map(([key, label]) => (
          <label key={key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
            <input type="checkbox" checked={options[key as keyof typeof options]} onChange={() => toggle(key as keyof typeof options)} />
            {label}
          </label>
        ))}
      </div>
      <div className="note warn">
        La politura scrive un nuovo file <span className="mono">-polished.epub</span>: l’originale resta intatto.
      </div>
      {log && (
        <pre className="mono" style={{ maxHeight: 220, overflow: 'auto', background: 'var(--chrome)', padding: 10, borderRadius: 5 }}>
          {log}
        </pre>
      )}
    </Dialog>
  );
}

export function CalibreTool() {
  const engine = useStore((s) => s.engine);
  const books = useStore((s) => s.books);
  const docs = useStore((s) => s.docs);
  const activeDocId = useStore((s) => s.activeDocId);
  const [probe, setProbe] = useState<string>('');
  const [editorNote, setEditorNote] = useState<string>('');

  const activeBookRecord = (() => {
    const doc = docs.find((d) => d.id === activeDocId);
    return doc ? books.find((b) => b.id === doc.bookId) : undefined;
  })();

  const test = async () => {
    setProbe('Interrogazione del motore…');
    try {
      const status = await bridge.calibre.status();
      setProbe(JSON.stringify(status, null, 2));
    } catch (error) {
      setProbe(`Errore: ${(error as Error).message}`);
    }
  };

  const openInCalibre = async () => {
    if (!activeBookRecord) return;
    const result = await bridge.calibre.openEditor(activeBookRecord.path);
    setEditorNote(result.ok ? 'Editor di Calibre avviato su una finestra separata' : result.error ?? 'non disponibile');
  };

  const capability = (ok: boolean) => (ok ? '✓' : '—');

  return (
    <Dialog
      title="Diagnostica motore"
      subtitle="sidecar Python"
      icon={<Stethoscope size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={() => void test()}>
            Verifica connessione
          </button>
          <button className="btn primary" onClick={closeTool}>
            Chiudi
          </button>
        </>
      }
    >
      <div className="note">
        <strong>Stato</strong>
        <div className="mono" style={{ marginTop: 4 }}>
          {engine.available ? `${engine.label} · ${engine.kind}` : 'motore esterno non disponibile'}
          <br />
          {engine.version ? `versione ${engine.version}` : 'versione n/d'}
          <br />
          {engine.command || '—'}
        </div>
      </div>
      <div className="note">
        <strong>Capacità del motore</strong>
        <div className="mono" style={{ marginTop: 4, lineHeight: 1.7 }}>
          {capability(engine.capabilities.check)} check book (linter Calibre)
          <br />
          {capability(engine.capabilities.polish)} politura (riscrittura container)
          <br />
          {capability(engine.capabilities.convert)} conversione / EPUB 3
          <br />
          {capability(engine.capabilities.subset)} subset font
          <br />
          {capability(engine.capabilities.spell)} spell check
        </div>
      </div>
      <div className="note">
        Ordine di scelta del motore: Calibre installato → runtime Python distribuito con l’app (pacchetto
        <span className="mono"> ebook-convert</span>) → python3 di sistema. Nessuna delle tre richiede Calibre per
        leggere, modificare, dividere o esportare: servono solo alle funzioni elencate sopra.
      </div>
      {activeBookRecord && (
        <div className="row" style={{ alignItems: 'center' }}>
          <button className="btn" onClick={() => void openInCalibre()}>
            Apri nell’editor di Calibre
          </button>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>{editorNote}</span>
        </div>
      )}
      {probe && (
        <pre className="mono" style={{ maxHeight: 220, overflow: 'auto', background: 'var(--chrome)', padding: 10, borderRadius: 5 }}>
          {probe}
        </pre>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- info */

export function AboutTool() {
  const engine = useStore((s) => s.engine);
  return (
    <Dialog title="Informazioni su EPUB Studio" subtitle="0.1.0" icon={<Info size={15} />} onClose={closeTool} wide>
      <div className="note">
        <strong>EPUB Studio</strong> — lettore, editor e toolkit EPUB con interfaccia ispirata ad Adobe Acrobat.
        <br />
        Electron + React + TypeScript · motore EPUB integrato (JSZip + DOM) · sidecar Calibre per analisi e
        trasformazioni.
      </div>
      <div className="note">
        <strong>Progetti integrati</strong>
        <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.7 }}>
          <li>noesis-reader — modello di lettura, annotazioni, autosalvataggio della posizione</li>
          <li>epubsplitter / noesis-epub-tools — parsing container/OPF/NCX/Nav, splitter, slimmer</li>
          <li>epub2site — export del sito statico autonomo</li>
          <li>noesis-editor — estrazione di capitoli e catena read → edit → export</li>
        </ul>
      </div>
      <div className="note">
        <strong>Motore</strong>
        <div className="mono" style={{ marginTop: 4 }}>
          {engine.available
            ? `${engine.label} ${engine.version} (motore OEB headless)`
            : 'motore EPUB integrato (TypeScript)'}
          <br />
          licenza GPL-3.0-or-later
        </div>
      </div>
    </Dialog>
  );
}

export function ShortcutsTool() {
  const rows: [string, string][] = [
    ['Ctrl+O', 'Apri EPUB'],
    ['Ctrl+S', 'Salva'],
    ['Ctrl+Shift+S', 'Salva con nome'],
    ['Ctrl+W', 'Chiudi scheda'],
    ['Ctrl+H', 'Trova e sostituisci'],
    ['← / →', 'Pagina precedente / successiva (lettore)'],
    ['Esc', 'Chiudi il dialogo attivo'],
  ];
  return (
    <Dialog title="Scorciatoie" subtitle="tastiera" icon={<Keyboard size={15} />} onClose={closeTool}>
      <div style={{ display: 'grid', gap: 8 }}>
        {rows.map(([key, label]) => (
          <div key={key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span>{label}</span>
            <span className="kbd">{key}</span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
