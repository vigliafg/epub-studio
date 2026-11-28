import { useEffect, useRef, useState } from 'react';
import ePub, { type Book, type Rendition } from 'epubjs';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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

type ViewMode = 'single' | 'continuous' | 'facing';

/** Larghezza riservata ai margini laterali: ospitano le frecce e le aree di click. */
const STAGE_GUTTER = 56;
/** Respiro verticale sopra e sotto il foglio. */
const STAGE_PAD_Y = 8;
const MAX_SHEET_WIDTH: Record<ViewMode, number> = { single: 960, facing: 1360, continuous: 960 };
const MIN_SHEET_WIDTH = 280;
const MIN_SHEET_HEIGHT = 220;

const flowOf = (mode: ViewMode): 'paginated' | 'scrolled' => (mode === 'continuous' ? 'scrolled' : 'paginated');
const spreadOf = (mode: ViewMode): 'none' | 'auto' => (mode === 'facing' ? 'auto' : 'none');

export function ReaderView({ doc }: { doc: DocumentTab }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<Book | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const pendingSelection = useRef<{ cfi: string; text: string } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState({ w: 0, h: 0 });
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const theme = useStore((s) => s.theme);
  const viewMode = useStore((s) => s.viewMode);
  const zoom = useStore((s) => s.zoom);
  const books = useStore((s) => s.books);

  const session = getSession(doc.id);
  const bookRecord = books.find((b) => b.id === doc.bookId);

  /** Dimensioni del foglio calcolate sullo spazio realmente disponibile. */
  const measureSheet = (mode: ViewMode) => {
    const stage = stageRef.current;
    if (!stage) return { w: 0, h: 0 };
    const rect = stage.getBoundingClientRect();
    const gutter = mode === 'continuous' ? 0 : STAGE_GUTTER;
    const width = Math.floor(Math.min(MAX_SHEET_WIDTH[mode], Math.max(MIN_SHEET_WIDTH, rect.width - gutter * 2)));
    const height = Math.floor(Math.max(MIN_SHEET_HEIGHT, rect.height - STAGE_PAD_Y * 2));
    return { w: width, h: height };
  };

  const sameSize = (a: { w: number; h: number }, b: { w: number; h: number }) =>
    Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;

  /* ------------------------------------------------------ misura del viewport */

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      const next = measureSheet(store.get().viewMode);
      setSheet((prev) => (next.w && !sameSize(prev, next) ? next : prev));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  /* -------------------------------------- ridimensionamento del motore EPUB */

  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition || !ready || !sheet.w || !sheet.h) return;
    try {
      rendition.resize(sheet.w, sheet.h);
    } catch {
      /* vista non ancora pronta: il resize verrà ritentato al prossimo cambio */
    }
  }, [sheet.w, sheet.h, ready, viewMode]);

  /* -------------------------------------------------- registrazione handlers */

  const bindRendition = (rendition: Rendition) => {
    rendition.themes.register('studio-light', {
      body: { background: '#ffffff', color: '#1d1d1b', 'line-height': '1.6 !important' },
    });
    rendition.themes.register('studio-dark', {
      body: { background: '#1a1a19', color: '#e6e3dd', 'line-height': '1.6 !important' },
    });
    rendition.themes.register('studio-sepia', {
      body: { background: '#f6efdf', color: '#3b3226', 'line-height': '1.6 !important' },
    });
    rendition.themes.select(store.get().theme === 'dark' ? 'studio-dark' : 'studio-light');
    try {
      rendition.themes.fontSize(`${Math.round(store.get().zoom * 100)}%`);
    } catch {
      /* tema non ancora montato */
    }

    rendition.on('relocated', (location: any) => {
      const cfi = location?.start?.cfi;
      if (!cfi) return;
      const page: number = location.start.displayed?.page ?? 0;
      const total: number = location.start.displayed?.total ?? 0;
      setAtStart(page <= 1);
      setAtEnd(total > 0 && page >= total);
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
      const contentDoc = contents.document;
      const style = contentDoc.createElement('style');
      style.textContent = `
        ::selection { background: rgba(20,115,230,.28); }
        .epub-hl-yellow { background: ${HIGHLIGHT_FILL.yellow}80; }
        .epub-hl-green { background: ${HIGHLIGHT_FILL.green}80; }
        .epub-hl-pink { background: ${HIGHLIGHT_FILL.pink}80; }
        .epub-hl-blue { background: ${HIGHLIGHT_FILL.blue}80; }
        a { color: #b30b00; }
      `;
      contentDoc.head.appendChild(style);
    });
  };

  const applyHighlights = (rendition: Rendition) => {
    const current = store.get().books.find((b) => b.id === doc.bookId);
    (current?.highlights ?? []).forEach((highlight) => {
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
  };

  const openBook = async (mode: ViewMode, target?: string) => {
    const host = hostRef.current;
    if (!session || !host) return;
    const size = measureSheet(mode);
    if (size.w && size.h) setSheet(size);
    const book = ePub(toArrayBuffer(session.archive.source.data));
    bookRef.current = book;
    const rendition = book.renderTo(host, {
      width: size.w || '100%',
      height: size.h || '100%',
      flow: flowOf(mode),
      spread: spreadOf(mode),
      manager: 'default',
      allowScriptedContent: true,
    });
    renditionRef.current = rendition;
    bindRendition(rendition);
    await book.ready;
    await rendition.display(target || bookRecord?.lastCfi || undefined);
    applyHighlights(rendition);
    return rendition;
  };

  /* ------------------------------------------------------------------- open */

  useEffect(() => {
    if (!session) return;
    let destroyed = false;
    setReady(false);
    setError(null);

    void openBook(store.get().viewMode)
      .then(() => {
        if (!destroyed) setReady(true);
      })
      .catch((err: Error) => {
        if (!destroyed) setError(err.message);
      });

    readerBus.handler = {
      navigate: (href: string, fragment?: string) => {
        const rendition = renditionRef.current;
        if (!rendition || !session) return;
        const target = relativeHref(session.archive.structure.opfPath, href) + (fragment ? `#${fragment}` : '');
        void rendition.display(target);
      },
      next: () => void renditionRef.current?.next(),
      prev: () => void renditionRef.current?.prev(),
      setFlow: (mode) => {
        const current = renditionRef.current?.currentLocation()?.start?.cfi ?? undefined;
        store.set({ viewMode: mode });
        setReady(false);
        window.setTimeout(() => {
          try {
            renditionRef.current?.destroy();
          } catch {
            /* già distrutta */
          }
          try {
            bookRef.current?.destroy();
          } catch {
            /* già distrutto */
          }
          void openBook(mode, current)
            .then(() => setReady(true))
            .catch((err: Error) => setError(err.message));
        }, 10);
      },
      setZoom: (percent) => {
        const value = Math.min(300, Math.max(50, Math.round(percent)));
        store.set({ zoom: value / 100 });
        try {
          renditionRef.current?.themes.fontSize(`${value}%`);
        } catch {
          /* vista non pronta */
        }
      },
      highlight: (color) => {
        const rendition = renditionRef.current;
        const selection = pendingSelection.current;
        if (!rendition) return;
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
          chapter: session?.archive.structure.metadata.title ?? '',
          createdAt: Date.now(),
        });
        store.toast('Evidenziazione salvata');
      },
      addNote: () => {
        const rendition = renditionRef.current;
        const selection = pendingSelection.current;
        if (!rendition) return;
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
      currentCfi: () => renditionRef.current?.currentLocation()?.start?.cfi ?? null,
      currentChapter: () => renditionRef.current?.currentLocation()?.start?.href ?? null,
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown') void renditionRef.current?.next();
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') void renditionRef.current?.prev();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      destroyed = true;
      window.removeEventListener('keydown', onKey);
      readerBus.handler = null;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      try {
        renditionRef.current?.destroy();
      } catch {
        /* già distrutta */
      }
      try {
        bookRef.current?.destroy();
      } catch {
        /* già distrutto */
      }
      renditionRef.current = null;
      bookRef.current = null;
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
    try {
      renditionRef.current?.themes.fontSize(`${Math.round(zoom * 100)}%`);
    } catch {
      /* vista non pronta */
    }
  }, [zoom, ready]);

  /* --------------------------------------------------------------- render */

  if (!session) {
    return <div className="canvas">Sessione non disponibile. Riapri il libro.</div>;
  }

  const paginated = viewMode !== 'continuous';

  return (
    <div className="canvas reader-canvas">
      <div
        ref={stageRef}
        className={`reader-stage${paginated ? ' paginated' : ''}`}
        title={paginated ? 'Clicca ai lati della pagina per sfogliare' : undefined}
        onClick={(event) => {
          if (!paginated) return;
          /* solo i margini laterali sfogliano: il foglio resta selezionabile */
          if (event.target !== event.currentTarget) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.clientX < rect.left + rect.width / 2) readerBus.handler?.prev();
          else readerBus.handler?.next();
        }}
      >
        <div
          ref={hostRef}
          className={`reader-page${viewMode === 'continuous' ? ' continuous' : ''}`}
          style={{ width: sheet.w || undefined, height: sheet.h || undefined }}
        />

        {paginated && (
          <>
            <button
              className="page-nav left"
              title="Pagina precedente"
              aria-label="Pagina precedente"
              disabled={atStart}
              onClick={(event) => {
                event.stopPropagation();
                readerBus.handler?.prev();
              }}
            >
              <ChevronLeft size={22} />
            </button>
            <button
              className="page-nav right"
              title="Pagina successiva"
              aria-label="Pagina successiva"
              disabled={atEnd}
              onClick={(event) => {
                event.stopPropagation();
                readerBus.handler?.next();
              }}
            >
              <ChevronRight size={22} />
            </button>
          </>
        )}

        {!ready && !error && (
          <div className="reader-loading">
            <span className="spinner" />
            <span>Apertura del libro…</span>
          </div>
        )}
      </div>

      {error && (
        <div className="toast" style={{ background: 'rgba(150,20,10,.94)' }}>
          {error}
        </div>
      )}
    </div>
  );
}
