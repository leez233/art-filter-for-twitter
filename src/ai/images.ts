import type { Settings } from '@/core/settings';
import type { FetchLike } from './client';

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT = 15_000;

async function toDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(s)}`;
}

async function shrink(blob: Blob, maxEdge: number, quality: number): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return blob;
  let bmp: ImageBitmap | undefined;
  try {
    bmp = await createImageBitmap(blob);
    const k = maxEdge / Math.max(bmp.width, bmp.height);
    if (k >= 1) return blob;
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await canvas.convertToBlob({ type: 'image/jpeg', quality });
  } catch {
    return blob;
  } finally {
    bmp?.close();
  }
}

/** 下载图片并转成 data URL；单张失败就跳过 */
export async function loadImages(urls: string[], ai: Settings['ai'], fetch: FetchLike, signal: AbortSignal): Promise<string[]> {
  const out = await Promise.all(urls.map(async (url) => {
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, TIMEOUT);
    try {
      const res = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: ctl.signal });
      const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
      const buf = await res.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > MAX_BYTES) return null;
      return await toDataUrl(await shrink(new Blob([buf], { type }), ai.imageMaxEdge, ai.imageQuality));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }));
  return out.filter((x) => x !== null);
}
