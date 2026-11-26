/// <reference types="vite/client" />

import type { BookRecord } from './state/types';

export interface EngineCapabilities {
  check: boolean;
  polish: boolean;
  convert: boolean;
  subset: boolean;
  spell: boolean;
}

export interface EngineStatus {
  available: boolean;
  running: boolean;
  kind: 'calibre' | 'bundled' | 'python' | 'none';
  label: string;
  version: string;
  calibreVersion?: string;
  engine?: string;
  command?: string;
  capabilities: EngineCapabilities;
  error?: string | null;
}

export interface EpubStudioApi {
  isDesktop: boolean;
  info(): Promise<{
    version: string;
    platform: string;
    electron: string;
    engine: EngineStatus;
    calibre: EngineStatus;
  }>;
  openEpubDialog(): Promise<{ path: string; name: string; data: Uint8Array }[]>;
  readFile(p: string): Promise<{ path: string; name: string; data: Uint8Array }>;
  writeFile(p: string, data: Uint8Array): Promise<string>;
  saveEpubAs(suggested: string, data: Uint8Array): Promise<string | null>;
  saveFileAs(suggested: string, ext: string, data: Uint8Array): Promise<string | null>;
  pickDirectory(): Promise<string | null>;
  showItem(p: string): Promise<void>;
  library: {
    list(): Promise<BookRecord[]>;
    add(record: BookRecord): Promise<void>;
    update(id: string, patch: Partial<BookRecord>): Promise<BookRecord | null>;
    remove(id: string): Promise<void>;
  };
  calibre: {
    status(): Promise<EngineStatus>;
    invoke(cmd: string, args: Record<string, unknown>): Promise<unknown>;
    openEditor(filePath: string): Promise<{ ok: boolean; error?: string; editor?: string }>;
  };
}

declare global {
  interface Window {
    epubStudio?: EpubStudioApi;
  }
}

export {};
