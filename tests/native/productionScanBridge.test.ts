import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abortNativeScan, nativeScanReceiver, requestNativeScan, supportsNativeScan, supportsScanMenu } from '../../src/shell/ui/scan/nativeScanBridge';
import { createHash, randomUUID } from 'node:crypto';

const postMessage = vi.fn();
const bytes = Buffer.from('%PDF-1.7\nFake PDF\n');
const sha256 = createHash('sha256').update(bytes).digest('hex');
beforeEach(() => {
  vi.stubGlobal('window', { webkit: { messageHandlers: { compagnonScanV1: { postMessage } } } });
  postMessage.mockReset();
});
afterEach(() => { abortNativeScan(); vi.unstubAllGlobals(); });
describe('native production scan', () => {
  it('only enables the native action when the bridge is present', () => {
    expect(supportsNativeScan()).toBe(true);
    vi.stubGlobal('window', {});
    expect(supportsNativeScan()).toBe(false);
  });
  it('anchors the system menu to the visible button and frees the session on dismissal', async () => {
    const open = vi.fn();
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600, webkit: { messageHandlers: {
      compagnonScanV1: { postMessage }, compagnonScanMenuV1: { postMessage: open },
    } } });
    expect(supportsScanMenu()).toBe(true);
    const id = randomUUID();
    const scan = requestNativeScan(id, { left: 200, bottom: 450 });
    expect(open).toHaveBeenCalledWith({ action: 'prepare', requestId: id, x: '0.25', y: '0.75' });
    expect(postMessage).not.toHaveBeenCalled();
    nativeScanReceiver.fail(id, 'Menu fermé');
    await expect(scan).rejects.toThrow('Menu fermé');
    const retry = requestNativeScan(randomUUID(), { left: -5, bottom: 601 });
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ x: '0', y: '1' }));
    abortNativeScan();
    await expect(retry).rejects.toThrow('annulée');
  });
  it('returns the exact file; rejects concurrent and stale sessions', async () => {
    const id = randomUUID();
    expect(supportsScanMenu()).toBe(false);
    const promise = requestNativeScan(id, { left: 20, bottom: 80 });
    expect(postMessage).toHaveBeenCalledWith({ action: 'prepare', requestId: id });
    await expect(requestNativeScan(randomUUID())).rejects.toThrow('occupé');
    expect(() => nativeScanReceiver.begin({ requestId: randomUUID(), size: bytes.length, pages: 2, sha256 })).toThrow('expirée');
    expect(nativeScanReceiver.begin({ requestId: id, size: bytes.length, pages: 2, sha256 })).toBe(true);
    expect(nativeScanReceiver.push(id, 0, bytes.toString('base64'))).toBe(true);
    expect(await nativeScanReceiver.finish(id)).toEqual({ requestId: id, size: bytes.length, sha256 });
    const file = await promise;
    expect(file.type).toBe('application/pdf');
    expect(Buffer.from(await file.arrayBuffer())).toEqual(bytes);
    expect(() => nativeScanReceiver.push(id, 1, bytes.toString('base64'))).toThrow('expirée');
  });
  it('cancels the request and ignores its late response', async () => {
    const id = randomUUID();
    const promise = requestNativeScan(id);
    abortNativeScan(id);
    await expect(promise).rejects.toThrow('annulée');
    expect(postMessage).toHaveBeenLastCalledWith({ action: 'cancel', requestId: id });
    expect(() => nativeScanReceiver.begin({ requestId: id, size: bytes.length, pages: 2, sha256 })).toThrow('expirée');
  });
  it('rejects invalid metadata and corrupted PDF without importing it', async () => {
    const id = randomUUID();
    const promise = requestNativeScan(id);
    expect(() => nativeScanReceiver.begin({ requestId: id, size: bytes.length, pages: 21, sha256 })).toThrow('invalide');
    nativeScanReceiver.begin({ requestId: id, size: bytes.length, pages: 2, sha256: '0'.repeat(64) });
    nativeScanReceiver.push(id, 0, bytes.toString('base64'));
    await expect(nativeScanReceiver.finish(id)).rejects.toThrow('Intégrité');
    nativeScanReceiver.fail(id, 'Intégrité incorrecte');
    await expect(promise).rejects.toThrow('Intégrité');
  });
});
