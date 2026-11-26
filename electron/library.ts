import path from 'node:path';
import fs from 'node:fs/promises';

export interface BookRecord {
  id: string;
  path: string;
  title: string;
  author: string;
  language?: string;
  cover?: string | null;
  addedAt: number;
  openedAt?: number;
  collections?: string[];
  lastCfi?: string | null;
  spineHref?: string | null;
  highlights?: unknown[];
  notes?: unknown[];
  size?: number;
}

interface Driver {
  list(): Promise<BookRecord[]>;
  put(rec: BookRecord): Promise<void>;
  patch(id: string, patch: Partial<BookRecord>): Promise<BookRecord | null>;
  remove(id: string): Promise<void>;
}

/**
 * Library persistence.
 * Uses SQLite when the runtime exposes node:sqlite (Electron >= 32 with Node 22),
 * otherwise an atomically-written JSON document in userData. Same interface.
 */
class SqliteDriver implements Driver {
  private db: any;
  constructor(db: any) {
    this.db = db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL,
      title TEXT,
      author TEXT,
      language TEXT,
      cover TEXT,
      addedAt INTEGER,
      openedAt INTEGER,
      collections TEXT,
      lastCfi TEXT,
      spineHref TEXT,
      highlights TEXT,
      notes TEXT,
      size INTEGER
    )`);
  }
  async list(): Promise<BookRecord[]> {
    const rows = this.db.prepare('SELECT * FROM books ORDER BY addedAt DESC').all();
    return rows.map((r: any) => ({
      ...r,
      collections: safeJson(r.collections, []),
      highlights: safeJson(r.highlights, []),
      notes: safeJson(r.notes, []),
    }));
  }
  async put(rec: BookRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO books (id,path,title,author,language,cover,addedAt,openedAt,collections,lastCfi,spineHref,highlights,notes,size)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        rec.id, rec.path, rec.title, rec.author, rec.language ?? null, rec.cover ?? null, rec.addedAt,
        rec.openedAt ?? null, JSON.stringify(rec.collections ?? []), rec.lastCfi ?? null,
        rec.spineHref ?? null, JSON.stringify(rec.highlights ?? []), JSON.stringify(rec.notes ?? []), rec.size ?? null,
      );
  }
  async patch(id: string, patch: Partial<BookRecord>): Promise<BookRecord | null> {
    const current = (await this.list()).find((b) => b.id === id);
    if (!current) return null;
    const next = { ...current, ...patch };
    await this.put(next);
    return next;
  }
  async remove(id: string): Promise<void> {
    this.db.prepare('DELETE FROM books WHERE id = ?').run(id);
  }
}

class JsonDriver implements Driver {
  private file: string;
  private data: BookRecord[] = [];
  private writing: Promise<void> = Promise.resolve();

  constructor(dir: string) {
    this.file = path.join(dir, 'library.json');
  }
  async init() {
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      this.data = Array.isArray(parsed) ? parsed : []; 
    } catch {
      this.data = [];
    }
  }
  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writing = this.writing.then(async () => {
      const tmp = `${this.file}.tmp`;
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, this.file);
    });
    return this.writing;
  }
  async list() {
    return [...this.data].sort((a, b) => b.addedAt - a.addedAt);
  }
  async put(rec: BookRecord) {
    const i = this.data.findIndex((b) => b.id === rec.id);
    if (i >= 0) this.data[i] = { ...this.data[i], ...rec };
    else this.data.push(rec);
    await this.persist();
  }
  async patch(id: string, patch: Partial<BookRecord>) {
    const i = this.data.findIndex((b) => b.id === id);
    if (i < 0) return null;
    this.data[i] = { ...this.data[i], ...patch };
    await this.persist();
    return this.data[i];
  }
  async remove(id: string) {
    this.data = this.data.filter((b) => b.id !== id);
    await this.persist();
  }
}

function safeJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/**
 * Migrazione al primo avvio con node:sqlite: la versione precedente salvava la
 * libreria in library.json. I record assenti dal database vengono importati,
 * poi il file viene rinominato così l'import avviene una sola volta e resta
 * come backup.
 */
async function migrateLegacyJson(library: Library, dir: string): Promise<void> {
  const jsonPath = path.join(dir, 'library.json');
  let raw: string;
  try {
    raw = await fs.readFile(jsonPath, 'utf8');
  } catch {
    return;
  }
  let records: BookRecord[] = [];
  try {
    const parsed = JSON.parse(raw);
    records = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.books) ? parsed.books : [];
  } catch {
    return; // file illeggibile: non lo si tocca
  }
  const existing = new Set((await library.list()).map((book) => book.id));
  for (const record of records) {
    if (record?.id && !existing.has(record.id)) await library.upsert(record);
  }
  await fs.rename(jsonPath, `${jsonPath}.migrated`).catch(() => undefined);
}

export class Library {
  private driver: Driver;
  readonly backend: 'sqlite' | 'json';

  private constructor(driver: Driver, backend: 'sqlite' | 'json') {
    this.driver = driver;
    this.backend = backend;
  }

  static async open(dir: string): Promise<Library> {
    try {
      // node:sqlite is available in newer Node/Electron runtimes.
      const sqlite = require('node:sqlite') as { DatabaseSync: new (p: string) => any };
      const db = new sqlite.DatabaseSync(path.join(dir, 'library.db'));
      const library = new Library(new SqliteDriver(db), 'sqlite');
      await migrateLegacyJson(library, dir);
      return library;
    } catch {
      const json = new JsonDriver(dir);
      await json.init();
      return new Library(json, 'json');
    }
  }

  list() {
    return this.driver.list();
  }
  upsert(rec: BookRecord) {
    return this.driver.put(rec);
  }
  patch(id: string, patch: Partial<BookRecord>) {
    return this.driver.patch(id, patch);
  }
  remove(id: string) {
    return this.driver.remove(id);
  }
}
