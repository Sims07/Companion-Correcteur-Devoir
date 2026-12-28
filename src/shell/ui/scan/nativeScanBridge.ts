/** Versioned, request-scoped transport for the macOS shell. The browser has no handler. */
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_CHUNK = 256 * 1024;
type Meta = { requestId: string; size: number; pages: number; sha256: string };
type Pending = { id: string; meta?: Meta; parts: Uint8Array<ArrayBuffer>[]; size: number; resolve: (file: File) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
type NativeWindow = Window & {
  webkit?: { messageHandlers?: {
    compagnonScanMenuV1?: { postMessage: (body: { action: 'prepare'; requestId: string; x: string; y: string }) => void };
    compagnonScanV1?: { postMessage: (body: { action: string; requestId: string }) => void } } };
  compagnonNativeScanV1?: typeof nativeScanReceiver;
};
let pending: Pending | undefined;
const host = () => (window as NativeWindow).webkit?.messageHandlers?.compagnonScanV1;
export const supportsNativeScan = () => Boolean(host());
const menuHost = () => (window as NativeWindow).webkit?.messageHandlers?.compagnonScanMenuV1;
export const supportsScanMenu = () => Boolean(host() && menuHost());
function finishError(error: Error) {
  const request = pending;
  pending = undefined;
  if (request) {
    clearTimeout(request.timer);
    request.reject(error);
  }
}
function requireRequest(id: string) {
  if (!pending || pending.id !== id) throw new Error('Session de numérisation expirée.');
  return pending;
}
export function abortNativeScan(id?: string) {
  if (!pending || (id && pending.id !== id)) return;
  const requestId = pending.id;
  finishError(new Error('Numérisation annulée.'));
  host()?.postMessage({ action: 'cancel', requestId });
}
export function requestNativeScan(id: string, button?: Pick<DOMRect, 'left' | 'bottom'>): Promise<File> {
  if (!host() || pending) return Promise.reject(new Error('Scanner indisponible ou déjà occupé.'));
  (window as NativeWindow).compagnonNativeScanV1 = nativeScanReceiver;
  return new Promise((resolve, reject) => {
    pending = { id, parts: [], size: 0, resolve, reject, timer: setTimeout(() => abortNativeScan(id), 15 * 60_000) };
    try {
      const menu = menuHost();
      if (menu && button) {
        // Viewport fractions are independent of page zoom and Retina pixel density.
        const fraction = (value: number, extent: number) => String(Math.max(0, Math.min(1, value / extent)));
        menu.postMessage({ action: 'prepare', requestId: id,
          x: fraction(button.left, window.innerWidth), y: fraction(button.bottom, window.innerHeight) });
      } else host()?.postMessage({ action: 'prepare', requestId: id });
    }
    catch { finishError(new Error('Impossible de préparer le scanner natif.')); }
  });
}
export const nativeScanReceiver = {
  begin(meta: Meta) {
    const request = requireRequest(meta.requestId);
    if (request.meta || !Number.isInteger(meta.size) || meta.size <= 0 || meta.size > MAX_BYTES ||
      !Number.isInteger(meta.pages) || meta.pages < 1 || meta.pages > 20 || !/^[0-9a-f]{64}$/.test(meta.sha256)) {
      throw new Error('Document PDF invalide.');
    }
    request.meta = meta;
    return true;
  },
  push(id: string, index: number, encoded: string) {
    const request = requireRequest(id);
    if (!request.meta || index !== request.parts.length || typeof encoded !== 'string' || encoded.length > Math.ceil(MAX_CHUNK / 3) * 4) throw new Error('Bloc inattendu.');
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    if (!bytes.length || bytes.length > MAX_CHUNK || request.size + bytes.length > request.meta.size) throw new Error('Taille de bloc invalide.');
    request.parts.push(bytes);
    request.size += bytes.length;
    return true;
  },
  async finish(id: string) {
    const request = requireRequest(id);
    if (!request.meta || request.size !== request.meta.size) throw new Error('PDF incomplet.');
    const blob = new File(request.parts, 'scan-' + id + '.pdf', { type: 'application/pdf' });
    const data = await blob.arrayBuffer();
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), n => n.toString(16).padStart(2, '0')).join('');
    requireRequest(id);
    if (digest !== request.meta.sha256 || new TextDecoder().decode(data.slice(0, 5)) !== '%PDF-') throw new Error('Intégrité du PDF incorrecte.');
    pending = undefined;
    clearTimeout(request.timer);
    request.resolve(blob);
    return { requestId: id, sha256: digest, size: blob.size };
  },
  fail(id: string, reason: string) {
    if (pending?.id === id) finishError(new Error(reason));
  },
};
