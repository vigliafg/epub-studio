import { bridge } from './bridge';
import { loadArchive } from './state/sessions';
import { store } from './state/store';
import { createSession } from './state/sessions';
import type { BookRecord, DocKind } from './state/types';
import type { OpenFileResult } from './bridge';
import { EpubArchive } from './core/epub';

let counter = 0;
function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

export function docIdFor(bookId: string, kind: DocKind) {
  return `${bookId}::${kind}`;
}

/** Importa uno o più file: analisi, copertina, scheda libreria, apertura reader. */
export async function importSources(sources: OpenFileResult[]) {
  for (const source of sources) {
    const bookId = newId('book');
    const result = await store.busy(`Analisi di ${source.name}…`, async () => {
      const archive = await loadArchive(source);
      const cover = await archive.coverDataUrl();
      const meta = archive.structure.metadata;
      const record: BookRecord = {
        id: bookId,
        path: source.path,
        title: meta.title,
        author: meta.authors.join(', '),
        language: meta.language,
        cover,
        addedAt: Date.now(),
        openedAt: Date.now(),
        collections: [],
        highlights: [],
        notes: [],
        size: source.data.byteLength,
      };
      await store.addBook(record);
      const docId = docIdFor(bookId, 'reader');
      createSession(docId, bookId, archive);
      store.openDoc({ id: docId, bookId, kind: 'reader', title: meta.title });
      return record;
    });
    if (!result) continue;
    store.toast(`Aperto: ${result.title}`);
  }
}

export async function openEpub() {
  const sources = await bridge.openEpubDialog();
  if (!sources.length) return;
  await importSources(sources);
}

export async function openSample() {
  const source = await bridge.fetchSample();
  await importSources([source]);
}

/** Apre (o riporta in primo piano) un libro della libreria. */
export async function openBook(book: BookRecord, kind: DocKind = 'reader') {
  const docId = docIdFor(book.id, kind);
  const existing = store.get().docs.find((d) => d.id === docId);
  if (existing) {
    store.set({ activeDocId: docId });
    return;
  }
  const source = await bridge.openPath(book.path);
  if (!source) {
    store.toast('File non raggiungibile: riapri il libro dal disco');
    return;
  }
  const archive = await store.busy('Apertura del libro…', async () => loadArchive(source));
  if (!archive) return;
  createSession(docId, book.id, archive);
  store.openDoc({ id: docId, bookId: book.id, kind, title: book.title });
  void store.patchBook(book.id, { openedAt: Date.now() });
}

export async function saveDocument(docId: string, saveAs = false): Promise<void> {
  const { getSession } = await import('./state/sessions');
  const session = getSession(docId);
  if (!session) return;
  const data = await store.busy('Salvataggio EPUB…', () => session.archive.save());
  if (!data) return;
  const suggested = session.archive.name.endsWith('.epub')
    ? session.archive.name
    : `${session.archive.name.replace(/\.[^.]+$/, '')}.epub`;
  if (saveAs || !session.filePath || session.filePath.startsWith('web://')) {
    const path = await bridge.saveEpub(suggested, data);
    if (path) store.toast(`Salvato: ${path}`);
  } else {
    await bridge.writeBack(session.filePath, data);
    store.toast('Modifiche salvate');
  }
  session.dirty.clear();
  store.setTabDirty(docId, false);
  await session.archive.refresh();
  store.set({ status: 'Salvato' });
}

export async function saveActive(saveAs = false) {
  const { activeDocId } = store.get();
  if (activeDocId === 'library') return;
  await saveDocument(activeDocId, saveAs);
}

export function launchTool(toolId: string) {
  store.set({ toolId });
}

export function closeTool() {
  store.set({ toolId: null });
}

export async function activeArchive(): Promise<{ archive: EpubArchive; docId: string } | null> {
  const { activeDocId } = store.get();
  if (activeDocId === 'library') return null;
  const { getSession } = await import('./state/sessions');
  const session = getSession(activeDocId);
  if (!session) return null;
  return { archive: session.archive, docId: activeDocId };
}

export function activeBook(): BookRecord | null {
  const { activeDocId, docs, books } = store.get();
  const doc = docs.find((d) => d.id === activeDocId);
  if (!doc) return null;
  return books.find((b) => b.id === doc.bookId) ?? null;
}
