import JSZip from 'jszip';
import type { EpubMetadata, EpubStructure, ManifestItem, TocNode } from './types';
import {
  basename,
  dirname,
  extname,
  isImage,
  isMarkup,
  isStyle,
  isText,
  mediaTypeFor,
  normalizePath,
  relativeHref,
  resolveHref,
  splitFragment,
  slugify,
} from './paths';
import {
  collectAssetRefs,
  collectCssRefs,
  elements,
  firstElement,
  flattenToc,
  htmlTitle,
  parseMarkup,
  parseNavDocument,
  parseNcx,
  parseOpf,
  textOf,
} from './opf';
import { recompressImage, type CompressionResult } from './images';

export interface LoadedSource {
  path?: string;
  name: string;
  data: ArrayBuffer | Uint8Array;
}

/** Copia in un ArrayBuffer indipendente (epub.js ne prende possesso). */
export function toArrayBuffer(data: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (data instanceof Uint8Array) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  return data.slice(0);
}

export interface ChapterExtractResult {
  data: Uint8Array;
  filename: string;
  files: string[];
  title: string;
}

export interface SiteExportResult {
  data: Uint8Array;
  filename: string;
  chapters: number;
}

const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;

function uuid(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Archivio EPUB in memoria con le operazioni di lettura e trasformazione. */
export class EpubArchive {
  readonly zip: JSZip;
  readonly source: LoadedSource;
  structure!: EpubStructure;
  private textCache = new Map<string, string>();
  private objectUrls: string[] = [];

  private constructor(zip: JSZip, source: LoadedSource) {
    this.zip = zip;
    this.source = source;
  }

  static async load(source: LoadedSource): Promise<EpubArchive> {
    const zip = await JSZip.loadAsync(toArrayBuffer(source.data));
    const archive = new EpubArchive(zip, source);
    await archive.parse();
    return archive;
  }

  get name(): string {
    return this.source.name;
  }

  /* ---------------------------------------------------------------- *
   * Parsing
   * ---------------------------------------------------------------- */

  private async parse() {
    if (!this.zip.file('META-INF/container.xml')) {
      throw new Error('Non è un EPUB valido: manca META-INF/container.xml');
    }
    const containerText = await this.readText('META-INF/container.xml');
    const containerDoc = parseMarkup(containerText);
    const rootfile = firstElement(containerDoc, 'rootfile');
    const opfPath = normalizePath(rootfile?.getAttribute('full-path') || 'OEBPS/content.opf');
    const opfText = await this.readText(opfPath);
    if (!opfText) throw new Error(`Non è un EPUB valido: manca ${opfPath}`);

    const parsed = parseOpf(opfText, opfPath);
    let toc: TocNode[] = [];
    if (parsed.navPath) {
      const navText = await this.readText(parsed.navPath);
      if (navText) toc = parseNavDocument(navText, parsed.navPath);
    }
    if (toc.length === 0 && parsed.ncxPath) {
      const ncxText = await this.readText(parsed.ncxPath);
      if (ncxText) toc = parseNcx(ncxText, parsed.ncxPath);
    }

    this.structure = {
      metadata: parsed.metadata,
      manifest: parsed.manifest,
      spine: parsed.spine,
      toc,
      opfPath,
      opfDir: dirname(opfPath),
      opfVersion: parsed.opfVersion,
      ncxPath: parsed.ncxPath,
      navPath: parsed.navPath,
      files: Object.keys(this.zip.files).filter((p) => !this.zip.files[p].dir),
    };
    if (this.structure.toc.length === 0) {
      // Fallback: un capitolo per ogni voce dello spine.
      this.structure.toc = this.structure.spine.map((path, index) => ({
        id: `spine-${index}`,
        label: basename(path).replace(/\.x?html?$/i, '') || `Capitolo ${index + 1}`,
        href: path,
        children: [],
      }));
    }
  }

  async refresh() {
    this.textCache.clear();
    await this.parse();
  }

  /* ---------------------------------------------------------------- *
   * Accesso ai file
   * ---------------------------------------------------------------- */

  has(path: string): boolean {
    return !!this.zip.file(normalizePath(path));
  }

  async readText(path: string): Promise<string> {
    const key = normalizePath(path);
    const cached = this.textCache.get(key);
    if (cached !== undefined) return cached;
    const file = this.zip.file(key);
    if (!file) return '';
    const text = await file.async('text');
    this.textCache.set(key, text);
    return text;
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const file = this.zip.file(normalizePath(path));
    if (!file) return new Uint8Array();
    return file.async('uint8array');
  }

  writeText(path: string, content: string) {
    const key = normalizePath(path);
    this.zip.file(key, content);
    this.textCache.set(key, content);
    this.structure.files = Array.from(new Set([...this.structure.files, key]));
  }

  writeBinary(path: string, data: Uint8Array | ArrayBuffer) {
    const key = normalizePath(path);
    this.zip.file(key, data);
    this.textCache.delete(key);
    this.structure.files = Array.from(new Set([...this.structure.files, key]));
  }

  remove(path: string) {
    const key = normalizePath(path);
    this.zip.remove(key);
    this.textCache.delete(key);
    this.structure.files = this.structure.files.filter((f) => f !== key);
  }

  /** Rinomina un file e riscrive i riferimenti che lo puntano. */
  async rename(oldPath: string, newPath: string): Promise<number> {
    const from = normalizePath(oldPath);
    const to = normalizePath(newPath);
    const data = await this.readBinary(from);
    if (!data.length) throw new Error(`File inesistente: ${from}`);
    if (this.has(to)) throw new Error(`Esiste già: ${to}`);
    this.writeBinary(to, data);
    this.remove(from);

    let touched = 0;
    for (const file of [...this.structure.files]) {
      if (!isText(file)) continue;
      const text = await this.readText(file);
      if (!text) continue;
      const oldRef = relativeHref(file, from);
      const newRef = relativeHref(file, to);
      if (!text.includes(oldRef)) continue;
      this.writeText(file, text.split(oldRef).join(newRef));
      touched += 1;
    }
    await this.refresh();
    return touched;
  }

  async save(): Promise<Uint8Array> {
    // `mimetype` deve restare il primo file, non compresso.
    const ordered: Record<string, string> = {};
    const out = new JSZip();
    const mimetype = await this.readText('mimetype');
    out.file('mimetype', mimetype || 'application/epub+zip', { compression: 'STORE' });
    for (const file of this.structure.files) {
      if (file === 'mimetype') continue;
      if (this.zip.files[file]?.dir) continue;
      ordered[file] = file;
    }
    for (const file of Object.keys(ordered)) {
      const data = await this.readBinary(file);
      out.file(file, data, { binary: true });
    }
    return out.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
      mimeType: 'application/epub+zip',
    });
  }

  /* ---------------------------------------------------------------- *
   * Copertina & asset
   * ---------------------------------------------------------------- */

  async coverDataUrl(): Promise<string | null> {
    const coverName = this.structure.metadata.coverName;
    const candidates = [
      coverName,
      ...this.structure.manifest.filter((m) => /cover/i.test(m.id) || /cover/i.test(m.href)).map((m) => m.path),
    ].filter(Boolean) as string[];
    for (const path of candidates) {
      if (!this.has(path)) continue;
      const data = await this.readBinary(path);
      if (!data.length) continue;
      return `data:${mediaTypeFor(path)};base64,${bytesToBase64(data)}`;
    }
    return null;
  }

  /** Mappa path → object URL per l'anteprima HTML nell'editor. */
  async assetUrlMap(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    for (const file of this.structure.files) {
      if (!/^(image|font|audio|video|application)\//.test(mediaTypeFor(file)) && !isImage(file)) continue;
      if (!/\.(png|jpe?g|gif|webp|svg|woff2?|ttf|otf|mp3|mp4)$/i.test(file)) continue;
      const data = await this.readBinary(file);
      if (!data.length) continue;
      const blob = new Blob([data.buffer as ArrayBuffer], { type: mediaTypeFor(file) });
      const url = URL.createObjectURL(blob);
      this.objectUrls.push(url);
      map.set(file, url);
    }
    return map;
  }

  revokeAssets() {
    this.objectUrls.forEach((url) => URL.revokeObjectURL(url));
    this.objectUrls = [];
  }

  /** HTML di anteprima con CSS risolto e immagini inline. */
  async previewHtml(path: string, assets: Map<string, string>): Promise<string> {
    const raw = await this.readText(path);
    if (!raw) return '<p style="padding:2em;font-family:sans-serif">Nessun contenuto.</p>';
    const doc = parseMarkup(raw, raw.trimStart().startsWith('<?xml') ? 'xml' : 'html');
    for (const link of elements(doc, 'link')) {
      const rel = link.getAttribute('rel') || '';
      if (!rel.includes('stylesheet')) continue;
      const href = link.getAttribute('href');
      if (!href) continue;
      const cssPath = resolveHref(path, href);
      const css = await this.readText(cssPath);
      const style = doc.createElement('style');
      style.textContent = css ? await this.inlineCss(cssPath, css, assets) : '';
      link.parentNode?.replaceChild(style, link);
    }
    for (const styleEl of elements(doc, 'style')) {
      if (styleEl.textContent) styleEl.textContent = await this.inlineCss(path, styleEl.textContent, assets);
    }
    for (const img of [...elements(doc, 'img'), ...elements(doc, 'image')]) {
      for (const attr of ['src', 'href', 'xlink:href']) {
        const value = img.getAttribute(attr);
        if (!value || /^(data:|https?:|blob:)/.test(value)) continue;
        const resolved = resolveHref(path, value);
        const url = assets.get(resolved);
        if (url) img.setAttribute(attr, url);
      }
    }
    return doc.documentElement?.outerHTML ?? raw;
  }

  private async inlineCss(cssPath: string, css: string, assets: Map<string, string>): Promise<string> {
    let out = css;
    for (const ref of collectCssRefs(css, cssPath)) {
      const url = assets.get(ref);
      if (url) out = out.split(ref).join(url);
      const relative = relativeHref(cssPath, ref);
      if (url) out = out.split(relative).join(url);
    }
    return out;
  }

  /* ---------------------------------------------------------------- *
   * Metadati
   * ---------------------------------------------------------------- */

  async setMetadata(patch: Partial<EpubMetadata>): Promise<void> {
    const xml = await this.readText(this.structure.opfPath);
    const doc = parseMarkup(xml);
    const metadata = firstElement(doc, 'metadata') ?? doc.documentElement;
    const DC = 'http://purl.org/dc/elements/1.1/';

    const setSingle = (name: string, value?: string) => {
      if (value === undefined) return;
      const existing = elements(metadata, name)[0];
      if (existing) {
        existing.textContent = value;
        return;
      }
      if (!value) return;
      const el = doc.createElementNS(DC, `dc:${name}`);
      el.textContent = value;
      metadata.appendChild(el);
    };

    const setMulti = (name: string, values?: string[]) => {
      if (!values) return;
      for (const el of elements(metadata, name)) el.parentNode?.removeChild(el);
      for (const value of values) {
        if (!value) continue;
        const el = doc.createElementNS(DC, `dc:${name}`);
        el.textContent = value;
        metadata.appendChild(el);
      }
    };

    setSingle('title', patch.title);
    setSingle('language', patch.language);
    setSingle('publisher', patch.publisher);
    setSingle('description', patch.description);
    setSingle('identifier', patch.identifier);
    setSingle('date', patch.date);
    setMulti('creator', patch.authors);
    setMulti('subject', patch.subjects);

    // dcterms:modified obbligatorio in EPUB 3
    if (this.structure.opfVersion.startsWith('3')) {
      const metas = elements(metadata, 'meta').filter((m) => m.getAttribute('property') === 'dcterms:modified');
      const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
      if (metas[0]) metas[0].textContent = stamp;
      else {
        const meta = doc.createElementNS('http://www.idpf.org/2007/opf', 'meta');
        meta.setAttribute('property', 'dcterms:modified');
        meta.textContent = stamp;
        metadata.appendChild(meta);
      }
    }

    this.writeText(this.structure.opfPath, new XMLSerializer().serializeToString(doc));
    await this.refresh();
  }

  /* ---------------------------------------------------------------- *
   * Manifest
   * ---------------------------------------------------------------- */

  async addToManifest(path: string, properties?: string): Promise<string> {
    const xml = await this.readText(this.structure.opfPath);
    if (xml.includes(`href="${relativeHref(this.structure.opfPath, path)}"`)) return 'già presente';
    const id = `res-${slugify(basename(path)).slice(0, 28)}-${Math.random().toString(36).slice(2, 6)}`;
    const props = properties ? ` properties="${properties}"` : '';
    const item = `    <item id="${id}" href="${escapeXml(
      relativeHref(this.structure.opfPath, path),
    )}" media-type="${mediaTypeFor(path)}"${props}/>\n`;
    this.writeText(this.structure.opfPath, xml.replace(/<\/manifest>/, `${item}</manifest>`));
    await this.refresh();
    return id;
  }

  async removeFromManifest(path: string): Promise<void> {
    const xml = await this.readText(this.structure.opfPath);
    const doc = parseMarkup(xml);
    const target = relativeHref(this.structure.opfPath, path);
    let removedId = '';
    for (const item of elements(doc, 'item')) {
      if (item.getAttribute('href') === target) {
        removedId = item.getAttribute('id') || '';
        item.parentNode?.removeChild(item);
      }
    }
    for (const itemref of elements(doc, 'itemref')) {
      if (itemref.getAttribute('idref') === removedId) itemref.parentNode?.removeChild(itemref);
    }
    this.writeText(this.structure.opfPath, new XMLSerializer().serializeToString(doc));
    await this.refresh();
  }

  /* ---------------------------------------------------------------- *
   * Compressione immagini
   * ---------------------------------------------------------------- */

  async compressImages(
    quality: number,
    onProgress?: (done: number, total: number, file: string) => void,
    format: 'auto' | 'jpeg' | 'webp' = 'auto',
  ): Promise<CompressionResult> {
    const targets = this.structure.files.filter((f) => isImage(f) && !/\.svg$/i.test(f));
    const result: CompressionResult = { before: 0, after: 0, changed: 0, total: targets.length, details: [] };
    for (let i = 0; i < targets.length; i += 1) {
      const file = targets[i];
      onProgress?.(i, targets.length, file);
      const data = await this.readBinary(file);
      result.before += data.length;
      try {
        const out = await recompressImage(data, mediaTypeFor(file), quality / 100, format);
        if (out && out.data.length < data.length) {
          this.writeBinary(file, out.data);
          result.after += out.data.length;
          result.changed += 1;
          result.details.push({ file, before: data.length, after: out.data.length, format: out.format });
        } else {
          result.after += data.length;
        }
      } catch {
        result.after += data.length;
      }
    }
    onProgress?.(targets.length, targets.length, '');
    await this.refresh();
    return result;
  }

  /* ---------------------------------------------------------------- *
   * Estrazione capitolo → nuovo EPUB
   * ---------------------------------------------------------------- */

  async extractChapter(tocId: string): Promise<ChapterExtractResult> {
    const all = flattenToc(this.structure.toc);
    const node = all.find((n) => n.id === tocId);
    if (!node) throw new Error('Capitolo non trovato nell’indice');

    const spineSet = this.structure.spine;
    const wanted = new Set<string>();
    const walk = (n: TocNode) => {
      if (n.href && this.has(n.href)) wanted.add(n.href);
      n.children.forEach(walk);
    };
    walk(node);
    if (wanted.size === 0) throw new Error('Il capitolo non contiene documenti');

    // Asset referenziati (ricorsivo su CSS e HTML)
    const collected = new Set<string>(wanted);
    const queue = [...wanted];
    const seenCss = new Set<string>();
    while (queue.length) {
      const file = queue.shift()!;
      if (!this.has(file)) continue;
      if (isMarkup(file)) {
        const html = await this.readText(file);
        for (const ref of collectAssetRefs(html, file)) {
          if (!this.has(ref) || collected.has(ref)) continue;
          if (isMarkup(ref) && !wanted.has(ref)) continue;
          collected.add(ref);
          if (isStyle(ref) || isMarkup(ref)) queue.push(ref);
        }
      } else if (isStyle(file) && !seenCss.has(file)) {
        seenCss.add(file);
        const css = await this.readText(file);
        for (const ref of collectCssRefs(css, file)) {
          if (!this.has(ref) || collected.has(ref)) continue;
          collected.add(ref);
          if (isStyle(ref)) queue.push(ref);
        }
      }
    }

    const htmlFiles = [...collected].filter((f) => isMarkup(f));
    const ordered = spineSet.filter((p) => htmlFiles.includes(p));
    const extraHtml = htmlFiles.filter((p) => !ordered.includes(p));
    const spineOrder = [...ordered, ...extraHtml];

    const title = node.label;
    const out = new JSZip();
    out.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
    out.file('META-INF/container.xml', CONTAINER_XML);

    const opfDir = 'OEBPS';
    const bookId = `urn:uuid:${uuid()}`;
    const manifest: string[] = [];
    const spine: string[] = [];
    const usedIds = new Map<string, string>();

    const relToOpf = (p: string) => relativeHref(`${opfDir}/content.opf`, p);
    let navPath: string | null = null;

    const addItem = (path: string, properties?: string, idPrefix = '') => {
      if (usedIds.has(path)) return usedIds.get(path)!;
      const id = `${idPrefix || 'r'}${manifest.length + 1}-${slugify(basename(path)).slice(0, 24) || 'item'}`;
      usedIds.set(path, id);
      const props = properties ? ` properties="${properties}"` : '';
      manifest.push(
        `    <item id="${id}" href="${escapeXml(relToOpf(path))}" media-type="${mediaTypeFor(path)}"${props}/>`,
      );
      return id;
    };

    for (const path of collected) {
      if (!this.has(path)) continue;
      if (path === this.structure.opfPath) continue;
      const data = await this.readBinary(path);
      out.file(path, data);
    }

    // NAV generato per il sottoalbero
    const navFile = `${opfDir}/nav.xhtml`;
    const navItems: string[] = [];
    const buildNav = (n: TocNode, depth: number): string => {
      const href = n.href ? relativeHref(navFile, n.href) + (n.fragment ? `#${n.fragment}` : '') : '';
      const label = escapeXml(n.label);
      const inner = n.children.map((c) => buildNav(c, depth + 1)).join('');
      return `<li>${href ? `<a href="${escapeXml(href)}">${label}</a>` : `<span>${label}</span>`}${
        inner ? `<ol>${inner}</ol>` : ''
      }</li>`;
    };
    navItems.push(buildNav(node, 0));
    out.file(
      navFile,
      `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escapeXml(
        this.structure.metadata.language || 'it',
      )}">
<head><title>${escapeXml(title)}</title></head>
<body><nav epub:type="toc" id="toc"><h1>${escapeXml(title)}</h1><ol>${navItems.join('')}</ol></nav></body>
</html>
`,
    );
    navPath = navFile;
    addItem(navFile, 'nav', 'nav');

    for (const path of spineOrder) {
      const id = addItem(path);
      spine.push(`    <itemref idref="${id}"/>`);
    }
    for (const path of collected) {
      if (spineOrder.includes(path) || path === navFile) continue;
      if (path === 'mimetype' || path.startsWith('META-INF/')) continue;
      if (path === this.structure.opfPath) continue;
      addItem(path);
    }

    const authors = this.structure.metadata.authors.map((a) => `    <dc:creator>${escapeXml(a)}</dc:creator>`).join('\n');
    out.file(
      `${opfDir}/content.opf`,
      `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${escapeXml(
        this.structure.metadata.language || 'it',
      )}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${bookId}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
${authors}
    <dc:language>${escapeXml(this.structure.metadata.language || 'it')}</dc:language>
    <dc:source>${escapeXml(this.structure.metadata.title)}</dc:source>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
${manifest.join('\n')}
  </manifest>
  <spine>
${spine.join('\n')}
  </spine>
</package>
`,
    );

    const data = await out.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    return {
      data,
      title,
      filename: `${slugify(this.structure.metadata.title)}-${slugify(title)}.epub`,
      files: [...collected],
    };
  }

  /* ---------------------------------------------------------------- *
   * Export sito statico (da epub2site)
   * ---------------------------------------------------------------- */

  async exportSite(): Promise<SiteExportResult> {
    const out = new JSZip();
    const spine = this.structure.spine.filter((p) => this.has(p));
    const ordered = spine.length ? spine : this.structure.files.filter((f) => isMarkup(f));
    const chapterName = (index: number, path: string) =>
      `${String(index + 1).padStart(3, '0')}-${slugify(htmlTitle('') || basename(path).replace(/\.[^.]+$/, ''))}.html`;

    const names = new Map<string, string>();
    ordered.forEach((path, index) => names.set(path, `chapters/${chapterName(index, path)}`));

    for (const file of this.structure.files) {
      if (file === 'mimetype' || file.startsWith('META-INF/') || isMarkup(file)) continue;
      if (file === this.structure.opfPath || file === this.structure.ncxPath || file === this.structure.navPath) continue;
      const data = await this.readBinary(file);
      out.file(`assets/${file}`, data);
    }

    for (let i = 0; i < ordered.length; i += 1) {
      const path = ordered[i];
      const raw = await this.readText(path);
      const isXml = raw.trimStart().startsWith('<?xml');
      const doc = parseMarkup(raw, isXml ? 'xml' : 'html');
      const target = names.get(path)!;

      for (const el of [...elements(doc, 'img'), ...elements(doc, 'image')]) {
        for (const attr of ['src', 'href', 'xlink:href']) {
          const value = el.getAttribute(attr);
          if (!value || /^(data:|https?:)/.test(value)) continue;
          const resolved = resolveHref(path, value);
          el.setAttribute(attr, `../assets/${resolved}`);
        }
      }
      for (const link of elements(doc, 'link')) {
        const href = link.getAttribute('href');
        if (!href) continue;
        const resolved = resolveHref(path, href);
        link.setAttribute('href', `../assets/${resolved}`);
      }
      for (const anchor of elements(doc, 'a')) {
        const href = anchor.getAttribute('href');
        if (!href || /^(https?:|mailto:|data:)/.test(href)) continue;
        const { path: refPath, fragment } = splitFragment(href);
        const resolved = resolveHref(path, refPath);
        const replacement = names.get(resolved);
        if (replacement) anchor.setAttribute('href', `${basename(replacement)}${fragment ? `#${fragment}` : ''}`);
      }
      const body = doc.body ? doc.body.innerHTML : doc.documentElement.innerHTML;
      const title = htmlTitle(raw) || basename(path);
      out.file(
        target,
        `<!doctype html>
<html lang="${escapeXml(this.structure.metadata.language || 'it')}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeXml(title)}</title><link rel="stylesheet" href="../assets/reader.css">
</head>
<body>
<main class="chapter">${body}</main>
<script src="../assets/reader.js"></script>
</body>
</html>
`,
      );
    }

    out.file('assets/reader.css', SITE_READER_CSS);
    out.file('assets/reader.js', SITE_READER_JS);

    const tocHtml = flattenToc(this.structure.toc)
      .map((node) => {
        const target = names.get(node.href);
        const label = escapeXml(node.label);
        return `<li style="--depth:${node.depth}">${
          target ? `<a href="${target}">${label}</a>` : `<span>${label}</span>`
        }</li>`;
      })
      .join('\n');

    out.file(
      'index.html',
      `<!doctype html>
<html lang="${escapeXml(this.structure.metadata.language || 'it')}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeXml(this.structure.metadata.title)}</title>
<link rel="stylesheet" href="assets/reader.css">
</head>
<body class="index">
<header><h1>${escapeXml(this.structure.metadata.title)}</h1><p>${escapeXml(
        this.structure.metadata.authors.join(', '),
      )}</p></header>
<nav class="toc"><ol>${tocHtml}</ol></nav>
<main class="intro"><p>${escapeXml(this.structure.metadata.description || '')}</p>
<p class="hint">${ordered.length} capitoli · sito statico generato da EPUB Studio</p></main>
</body>
</html>
`,
    );

    const data = await out.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    return { data, filename: `${slugify(this.structure.metadata.title)}-sito.zip`, chapters: ordered.length };
  }

  /* ---------------------------------------------------------------- *
   * Check integrato (fallback senza Calibre)
   * ---------------------------------------------------------------- */

  async builtinIssues(): Promise<{ level: string; name: string; msg: string; source: 'builtin' }[]> {
    const issues: { level: string; name: string; msg: string; source: 'builtin' }[] = [];
    if (!this.has('mimetype')) issues.push({ level: 'error', name: 'mimetype', msg: 'File mimetype assente', source: 'builtin' });
    else {
      const mime = (await this.readText('mimetype')).trim();
      if (mime !== 'application/epub+zip')
        issues.push({ level: 'error', name: 'mimetype', msg: `Contenuto inatteso: "${mime}"`, source: 'builtin' });
    }
    if (!this.has(this.structure.opfPath))
      issues.push({ level: 'error', name: this.structure.opfPath, msg: 'Pacchetto OPF assente', source: 'builtin' });

    for (const item of this.structure.manifest) {
      if (!this.has(item.path) && !/^https?:/.test(item.href))
        issues.push({ level: 'error', name: item.path, msg: 'File elencato nel manifest ma assente', source: 'builtin' });
    }
    const manifested = new Set(this.structure.manifest.map((m) => m.path));
    for (const file of this.structure.files) {
      if (file === 'mimetype' || file.startsWith('META-INF/') || file === this.structure.opfPath) continue;
      if (!manifested.has(file))
        issues.push({ level: 'warning', name: file, msg: 'File non dichiarato nel manifest', source: 'builtin' });
    }
    if (this.structure.spine.length === 0)
      issues.push({ level: 'error', name: this.structure.opfPath, msg: 'Spine vuoto: il libro non ha ordine di lettura', source: 'builtin' });

    for (const path of this.structure.spine) {
      if (!this.has(path)) continue;
      const html = await this.readText(path);
      for (const ref of collectAssetRefs(html, path)) {
        if (!this.has(ref))
          issues.push({ level: 'error', name: path, msg: `Riferimento rotto: ${ref}`, source: 'builtin' });
      }
    }
    if (this.structure.opfVersion.startsWith('3') && !this.structure.navPath)
      issues.push({ level: 'error', name: this.structure.opfPath, msg: 'EPUB 3 senza documento di navigazione', source: 'builtin' });
    return issues;
  }

  /** Stats per il pannello Report. */
  async stats() {
    const images = this.structure.files.filter((f) => isImage(f));
    const fonts = this.structure.files.filter((f) => /\.(woff2?|ttf|otf)$/i.test(f));
    const styles = this.structure.files.filter((f) => isStyle(f));
    let imageBytes = 0;
    for (const f of images) imageBytes += (await this.readBinary(f)).length;
    let fontBytes = 0;
    for (const f of fonts) fontBytes += (await this.readBinary(f)).length;
    return {
      files: this.structure.files.length,
      spine: this.structure.spine.length,
      manifest: this.structure.manifest.length,
      images: images.length,
      imageBytes,
      fonts: fonts.length,
      fontBytes,
      styles: styles.length,
      toc: flattenToc(this.structure.toc).length,
    };
  }

  /** Testo completo concatenato (ricerca, export, statistiche). */
  async fullText(): Promise<{ path: string; label: string; text: string }[]> {
    const out: { path: string; label: string; text: string }[] = [];
    const labels = new Map<string, string>();
    for (const node of flattenToc(this.structure.toc)) if (node.href && !labels.has(node.href)) labels.set(node.href, node.label);
    for (const path of this.structure.spine) {
      if (!this.has(path)) continue;
      const html = await this.readText(path);
      const doc = parseMarkup(html, 'html');
      const text = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
      out.push({ path, label: labels.get(path) || basename(path), text });
    }
    return out;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as unknown as number[]);
  }
  return btoa(binary);
}

