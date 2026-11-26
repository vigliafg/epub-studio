import { EpubArchive } from '../core/epub';
import type { LoadedSource } from '../core/epub';

export interface Session {
  archive: EpubArchive;
  bookId: string;
  docId: string;
  dirty: Set<string>;
  filePath: string;
}

const sessions = new Map<string, Session>();

export function createSession(docId: string, bookId: string, archive: EpubArchive): Session {
  const session: Session = { archive, bookId, docId, dirty: new Set(), filePath: archive.source.path ?? '' };
  sessions.set(docId, session);
  return session;
}

export function getSession(docId: string): Session | undefined {
  return sessions.get(docId);
}

export function dropSession(docId: string) {
  const session = sessions.get(docId);
  session?.archive.revokeAssets();
  sessions.delete(docId);
}

export async function loadArchive(source: LoadedSource): Promise<EpubArchive> {
  return EpubArchive.load(source);
}
