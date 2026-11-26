import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  Eye,
  FileCode2,
  FolderOpen,
  Highlighter,
  MessageSquarePlus,
  Save,
  ScrollText,
  Search,
  SquarePen,
  ZoomIn,
  ZoomOut,
  Wrench,
  BookOpen,
  CircleDot,
} from 'lucide-react';
import { store, useStore } from '../state/store';
import { readerBus, editorBus } from '../state/bus';
import { openEpub, saveActive } from '../actions';

const COLORS: { key: 'yellow' | 'green' | 'pink' | 'blue'; value: string; label: string }[] = [
  { key: 'yellow', value: '#ffe066', label: 'Giallo' },
  { key: 'green', value: '#a5d6a7', label: 'Verde' },
  { key: 'pink', value: '#f8bbd9', label: 'Rosa' },
  { key: 'blue', value: '#a8c7fa', label: 'Blu' },
];

export function Toolbar() {
  const activeDocId = useStore((s) => s.activeDocId);
  const docs = useStore((s) => s.docs);
  const zoom = useStore((s) => s.zoom);
  const viewMode = useStore((s) => s.viewMode);
  const selection = useStore((s) => s.selection);
  const doc = docs.find((d) => d.id === activeDocId);

  if (!doc) {
    return (
      <div className="toolbar">
        <div className="tb-group">
          <button className="tb-btn primary" onClick={() => void openEpub()}>
            <FolderOpen size={15} />
            <span className="label">Apri EPUB</span>
          </button>
        </div>
        <div className="tb-sep" />
        <div className="tb-group">
          <button className="tb-btn" onClick={() => store.set({ toolId: 'hub' })}>
            <Wrench size={15} />
            <span className="label">Strumenti</span>
          </button>
        </div>
        <div className="tb-spacer" />
        <span className="mono" style={{ color: 'var(--muted)' }}>
          Libreria
        </span>
      </div>
    );
  }

  const isReader = doc.kind === 'reader';

  return (
    <div className="toolbar">
      {isReader ? (
        <>
          <div className="tb-group">
            <button className="tb-btn" title="Pagina precedente" onClick={() => readerBus.handler?.prev()}>
              <ChevronLeft size={16} />
            </button>
            <button className="tb-btn" title="Pagina successiva" onClick={() => readerBus.handler?.next()}>
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="tb-sep" />
          <div className="tb-group">
            <button
              className={`tb-btn ${viewMode === 'single' ? 'active' : ''}`}
              title="Pagina singola"
              onClick={() => {
                store.set({ viewMode: 'single' });
                readerBus.handler?.setFlow('single');
              }}
            >
              <CircleDot size={15} />
            </button>
            <button
              className={`tb-btn ${viewMode === 'continuous' ? 'active' : ''}`}
              title="Scorrimento continuo"
              onClick={() => {
                store.set({ viewMode: 'continuous' });
                readerBus.handler?.setFlow('continuous');
              }}
            >
              <ScrollText size={15} />
            </button>
            <button
              className={`tb-btn ${viewMode === 'facing' ? 'active' : ''}`}
              title="Doppia pagina"
              onClick={() => {
                store.set({ viewMode: 'facing' });
                readerBus.handler?.setFlow('facing');
              }}
            >
              <Columns2 size={15} />
            </button>
          </div>
          <div className="tb-sep" />
          <div className="tb-group">
            <button className="tb-btn" title="Riduci" onClick={() => readerBus.handler?.setZoom(zoom * 100 - 10)}>
              <ZoomOut size={15} />
            </button>
            <span className="tb-zoom">{Math.round(zoom * 100)}%</span>
            <button className="tb-btn" title="Ingrandisci" onClick={() => readerBus.handler?.setZoom(zoom * 100 + 10)}>
              <ZoomIn size={15} />
            </button>
          </div>
          <div className="tb-sep" />
          <div className="tb-group">
            <span style={{ fontSize: 11, color: 'var(--muted)', marginRight: 4 }}>
              <Highlighter size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
              Evidenzia
            </span>
            {COLORS.map((color) => (
              <button
                key={color.key}
                className="tb-btn"
                title={`${color.label}${selection ? '' : ' (seleziona del testo)'}`}
                onClick={() => readerBus.handler?.highlight(color.key)}
              >
                <span className="color-dot" style={{ background: color.value }} />
              </button>
            ))}
            <button className="tb-btn" title="Aggiungi nota" onClick={() => readerBus.handler?.addNote()}>
              <MessageSquarePlus size={15} />
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="tb-group">
            <button className="tb-btn primary" onClick={() => void saveActive(false)}>
              <Save size={15} />
              <span className="label">Salva</span>
            </button>
          </div>
          <div className="tb-sep" />
          <div className="tb-group">
            <button className="tb-btn" onClick={() => editorBus.handler?.undo()} title="Annulla">
              Annulla
            </button>
            <button className="tb-btn" onClick={() => editorBus.handler?.redo()} title="Ripeti">
              Ripeti
            </button>
          </div>
          <div className="tb-sep" />
          <div className="tb-group">
            <button className="tb-btn" onClick={() => editorBus.handler?.togglePreview()}>
              <Eye size={15} />
              <span className="label">Anteprima</span>
            </button>
            <button className="tb-btn" onClick={() => store.set({ toolId: 'replace' })}>
              <Search size={15} />
              <span className="label">Trova</span>
            </button>
            <button className="tb-btn" onClick={() => store.set({ toolId: 'rename' })}>
              <FileCode2 size={15} />
              <span className="label">Rinomina</span>
            </button>
          </div>
          <div className="tb-sep" />
          <div className="tb-group">
            <button className="tb-btn" onClick={() => store.set({ toolId: 'check' })}>
              <SquarePen size={15} />
              <span className="label">Check book</span>
            </button>
          </div>
        </>
      )}
      <div className="tb-spacer" />
      <div className="tb-group">
        <button className="tb-btn" onClick={() => store.set({ toolId: 'hub' })} title="Tutti gli strumenti">
          <Wrench size={15} />
          <span className="label">Strumenti</span>
        </button>
        <button className="tb-btn" onClick={() => store.set({ activeDocId: 'library' })} title="Libreria">
          <BookOpen size={15} />
        </button>
      </div>
    </div>
  );
}

export { Download };
