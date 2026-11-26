import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import { Library } from './library';

const isDev = !!process.env.VITE_DEV_SERVER_URL;
let win: BrowserWindow | null = null;

/* ------------------------------------------------------------------ *
 * Motore ebook (Calibre di sistema oppure runtime distribuito)
 * ------------------------------------------------------------------ */

export type EngineKind = 'calibre' | 'bundled' | 'python';

interface EngineSpec {
  kind: EngineKind;
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  label: string;
}

const PLATFORM_KEY = `${process.platform === 'win32' ? 'win32' : process.platform}-${process.arch}`;

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** Percorso del runtime Python distribuito con l'applicazione. */
function runtimeRoot(): { python: string; site: string } {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'sidecar', 'runtime', PLATFORM_KEY)
    : path.join(app.getAppPath(), 'sidecar', 'runtime', PLATFORM_KEY);
  return {
    python: process.platform === 'win32' ? path.join(base, 'python', 'python.exe') : path.join(base, 'python', 'bin', 'python3'),
    site: path.join(base, 'site-packages'),
  };
}

function bridgeScript(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'sidecar', 'bridge.py')
    : path.join(app.getAppPath(), 'sidecar', 'bridge.py');
}

async function findOnPath(name: string): Promise<string | null> {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, exe);
    if (await exists(candidate)) return candidate;
  }
  const extra = [
    '/usr/bin',
    '/usr/local/bin',
    '/Applications/calibre.app/Contents/MacOS',
    'C:\\Program Files\\Calibre2',
    'C:\\Program Files (x86)\\Calibre2',
  ];
  for (const dir of extra) {
    const candidate = path.join(dir, exe);
    if (await exists(candidate)) return candidate;
  }
  return null;
}

/**
 * Ordine di scelta:
 *  1. Calibre installato (motore completo: check book, politura, CLI)
 *  2. runtime Python distribuito con l'app (nessuna dipendenza esterna)
 *  3. python3 di sistema con ebook-convert già installato
 */
async function resolveEngine(): Promise<EngineSpec | null> {
  const script = bridgeScript();
  if (!(await exists(script))) return null;

  const calibreDebug = await findOnPath('calibre-debug');
  if (calibreDebug) {
    return { kind: 'calibre', command: calibreDebug, args: ['-e', script], env: process.env, label: 'Calibre' };
  }

  const runtime = runtimeRoot();
  if (await exists(runtime.python)) {
    return {
      kind: 'bundled',
      command: runtime.python,
      args: ['-u', script],
      env: { ...process.env, PYTHONPATH: runtime.site, PYTHONDONTWRITEBYTECODE: '1' },
      label: 'runtime distribuito',
    };
  }

  const python = (await findOnPath('python3')) || (await findOnPath('python'));
  if (python) {
    return { kind: 'python', command: python, args: ['-u', script], env: process.env, label: 'Python di sistema' };
  }
  return null;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

class EngineBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, Pending>();
  private seq = 1;
  private buffer = '';
  private starting: Promise<void> | null = null;
  private spec: EngineSpec | null = null;
  private startError = '';
  info: Record<string, unknown> = {};

  async detect(): Promise<EngineSpec | null> {
    if (this.spec) return this.spec;
    this.spec = await resolveEngine();
    return this.spec;
  }

  async start(): Promise<void> {
    if (this.proc) return;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const spec = await this.detect();
      if (!spec) {
        this.startError = 'nessun motore ebook disponibile (Calibre o runtime distribuito)';
        throw new Error(this.startError);
      }
      const proc = spawn(spec.command, spec.args, { stdio: ['pipe', 'pipe', 'pipe'], env: spec.env });
      this.proc = proc;
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (chunk: string) => this.onData(chunk));
      proc.stderr.setEncoding('utf8');
      proc.stderr.on('data', (chunk: string) => {
        const text = chunk.trim();
        // Il motore di conversione scrive l'avanzamento su stderr: niente rumore.
        if (text && !/QVulkan|GPU vendor|QStandardPaths|Fontconfig|\d+%/.test(text)) console.warn('[engine]', text);
      });
      proc.on('error', (error) => {
        this.startError = error.message;
      });
      proc.on('exit', () => {
        this.proc = null;
        for (const [, pending] of this.pending) pending.reject(new Error('motore terminato'));
        this.pending.clear();
      });
      const ping = (await this.call('ping', {})) as Record<string, unknown>;
      this.info = { ...ping, transport: spec.kind };
    })().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private onData(chunk: string) {
    this.buffer += chunk;
    let index: number;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line.startsWith('{')) continue;
      let message: { id?: number; ok?: boolean; result?: unknown; error?: string };
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof message.id !== 'number') continue;
      const pending = this.pending.get(message.id);
      if (!pending) continue;
      this.pending.delete(message.id);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(message.error || 'errore del motore'));
    }
  }

  async call(cmd: string, args: Record<string, unknown>): Promise<unknown> {
    await this.start();
    if (!this.proc) throw new Error(this.startError || 'motore non disponibile');
    const id = this.seq++;
    const payload = JSON.stringify({ id, cmd, args }) + '\n';
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc!.stdin.write(payload);
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`timeout su ${cmd}`));
      }, 180_000);
    });
  }

  async status() {
    const spec = await this.detect();
    return {
      available: !!spec,
      running: this.proc !== null,
      kind: spec?.kind ?? 'none',
      label: spec?.label ?? 'non disponibile',
      version: String(this.info.version ?? ''),
      calibreVersion: String(this.info.calibre_version ?? ''),
      engine: String(this.info.engine ?? ''),
      command: spec?.command ?? '',
      capabilities: {
        check: !!this.info.check,
        polish: !!this.info.polish,
        convert: !!this.info.convert,
        subset: !!this.info.subset,
        spell: !!this.info.spell,
      },
      error: this.startError || null,
    };
  }

  stop() {
    this.proc?.kill();
    this.proc = null;
  }
}

