import type { EpubMetadata, ManifestItem, TocNode } from './types';
import { basename, dirname, normalizePath, resolveHref, splitFragment } from './paths';

/** DOMParser tollerante: XML quando possibile, HTML come ripiego. */
export function parseMarkup(text: string, kind: 'xml' | 'html' = 'xml'): Document {
  try {
    const doc = new DOMParser().parseFromString(text, kind === 'xml' ? 'application/xml' : 'text/html');
    if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('parsererror');
    return doc;
  } catch {
    return new DOMParser().parseFromString(text, 'text/html');
  }
}

/** Elementi per nome locale, indipendente dal namespace (OPF/Nav/NCX). */
export function elements(doc: Document | Element, localName: string): Element[] {
  const anyNs = Array.from((doc as Document).getElementsByTagNameNS?.('*', localName) ?? []);
  const plain = Array.from((doc as Document).getElementsByTagName?.(localName) ?? []);
  const seen = new Set<Element>();
  const out: Element[] = [];
  for (const el of [...anyNs, ...plain]) {
    if (!seen.has(el)) {
      seen.add(el);
      out.push(el);
    }
  }
  return out;
}

export function firstElement(doc: Document | Element, localName: string): Element | null {
  return elements(doc, localName)[0] ?? null;
}

export function textOf(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ *
 * OPF
 * ------------------------------------------------------------------ */

export interface ParsedOpf {
  metadata: EpubMetadata;
  manifest: ManifestItem[];
  spine: string[];
  spineFragment: { idref: string; linear: boolean; properties?: string }[];
  opfVersion: string;
  ncxId?: string;
  navPath?: string;
  ncxPath?: string;
}

export function parseOpf(xml: string, opfPath: string): ParsedOpf {
  const doc = parseMarkup(xml);
  const opfDir = dirname(opfPath);
  const pkg = firstElement(doc, 'package');
  const opfVersion = pkg?.getAttribute('version') || '2.0';

  const metadataEl = firstElement(doc, 'metadata');
  const md = (name: string): string => textOf(firstElement(metadataEl ?? doc, name));
  const mdAll = (name: string): string[] =>
    elements(metadataEl ?? doc, name).map((el) => textOf(el)).filter(Boolean);

  const manifest: ManifestItem[] = elements(doc, 'item')
    .filter((el) => el.parentElement?.localName === 'manifest' || el.closest?.('manifest') !== null)
    .map((el, index) => {
      const href = el.getAttribute('href') ?? '';
      const path = href ? normalizePath(`${opfDir}/${href}`) : '';
      return {
        id: el.getAttribute('id') || `item${index}`,
        href,
        path,
        mediaType: el.getAttribute('media-type') || '',
        properties: el.getAttribute('properties') || undefined,
      };
    })
    .filter((it) => it.path);

  const spineEl = firstElement(doc, 'spine');
  const spineFragment = elements(spineEl ?? doc, 'itemref').map((el) => ({
    idref: el.getAttribute('idref') || '',
    linear: (el.getAttribute('linear') || 'yes') !== 'no',
    properties: el.getAttribute('properties') || undefined,
  }));

  const byId = new Map(manifest.map((m) => [m.id, m]));
  const spine = spineFragment.map((s) => byId.get(s.idref)?.path ?? '').filter(Boolean);

  const coverMeta = elements(metadataEl ?? doc, 'meta').find((m) => m.getAttribute('name') === 'cover');
  const coverId = coverMeta?.getAttribute('content') ?? '';
  const coverItem =
    manifest.find((m) => (m.properties || '').split(/\s+/).includes('cover-image')) ||
    (coverId ? byId.get(coverId) : undefined);

  return {
    metadata: {
      title: md('title') || 'Senza titolo',
      authors: mdAll('creator'),
      language: md('language') || 'it',
      publisher: md('publisher') || undefined,
      description: md('description') || undefined,
      identifier: md('identifier') || undefined,
      date: md('date') || undefined,
      subjects: mdAll('subject'),
      coverName: coverItem?.path,
    },
    manifest,
    spine,
    spineFragment,
    opfVersion,
    ncxId: spineEl?.getAttribute('toc') || undefined,
    navPath: manifest.find((m) => (m.properties || '').split(/\s+/).includes('nav'))?.path,
    ncxPath: manifest.find((m) => m.mediaType === 'application/x-dtbncx+xml')?.path,
  };
}

/* ------------------------------------------------------------------ *
 * TOC — EPUB3 nav + EPUB2 NCX
 * ------------------------------------------------------------------ */

export function parseNavDocument(xml: string, navPath: string): TocNode[] {
  const doc = parseMarkup(xml);
  const navs = elements(doc, 'nav');
  const tocNav =
    navs.find((n) => (n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '') === 'toc') ||
    navs[0];
  if (!tocNav) return [];
  const list = firstElement(tocNav, 'ol');
  if (!list) return [];
  return parseOl(list, navPath, 'nav');
}

function parseOl(ol: Element, basePath: string, prefix: string, depth = 0): TocNode[] {
  const out: TocNode[] = [];
  const items = Array.from(ol.children).filter((c) => c.localName === 'li');
  items.forEach((li, index) => {
    const anchor = Array.from(li.children).find((c) => c.localName === 'a');
    if (!anchor) return;
    const href = anchor.getAttribute('href') || '';
    const { path, fragment } = splitFragment(href);
    const sub = Array.from(li.children).find((c) => c.localName === 'ol');
    out.push({
      id: `${prefix}-${depth}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      label: textOf(anchor) || `Sezione ${index + 1}`,
      href: resolveHref(basePath, path),
      fragment,
      children: sub ? parseOl(sub, basePath, prefix, depth + 1) : [],
    });
  });
  return out;
}

export function parseNcx(xml: string, ncxPath: string): TocNode[] {
  const doc = parseMarkup(xml);
  const navMap = firstElement(doc, 'navMap');
  if (!navMap) return [];
  const walk = (parent: Element, depth: number): TocNode[] =>
    elements(parent, 'navPoint')
      .filter((np) => np.parentElement === parent)
      .map((np, index) => {
        const label = textOf(firstElement(np, 'text'));
        const src = firstElement(np, 'content')?.getAttribute('src') || '';
        const { path, fragment } = splitFragment(src);
        return {
          id: `ncx-${depth}-${index}`,
          label: label || `Sezione ${index + 1}`,
          href: resolveHref(ncxPath, path),
          fragment,
          children: walk(np, depth + 1),
        } as TocNode;
      });
  return walk(navMap, 0);
}

export function flattenToc(nodes: TocNode[], depth = 0): (TocNode & { depth: number })[] {
  return nodes.flatMap((n) => [{ ...n, depth }, ...flattenToc(n.children, depth + 1)]);
}

export function findTocNode(nodes: TocNode[], id: string): TocNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const found = findTocNode(n.children, id);
    if (found) return found;
  }
  return null;
}

/** Tutti gli href di un nodo e dei suoi discendenti, in ordine. */
export function collectSubtreeHrefs(node: TocNode): { href: string; fragment?: string }[] {
  const out: { href: string; fragment?: string }[] = [];
  const walk = (n: TocNode) => {
    if (n.href) out.push({ href: n.href, fragment: n.fragment });
    n.children.forEach(walk);
  };
  walk(node);
  return out;
}

/* ------------------------------------------------------------------ *
 * HTML
 * ------------------------------------------------------------------ */

const ASSET_ATTRS: [string, string][] = [
  ['img', 'src'],
  ['image', 'href'],
  ['image', 'xlink:href'],
  ['source', 'src'],
  ['video', 'src'],
  ['video', 'poster'],
  ['audio', 'src'],
  ['track', 'src'],
  ['object', 'data'],
  ['embed', 'src'],
  ['script', 'src'],
];

/** Asset referenziati da un documento HTML/SVG. */
export function collectAssetRefs(html: string, filePath: string): string[] {
  const doc = parseMarkup(html, 'html');
  const refs = new Set<string>();
  for (const [tag, attr] of ASSET_ATTRS) {
    for (const el of elements(doc, tag)) {
      const value = el.getAttribute(attr);
      if (value && !/^(data:|https?:|blob:|#|javascript:)/i.test(value)) {
        const resolved = resolveHref(filePath, value);
        if (resolved) refs.add(resolved);
      }
    }
  }
  for (const link of elements(doc, 'link')) {
    const href = link.getAttribute('href');
    if (href && !/^(data:|https?:)/i.test(href)) {
      const resolved = resolveHref(filePath, href);
      if (resolved) refs.add(resolved);
    }
  }
  return Array.from(refs);
}

/** Asset (e @import) referenziati da un foglio di stile. */
export function collectCssRefs(css: string, cssPath: string): string[] {
  const refs = new Set<string>();
  const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)|@import\s+(?:url\()?\s*(['"])([^'"]+)\3/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    const raw = m[2] || m[4];
    if (!raw || /^(data:|https?:|#)/i.test(raw)) continue;
    const resolved = resolveHref(cssPath, raw);
    if (resolved) refs.add(resolved);
  }
  return Array.from(refs);
}

export interface HtmlStats {
  words: number;
  images: number;
  tables: number;
  links: number;
  headings: number;
}

export function htmlStats(html: string): HtmlStats {
  const doc = parseMarkup(html, 'html');
  const body = firstElement(doc, 'body') ?? doc.body;
  const text = (body?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return {
    words: text ? text.split(' ').filter(Boolean).length : 0,
    images: elements(doc, 'img').length,
    tables: elements(doc, 'table').length,
    links: elements(doc, 'a').length,
    headings: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].reduce((acc, h) => acc + elements(doc, h).length, 0),
  };
}

export function htmlTitle(html: string): string {
  const doc = parseMarkup(html, 'html');
  const h1 = firstElement(doc, 'h1');
  if (h1 && textOf(h1)) return textOf(h1);
  const title = firstElement(doc, 'title');
  if (title && textOf(title)) return textOf(title);
  return '';
}

export { basename };
