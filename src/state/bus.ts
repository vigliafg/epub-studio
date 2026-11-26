/** Piccoli bus per far parlare pannelli e viste senza accoppiarli. */

export interface ReaderHandler {
  navigate(href: string, fragment?: string): void;
  next(): void;
  prev(): void;
  setFlow(mode: 'single' | 'continuous' | 'facing'): void;
  setZoom(percent: number): void;
  highlight(color: 'yellow' | 'green' | 'pink' | 'blue'): void;
  addNote(): void;
  currentCfi(): string | null;
  currentChapter(): string | null;
}

export const readerBus: { handler: ReaderHandler | null } = { handler: null };

export interface EditorHandler {
  openFile(path: string): void;
  undo(): void;
  redo(): void;
  save(): void;
  togglePreview(): void;
  find(query: string, replace: string, all: boolean): number;
  rename(): void;
  addFile(): void;
  removeFile(): void;
  activeFile(): string | null;
}

export const editorBus: { handler: EditorHandler | null } = { handler: null };
