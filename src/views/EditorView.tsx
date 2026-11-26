import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorView as CmView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands';
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, indentOnInput, foldGutter, foldKeymap } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { xml } from '@codemirror/lang-xml';
import { BookOpen, ChevronRight, FileCode2, FileImage, FileText, Plus, RotateCw } from 'lucide-react';
import { getSession } from '../state/sessions';
import { editorBus } from '../state/bus';
import { store, useStore } from '../state/store';
import type { DocumentTab } from '../state/types';
import { basename, dirname, extname, isMarkup, isText, isImage } from '../core/paths';
import { EditorBookPreview } from './EditorBookPreview';

const OPEN_KEY = 'epub-studio-editor-open:';

function languageFor(path: string) {
  const ext = extname(path);
  if (['xhtml', 'html', 'htm'].includes(ext)) return html();
  if (ext === 'css') return css();
  if (['opf', 'ncx', 'xml', 'svg', 'smil'].includes(ext)) return xml();
  return [];
}

function iconFor(path: string) {
  const ext = extname(path);
  if (['xhtml', 'html', 'htm'].includes(ext)) return <FileText size={12} className="icon" />;
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) return <FileImage size={12} className="icon" />;
  return <FileCode2 size={12} className="icon" />;
}

export function EditorView({ doc }: { doc: DocumentTab }) {
  const session = getSession(doc.id);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<CmView | null>(null);
  const activeFileRef = useRef<string | null>(null);
  const previewTimer = useRef<number | null>(null);
  const [openFiles, setOpenFiles] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [preview, setPreview] = useState(true);
  const [previewMode, setPreviewMode] = useState<'book' | 'doc'>('book');
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewReload, setPreviewReload] = useState(0);
  // Letti dall'updateListener di CodeMirror, che viene creato una sola volta.
  const previewModeRef = useRef<'book' | 'doc'>('book');
  previewModeRef.current = previewMode;
  const [modified, setModified] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const theme = useStore((s) => s.theme);

  const textFiles = useMemo(() => {
    if (!session) return [];
    return session.archive.structure.files.filter((f) => isText(f) && !/^META-INF\//.test(f)).sort((a, b) => a.localeCompare(b));
  }, [session, doc.id]);

  const grouped = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const file of textFiles) {
      const dir = dirname(file) || '(radice)';
      map.set(dir, [...(map.get(dir) ?? []), file]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [textFiles]);

  const markDirty = (file: string) => {
    setModified((current) => new Set(current).add(file));
    store.setTabDirty(doc.id, true);
  };

  const openFile = async (path: string) => {
    if (!session || !isText(path)) {
      store.toast('Anteprima binaria non disponibile: file non testuale');
      return;
    }
    setOpenFiles((current) => (current.includes(path) ? current : [...current, path]));
    setActiveFile(path);
    activeFileRef.current = path;
    const content = await session.archive.readText(path);
    mountEditor(path, content);
  };

  const mountEditor = (path: string, content: string) => {
    if (!hostRef.current) return;
    viewRef.current?.destroy();
    const view = new CmView({
      doc: content,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        foldGutter(),
        indentOnInput(),
        bracketMatching(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap]),
        languageFor(path),
        CmView.lineWrapping,
        CmView.theme({
          '&': { height: '100%', fontSize: '12px', background: 'var(--panel)', color: 'var(--text)' },
          '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' },
          '.cm-gutters': { background: 'var(--panel-2)', color: 'var(--muted)', border: 'none' },
          '.cm-activeLine': { background: 'color-mix(in srgb, var(--select) 7%, transparent)' },
          '.cm-activeLineGutter': { background: 'var(--chrome-2)' },
          '.cm-content': { caretColor: 'var(--accent)' },
          '&.cm-focused': { outline: 'none' },
        }),
        CmView.updateListener.of((update) => {
          if (!update.docChanged) return;
          markDirty(activeFileRef.current!);
          // Anteprima con debounce: nessun ciclo effetto → stato → effetto.
          if (previewTimer.current) window.clearTimeout(previewTimer.current);
          const path = activeFileRef.current!;
          previewTimer.current = window.setTimeout(() => {
            const text = view.state.doc.toString();
            if (session) session.archive.writeText(path, text);
            void refreshPreview(path);
          }, 600);
        }),
      ],
      parent: hostRef.current,
    });
    viewRef.current = view;
    void refreshPreview(path, content);
  };

  const refreshPreview = async (path: string, content?: string) => {
    if (!session) return;
    if (!isMarkup(path)) {
      setPreviewHtml('');
      return;
    }
    if (content !== undefined) session.archive.writeText(path, content);
    session.archive.revokeAssets();
    const assets = await session.archive.assetUrlMap();
    const htmlText = await session.archive.previewHtml(path, assets);
    setPreviewHtml(htmlText);
    // In modalità libro l'anteprima epub.js va ricostruita sullo stato attuale.
    if (previewModeRef.current === 'book') setPreviewReload((value) => value + 1);
  };

  useEffect(() => {
    if (!session) return;
    const saved = sessionStorage.getItem(OPEN_KEY + doc.id);
    const initial = saved && session.archive.has(saved) ? saved : session.archive.structure.spine[0];
    if (initial) void openFile(initial);
    editorBus.handler = {
      openFile: (path: string) => void openFile(path),
      undo: () => viewRef.current && undo(viewRef.current),
      redo: () => viewRef.current && redo(viewRef.current),
      save: () => {
        const file = activeFileRef.current;
        if (!file || !viewRef.current) return;
        session.archive.writeText(file, viewRef.current.state.doc.toString());
        setModified((current) => {
          const next = new Set(current);
          next.delete(file);
          return next;
        });
        void refreshPreview(file);
        store.toast('Modifiche applicate all’archivio (salva per scrivere il file)');
      },
      togglePreview: () => setPreview((value) => !value),
      find: (query: string, replace: string, all: boolean) => {
        if (!session || !query) return 0;
        let count = 0;
        for (const file of textFiles) {
          const content = session.archive.readText(file);
          void content.then((text) => {
            if (!text || !text.includes(query)) return;
            const next = all ? text.split(query).join(replace) : text.replace(query, replace);
            if (next !== text) {
              session.archive.writeText(file, next);
              if (file === activeFileRef.current) mountEditor(file, next);
            }
          });
          count += 1;
        }
        return count;
      },
      rename: () => store.set({ toolId: 'rename' }),
      addFile: () => store.set({ toolId: 'addfile' }),
      removeFile: () => store.set({ toolId: 'removefile' }),
      activeFile: () => activeFileRef.current,
    };
    return () => {
      editorBus.handler = null;
      if (previewTimer.current) window.clearTimeout(previewTimer.current);
      viewRef.current?.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  useEffect(() => {
    if (activeFile) sessionStorage.setItem(OPEN_KEY + doc.id, activeFile);
  }, [activeFile, doc.id]);

  if (!session) return <div className="canvas">Sessione non disponibile.</div>;

  const spine = session.archive.structure.spine;
  const activeInSpine = !!(activeFile && spine.includes(activeFile));

  return (
    <div className="editor-layout">
      <div className="editor-tree">
        <div className="lp-section" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          Archivio
          <button className="tb-btn" style={{ marginLeft: 'auto', height: 20 }} title="Aggiungi file" onClick={() => store.set({ toolId: 'addfile' })}>
            <Plus size={12} />
          </button>
        </div>
        {grouped.map(([dir, files]) => {
          const isCollapsed = collapsed.has(dir);
          return (
            <div key={dir}>
              <button
                className="tree-row"
                style={{ color: 'var(--muted)', fontSize: 11 }}
                onClick={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(dir)) next.delete(dir);
                    else next.add(dir);
                    return next;
                  })
                }
              >
                <ChevronRight size={11} style={{ transform: isCollapsed ? 'none' : 'rotate(90deg)', transition: 'transform .12s' }} />
                {dir}
                <span className="muted">{files.length}</span>
              </button>
              {!isCollapsed &&
                files.map((file) => (
                  <button
                    key={file}
                    className={`tree-row ${activeFile === file ? 'active' : ''}`}
                    style={{ paddingLeft: 26 }}
                    onClick={() => void openFile(file)}
                    title={file}
                  >
                    {iconFor(file)}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {basename(file)}
                    </span>
                    {modified.has(file) && <span className="dirty" style={{ marginLeft: 'auto' }} />}
                  </button>
                ))}
            </div>
          );
        })}
      </div>

      <div className="editor-main">
        <div className="editor-tabs">
          {openFiles.map((file) => (
            <button key={file} className={`editor-tab ${activeFile === file ? 'active' : ''}`} onClick={() => void openFile(file)}>
              {basename(file)}
              {modified.has(file) && <span className="dot" />}
              <span
                onClick={(event) => {
                  event.stopPropagation();
                  setOpenFiles((current) => current.filter((f) => f !== file));
                  if (activeFile === file) {
                    const next = openFiles.find((f) => f !== file);
                    if (next) void openFile(next);
                    else {
                      setActiveFile(null);
                      viewRef.current?.destroy();
                      viewRef.current = null;
                    }
                  }
                }}
                style={{ marginLeft: 4, color: 'var(--muted)', cursor: 'pointer' }}
              >
                ×
              </span>
            </button>
          ))}
        </div>
        <div className="editor-split">
          <div className="editor-code" ref={hostRef} />
          {preview && activeFile && isMarkup(activeFile) && (
            <div className="editor-preview">
              <div className="editor-preview-bar">
                <button
                  className="seg-btn"
                  data-on={previewMode === 'book'}
                  onClick={() => setPreviewMode('book')}
                  title="Anteprima del libro con epub.js, posizionata sul file aperto"
                >
                  <BookOpen size={11} /> Libro
                </button>
                <button
                  className="seg-btn"
                  data-on={previewMode === 'doc'}
                  onClick={() => setPreviewMode('doc')}
                  title="Il solo documento corrente, con CSS e immagini inline"
                >
                  <FileText size={11} /> Documento
                </button>
                {previewMode === 'book' && (
                  <button
                    className="seg-btn icon"
                    onClick={() => setPreviewReload((value) => value + 1)}
                    title="Ricostruisci l’anteprima"
                  >
                    <RotateCw size={11} />
                  </button>
                )}
                {previewMode === 'book' && !activeInSpine && (
                  <span className="seg-note">file fuori dallo spine</span>
                )}
              </div>
              <div className="editor-preview-body">
                {previewMode === 'book' && activeInSpine ? (
                  <EditorBookPreview
                    archive={session.archive}
                    file={activeFile}
                    theme={theme}
                    reloadKey={previewReload}
                  />
                ) : (
                  <iframe title="Anteprima" sandbox="allow-same-origin" srcDoc={previewHtml} />
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
