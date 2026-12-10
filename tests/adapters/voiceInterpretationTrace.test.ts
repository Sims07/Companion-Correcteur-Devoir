import { afterEach, expect, it, vi } from 'vitest';
import { createVoiceNotebookTransport } from '../../src/correction/adapters/ai/voiceNotebook.ts';
import { addNotebookCopy, createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { isPrivateNetworkRequest } from '../../src/shared/ports/networkRequestMetadata.ts';
import { armVoiceInterpretationTrace, clearVoiceInterpretationTrace, readVoiceInterpretationTrace } from '../../src/shared/ports/voiceInterpretationTrace.ts';

afterEach(clearVoiceInterpretationTrace);

const book = addNotebookCopy(createNotebook('fixture', [{ id: 'rubric-a', label: 'Partie A', maxPoints: 4 }]), 'copy-a', 'Copie fictive');
const connection = { endpoint: 'https://test.example.invalid', model: 'modele-factice', token: 'secret-factice' };
const text = '2 points pour la question 1';
const signal = new AbortController().signal;

it('does not capture by default and captures exactly one explicitly requested interpretation', async () => {
  const body = JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"needsClarification":true,"commands":[]}' } }], echo: connection.token });
  const fetcher = vi.fn<typeof fetch>(async () => new Response(body));
  const adapter = createVoiceNotebookTransport(fetcher);
  await adapter.interpret(book, text, connection, signal);
  expect(readVoiceInterpretationTrace()).toEqual({ kind: 'off' });
  expect(fetcher).not.toHaveBeenCalled();

  armVoiceInterpretationTrace();
  await expect(adapter.interpret(book, text, connection, signal)).resolves.toMatchObject({ needsClarification: true });
  const entry = readVoiceInterpretationTrace();
  expect(entry).toMatchObject({ kind: 'trace', trace: { status: 200, stage: 'decoded', response: body.replace(connection.token, '[masqué]') } });
  if (entry.kind !== 'trace') throw new Error('Trace absente');
  const sent = fetcher.mock.calls[0][1];
  expect(entry.trace.payload).toBe(sent?.body);
  expect(isPrivateNetworkRequest(sent)).toBe(true);
  expect(JSON.stringify(entry)).not.toContain(connection.token);
  expect(JSON.stringify(entry)).not.toContain('example.invalid');
  await adapter.interpret(book, text, connection, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([[200, '{JSON incomplet'], [400, '{"error":"requête refusée"}']])('keeps the raw response when HTTP %s does not produce a proposal', async (status, body) => {
  armVoiceInterpretationTrace();
  const adapter = createVoiceNotebookTransport(async () => new Response(body, { status }));
  await expect(adapter.interpret(book, text, connection, signal)).rejects.toThrow();
  expect(readVoiceInterpretationTrace()).toMatchObject({ kind: 'trace', trace: { status, response: body, stage: 'failed' } });
});

it('does not capture Whisper and does not restore cleared traces when a request finishes late', async () => {
  armVoiceInterpretationTrace();
  const audio = new Blob(['sample'], { type: 'audio/webm' });
  const whisper = createVoiceNotebookTransport(async (_, init) => {
    expect(isPrivateNetworkRequest(init)).toBe(true);
    return Response.json({ text: 'transcription fictive' });
  });
  await whisper.transcribe(audio, connection.endpoint, 'jwt-factice', signal);
  expect(readVoiceInterpretationTrace()).toEqual({ kind: 'armed' });

  let finish: (value: Response) => void = () => undefined;
  const adapter = createVoiceNotebookTransport(async () => new Promise(resolve => { finish = resolve; }));
  const pending = adapter.interpret(book, text, connection, signal);
  expect(readVoiceInterpretationTrace()).toMatchObject({ kind: 'trace', trace: { stage: 'pending' } });
  clearVoiceInterpretationTrace();
  finish(new Response('réponse tardive invalide'));
  await expect(pending).rejects.toThrow();
  expect(readVoiceInterpretationTrace()).toEqual({ kind: 'off' });
});
