export interface TocNode {
  id: string;
  label: string;
  /** Path dell'asset risolto (es. `OEBPS/text/cap1.xhtml`). */
  href: string;
  fragment?: string;
  children: TocNode[];
}

export interface EpubMetadata {
  title: string;
  authors: string[];
  language: string;
  publisher?: string;
  description?: string;
  identifier?: string;
  date?: string;
  subjects: string[];
  coverName?: string;
}

export interface ManifestItem {
  id: string;
  href: string;
  /** Path completo nell'archivio. */
  path: string;
  mediaType: string;
  properties?: string;
}

export interface EpubStructure {
  metadata: EpubMetadata;
  manifest: ManifestItem[];
  spine: string[];
  toc: TocNode[];
  opfPath: string;
  opfDir: string;
  opfVersion: string;
  ncxPath?: string;
  navPath?: string;
  files: string[];
}

export interface CheckIssue {
  level: string;
  name: string;
  msg: string;
  fixable?: boolean;
  source?: 'calibre' | 'builtin';
}

export interface ToolResult {
  ok: boolean;
  message: string;
  detail?: string;
  outputPath?: string;
}

export type ImageFormat = 'jpeg' | 'png' | 'webp';
