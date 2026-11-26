import { useEffect, useRef, useState } from 'react';
import ePub, { type Book, type Rendition } from 'epubjs';
import { toArrayBuffer, type EpubArchive } from '../core/epub';
import { relativeHref } from '../core/paths';

interface Props {
  archive: EpubArchive;
  /** File aperto nel CodeMirror: l'anteprima si posiziona lì. */
  file: string;
  theme: string;
  /** Cambia quando il documento viene ricostruito (modifiche applicate). */
  reloadKey: number;
}

/**
 * Anteprima dell'editor basata su epub.js.
 *
 * Non è un iframe con l'HTML del singolo file: ricostruisce l'EPUB completo
 * dallo stato in memoria (`archive.save()`) e lo rende con lo stesso motore
 * del lettore, quindi CSS, font, immagini e ordine di lettura sono quelli reali
 * e l'anteprima coincide con il file che verrà salvato.
 */
export function EditorBookPreview({ archive, file, theme, reloadKey }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let book: Book | null = null;
    let rendition: Rendition | null = null;
    let alive: Rendition | null = null;
    setPhase('loading');
    setMessage('');

    const build = async () => {
      try {
        const data = await archive.save();
        if (cancelled) return;
        book = ePub(toArrayBuffer(data));
        rendition = book.renderTo(host, {
          width: '100%',
          height: '100%',
          // Scorrimento continuo: mentre si edita si vuole vedere il testo
          // intero, non una pagina singola.
          flow: 'scrolled-doc',
          manager: 'default',
        });
        rendition.themes.register('editor-light', { body: { background: '#ffffff', color: '#1d1d1b' } });
        rendition.themes.register('editor-dark', { body: { background: '#1a1a19', color: '#e6e3dd' } });
        rendition.themes.select(themeRef.current === 'dark' ? 'editor-dark' : 'editor-light');
        renditionRef.current = rendition;
        alive = rendition;

        const target = relativeHref(archive.structure.opfPath, file);
        await rendition.display(target);
        if (cancelled) return;
        setPhase('ready');
      } catch (error) {
        if (cancelled) return;
        setMessage((error as Error).message);
        setPhase('error');
      }
    };

    void build();

    return () => {
      cancelled = true;
      renditionRef.current = null;
      try {
        alive?.destroy();
      } catch {
        /* già distrutta */
      }
      try {
        book?.destroy();
      } catch {
        /* già distrutto */
      }
    };
  }, [archive, file, reloadKey]);

  useEffect(() => {
    if (phase !== 'ready') return;
    try {
      renditionRef.current?.themes.select(theme === 'dark' ? 'editor-dark' : 'editor-light');
    } catch {
      /* tema non ancora registrato */
    }
  }, [theme, phase]);

  return (
    <div className="book-preview">
      <div ref={hostRef} className="book-preview-host" />
      {phase === 'loading' && <div className="book-preview-note">Ricostruzione dell’EPUB…</div>}
      {phase === 'error' && (
        <div className="book-preview-note error">Anteprima non disponibile: {message}</div>
      )}
    </div>
  );
}
