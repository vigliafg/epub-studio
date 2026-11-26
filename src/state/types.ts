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
  highlights?: Highlight[];
  notes?: Note[];
  size?: number;
}

export interface Highlight {
  id: string;
  cfi: string;
  color: 'yellow' | 'green' | 'pink' | 'blue';
  text: string;
  chapter?: string;
  createdAt: number;
}

export interface Note {
  id: string;
  cfi: string;
  color: 'yellow' | 'green' | 'pink' | 'blue';
  text: string;
  comment: string;
  chapter?: string;
  createdAt: number;
  resolved?: boolean;
}

export type DocKind = 'reader' | 'editor';

export interface DocumentTab {
  id: string;
  bookId: string;
  kind: DocKind;
  title: string;
  dirty?: boolean;
}

export type LeftTab = 'bookmarks' | 'pages' | 'files' | 'search' | 'comments' | 'report';

export interface EngineInfo {
  available: boolean;
  kind: 'calibre' | 'bundled' | 'python' | 'none';
  label: string;
  version: string;
  command?: string;
  capabilities: {
    check: boolean;
    polish: boolean;
    convert: boolean;
    subset: boolean;
    spell: boolean;
  };
}

export const EMPTY_ENGINE: EngineInfo = {
  available: false,
  kind: 'none',
  label: 'Motore integrato',
  version: '',
  capabilities: { check: false, polish: false, convert: false, subset: false, spell: false },
};

export interface TocNode {
  id: string;
  label: string;
  href: string;
  fragment?: string;
  children: TocNode[];
}

export const LEFT_TABS: { id: LeftTab; label: string; hint: string }[] = [
  { id: 'bookmarks', label: 'Indice', hint: 'Indice del libro' },
  { id: 'pages', label: 'Pagine', hint: 'Documenti dello spine' },
  { id: 'files', label: 'File', hint: 'Contenuto dell’archivio' },
  { id: 'search', label: 'Cerca', hint: 'Ricerca nel testo' },
  { id: 'comments', label: 'Commenti', hint: 'Evidenziazioni e note' },
  { id: 'report', label: 'Report', hint: 'Statistiche e diagnostica' },
];