const SITE_READER_CSS = `:root{--ink:#1d1d1b;--paper:#faf8f3;--muted:#6b6b63;--line:#ddd8cc;--accent:#b30b00}
*{box-sizing:border-box}
body{margin:0;font-family:Georgia,"Times New Roman",serif;color:var(--ink);background:var(--paper);line-height:1.65}
body.index{display:grid;grid-template-columns:320px 1fr;min-height:100vh}
body.index header{grid-column:1/-1;padding:32px 40px;border-bottom:1px solid var(--line)}
body.index header h1{margin:0 0 6px;font-size:24px}
body.index header p{margin:0;color:var(--muted);font-size:14px}
nav.toc{border-right:1px solid var(--line);padding:20px 16px;overflow:auto;max-height:calc(100vh - 100px)}
nav.toc ol{list-style:none;margin:0;padding:0}
nav.toc li{padding-left:calc(var(--depth) * 14px)}
nav.toc a{display:block;padding:5px 8px;color:var(--ink);text-decoration:none;font-size:14px;border-radius:4px}
nav.toc a:hover{background:#0d0d0d08;color:var(--accent)}
.intro{padding:40px;max-width:70ch}
.intro .hint{color:var(--muted);font-size:13px}
.chapter{max-width:70ch;margin:0 auto;padding:56px 28px 96px}
.chapter img{max-width:100%;height:auto}
.chapter table{border-collapse:collapse;width:100%}
.chapter td,.chapter th{border:1px solid var(--line);padding:.5em .7em}
.chapter a{color:var(--accent)}
.chapter h1,.chapter h2{line-height:1.25}
@media (prefers-color-scheme: dark){:root{--ink:#e8e5de;--paper:#151513;--muted:#9a978f;--line:#2e2e2a}
.chapter a,nav.toc a:hover{color:#e2604f}}
@media (max-width:760px){body.index{grid-template-columns:1fr}nav.toc{border-right:0;border-bottom:1px solid var(--line);max-height:none}}
@media print{body.index{display:block}nav.toc{display:none}.chapter{padding:0}}
`;

const SITE_READER_JS = `(function(){
  var key='epubstudio-site-theme';
  var saved=localStorage.getItem(key);
  if(saved==='dark'){document.documentElement.style.colorScheme='dark';}
  document.addEventListener('keydown',function(e){
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      var links=Array.prototype.slice.call(document.querySelectorAll('nav.toc a'));
      if(!links.length)return;
      var i=links.findIndex(function(a){return a.href===location.href});
      var next=links[e.key==='ArrowRight'?i+1:i-1];
      if(i>=0&&next){location.href=next.href;}
    }
  });
})();
`;
