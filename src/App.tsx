import { useEffect } from 'react';
import { BookOpen, ListTree, MessageSquare, Search, Stethoscope, Wrench } from 'lucide-react';
import { MenuBar } from './ui/MenuBar';
import { Toolbar } from './ui/Toolbar';
import { LeftPanel } from './ui/LeftPanel';
import { ToolHost } from './tools';
import { LibraryView } from './views/LibraryView';
import { ReaderView } from './views/ReaderView';
import { EditorView } from './views/EditorView';
import { store, useStore } from './state/store';
import { closeDoc } from './state/docs';
import { bridge } from './bridge';
import { openEpub, saveActive, openSample } from './actions';
import { readerBus } from './state/bus';

const RAIL: { tab: 'bookmarks' | 'comments' | 'search' | 'report'; icon: typeof ListTree; label: string }[] = [
  { tab: 'bookmarks', icon: ListTree, label: 'Indice' },
  { tab: 'comments', icon: MessageSquare, label: 'Commenti' },
  { tab: 'search', icon: Search, label: 'Cerca' },
];

export function App() {
  const state = useStore((s) => s);
  const docs = state.docs;
  const activeDoc = docs.find((d) => d.id === state.activeDocId);

  /* ------------------------------------------------------- inizializzazione */

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
    void (async () => {
      const info = await bridge.info();
      document.documentElement.dataset.platform = info.platform;
      store.set({ engine: info.engine });
      await store.refreshLibrary();
      if (info.engine.available) {
        store.toast(`Motore ${info.engine.label}${info.engine.version ? ` ${info.engine.version}` : ''} collegato`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
  }, [state.theme]);

  /* la barra di stato non deve mostrare la pagina del libro quando si è altrove */
  useEffect(() => {
    const doc = state.docs.find((d) => d.id === state.activeDocId);
    if (!doc || doc.kind !== 'reader') store.set({ status: 'Pronto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeDocId]);

  /* --------------------------------------------------------------- comandi */

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const meta = event.ctrlKey || event.metaKey;
      if (!meta) return;
      if (event.key.toLowerCase() === 'o') {
        event.preventDefault();
        void openEpub();
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        void saveActive(event.shiftKey);
      } else if (event.key.toLowerCase() === 'w') {
        event.preventDefault();
        if (state.activeDocId !== 'library') closeDoc(state.activeDocId);
      } else if (event.key.toLowerCase() === 'h') {
        event.preventDefault();
        store.set({ toolId: 'replace' });
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        readerBus.handler?.setZoom(state.zoom * 100 + 10);
      } else if (event.key === '-') {
        event.preventDefault();
        readerBus.handler?.setZoom(state.zoom * 100 - 10);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeDocId, state.zoom]);

  /* ------------------------------------------------------------------ vista */

  const renderCenter = () => {
    if (!activeDoc) return <LibraryView />;
    if (activeDoc.kind === 'reader') return <ReaderView doc={activeDoc} key={activeDoc.id} />;
    return <EditorView doc={activeDoc} key={activeDoc.id} />;
  };

  return (
    <div className="app">
      <MenuBar />
      <Toolbar />

      <div className="tabbar">
        <button
          className={`tab ${state.activeDocId === 'library' ? 'active' : ''}`}
          onClick={() => store.set({ activeDocId: 'library' })}
        >
          <BookOpen size={13} />
          <span className="tab-title">Libreria</span>
        </button>
        {docs.map((doc) => (
          <button
            key={doc.id}
            className={`tab ${state.activeDocId === doc.id ? 'active' : ''}`}
            onClick={() => store.set({ activeDocId: doc.id })}
            title={`${doc.title} — ${doc.kind === 'reader' ? 'lettura' : 'modifica'}`}
          >
            <span className="tab-title">
              {doc.kind === 'editor' ? '✎ ' : ''}
              {doc.title}
            </span>
            {doc.dirty && <span className="dirty" />}
            <span
              className="tab-close"
              onClick={(event) => {
                event.stopPropagation();
                closeDoc(doc.id);
              }}
            >
              ×
            </span>
          </button>
        ))}
      </div>

      <div className="workspace">
        {activeDoc && <LeftPanel />}
        {renderCenter()}
        <div className="rightrail">
          {activeDoc ? (
            <>
              {RAIL.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.tab}
                    className={`rail-btn ${state.leftOpen && state.leftTab === item.tab ? 'active' : ''}`}
                    title={item.label}
                    onClick={() =>
                      store.set({
                        leftTab: item.tab,
                        leftOpen: state.leftTab === item.tab ? !state.leftOpen : true,
                      })
                    }
                  >
                    <Icon size={16} />
                  </button>
                );
              })}
              <div style={{ flex: 1 }} />
              <button className="rail-btn" title="Diagnostica Calibre" onClick={() => store.set({ toolId: 'calibre' })}>
                <Stethoscope size={16} />
              </button>
              <button className="rail-btn" title="Tutti gli strumenti" onClick={() => store.set({ toolId: 'hub' })}>
                <Wrench size={16} />
              </button>
            </>
          ) : (
            <>
              <button className="rail-btn" title="Tutti gli strumenti" onClick={() => store.set({ toolId: 'hub' })}>
                <Wrench size={16} />
              </button>
              <button className="rail-btn" title="Diagnostica Calibre" onClick={() => store.set({ toolId: 'calibre' })}>
                <Stethoscope size={16} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="statusbar">
        <span className="status-text" title={state.status}>
          {state.status}
        </span>
        {state.busy && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span className="spinner" />
            {state.busy}
          </span>
        )}
        <span className="spacer" />
        {activeDoc?.kind === 'reader' && (
          <>
            <span className="mono">{state.viewMode === 'single' ? 'pagina singola' : state.viewMode === 'facing' ? 'doppia pagina' : 'scorrimento'}</span>
            <span className="mono">{Math.round(state.zoom * 100)}%</span>
          </>
        )}
        <span
          className={`pill ${state.engine.available ? 'ok' : 'off'}`}
          title={
            state.engine.available
              ? `${state.engine.label}${state.engine.version ? ` ${state.engine.version}` : ''} — ${state.engine.command ?? ''}`
              : 'motore esterno non disponibile: resta attivo il motore EPUB integrato'
          }
        >
          {state.engine.available ? state.engine.label : 'Motore EPUB integrato'}
        </span>
        <span className="pill">{bridge.isDesktop ? 'Desktop' : 'Web'}</span>
      </div>

      <ToolHost />
    </div>
  );
}
