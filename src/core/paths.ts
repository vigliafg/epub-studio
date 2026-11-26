/** Utility di path interno all'archivio EPUB (sempre separatori `/`). */

export function normalizePath(p: string): string {
  const parts: string[] = [];
  for (const raw of p.replace(/\\/g, '/').split('/')) {
    const part = raw.trim();
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

export function dirname(p: string): string {
  const n = normalizePath(p);
  const i = n.lastIndexOf('/');
  return i < 0 ? '' : n.slice(0, i);
}

export function basename(p: string): string {
  const n = normalizePath(p);
  return n.slice(n.lastIndexOf('/') + 1);
}

export function extname(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i < 0 ? '' : b.slice(i + 1).toLowerCase();
}

/** Risolve `href` relativo a `fromFile` (il file che contiene il link). */
export function resolveHref(fromFile: string, href: string): string {
  const clean = href.split('#')[0].split('?')[0];
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    /* href già decodificato o malformato */
  }
  if (!decoded) return '';
  if (decoded.startsWith('/')) return normalizePath(decoded);
  return normalizePath(`${dirname(fromFile)}/${decoded}`);
}

export function splitFragment(href: string): { path: string; fragment?: string } {
  const [path, fragment] = href.split('#');
  return { path, fragment: fragment || undefined };
}

export function relativeHref(fromFile: string, toPath: string, fragment?: string): string {
  const from = dirname(fromFile).split('/').filter(Boolean);
  const to = toPath.split('/').filter(Boolean);
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i += 1;
  const up = from.slice(i).map(() => '..');
  const down = to.slice(i);
  const rel = [...up, ...down].join('/');
  return fragment ? `${rel}#${fragment}` : rel;
}

export function mediaTypeFor(path: string): string {
  switch (extname(path)) {
    case 'xhtml':
      return 'application/xhtml+xml';
    case 'html':
    case 'htm':
      return 'application/xhtml+xml';
    case 'css':
      return 'text/css';
    case 'ncx':
      return 'application/x-dtbncx+xml';
    case 'opf':
      return 'application/oebps-package+xml';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    case 'ttf':
      return 'font/ttf';
    case 'otf':
      return 'font/otf';
    case 'woff':
      return 'font/woff';
    case 'woff2':
      return 'font/woff2';
    case 'js':
      return 'application/javascript';
    case 'mp3':
      return 'audio/mpeg';
    case 'mp4':
      return 'video/mp4';
    case 'smil':
      return 'application/smil+xml';
    default:
      return 'application/octet-stream';
  }
}

export function isImage(path: string): boolean {
  return ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(extname(path));
}

export function isText(path: string): boolean {
  return ['xhtml', 'html', 'htm', 'css', 'opf', 'ncx', 'xml', 'svg', 'js', 'txt', 'smil'].includes(extname(path));
}

export function isStyle(path: string): boolean {
  return extname(path) === 'css';
}

export function isMarkup(path: string): boolean {
  return ['xhtml', 'html', 'htm', 'svg'].includes(extname(path));
}

export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'libro';
}
