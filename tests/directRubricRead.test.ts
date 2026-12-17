// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { readRubricPdfDirectly } from '../src/correction/adapters/ai/directRubricReader.ts';
import { summarizeDirectRubric } from '../src/correction/domain/directRubricRead.ts';
import { sanitizeRequestBody } from '../src/shared/adapters/network/networkInspector.ts';

const original = '%PDF-1.7\nSynthetic rubric.\n%%EOF';
const file = () => new File([original], 'grille-fictive.pdf', { type: 'application/pdf' });
const settings = { apiCompatible: true, endpoint: 'https://mac-mini.local/v1/chat/completions', visionModel: 'vision', apiKey: 'secret' };
const row = { number: '24', section: 'I. Premier ensemble', group: 'A. Thème', label: 'Premier attendu', points: '0,5', bonus: false };
const page = { page: 1, printedTotal: null, warnings: [], rows: [row] };
const later = { page: 2, printedTotal: '1.5', warnings: [], rows: [
  { ...row, section: 'II. Autre ensemble', label: 'Deuxième attendu', points: '1' },
  { ...row, number: '25', label: 'Bonus', points: '0.25', bonus: true },
] };
const completed = (pages: unknown[]) => Response.json({
  status: 'completed', output: [
    { type: 'reasoning', content: [{ type: 'reasoning_text', text: 'Not the answer' }] },
    { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ pages }) }] },
  ],
});

describe('essai PDF original du barème', () => {
  it('sends the exact PDF bytes once, never a transcription, and preserves repeated numbering', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(completed([page, later]));
    const onSend = vi.fn();
    const result = await readRubricPdfDirectly(file(), settings, new AbortController().signal, onSend, fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://mac-mini.local/v1/responses');
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer secret');
    const { input, model } = JSON.parse(String(init?.body));
    expect(model).toBe('vision');
    expect(input[0].content.map(({ type }: { type: string }) => type)).toEqual(['input_text', 'input_file']);
    const part = input[0].content[1];
    expect(part.filename).toBe('grille-fictive.pdf');
    expect(part.file_data).toMatch(/^data:application\/pdf;base64,/);
    expect(atob(part.file_data.split(',')[1])).toBe(original);
    expect(sanitizeRequestBody(init?.body)).not.toContain(part.file_data);
    const summary = summarizeDirectRubric(result);
    expect(summary.regularTotal).toBe(1.5);
    expect(summary.bonusTotal).toBe(0.25);
    expect(summary.printedTotal).toBe(1.5);
    expect(summary.rows.map(item => [item.page, item.number])).toEqual([[1, '24'], [2, '24'], [2, '25']]);
  });

  it('reports an unsupported attachment without a second request or a fallback', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({
      error: { code: 'invalid_union', param: 'input' },
    }, { status: 400 }));
    await expect(readRubricPdfDirectly(file(), settings, new AbortController().signal, vi.fn(), fetch))
      .rejects.toThrow('HTTP 400 · invalid_union · input');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('never sends the document to a public inference host or when already stopped', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const controller = new AbortController();
    await expect(readRubricPdfDirectly(file(), { ...settings, endpoint: 'https://public.example/v1' }, controller.signal, vi.fn(), fetch))
      .rejects.toThrow('adresse locale');
    controller.abort();
    await expect(readRubricPdfDirectly(file(), settings, controller.signal, vi.fn(), fetch)).rejects.toHaveProperty('name', 'AbortError');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects generation limits and incomplete JSON instead of discarding rows', async () => {
    const limited = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({
      status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' },
    }));
    await expect(readRubricPdfDirectly(file(), settings, new AbortController().signal, vi.fn(), limited)).rejects.toThrow('limite de génération');
    const malformed = vi.fn<typeof globalThis.fetch>().mockResolvedValue(completed([{ ...page, rows: [row, { ...row, points: '0.00000000000' }] }]));
    await expect(readRubricPdfDirectly(file(), settings, new AbortController().signal, vi.fn(), malformed)).rejects.toThrow('Valeur de points illisible');
  });
});
