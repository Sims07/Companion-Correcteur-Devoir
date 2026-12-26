import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScanBatchRelay } from '../../src/evaluation/ports/scanBatch.ts';
import { beginScanBatch, getScanBatchState, importScanBatch, stopScanBatch } from '../../src/shell/ui/scan/scanBatchTask.ts';
const connection = { origin: 'https://test.local:9443', token: 'test-secret' };
const pairing = { id: 'a', phoneUrl: 'https://test.local:9443/batch#a.b', qrSvg: '<svg/>', expiresInSeconds: 900 };
const file = { name: 'Copie.pdf', mime: 'application/pdf', size: 2 };
function makeRelay() {
  return { pair: vi.fn(async () => pairing), status: vi.fn(async () => ({files:[file,file],finished:true})),
    receive: vi.fn(async () => new Blob(['ab'],{type:'application/pdf'})), close: vi.fn(async () => undefined) } satisfies ScanBatchRelay;
}
afterEach(stopScanBatch);
describe('phone batch transfer', () => {
  it('receives all PDFs, binds them to the selected assignment and cleans up after successful import only', async () => {
    const relay = makeRelay();
    await beginScanBatch(relay, connection, 'devoir-a', 'Biologie');
    expect(getScanBatchState().phase).toBe('ready');
    expect(relay.close).not.toHaveBeenCalled();
    const importFiles = vi.fn(async (files: File[]) => { expect(files).toHaveLength(2); expect(files[0].name).toBe('Copie.pdf'); return true; });
    await importScanBatch('devoir-b', importFiles);
    expect(importFiles).not.toHaveBeenCalled();
    await Promise.all([importScanBatch('devoir-a', importFiles), importScanBatch('devoir-a', importFiles)]);
    expect(importFiles).toHaveBeenCalledTimes(1);
    expect(relay.close).toHaveBeenCalledTimes(1);
    expect(getScanBatchState()).toMatchObject({phase:'success',count:2});
  });
  it('ignores double starts and closes a pairing returned after cancellation', async () => {
    const relay = makeRelay();
    let complete!: (value: typeof pairing) => void;
    relay.pair.mockImplementation(() => new Promise(resolve => { complete=resolve; }));
    const run = beginScanBatch(relay,connection,'a','A');
    await beginScanBatch(relay,connection,'b','B');
    expect(relay.pair).toHaveBeenCalledTimes(1);
    stopScanBatch(); complete(pairing); await run;
    expect(relay.close).toHaveBeenCalledTimes(1);
    expect(relay.status).not.toHaveBeenCalled();
    expect(getScanBatchState().phase).toBe('idle');
  });
  it('does not report success when the import fails', async () => {
    const relay = makeRelay();
    await beginScanBatch(relay,connection,'a','A');
    await importScanBatch('a',async()=>false);
    expect(getScanBatchState().phase).toBe('failed');
    expect(getScanBatchState().message).toContain('conservez');
  });
});
