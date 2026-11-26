import { useEffect, useRef, useState } from 'react';
import ePub, { type Book, type Rendition } from 'epubjs';
import { getSession } from '../state/sessions';
import { readerBus } from '../state/bus';
import { store, useStore } from '../state/store';
import type { DocumentTab } from '../state/types';
import { relativeHref } from '../core/paths';
import { toArrayBuffer } from '../core/epub';

const HIGHLIGHT_FILL: Record<string, string> = {
  yellow: '#ffe066',
  green: '#a5d6a7',
  pink: '#f8bbd9',
  blue: '#a8c7fa',
};

export function ReaderView({ doc }: { doc: DocumentTab }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<Book | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const pendingSelection = useRef<{ cfi: string; text: string } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const theme = useStore((s) => s.theme);
  const viewMode = useStore((s) => s.viewMode);
  const zoom = useStore((s) => s.zoom);
  const books = useStore((s) => s.books);

  const session = getSession(doc.id);
  const bookRecord = books.find((b) => b.id === doc.bookId);

  const flowOf = (mode: string): 'paginated' | 'scrolled' => (mode === 'continuous' ? 'scrolled' : 'paginated');
  const spreadOf = (mode: string): 'none' | 'auto' => (mode === 'facing' ? 'auto' : 'none');

  /* --------------------------------------------------------------- open */

  useEffect(() => {
    if (!session || !hostRef.current) return;
    const host = hostRef.current;
    let destroyed = false;
    setReady(false);
    setError(null);

    const book = ePub(toArrayBuffer(session.archive.source.data));
    bookRef.current = book;

    const rendition = book.renderTo(host, {
      width: '100%',
      height: '100%',
      flow: flowOf(store.get().viewMode),
      spread: spreadOf(store.get().viewMode),
      manager: 'default',
      allowScriptedContent: true,
    });
    renditionRef.current = rendition;

    rendition.themes.register('studio-light', {
      body: { background: '#ffffff', color: '#1d1d1b', 'line-height': '1.6 !important' },
    });
    rendition.themes.register('studio-dark', {
      body: { background: '#1a1a19', color: '#e6e3dd', 'line-height': '1.6 !important' },
    });
    rendition.themes.register('studio-sepia', {
      body: { background: '#f6efdf', color: '#3b3226', 'line-height': '1.6 !important' },
    });
    rendition.themes.select('studio-light');

    const startTarget = bookRecord?.lastCfi || undefined;

    rendition.display(startTarget).catch(() => rendition.display());

    rendition.on('relocated', (location: any) => {
      const cfi = location?.start?.cfi;
      if (!cfi) return;
      const page = location.start.displayed?.page ?? 0;
      const total = location.start.displayed?.total ?? 0;
      store.set({
        status: total ? `Pagina ${page} di ${total}` : 'Lettura',
      });
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void store.patchBook(doc.bookId, { lastCfi: cfi, spineHref: location.start.href });
      }, 1400);
    });

    rendition.on('selected', (cfiRange: string, contents: any) => {
      const text = (contents?.window?.getSelection?.()?.toString() ?? '').trim();
      pendingSelection.current = { cfi: cfiRange, text };
      store.set({ selection: { cfi: cfiRange, text } });
    });

    rendition.hooks.content.register((contents: any) => {
      const doc = contents.document;
      const style = doc.createElement('style');
      style.textContent = `
        ::selection { background: rgba(20,115,230,.28); }
        .epub-hl-yellow { background: ${HIGHLIGHT_FILL.yellow}80; }
        .epub-hl-green { background: ${HIGHLIGHT_FILL.green}80; }
        .epub-hl-pink { background: ${HIGHLIGHT_FILL.pink}80; }
        .epub-hl-blue { background: ${HIGHLIGHT_FILL.blue}80; }
        a { color: #b30b00; }
      `;
      doc.head.appendChild(style);
    });

    book.ready
      .then(() => {
        if (destroyed) return;
        setReady(true);
        (bookRecord?.highlights ?? []).forEach((highlight) => {
          try {
            rendition.annotations.highlight(
              highlight.cfi,
              { id: highlight.id },
              undefined,
              `epub-hl-${highlight.color}`,
              { fill: HIGHLIGHT_FILL[highlight.color], 'fill-opacity': '0.35' },
            );
          } catch {
            /* CFI non più valido nella versione corrente del file */
          }
        });
      })
      .catch((err: Error) => {
        if (!destroyed) setError(err.message);
      });

    readerBus.handler = {
      navigate: (href: string, fragment?: string) => {
        const target = relativeHref(session.archive.structure.opfPath, href) + (fragment ? `#${fragment}` : '');
        void rendition.display(target);
      },
      next: () => void rendition.next(),
      prev: () => void rendition.prev(),
      setFlow: (mode) => {
        store.set({ viewMode: mode });
        // epub.js non cambia flow a caldo in modo affidabile: si riapre la vista.
        setReady(false);
        window.setTimeout(() => {
          renditionRef.current?.destroy();
          void reopen();
        }, 10);
      },
      setZoom: (percent) => {
        const value = Math.min(300, Math.max(50, Math.round(percent)));
        store.set({ zoom: value / 100 });
        rendition.themes.fontSize(`${value}%`);
      },
      highlight: (color) => {
        const selection = pendingSelection.current;
        if (!selection) {
          store.toast('Seleziona prima del testo nel libro');
          return;
        }
        const id = `hl-${Date.now().toString(36)}`;
        rendition.annotations.highlight(selection.cfi, { id }, undefined, `epub-hl-${color}`, {
          fill: HIGHLIGHT_FILL[color],
          'fill-opacity': '0.35',
        });
        store.addHighlight(doc.bookId, {
          id,
          cfi: selection.cfi,
          color,
          text: selection.text.slice(0, 240),
          chapter: session.archive.structure.metadata.title,
          createdAt: Date.now(),
        });
        store.toast('Evidenziazione salvata');
      },
      addNote: () => {
        const selection = pendingSelection.current;
        if (!selection) {
          store.toast('Seleziona prima del testo nel libro');
          return;
        }
        const comment = window.prompt('Nota:', '');
        if (!comment) return;
        const id = `note-${Date.now().toString(36)}`;
        rendition.annotations.highlight(selection.cfi, { id }, undefined, 'epub-hl-yellow', {
          fill: HIGHLIGHT_FILL.yellow,
          'fill-opacity': '0.35',
        });
        store.addNote(doc.bookId, {
          id,
          cfi: selection.cfi,
          color: 'yellow',
          text: selection.text.slice(0, 240),
          comment,
          createdAt: Date.now(),
        });
      },
      currentCfi: () => rendition.currentLocation()?.start?.cfi ?? null,
      currentChapter: () => rendition.currentLocation()?.start?.href ?? null,
    };

    const reopen = async () => {
      if (!hostRef.current) return;
      const state = store.get();
      const fresh = ePub(toArrayBuffer(session.archive.source.data));
      bookRef.current = fresh;
      const target = rendition.currentLocation()?.start?.cfi ?? bookRecord?.lastCfi ?? undefined;
      const next = fresh.renderTo(hostRef.current, {
        width: '100%',
        height: '100%',
        flow: flowOf(state.viewMode),
        spread: spreadOf(state.viewMode),
        manager: 'default',
      });
      renditionRef.current = next;
      next.themes.register('studio-light', { body: { background: '#fff', color: '#1d1d1b' } });
      next.themes.select('studio-light');
      await next.display(target);
      setReady(true);
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'ArrowRight') void rendition.next();
      if (event.key === 'ArrowLeft') void rendition.prev();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      destroyed = true;
      window.removeEventListener('keydown', onKey);
      readerBus.handler = null;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      try {
        rendition.destroy();
      } catch {
        /* già distrutta */
      }
      try {
        book.destroy();
      } catch {
        /* già distrutto */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  /* ----------------------------------------------------------- theme/zoom */

  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition || !ready) return;
    rendition.themes.select(theme === 'dark' ? 'studio-dark' : 'studio-light');
  }, [theme, ready]);

  useEffect(() => {
    if (!ready) return;
    renditionRef.current?.themes.fontSize(`${Math.round(zoom * 100)}%`);
  }, [zoom, ready]);

  /* --------------------------------------------------------------- render */

  if (!session) {
    return <div className="canvas">Sessione non disponibile. Riapri il libro.</div>;
  }

  return (
    <div className="canvas">
      <div className="canvas-inner" style={{ padding: viewMode === 'continuous' ? 0 : 18, placeItems: 'stretch' }}>
        <div
          ref={hostRef}
          className="reader-page"
          style={{
            height: '100%',
            width: viewMode === 'continuous' ? '100%' : 'min(920px, 100%)',
            maxWidth: '100%',
          }}
        />
      </div>
      {error && (
        <div className="toast" style={{ background: 'rgba(150,20,10,.94)' }}>
          {error}
        </div>
      )}
    </div>
  );
}
