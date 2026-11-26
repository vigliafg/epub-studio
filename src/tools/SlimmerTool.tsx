import { useState } from 'react';
import { ImageDown } from 'lucide-react';
import { Dialog, Field } from '../ui/Dialog';
import { activeArchive, closeTool } from '../actions';
import { bridge } from '../bridge';
import { store } from '../state/store';
import type { CompressionResult } from '../core/images';
import { slugify } from '../core/paths';

function kb(bytes: number): string {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function SlimmerTool() {
  const [quality, setQuality] = useState(60);
  const [format, setFormat] = useState<'auto' | 'jpeg' | 'webp'>('auto');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; file: string } | null>(null);
  const [result, setResult] = useState<CompressionResult | null>(null);

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx) {
      store.toast('Apri un libro prima di usare lo slimmer');
      return;
    }
    setRunning(true);
    setResult(null);
    const outcome = await store.busy('Compressione immagini…', () =>
      ctx.archive.compressImages(quality, (done, total, file) => setProgress({ done, total, file }), format),
    );
    setRunning(false);
    setProgress(null);
    if (outcome) {
      setResult(outcome);
      store.setTabDirty(ctx.docId, true);
      store.toast(`Compressione completata: ${outcome.changed} immagini ricodificate`);
    }
  };

  const saveAs = async () => {
    const ctx = await activeArchive();
    if (!ctx) return;
    const data = await store.busy('Salvataggio…', () => ctx.archive.save());
    if (!data) return;
    const name = `${slugify(ctx.archive.structure.metadata.title)}-slim.epub`;
    const path = await bridge.saveEpub(name, data);
    if (path) store.toast(`Salvato: ${path}`);
  };

  const saved = result ? result.before - result.after : 0;
  const percent = result && result.before > 0 ? Math.round((saved / result.before) * 100) : 0;

  return (
    <Dialog
      title="Slimmer immagini"
      subtitle="ricodifica via Canvas, nessun upload"
      icon={<ImageDown size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn" onClick={() => void saveAs()} disabled={!result}>
            Salva come nuovo EPUB
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={running}>
            {running ? 'Compressione…' : 'Comprimi'}
          </button>
        </>
      }
    >
      <Field label="Qualità" hint="Valori bassi = file più piccolo, più artefatti.">
        <div className="slider-row">
          <input type="range" min={10} max={90} step={5} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
          <span className="mono" style={{ width: 42, textAlign: 'right' }}>
            {quality}%
          </span>
        </div>
      </Field>

      <Field label="Formato di uscita">
        <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
          <option value="auto">Automatico (mantiene PNG, JPEG per il resto)</option>
          <option value="jpeg">JPEG</option>
          <option value="webp">WebP</option>
        </select>
      </Field>

      <div className="note">
        Le immagini vengono ridisegnate su Canvas alla dimensione originale e ri-esportate. Il file EPUB in memoria non
        viene sovrascritto finché non scegli “Salva come nuovo EPUB”.
      </div>

      {progress && (
        <div>
          <div className="progress">
            <div style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
          <div className="mono" style={{ marginTop: 6, color: 'var(--muted)' }}>
            {progress.done}/{progress.total} · {progress.file.split('/').pop()}
          </div>
        </div>
      )}

      {result && (
        <div className="row">
          <div className="note">
            <strong>Prima</strong>
            <div className="mono">{kb(result.before)}</div>
          </div>
          <div className="note">
            <strong>Dopo</strong>
            <div className="mono">{kb(result.after)}</div>
          </div>
          <div className="note">
            <strong>Risparmio</strong>
            <div className="mono">
              {kb(saved)} ({percent}%)
            </div>
          </div>
          <div className="note">
            <strong>Ricodificate</strong>
            <div className="mono">
              {result.changed}/{result.total}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
