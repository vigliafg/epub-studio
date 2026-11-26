import { useSyncExternalStore } from 'react';
import type { BookRecord, DocumentTab, LeftTab, Note, Highlight, EngineInfo } from './types';
import { EMPTY_ENGINE } from './types';

export interface AppState {
  books: BookRecord[];
  docs: DocumentTab[];
  activeDocId: string | 'library';
  leftTab: LeftTab;
  leftOpen: boolean;
  toolId: string | null;
  status: string;
  busy: string | null;
  engine: EngineInfo;
  theme: 'light' | 'dark';
  viewMode: 'single' | 'continuous' | 'facing';
  zoom: number;
  selection: { text: string; cfi: string } | null;
}

const initialState: AppState = {
  books: [],
  docs: [],
  activeDocId: 'library',
  leftTab: 'bookmarks',
  leftOpen: true,
  toolId: null,
  status: 'Pronto',
  busy: null,
  engine: EMPTY_ENGINE,
  theme: 'light',
  viewMode: 'single',
  zoom: 1,
  selection: null,
};

class Store {
  private state: AppState = initialState;
  private listeners = new Set<() => void>();

  get = (): AppState => this.state;

  set = (patch: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => {
    const next = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...next };
    this.listeners.forEach((listener) => listener());
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /* ---------------------------------------------------------------- */

  toast(status: string) {
    this.set({ status });
  }

  async busy<T>(label: string, task: () => Promise<T>): Promise<T | null> {
    this.set({ busy: label });
    try {
      return await task();
    } catch (error) {
      this.set({ status: `Errore: ${(error as Error).message}` });
      // eslint-disable-next-line no-console
      console.error(error);
      return null;
    } finally {
      this.set({ busy: null });
    }
  }

  async refreshLibrary() {
    const { bridge } = await import('../bridge');
    const books = await bridge.library.list();
    this.set({ books });
  }

  async addBook(record: BookRecord) {
    const { bridge } = await import('../bridge');
    await bridge.library.add(record);
    await this.refreshLibrary();
  }

  async patchBook(id: string, patch: Partial<BookRecord>) {
    const { bridge } = await import('../bridge');
    const updated = await bridge.library.update(id, patch);
    this.set((state) => ({ books: state.books.map((b) => (b.id === id ? { ...b, ...(updated ?? patch) } : b)) }));
  }

  async removeBook(id: string) {
    const { bridge } = await import('../bridge');
    await bridge.library.remove(id);
    this.set((state) => ({
      books: state.books.filter((b) => b.id !== id),
      docs: state.docs.filter((d) => d.bookId !== id),
      activeDocId: state.docs.some((d) => d.bookId === id) ? 'library' : state.activeDocId,
    }));
  }

  openDoc(tab: DocumentTab) {
    this.set((state) => {
      const existing = state.docs.find((d) => d.bookId === tab.bookId && d.kind === tab.kind);
      if (existing) return { activeDocId: existing.id };
      return { docs: [...state.docs, tab], activeDocId: tab.id };
    });
  }

  closeDoc(id: string) {
    this.set((state) => {
      const index = state.docs.findIndex((d) => d.id === id);
      const docs = state.docs.filter((d) => d.id !== id);
      let active: string | 'library' = state.activeDocId;
      if (state.activeDocId === id) {
        const fallback = docs[index] ?? docs[index - 1];
        active = fallback ? fallback.id : 'library';
      }
      return { docs, activeDocId: active };
    });
  }

  setTabDirty(id: string, dirty: boolean) {
    this.set((state) => ({ docs: state.docs.map((d) => (d.id === id ? { ...d, dirty } : d)) }));
  }

  addHighlight(bookId: string, highlight: Highlight) {
    const book = this.state.books.find((b) => b.id === bookId);
    if (!book) return;
    const highlights = [...(book.highlights ?? []), highlight];
    void this.patchBook(bookId, { highlights });
  }

  removeHighlight(bookId: string, id: string) {
    const book = this.state.books.find((b) => b.id === bookId);
    if (!book) return;
    void this.patchBook(bookId, { highlights: (book.highlights ?? []).filter((h) => h.id !== id) });
  }

  addNote(bookId: string, note: Note) {
    const book = this.state.books.find((b) => b.id === bookId);
    if (!book) return;
    void this.patchBook(bookId, { notes: [...(book.notes ?? []), note] });
  }

  removeNote(bookId: string, id: string) {
    const book = this.state.books.find((b) => b.id === bookId);
    if (!book) return;
    void this.patchBook(bookId, { notes: (book.notes ?? []).filter((n) => n.id !== id) });
  }
}

export const store = new Store();

export function useStore<T>(selector: (state: AppState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.get()),
    () => selector(initialState),
  );
}

export function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.get, () => initialState);
}
