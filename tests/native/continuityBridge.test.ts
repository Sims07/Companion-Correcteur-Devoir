// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { PDFAssembler, sha256, MAX_CHUNK_BYTES, validateMetadata } from '../../tools/companion-desktop-poc/web/bridge.ts';

const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
test('bridge preserves a larger PDF byte-for-byte over several chunks', async () => {
  const bytes = new Uint8Array(MAX_CHUNK_BYTES * 2 + 17);
  bytes.set(new TextEncoder().encode('%PDF-1.7'));
  bytes[bytes.length - 1] = 146;
  const digest = await sha256(bytes);
  const a = new PDFAssembler();
  a.begin({ id, size: bytes.length, pages: 2, sha256: digest });
  for (let i = 0, index = 0; i < bytes.length; i += MAX_CHUNK_BYTES, index++) {
    a.push(id, index, Buffer.from(bytes.slice(i, i + MAX_CHUNK_BYTES)).toString('base64'));
  }
  const value = await a.finish(id);
  assert.equal(value.pages, 2);
  assert.equal(value.file.type, 'application/pdf');
  assert.deepEqual(new Uint8Array(await value.file.arrayBuffer()), bytes);
  await assert.rejects(() => a.finish(id), /incomplet/);
});
test('bridge rejects wrong digest, out-of-order chunks and unbounded metadata', async () => {
  const bytes = new TextEncoder().encode('%PDF-1.7');
  const digest = await sha256(bytes);
  const meta = { id, size: bytes.length, pages: 3, sha256: digest };
  const a = new PDFAssembler();
  assert.throws(() => validateMetadata({ ...meta, size: 25 * 1024 * 1024 }));
  assert.throws(() => validateMetadata({ ...meta, pages: 21 }));
  a.begin(meta);
  assert.throws(() => a.push(id, 1, Buffer.from(bytes).toString('base64')), /inattendu/);
  a.begin({ ...meta, sha256: '0'.repeat(64) });
  a.push(id, 0, Buffer.from(bytes).toString('base64'));
  await assert.rejects(() => a.finish(id), /Intégrité/);
});
