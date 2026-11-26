import { useState } from 'react';
import { Globe } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { activeArchive, closeTool } from '../actions';
import { bridge, downloadZip } from '../bridge';
import { store } from '../state/store';
import { slugify } from '../core/paths';

export function SiteTool() {
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<{ filename: string; chapters: number; bytes: number } | null>(null);

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx) return;
    setRunning(true);
    const result = await store.busy('Generazione del sito statico…', () => ctx.archive.exportSite());
    setRunning(false);
    if (!result) return;
    setOutcome({ filename: result.filename, chapters: result.chapters, bytes: result.data.length });
    const path = await bridge.saveFile(result.filename, 'zip', result.data);
    if (path) store.toast(`Sito esportato: ${path}`);
    else downloadZip(result.filename, result.data);
  };

  const title = (() => {
    return null;
  })();

  return (
    <Dialog
      title="Esporta sito statico"
      subtitle="HTML autonomo, nessun server"
      icon={<Globe size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={running}>
            {running ? 'Generazione…' : 'Genera e salva .zip'}
          </button>
        </>
      }
    >
      <div className="note">
        Produce un archivio con <span className="mono">index.html</span>, una pagina per ogni capitolo, gli asset
        originali e un lettore CSS/JS minimale: tema chiaro/scuro automatico, indice collassabile, navigazione con le
        frecce. Si apre con doppio clic, anche offline.
      </div>
      <div className="note">
        <strong>Struttura generata</strong>
        <pre className="mono" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{`index.html
chapters/001-....html
chapters/002-....html
assets/…            (immagini, font, CSS originali)
assets/reader.css
assets/reader.js`}</pre>
      </div>
      {outcome && (
        <div className="note">
          <strong>{outcome.filename}</strong>
          <div className="mono" style={{ marginTop: 4 }}>
            {outcome.chapters} capitoli · {(outcome.bytes / 1024).toFixed(0)} KB
          </div>
        </div>
      )}
      {title}
    </Dialog>
  );
}
