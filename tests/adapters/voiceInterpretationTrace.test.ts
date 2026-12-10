import { afterEach, expect, it, vi } from 'vitest';
import { createVoiceNotebookTransport } from '../../src/correction/adapters/ai/voiceNotebook.ts';
import { addNotebookCopy, createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { isPrivateNetworkRequest } from '../../src/shared/ports/networkRequestMetadata.ts';
import { armVoiceInterpretationTrace, beginVoiceInterpretationTrace, clearVoiceInterpretationTrace, readVoiceInterpretationTrace } from '../../src/shared/ports/voiceInterpretationTrace.ts';

afterEach(clearVoiceInterpretationTrace);

const book = addNotebookCopy(createNotebook('fixture', [{ id: 'rubric-a', label: 'Partie A', maxPoints: 4 }]), 'copy-a', 'Copie fictive');
const connection = { endpoint: 'https://test.example.invalid', model: 'modele-factice', token: 'secret-factice' };
const text = '2 points pour la question 1';
const signal = new AbortController().signal;
function capture(mode: 'normal' | 'force-lm' = 'force-lm', source: 'manual' | 'microphone' = 'manual') {
  armVoiceInterpretationTrace(mode);
  return beginVoiceInterpretationTrace(source, [connection.token, 'jwt-factice']);
}

it('does not capture by default and captures exactly one explicitly requested interpretation', async () => {
  const body = JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"needsClarification":true,"commands":[]}' } }], echo: connection.token });
  const fetcher = vi.fn<typeof fetch>(async () => new Response(body));
  const adapter = createVoiceNotebookTransport(fetcher);
  await adapter.interpret(book, text, connection, signal);
  expect(readVoiceInterpretationTrace()).toEqual({ kind: 'off' });
  expect(fetcher).not.toHaveBeenCalled();

  await expect(adapter.interpret(book, text, connection, signal, capture())).resolves.toMatchObject({ needsClarification: true });
  const entry = readVoiceInterpretationTrace();
  expect(entry).toMatchObject({ kind: 'trace', trace: { source: 'manual', audio: null, exchange: { status: 200, stage: 'decoded', response: body.replace(connection.token, '[masqué]') } } });
  if (entry.kind !== 'trace') throw new Error('Trace absente');
  const sent = fetcher.mock.calls[0][1];
  expect(entry.trace.exchange?.payload).toBe(sent?.body);
  expect(isPrivateNetworkRequest(sent)).toBe(true);
  expect(JSON.stringify(entry)).not.toContain(connection.token);
  expect(JSON.stringify(entry)).not.toContain('example.invalid');
  await adapter.interpret(book, text, connection, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([[200, '{JSON incomplet'], [400, '{"error":"requête refusée"}']])('keeps the raw response when HTTP %s does not produce a proposal', async (status, body) => {
  const adapter = createVoiceNotebookTransport(async () => new Response(body, { status }));
  await expect(adapter.interpret(book, text, connection, signal, capture())).rejects.toThrow();
  expect(readVoiceInterpretationTrace()).toMatchObject({ kind: 'trace', trace: { exchange: { status, response: body, stage: 'failed' } } });
});

it('does not restore cleared traces when a request finishes late', async () => {
  let finish: (value: Response) => void = () => undefined;
  const adapter = createVoiceNotebookTransport(async () => new Promise(resolve => { finish = resolve; }));
  const pending = adapter.interpret(book, text, connection, signal, capture());
  expect(readVoiceInterpretationTrace()).toMatchObject({ kind: 'trace', trace: { exchange: { stage: 'pending' } } });
  clearVoiceInterpretationTrace();
  finish(new Response('réponse tardive invalide'));
  await expect(pending).rejects.toThrow();
  expect(readVoiceInterpretationTrace()).toEqual({ kind: 'off' });
});

it('traces an actual microphone turn through local decoding and records only audio metadata', async () => {
  const turn = capture('normal', 'microphone');
  const audio = new Blob(['audio-factice-non-stocke'], { type: 'audio/webm' });
  const fetcher = vi.fn<typeof fetch>(async (_, init) => {
    expect(isPrivateNetworkRequest(init)).toBe(true);
    return Response.json({ text: ' ' + text + ' ' });
  });
  const adapter = createVoiceNotebookTransport(fetcher);
  const transcript = await adapter.transcribe(audio, connection.endpoint, 'jwt-factice', signal, turn);
  await adapter.interpret(book, transcript, connection, signal, turn);
  turn?.outcome('proposal');
  turn?.outcome('applied');
  const entry = readVoiceInterpretationTrace();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(entry).toMatchObject({ kind: 'trace', trace: {
    source: 'microphone',
    audio: { type: 'audio/webm', bytes: audio.size, language: 'fr', httpStatus: 200 },
    transcript: ' ' + text + ' ', input: text, exchange: null, localRule: 'scores', outcome: 'applied',
  } });
  expect(JSON.stringify(entry)).not.toContain('audio-factice-non-stocke');
  expect(JSON.stringify(entry)).not.toContain('jwt-factice');
  expect(beginVoiceInterpretationTrace('manual', [])).toBeUndefined();
});

it('does not apply force mode retroactively after an operation has been captured', async () => {
  const turn = capture('normal');
  armVoiceInterpretationTrace('force-lm');
  const fetcher = vi.fn<typeof fetch>();
  await createVoiceNotebookTransport(fetcher).interpret(book, text, connection, signal, turn);
  expect(fetcher).not.toHaveBeenCalled();
  expect(readVoiceInterpretationTrace()).toEqual({ kind: 'armed', mode: 'force-lm' });
});

it('does not append a late response to a cancelled turn', async () => {
  const turn = capture('force-lm');
  let finish: (value: Response) => void = () => undefined;
  const adapter = createVoiceNotebookTransport(async () => new Promise(resolve => { finish = resolve; }));
  const pending = adapter.interpret(book, text, connection, signal, turn);
  turn?.outcome('cancelled');
  finish(new Response('réponse tardive invalide'));
  await expect(pending).rejects.toThrow();
  expect(readVoiceInterpretationTrace()).toMatchObject({ kind: 'trace', trace: {
    outcome: 'cancelled', exchange: { status: null, response: null },
  } });
});
