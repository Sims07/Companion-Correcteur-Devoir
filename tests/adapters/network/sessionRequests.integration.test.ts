import { expect, it, vi } from 'vitest';
import { createVoiceNotebookTransport, suggestVoiceWorkbookColumns } from '../../../src/correction/adapters/ai/voiceNotebook.ts';
import { addNotebookCopy, createNotebook } from '../../../src/correction/domain/voiceNotebook.ts';
import { clearNetworkHistory, installNetworkInspector, loadNetworkHistory } from '../../../src/shared/adapters/network/networkInspector.ts';
import { buildNetworkErrorExport } from '../../../src/shell/domain/networkErrorExport.ts';

it('mixes session transports with ordinary fetches and excludes sensitive details from storage and exports', async () => {
  const values = new Map<string, string>();
  const token = 'synthetic-echo-secret';
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = String(url);
    if (path.endsWith('.png')) return new Response('png-secret', { headers: { 'content-type': 'image/png' } });
    if (path.endsWith('/v1/models')) return Response.json({ data: [{ id: 'synthetic-model' }] });
    if (path.endsWith('/transcriptions')) return Response.json({ text: 'Deux points à la question, enfin peut-être.' });
    if (String(init?.body).includes('workbook_columns')) {
      return Response.json({ error: { message: 'Erreur Excel fictive ' + token } }, { status: 422, headers: { 'x-echo': token } });
    }
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"needsClarification":true,"commands":[]}' } }] });
  });
  vi.stubGlobal('window', {
    fetch: fetcher, localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    }, dispatchEvent: vi.fn(), location: { origin: 'https://companion.example' },
  });
  vi.stubGlobal('CustomEvent', class { constructor(public type: string) {} });
  clearNetworkHistory();
  const restore = installNetworkInspector();
  try {
    const throughWindow: typeof fetch = (url, init) => window.fetch(url, init);
    const connection = { endpoint: 'https://test.example', model: 'synthetic-model', token };
    const voice = createVoiceNotebookTransport(throughWindow);
    const signal = new AbortController().signal;
    const notebook = addNotebookCopy(createNotebook('fixture', [{ id: 'q1', label: 'Partie A', maxPoints: 4 }]), 'copy-a', 'Copie fictive');
    await voice.listModels(connection, signal);
    const binary = await window.fetch('/scenario.png');
    expect(await binary.text()).toBe('png-secret');
    const text = await voice.transcribe(new Blob(['binary-audio-secret'], { type: 'audio/webm' }), connection.endpoint, token, signal);
    await voice.interpret(notebook, text, connection, signal);
    await expect(suggestVoiceWorkbookColumns(connection, { targets: [], candidates: [] }, signal, throughWindow)).rejects.toThrow('HTTP 422');
    const [excel, dictation, whisper, fixture, models] = loadNetworkHistory();
    expect(excel).toMatchObject({ intent: expect.stringMatching(/^Excel/), status: 422, state: 'error', sessionOnly: true });
    expect(excel.responseBody).toContain('Erreur Excel fictive [masqué]');
    expect(dictation.messageBody).toContain('needsClarification');
    expect(dictation.requestBody).toContain('Copie fictive');
    expect(whisper.requestBody).toContain('[audio masqué]');
    expect(whisper.requestBody).toContain('0,25 point');
    expect(whisper.responseBody).toContain(text);
    expect(fixture.responseBody).toBe('[réponse binaire masquée]');
    expect(models.intent).toContain('Lister les modèles');
    expect(JSON.stringify(loadNetworkHistory())).not.toMatch(/synthetic-echo-secret|binary-audio-secret|png-secret/);
    const persisted = [...values.values()].join('');
    expect(persisted).toContain('scenario.png');
    expect(persisted).not.toMatch(/test\.example|Copie fictive|Erreur Excel fictive/);
    expect(buildNetworkErrorExport(loadNetworkHistory(), '', false, true, [], true).errors).toEqual([]);
  } finally { restore(); vi.unstubAllGlobals(); }
});
