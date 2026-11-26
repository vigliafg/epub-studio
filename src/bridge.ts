import type { BookRecord, EngineInfo } from './state/types';
import { EMPTY_ENGINE } from './state/types';

/**
 * Livello unico verso il main process Electron.
 * In assenza del bridge (anteprima web / browser) viene usato uno shim locale:
 * apertura file via input, libreria in localStorage, nessun accesso a Calibre.
 */

const desktop = typeof window !== 'undefined' ? window.epubStudio : undefined;

export interface OpenFileResult {
  path: string;
  name: string;
  data: Uint8Array;
}

function pickFile(accept = '.epub'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

async function fileToResult(file: File): Promise<OpenFileResult> {
  const buffer = await file.arrayBuffer();
  return { path: `web://${file.name}`, name: file.name, data: new Uint8Array(buffer) };
}

const JSON_KEY = 'epub-studio-library';
const BLOB_KEY = 'epub-studio-blob:';

function readJson(): BookRecord[] {
  try {
    return JSON.parse(localStorage.getItem(JSON_KEY) || '[]');
  } catch {
    return [];
  }
}

function writeJson(books: BookRecord[]) {
  localStorage.setItem(JSON_KEY, JSON.stringify(books));
}

/**
 * In modalità web non esiste un percorso su disco: i byte del libro vengono
 * conservati in localStorage per poter riaprire il libro dopo un reload.
 * Oltre la quota disponibile il salvataggio fallisce in silenzio e il libro
 * resta apribile solo finché la scheda è viva.
 */
function persistBlob(path: string, data: Uint8Array) {
  try {
    localStorage.setItem(BLOB_KEY + path, arrayBufferToBase64(data.buffer as ArrayBuffer));
  } catch {
    /* quota superata */
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)) as unknown as number[]);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const bridge = {
  isDesktop: !!desktop,

  async info(): Promise<{ version: string; platform: string; electron: string; engine: EngineInfo }> {
    if (desktop) {
      const raw = await desktop.info();
      const status = raw.engine ?? raw.calibre;
      return {
        version: raw.version,
        platform: raw.platform,
        electron: raw.electron,
        engine: {
          available: !!status.available,
          kind: (status.kind as EngineInfo['kind']) ?? 'none',
          label: status.label ?? 'Motore integrato',
          version: status.version ?? '',
          command: status.command,
          capabilities: status.capabilities ?? EMPTY_ENGINE.capabilities,
        },
      };
    }
    return { version: '0.1.0', platform: 'web', electron: '—', engine: EMPTY_ENGINE };
  },

  async openEpubDialog(): Promise<OpenFileResult[]> {
    if (desktop) {
      const result = await desktop.openEpubDialog();
      return result.map((f) => ({ path: f.path, name: f.name, data: new Uint8Array(f.data) }));
    }
    const files = await pickFile('.epub,application/epub+zip');
    const out: OpenFileResult[] = [];
    for (const file of files) {
      const result = await fileToResult(file);
      persistBlob(result.path, result.data);
      out.push(result);
    }
    return out;
  },

  async openPath(path: string): Promise<OpenFileResult | null> {
    if (desktop) {
      const result = await desktop.readFile(path);
      return { path: result.path, name: result.name, data: new Uint8Array(result.data) };
    }
    const stored = localStorage.getItem(BLOB_KEY + path);
    if (!stored) return null;
    return { path, name: path.replace(/^web:\/\//, ''), data: base64ToBytes(stored) };
  },

  async fetchSample(): Promise<OpenFileResult> {
    const response = await fetch('sample.epub');
    if (!response.ok) throw new Error('Libro di esempio non disponibile');
    const data = new Uint8Array(await response.arrayBuffer());
    persistBlob('web://sample.epub', data);
    return { path: 'web://sample.epub', name: 'Manuale di EPUB Studio.epub', data };
  },

  async saveEpub(suggested: string, data: Uint8Array): Promise<string | null> {
    if (desktop) return desktop.saveEpubAs(suggested, data);
    downloadBlob(suggested, data, 'application/epub+zip');
    return suggested;
  },

  async saveFile(suggested: string, ext: string, data: Uint8Array): Promise<string | null> {
    if (desktop) return desktop.saveFileAs(suggested, ext, data);
    downloadBlob(suggested, data, 'application/octet-stream');
    return suggested;
  },

  async writeBack(path: string, data: Uint8Array): Promise<string | null> {
    if (desktop) {
      if (path.startsWith('web://')) return this.saveEpub(path.replace('web://', ''), data);
      return desktop.writeFile(path, data);
    }
    persistBlob(path, data);
    return path;
  },

  async pickDirectory(): Promise<string | null> {
    if (desktop) return desktop.pickDirectory();
    return null;
  },

  async showItem(path: string) {
    if (desktop) await desktop.showItem(path);
  },

  library: {
    async list(): Promise<BookRecord[]> {
      if (desktop) return desktop.library.list();
      return readJson();
    },
    async add(record: BookRecord): Promise<void> {
      if (desktop) {
        await desktop.library.add(record);
        return;
      }
      const books = readJson().filter((b) => b.id !== record.id);
      books.push(record);
      writeJson(books);
    },
    async update(id: string, patch: Partial<BookRecord>): Promise<BookRecord | null> {
      if (desktop) return desktop.library.update(id, patch);
      const books = readJson();
      const index = books.findIndex((b) => b.id === id);
      if (index < 0) return null;
      books[index] = { ...books[index], ...patch };
      writeJson(books);
      return books[index];
    },
    async remove(id: string): Promise<void> {
      if (desktop) {
        await desktop.library.remove(id);
        return;
      }
      writeJson(readJson().filter((b) => b.id !== id));
    },
  },

  calibre: {
    async status(): Promise<{
      available: boolean;
      running: boolean;
      kind: string;
      label: string;
      version: string;
      engine: string;
      command: string;
      capabilities: EngineInfo['capabilities'];
      error: string | null;
    }> {
      if (desktop) {
        const status = await desktop.calibre.status();
        return {
          available: status.available,
          running: status.running,
          kind: status.kind,
          label: status.label,
          version: status.version,
          engine: status.engine ?? status.kind,
          command: status.command ?? '',
          capabilities: status.capabilities,
          error: status.error ?? null,
        };
      }
      return {
        available: false,
        running: false,
        kind: 'none',
        label: 'non disponibile',
        version: '',
        engine: '',
        command: '',
        capabilities: EMPTY_ENGINE.capabilities,
        error: 'motore non disponibile in questa modalità',
      };
    },
    async openEditor(filePath: string) {
      if (desktop) return desktop.calibre.openEditor(filePath);
      return { ok: false, error: 'motore non disponibile in questa modalità' };
    },
    async invoke(cmd: string, args: Record<string, unknown>): Promise<unknown> {
      if (desktop) return desktop.calibre.invoke(cmd, args);
      throw new Error('Motore Calibre non disponibile in questa modalità');
    },
  },
};

function downloadBlob(name: string, data: Uint8Array, type: string) {
  const blob = new Blob([data.buffer as ArrayBuffer], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name.split('/').pop() || 'export';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadZip(name: string, data: Uint8Array) {
  downloadBlob(name, data, 'application/zip');
}
