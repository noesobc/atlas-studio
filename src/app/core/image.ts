/**
 * Cover photos are resized and re-encoded in the browser before they are saved
 * with the trip in IndexedDB, so a 12 MB phone photo becomes a ~200 KB WebP.
 */

export const COVER_MAX_SIZE = 1600;
/** Larger files are refused before decoding, to keep the tab responsive. */
export const COVER_MAX_INPUT_BYTES = 25 * 1024 * 1024;

export type ImageError = 'type' | 'size' | 'read';

export class CoverImageError extends Error {
  constructor(readonly reason: ImageError) {
    super(`Cover image: ${reason}`);
  }
}

/** Scales (width, height) to fit within `max` on the longest side, never enlarging. */
export function fitWithin(width: number, height: number, max = COVER_MAX_SIZE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Rough decoded size of a data URL in bytes (for display and limits). */
export function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
}

/**
 * Reads an image file and returns it as a WebP data URL no larger than
 * COVER_MAX_SIZE px on its longest side (JPEG if the browser cannot encode WebP).
 */
export async function compressCoverImage(file: File, max = COVER_MAX_SIZE, quality = 0.82): Promise<string> {
  if (!file.type.startsWith('image/')) throw new CoverImageError('type');
  if (file.size > COVER_MAX_INPUT_BYTES) throw new CoverImageError('size');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new CoverImageError('read');
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new CoverImageError('read');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = (await toBlob(canvas, 'image/webp', quality)) ?? (await toBlob(canvas, 'image/jpeg', quality));
  if (!blob) throw new CoverImageError('read');
  // Some browsers silently fall back to PNG when WebP is unsupported: use JPEG instead.
  const encoded = blob.type === 'image/png' ? ((await toBlob(canvas, 'image/jpeg', quality)) ?? blob) : blob;
  return readAsDataUrl(encoded);
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new CoverImageError('read'));
    reader.readAsDataURL(blob);
  });
}
