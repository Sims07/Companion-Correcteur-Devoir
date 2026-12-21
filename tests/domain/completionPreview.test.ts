import { expect, it } from 'vitest';
import { CompletionPreview } from '../../src/shared/domain/completionPreview.ts';

it('keeps the start of the answer and end of reasoning independently, with exact counts', () => {
  const preview = new CompletionPreview();
  preview.append({ content: 'début', thinking: 'secret' });
  preview.append({ content: 'a'.repeat(22000), thinking: 'z'.repeat(22000) });
  preview.append({ content: null, thinking: 'fin' });
  expect(preview.message.startsWith('début')).toBe(true);
  expect(preview.message).not.toContain('secret');
  expect(preview.text.endsWith('fin')).toBe(true);
  expect(preview.message.length).toBeLessThanOrEqual(20000);
  expect(preview.text.length).toBeLessThanOrEqual(20000);
  expect(preview.messageCharacters).toBe(22005);
  expect(preview.thinkingCharacters).toBe(22009);
});
