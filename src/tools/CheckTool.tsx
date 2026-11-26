import { useEffect, useState } from 'react';
import { CheckCheck, RefreshCw, Wand2 } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { activeArchive, closeTool } from '../actions';
import { bridge } from '../bridge';
import { store, useStore } from '../state/store';
import type { CheckIssue } from '../core/types';

interface CalibreIssue {
  level: string;
  name: string;
  msg: string;
  fixable?: boolean;
}

export function CheckTool() {
  const [issues, setIssues] = useState<CheckIssue[]>([]);
  const [running, setRunning] = useState(false);
  const [calibreNote, setCalibreNote] = useState<string | null>(null);
  const engine = useStore((s) => s.engine);

  const run = async () => {
    const ctx = await activeArchive();
    if (!ctx) return;
    setRunning(true);
    setCalibreNote(null);
    const builtin = await store.busy('Controllo in corso…', () => ctx.archive.builtinIssues());
    const collected: CheckIssue[] = (builtin ?? []).map((issue) => ({ ...issue, source: 'builtin' as const }));

    if (engine.capabilities.check && ctx.archive.source.path && !ctx.archive.source.path.startsWith('web://')) {
      try {
        const result = (await bridge.calibre.invoke('check', { path: ctx.archive.source.path })) as {
          errors: CalibreIssue[];
          unsupported?: boolean;
          note?: string;
        };
        if (result.unsupported) {
          setCalibreNote(result.note ?? 'linter non disponibile in questo motore');
        }
        for (const issue of result.errors ?? []) {
          collected.push({
            level: issue.level === 'warning' ? 'warning' : 'error',
            name: issue.name,
            msg: issue.msg,
            fixable: issue.fixable,
            source: 'calibre',
          });
        }
      } catch (error) {
        setCalibreNote((error as Error).message);
      }
    } else if (!engine.available) {
      setCalibreNote('Motore esterno non disponibile: è attivo il controllo strutturale integrato di EPUB Studio.');
    } else if (!engine.capabilities.check) {
      setCalibreNote(
        `Il motore “${engine.label}” non include il linter di Calibre: resta attivo il controllo strutturale integrato.`,
      );
    } else {
      setCalibreNote('Il controllo del motore lavora sul file su disco; salva prima l’EPUB per includerlo.');
    }

    setIssues(collected);
    setRunning(false);
    store.toast(`Check book: ${collected.length} segnalazioni`);
  };

  const fixWithCalibre = async () => {
    const ctx = await activeArchive();
    if (!ctx?.archive.source.path) return;
    const saved = await store.busy('Salvataggio…', () => ctx.archive.save());
    if (!saved) return;
    const path = await bridge.writeBack(ctx.archive.source.path, saved);
    if (!path) return;
    const result = (await store.busy('Politura Calibre…', () =>
      bridge.calibre.invoke('polish', { path, compress: false, unusedCss: true, smarten: false }),
    )) as { out?: string; code?: number } | null;
    if (result?.out) store.toast(`Corretto: ${result.out}`);
    void run();
  };

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const errors = issues.filter((i) => i.level === 'error').length;
  const warnings = issues.length - errors;

  return (
    <Dialog
      title="Check book"
      subtitle="coerenza di pacchetto, manifest, spine, link e asset"
      icon={<CheckCheck size={15} />}
      wide
      onClose={closeTool}
      footer={
        <>
          <span className="mono" style={{ color: 'var(--muted)' }}>
            {errors} errori · {warnings} avvisi
          </span>
          <span className="spacer" />
          {engine.capabilities.polish && (
            <button className="btn" onClick={() => void fixWithCalibre()} disabled={running} title="Politura: CSS inutilizzati">
              <Wand2 size={14} />
              Correggi col motore
            </button>
          )}
          <button className="btn" onClick={() => void run()} disabled={running}>
            <RefreshCw size={14} />
            {running ? 'Controllo…' : 'Riesegui'}
          </button>
          <button className="btn primary" onClick={closeTool}>
            Chiudi
          </button>
        </>
      }
    >
      {calibreNote && <div className="note">{calibreNote}</div>}
      {running && <div className="note">Analisi dell’archivio…</div>}
      {!running && issues.length === 0 && <div className="note">Nessuna anomalia rilevata.</div>}
      {issues.length > 0 && (
        <div className="issue-list">
          {issues.map((issue, index) => (
            <div className={`issue ${issue.level}`} key={`${issue.name}-${index}`}>
              <span className="lvl" />
              <div>
                <div>{issue.msg}</div>
                <div className="where">
                  {issue.source === 'calibre' ? 'Calibre' : 'integrato'} · {issue.name}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
