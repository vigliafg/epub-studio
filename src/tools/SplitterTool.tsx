import { useEffect, useState } from 'react';
import { Scissors } from 'lucide-react';
import { Dialog, Field } from '../ui/Dialog';
import { activeArchive, closeTool } from '../actions';
import { bridge } from '../bridge';
import { store } from '../state/store';
import { flattenToc } from '../core/opf';
import type { TocNode } from '../state/types';

export function SplitterTool() {
  const [toc, setToc] = useState<(TocNode & { depth: number })[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<{ filename: string; files: number; bytes: number } | null>(null);

  useEffect(() => {
    void (async () => {
      const ctx = await activeArchive();
      if (!ctx) return;
      const flat = flattenToc(ctx.archive.structure.toc);
      setToc(flat);
      setSelected(flat[0]?.id ?? null);
    })();
  }, []);

  const extract = async () => {
    const ctx = await activeArchive();
    if (!ctx || !selected) return;
    setRunning(true);
    setOutcome(null);
    const result = await store.busy('Estrazione del capitolo…', () => ctx.archive.extractChapter(selected));
    setRunning(false);
    if (!result) return;
    setOutcome({ filename: result.filename, files: result.files.length, bytes: result.data.length });
    const path = await bridge.saveEpub(result.filename, result.data);
    if (path) store.toast(`Capitolo esportato: ${result.title}`);
  };

  return (
    <Dialog
      title="Splitter capitoli"
      subtitle="nuovo EPUB autonomo con gli asset necessari"
      icon={<Scissors size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Chiudi
          </button>
          <button className="btn primary" onClick={() => void extract()} disabled={running || !selected}>
            {running ? 'Estrazione…' : 'Estrai capitolo'}
          </button>
        </>
      }
    >
      <Field label="Capitolo" hint="Vengono inclusi anche tutti i sotto-capitoli dell’indice.">
        <select value={selected ?? ''} onChange={(event) => setSelected(event.target.value)} size={10} style={{ height: 'auto', padding: 6 }}>
          {toc.map((node) => (
            <option key={node.id} value={node.id}>
              {'\u00a0'.repeat(node.depth * 3)}
              {node.label}
            </option>
          ))}
        </select>
      </Field>

      <div className="note">
        Il nuovo pacchetto conserva i percorsi originali dei file, riscrive OPF, manifest e spine, e rigenera il
        documento di navigazione EPUB 3 con il solo sottoalbero selezionato.
      </div>

      {outcome && (
        <div className="note">
          <strong>{outcome.filename}</strong>
          <div className="mono" style={{ marginTop: 4 }}>
            {outcome.files} file · {(outcome.bytes / 1024).toFixed(0)} KB
          </div>
        </div>
      )}
    </Dialog>
  );
}
