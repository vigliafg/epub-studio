export interface CompressionResult {
  before: number;
  after: number;
  changed: number;
  total: number;
  details: { file: string; before: number; after: number; format: string }[];
}

const MIME_BY_FORMAT: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Immagine non decodificabile'));
    };
    img.src = url;
  });
}

export function canEncodeWebp(): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return canvas.toDataURL('image/webp').startsWith('data:image/webp');
}

/**
 * Ricodifica un'immagine via Canvas.
 * `quality` è 0..1. Restituisce null se l'immagine non è gestibile (es. SVG).
 */
export async function recompressImage(
  data: Uint8Array,
  mime: string,
  quality: number,
  format: 'auto' | 'jpeg' | 'webp' = 'auto',
): Promise<{ data: Uint8Array; format: string } | null> {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) return null;
  const blob = new Blob([data.buffer as ArrayBuffer], { type: mime });
  const img = await loadImage(blob);

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let target: 'jpeg' | 'png' | 'webp' = format === 'auto' ? 'jpeg' : format;
  if (format === 'auto') {
    // PNG con trasparenza resta PNG, altrimenti JPEG (peso minore).
    target = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpeg';
    if (target === 'webp' && !canEncodeWebp()) target = 'jpeg';
  }

  if (target === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0);

  const encoded = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), MIME_BY_FORMAT[target], quality),
  );
  if (!encoded) return null;
  const buffer = new Uint8Array(await encoded.arrayBuffer());
  return { data: buffer, format: target };
}