const engine = new EngineBridge();
let library: Library;

/* ------------------------------------------------------------------ *
 * Finestra
 * ------------------------------------------------------------------ */

function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#f2f2f2',
    title: 'EPUB Studio',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
    },
  });

  if (isDev) void win.loadURL(process.env.VITE_DEV_SERVER_URL!);
  else void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('closed', () => {
    win = null;
  });
}

app.whenReady().then(async () => {
  library = await Library.open(app.getPath('userData'));
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => engine.stop());

/* ------------------------------------------------------------------ *
 * IPC
 * ------------------------------------------------------------------ */

function registerIpc() {
  ipcMain.handle('app:info', async () => {
    const status = await engine.status().catch(() => ({
      available: false,
      running: false,
      kind: 'none',
      label: 'non disponibile',
      version: '',
    }));
    return {
      version: app.getVersion(),
      platform: process.platform,
      electron: process.versions.electron,
      engine: status,
      calibre: status,
    };
  });

  ipcMain.handle('dialog:openEpub', async () => {
    const result = await dialog.showOpenDialog(win!, {
      title: 'Apri EPUB',
      filters: [{ name: 'EPUB', extensions: ['epub'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (result.canceled) return [];
    const files: { path: string; name: string; data: Uint8Array }[] = [];
    for (const filePath of result.filePaths) {
      files.push({ path: filePath, name: path.basename(filePath), data: await fs.readFile(filePath) });
    }
    return files;
  });

  ipcMain.handle('file:read', async (_event, filePath: string) => {
    const buffer = await fs.readFile(filePath);
    return { path: filePath, name: path.basename(filePath), data: new Uint8Array(buffer) };
  });

  ipcMain.handle('file:write', async (_event, filePath: string, data: Uint8Array) => {
    await fs.writeFile(filePath, Buffer.from(data));
    return filePath;
  });

  ipcMain.handle('dialog:saveEpub', async (_event, suggested: string, data: Uint8Array) => {
    const result = await dialog.showSaveDialog(win!, {
      title: 'Salva EPUB',
      defaultPath: suggested,
      filters: [{ name: 'EPUB', extensions: ['epub'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await fs.writeFile(result.filePath, Buffer.from(data));
    return result.filePath;
  });

  ipcMain.handle('dialog:saveFile', async (_event, suggested: string, ext: string, data: Uint8Array) => {
    const result = await dialog.showSaveDialog(win!, {
      title: 'Esporta',
      defaultPath: suggested,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (result.canceled || !result.filePath) return null;
    await fs.writeFile(result.filePath, Buffer.from(data));
    return result.filePath;
  });

  ipcMain.handle('dialog:pickDirectory', async () => {
    const result = await dialog.showOpenDialog(win!, {
      title: 'Scegli cartella',
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('shell:showItem', (_event, target: string) => shell.showItemInFolder(target));

  ipcMain.handle('library:list', () => library.list());
  ipcMain.handle('library:add', (_event, record) => library.upsert(record));
  ipcMain.handle('library:update', (_event, id: string, patch) => library.patch(id, patch));
  ipcMain.handle('library:remove', (_event, id: string) => library.remove(id));

  const status = async () => {
    try {
      await engine.start();
    } catch {
      /* lo stato riporta l'errore */
    }
    return engine.status();
  };

  ipcMain.handle('engine:status', status);
  ipcMain.handle('calibre:status', status);
  ipcMain.handle('engine:invoke', (_event, cmd: string, args: Record<string, unknown>) => engine.call(cmd, args));
  ipcMain.handle('calibre:invoke', (_event, cmd: string, args: Record<string, unknown>) => engine.call(cmd, args));

  /** Apre l'editor di Calibre su un file, se Calibre è installato. */
  ipcMain.handle('calibre:openEditor', async (_event, filePath: string) => {
    const spec = await engine.detect();
    if (!spec) return { ok: false, error: 'motore non disponibile' };
    const editor =
      (await findOnPath('ebook-edit')) ||
      path.join(path.dirname(spec.command), process.platform === 'win32' ? 'ebook-edit.exe' : 'ebook-edit');
    if (!(await exists(editor))) return { ok: false, error: 'editor di Calibre non trovato' };
    spawn(editor, [filePath], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, editor };
  });
}

export { engine };
