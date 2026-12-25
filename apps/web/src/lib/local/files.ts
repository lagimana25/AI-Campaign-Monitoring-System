/** Unduhan berkas di sisi browser (tanpa backend). */
import { ApiError } from './errors.ts';

export function triggerDownload(filename: string, content: string, mediaType: string): string {
  try {
    const blob = new Blob([content], { type: mediaType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    const timer = globalThis.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // abaikan
      }
    }, 1500);
    if (timer && typeof timer === 'object' && 'unref' in timer) {
      (timer as { unref?: () => void }).unref?.();
    }
    return filename;
  } catch {
    throw new ApiError(
      0,
      'download_unavailable',
      'Browser tidak mengizinkan unduhan berkas. Periksa izin unduhan lalu coba lagi.',
    );
  }
}
