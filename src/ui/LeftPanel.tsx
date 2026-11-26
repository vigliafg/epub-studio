import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkIcon,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileImage,
  FileText,
  ListTree,
  Search as SearchIcon,
  Trash2,
} from 'lucide-react';
import { store, useStore } from '../state/store';
import { getSession } from '../state/sessions';
import { readerBus, editorBus } from '../state/bus';
import { LEFT_TABS, type TocNode } from '../state/types';
import { flattenToc, htmlTitle } from '../core/opf';
import { basename, extname } from '../core/paths';

function iconFor(file: string) {
  const ext = extname(file);
  if (['xhtml', 'html', 'htm'].includes(ext)) return <FileText size={13} className="icon" />;
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) return <FileImage size={13} className="icon" />;
  return <FileCode2 size={13} className="icon" />;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function LeftPanel() {
  const leftOpen = useStore((s) => s.leftOpen);
  const leftTab = useStore((s) => s.leftTab);
  const activeDocId = useStore((s) => s.activeDocId);
  const books = useStore((s) => s.books);
  const docs = useStore((s) => s.docs);
  const doc = docs.find((d) => d.id === activeDocId);
  const session = activeDocId !== 'library' ? getSession(activeDocId) : undefined;
  const book = books.find((b) => b.id === doc?.bookId);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ path: string; label: string; excerpt: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const searchRef = useRef('');

  const toc = session?.archive.structure.toc ?? [];
  const stats = useMemo(() => session?.archive.structure ?? null, [session, leftTab, activeDocId]);

  useEffect(() => {
    setExpanded(new Set(toc.filter((n) => n.children.length).map((n) => n.id)));
  }, [activeDocId]);

  if (!leftOpen) return null;

  const runSearch = async (text: string) => {
    searchRef.current = text;
    if (!session || text.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const lower = text.toLowerCase();
    const found: { path: string; label: string; excerpt: string }[] = [];
    for (const chapter of await session.archive.fullText()) {
      const haystack = chapter.text.toLowerCase();
      let index = haystack.indexOf(lower);
      let hits = 0;
      while (index >= 0 && hits < 3) {
        found.push({
          path: chapter.path,
          label: chapter.label,
          excerpt: chapter.text.slice(Math.max(0, index - 45), index + 95).trim(),
        });
        index = haystack.indexOf(lower, index + lower.length);
        hits += 1;
      }
    }
    if (searchRef.current === text) setResults(found);
    setSearching(false);
  };

  const renderToc = (nodes: TocNode[], depth = 0) =>
    nodes.map((node) => {
      const isOpen = expanded.has(node.id);
      return (
        <div key={node.id}>
          <button
            className="tree-row"
            style={{ paddingLeft: 8 + depth * 13 }}
            onClick={() => {
              if (node.children.length) {
                setExpanded((current) => {
                  const next = new Set(current);
                  if (next.has(node.id)) next.delete(node.id);
                  else next.add(node.id);
                  return next;
                });
              }
              if (node.href) readerBus.handler?.navigate(node.href, node.fragment);
            }}
            title={node.href}
          >
            <span style={{ width: 12, color: 'var(--muted)', flex: 'none' }}>
              {node.children.length ? isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : null}
            </span>
            <BookmarkIcon size={12} className="icon" />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.label}</span>
          </button>
          {isOpen && node.children.length > 0 && renderToc(node.children, depth + 1)}
        </div>
      );
    });

  return (
    <aside className="leftpanel">
      <div className="lp-tabs">
        {LEFT_TABS.map((tab) => (
          <button
            key={tab.id}
            className={`lp-tab ${leftTab === tab.id ? 'active' : ''}`}
            title={tab.hint}
            onClick={() => store.set({ leftTab: tab.id })}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="lp-body">
        {!session && <div className="lp-empty">Apri un libro per vedere indice, pagine e diagnostica.</div>}

        {session && leftTab === 'bookmarks' && (
          <>{toc.length ? renderToc(toc) : <div className="lp-empty">Nessun indice nel libro.</div>}</>
        )}

        {session && leftTab === 'pages' && (
          <>
            <div className="lp-section">{session.archive.structure.spine.length} documenti</div>
            {session.archive.structure.spine.map((path, index) => (
              <button
                key={path}
                className="tree-row"
                onClick={() => {
                  if (doc?.kind === 'editor') editorBus.handler?.openFile(path);
                  else readerBus.handler?.navigate(path);
                }}
                title={path}
              >
                <span style={{ width: 22, color: 'var(--muted)', flex: 'none', fontSize: 10 }}>{index + 1}</span>
                <FileText size={13} className="icon" />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {basename(path)}
                </span>
              </button>
            ))}
          </>
        )}

        {session && leftTab === 'files' && (
          <>
            <div className="lp-section">{session.archive.structure.files.length} file</div>
            {[...session.archive.structure.files]
              .sort((a, b) => a.localeCompare(b))
              .slice(0, 800)
              .map((file) => (
                <button
                  key={file}
                  className="tree-row"
                  onClick={() => {
                    if (doc?.kind === 'editor') editorBus.handler?.openFile(file);
                    else store.set({ leftTab: 'files' });
                  }}
                  title={file}
                >
                  {iconFor(file)}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {basename(file)}
                  </span>
                </button>
              ))}
          </>
        )}

        {session && leftTab === 'search' && (
          <>
            <div className="lp-search">
              <input
                placeholder="Cerca nel testo…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  void runSearch(event.target.value);
                }}
              />
              <SearchIcon size={14} style={{ alignSelf: 'center', color: 'var(--muted)' }} />
            </div>
            {searching && <div className="lp-empty">Ricerca…</div>}
            {!searching && query.length > 1 && results.length === 0 && (
              <div className="lp-empty">Nessun risultato.</div>
            )}
            {results.map((result, index) => (
              <button
                key={`${result.path}-${index}`}
                className="tree-row"
                style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 2 }}
                onClick={() => {
                  if (doc?.kind === 'editor') editorBus.handler?.openFile(result.path);
                  else readerBus.handler?.navigate(result.path);
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 11.5 }}>{result.label}</span>
                <span style={{ color: 'var(--muted)', fontSize: 11, lineHeight: 1.4 }}>…{result.excerpt}…</span>
              </button>
            ))}
          </>
        )}

        {session && leftTab === 'comments' && (
          <>
            <div className="lp-section">Evidenziazioni ({(book?.highlights ?? []).length})</div>
            {(book?.highlights ?? []).length === 0 && <div className="lp-empty">Seleziona del testo e usa gli strumenti di evidenziazione.</div>}
            {(book?.highlights ?? []).map((highlight) => (
              <div key={highlight.id} className="tree-row" style={{ cursor: 'default' }}>
                <span className="color-dot" style={{ background: highlight.color }} />
                <span
                  style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer' }}
                  onClick={() => readerBus.handler?.navigate(highlight.cfi.includes('(') ? '' : highlight.cfi)}
                  title={highlight.text}
                >
                  {highlight.text || 'Evidenziazione'}
                </span>
                <button
                  className="tb-btn"
                  style={{ height: 20, padding: '0 4px' }}
                  onClick={() => book && store.removeHighlight(book.id, highlight.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            <div className="lp-section">Note ({(book?.notes ?? []).length})</div>
            {(book?.notes ?? []).map((note) => (
              <div key={note.id} className="tree-row" style={{ cursor: 'default', alignItems: 'flex-start' }}>
                <span className="color-dot" style={{ background: note.color, marginTop: 3 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 11.5 }}>{note.comment}</div>
                  <div style={{ color: 'var(--muted)', fontSize: 10.5 }}>{note.text.slice(0, 90)}</div>
                </div>
                <button className="tb-btn" style={{ height: 20, padding: '0 4px' }} onClick={() => book && store.removeNote(book.id, note.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </>
        )}

        {session && leftTab === 'report' && stats && (
          <div style={{ padding: '4px 14px', fontSize: 11.5, lineHeight: 2 }}>
            <div className="lp-section" style={{ padding: '0 0 6px' }}>
              Struttura
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Spine</span>
              <span className="mono">{session.archive.structure.spine.length}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Manifest</span>
              <span className="mono">{session.archive.structure.manifest.length}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>File</span>
              <span className="mono">{session.archive.structure.files.length}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Voci indice</span>
              <span className="mono">{flattenToc(session.archive.structure.toc).length}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Versione OPF</span>
              <span className="mono">{session.archive.structure.opfVersion}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Dimensione</span>
              <span className="mono">{formatBytes(session.archive.source.data.byteLength)}</span>
            </div>
            <div className="lp-section" style={{ padding: '12px 0 6px' }}>
              Contenuto
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Capitoli</span>
              <span className="mono">{session.archive.structure.spine.length}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Primo titolo</span>
              <span className="mono" style={{ maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {htmlTitle('') || '—'}
              </span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
