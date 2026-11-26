import { BookOpen, FolderOpen, MoreHorizontal, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { store, useStore } from '../state/store';
import { openBook, openEpub, openSample } from '../actions';
import { bridge } from '../bridge';

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function LibraryView() {
  const books = useStore((s) => s.books);
  const engine = useStore((s) => s.engine);

  return (
    <div className="library">
      <div className="library-head">
        <div>
          <h1>Libreria</h1>
          <div className="sub">
            {books.length} {books.length === 1 ? 'libro' : 'libri'} ·{' '}
            {engine.available ? `motore ${engine.label}${engine.version ? ` ${engine.version}` : ''}` : 'motore EPUB integrato'}
          </div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => void openSample()}>
            <Sparkles size={14} />
            Libro di esempio
          </button>
          <button className="btn primary" onClick={() => void openEpub()}>
            <Plus size={14} />
            Apri EPUB
          </button>
        </div>
      </div>

      {books.length === 0 ? (
        <div className="empty-state">
          <BookOpen size={34} strokeWidth={1.2} />
          <h2>Nessun libro in libreria</h2>
          <p style={{ maxWidth: 380, lineHeight: 1.6, margin: 0 }}>
            Apri un file EPUB per iniziare: viene analizzato in locale, la copertina e i metadati entrano nella libreria,
            il libro si apre nel lettore con indice, annotazioni e strumenti di editing.
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <button className="btn primary" onClick={() => void openEpub()}>
              <FolderOpen size={14} />
              Scegli un EPUB
            </button>
            <button className="btn" onClick={() => void openSample()}>
              Apri il libro di esempio
            </button>
          </div>
        </div>
      ) : (
        <div className="grid">
          {books.map((book) => (
            <div className="card" key={book.id}>
              <button className="cover" onClick={() => void openBook(book, 'reader')} title="Apri nel lettore">
                {book.cover ? (
                  <img src={book.cover} alt={`Copertina di ${book.title}`} />
                ) : (
                  <div className="placeholder">{book.title}</div>
                )}
                <span className="badge">{(book.highlights ?? []).length} annotazioni</span>
              </button>
              <div>
                <div className="title" title={book.title}>
                  {book.title}
                </div>
                <div className="author">{book.author || 'Autore sconosciuto'}</div>
              </div>
              <div className="card-actions">
                <button className="btn ghost" style={{ height: 24, padding: '0 7px' }} onClick={() => void openBook(book, 'reader')} title="Leggi">
                  <BookOpen size={13} />
                </button>
                <button className="btn ghost" style={{ height: 24, padding: '0 7px' }} onClick={() => void openBook(book, 'editor')} title="Modifica">
                  <Pencil size={13} />
                </button>
                <button
                  className="btn ghost"
                  style={{ height: 24, padding: '0 7px' }}
                  onClick={() => void bridge.showItem(book.path)}
                  title="Mostra nel file system"
                >
                  <FolderOpen size={13} />
                </button>
                <button
                  className="btn ghost"
                  style={{ height: 24, padding: '0 7px', marginLeft: 'auto' }}
                  onClick={() => {
                    if (window.confirm(`Rimuovere "${book.title}" dalla libreria?\nIl file non viene cancellato.`)) {
                      void store.removeBook(book.id);
                    }
                  }}
                  title="Rimuovi dalla libreria"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="chip">{book.language || 'lingua n/d'}</span>
                <span className="chip">{formatDate(book.addedAt)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export { MoreHorizontal };
