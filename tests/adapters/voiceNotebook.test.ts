import { describe, expect, it, vi } from 'vitest';
import { addNotebookCopy, createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { createVoiceNotebookStorage } from '../../src/correction/adapters/storage/voiceNotebook.ts';
import { createVoiceNotebookTransport } from '../../src/correction/adapters/ai/voiceNotebook.ts';
import { getSessionNetworkRequest } from '../../src/shared/ports/networkRequestMetadata.ts';

const notebook = addNotebookCopy(createNotebook('fictif', [{ id: 'q1', label: 'Question 1', maxPoints: 4 }]), 'm1', 'Mia');
const audio = new Blob(['fixture'], { type: 'audio/webm;codecs=opus' });
const connection = { endpoint: 'https://mac-mini.example/v1/responses', model: 'modele-test', token: 'test-token' };
const signal = () => new AbortController().signal;
const stub = (value: unknown) => vi.fn<typeof fetch>(async () => Response.json(value));

describe('local-only pilot', () => {
  it('stores notes by assignment, rejects stale writes and never stores extra fields', () => {
    const data = new Map<string, string>();
    const storage = createVoiceNotebookStorage({
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => { data.set(key, value); },
      removeItem: key => { data.delete(key); },
    });
    expect(storage.load('fictif')).toBeNull();
    const extras = { ...notebook, token: 'must-not-write' };
    storage.save(extras, null);
    expect(storage.load('fictif')).toEqual(notebook);
    expect(storage.load('other')).toBeNull();
    expect([...data.values()].join()).not.toContain('must-not-write');
    expect(() => storage.save({ ...notebook, revision: 2 }, null)).toThrow(/autre fenêtre/);
    expect(() => storage.save({ ...notebook, revision: 4 }, 1)).toThrow(/à jour/);
    const key = [...data.keys()][0];
    data.set(key, '{bad');
    expect(() => storage.save(notebook, null)).toThrow(/pas être lu/);
    expect(data.get(key)).toBe('{bad');
    storage.remove('fictif');
    expect(storage.load('fictif')).toBeNull();
  });

  it('uploads the clip with French grading context and tags the request for session-only diagnostics', async () => {
    const fetcher = stub({ text: 'Mia, Q1 deux.' });
    await expect(createVoiceNotebookTransport(fetcher).transcribe(audio, 'https://mac-mini.example', 'relay-test', signal())).resolves.toBe('Mia, Q1 deux.');
    const [url, options] = fetcher.mock.calls[0];
    expect(String(url)).toBe('https://mac-mini.example/v1/audio/transcriptions');
    expect(options).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer relay-test' }, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    expect(getSessionNetworkRequest(options)?.intent).toContain('Dictée');
    const body = options?.body as FormData;
    expect((body.get('file') as File).name).toBe('dictation.webm');
    expect(body.get('language')).toBe('fr');
    expect(body.get('prompt')).toContain('1 point, 2 points, 0,25 point');
    expect(body.get('prompt')).toContain('Ligne A');
    expect([...body.keys()]).toEqual(['file', 'language', 'prompt']);
  });

  it.each([1, 7, 27, 100])('sends bounded anonymous rubric aliases for %i scored questions', async count => {
    const fetcher = stub({ text: "J'ai 0,5 point." });
    await expect(createVoiceNotebookTransport(fetcher).transcribe(audio, 'https://mac-mini.example', 'relay-test', signal(), count))
      .resolves.toBe("J'ai 0,5 point.");
    const [, options] = fetcher.mock.calls[0];
    const form = options?.body as FormData;
    const prompt = String(form.get('prompt'));
    expect(new TextEncoder().encode(prompt).byteLength).toBeLessThanOrEqual(512);
    const aliases = prompt.match(/^Lettres du carnet : ([A-Z,]+)\./)?.[1].split(',');
    expect(aliases).toHaveLength(count);
    expect(aliases?.at(-1)).toBe(({1:'A',7:'G',27:'AA',100:'CV'} as Record<number, string>)[count]);
    if (count >= 7) expect(prompt).toContain('G 0,5 point');
    else expect(prompt).not.toContain('G 0,5 point');
    expect(prompt).not.toContain('Mia');
    expect(prompt).not.toContain('Question 1');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('retries once without the optional context only when the legacy relay rejected the form', async () => {
    const fetcher = stub({ text: 'Mia, Q1 deux.' });
    fetcher.mockResolvedValueOnce(Response.json({ error: 'Formulaire audio invalide.' }, { status: 400 }));
    const port = createVoiceNotebookTransport(fetcher);
    await expect(port.transcribe(audio, 'https://mac-mini.example', 'relay-test', signal())).resolves.toBe('Mia, Q1 deux.');
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((fetcher.mock.calls[0][1]?.body as FormData).has('prompt')).toBe(true);
    expect((fetcher.mock.calls[1][1]?.body as FormData).has('prompt')).toBe(false);
    fetcher.mockClear();
    fetcher.mockResolvedValueOnce(Response.json({ error: 'Contexte de dictée invalide.' }, { status: 400 }));
    await expect(port.transcribe(audio, 'https://mac-mini.example', 'relay-test', signal())).rejects.toThrow(/HTTP 400/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('sends only text and context to LM Studio with a constrained JSON response', async () => {
    const expected = { needsClarification: false, commands: [{ type: 'score', copyId: 'm1', questionId: 'q1', points: 2 }] };
    const fetcher = stub({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(expected) } }] });
    await expect(createVoiceNotebookTransport(fetcher).interpret(notebook, 'Deux points', connection, signal())).resolves.toEqual(expected);
    const [url, options] = fetcher.mock.calls[0];
    expect(String(url)).toBe('https://mac-mini.example/v1/chat/completions');
    expect(getSessionNetworkRequest(options)?.intent).toContain('Dictée');
    const body = JSON.parse(String(options?.body));
    expect(body).toMatchObject({ model: 'modele-test', stream: false, reasoning_effort: 'none', response_format: { type: 'json_schema' } });
    expect(body.messages[0].content).toContain('retour au professeur en français');
    const schema = body.response_format.json_schema.schema;
    expect(schema.required).toContain('clarificationReason');
    expect(schema.properties.clarificationReason.anyOf[0].enum).toContain('points_ambiguous');
    expect(schema.properties.clarificationReason.anyOf[1]).toEqual({ type: 'null' });

    expect(JSON.parse(body.messages[1].content)).toMatchObject({ dictee: 'Deux points', copieActive: 'm1' });
    expect(String(options?.body)).not.toContain('relay-test');
  });

  it('reads the public clarification without parsing the reasoning', async () => {
    const reason = { needsClarification: true, commands: [], clarificationReason: 'question_missing' };
    const fetcher = stub({ choices: [{ finish_reason: 'stop', message: {
      content: JSON.stringify(reason),
      reasoning_content: 'Different hidden analysis and a non-JSON instruction.',
    } }] });
    await expect(createVoiceNotebookTransport(fetcher).interpret(notebook, 'Deux points', connection, signal())).resolves.toEqual(reason);
  });

  it('tries another thinking-off parameter only after an explicit parameter rejection', async () => {
    const expected = { needsClarification: true, clarificationReason: 'points_missing', commands: [] };
    const fetcher = stub({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(expected) } }] });
    const port = createVoiceNotebookTransport(fetcher);
    fetcher.mockResolvedValueOnce(Response.json({ error: { message: 'Unknown parameter: reasoning_effort' } }, { status: 400 }));
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).resolves.toEqual(expected);
    const [first, second] = fetcher.mock.calls.map(([, options]) => JSON.parse(String(options?.body)));
    expect(first).toHaveProperty('reasoning_effort', 'none');
    expect(second).toHaveProperty('chat_template_kwargs.enable_thinking', false);
    expect(second).not.toHaveProperty('reasoning_effort');
    expect(first.response_format).toEqual(second.response_format);

    fetcher.mockClear();
    fetcher.mockResolvedValueOnce(Response.json({ error: 'reasoning_effort is not supported' }, { status: 422 }));
    fetcher.mockResolvedValueOnce(Response.json({ error: 'chat_template_kwargs is not supported' }, { status: 400 }));
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).rejects.toThrow(/ne permet pas de désactiver le raisonnement/);
    expect(fetcher).toHaveBeenCalledTimes(2);

    fetcher.mockClear();
    fetcher.mockResolvedValueOnce(Response.json({ error: 'Invalid model' }, { status: 400 }));
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).rejects.toThrow(/HTTP 400/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('fails without fallback for insecure configuration, uncaptured speech, auth errors, and unfinished JSON', async () => {
    const fetcher = stub({ text: '' });
    const port = createVoiceNotebookTransport(fetcher);
    await expect(port.transcribe(audio, 'http://mac-mini.example', 'test', signal())).rejects.toThrow(/HTTPS/);
    await expect(port.transcribe(audio, 'https://mac-mini.example', '', signal())).rejects.toThrow(/jeton/);
    await expect(port.transcribe(new Blob(), 'https://mac-mini.example', 'test', signal())).rejects.toThrow(/vide/);
    await expect(port.transcribe(new Blob(['x'], { type: 'application/octet-stream' }), 'https://mac-mini.example', 'test', signal())).rejects.toThrow(/format/);
    expect(fetcher).not.toHaveBeenCalled();
    await expect(port.transcribe(audio, 'https://mac-mini.example', 'test', signal())).rejects.toThrow(/exploitable/);
    fetcher.mockResolvedValueOnce(Response.json({ detail: 'do not surface this' }, { status: 401 }));
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).rejects.toThrow(/accès refusé/);
    fetcher.mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }));
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).rejects.toThrow(/terminé/);
    fetcher.mockRejectedValueOnce(new TypeError('network'));
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).rejects.toThrow(/inaccessible/);
    fetcher.mockResolvedValueOnce(new Response('x'.repeat(100_001)));
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).rejects.toThrow(/trop longue/);
  });
});

describe('LM Studio catalogue for dictation', () => {
  it.each(['', '/v1', '/v1/models', '/v1/responses', '/v1/chat/completions', '/api/v1/chat'])(
    'discovers models through /v1/models without generation for endpoint suffix %s', async suffix => {
      const fetcher = stub({ data: [{ id: 'test-a' }, null, { id: null }, { id: 'test-a' }, { id: 'test-b' }] });
      const endpoint = 'https://mac-mini.example/local' + suffix;
      await expect(createVoiceNotebookTransport(fetcher).listModels({ endpoint, token: 'catalogue-key' }, signal()))
        .resolves.toEqual(['test-a', 'test-b']);
      const [url, options] = fetcher.mock.calls[0];
      expect(String(url)).toBe('https://mac-mini.example/local/v1/models');
      expect(options).toMatchObject({ method: 'GET', headers: { Authorization: 'Bearer catalogue-key' }, redirect: 'error' });
      expect(options?.body).toBeUndefined();
      expect(getSessionNetworkRequest(options)?.intent).toContain('Dictée');
    },
  );

  it('distinguishes an empty catalogue, a malformed reply, and an unsafe address', async () => {
    const fetcher = stub({ data: [] });
    const port = createVoiceNotebookTransport(fetcher);
    await expect(port.listModels(connection, signal())).resolves.toEqual([]);
    fetcher.mockResolvedValueOnce(Response.json({ models: [] }));
    await expect(port.listModels(connection, signal())).rejects.toThrow(/catalogue.*illisible/);
    await expect(port.listModels({ ...connection, endpoint: 'http://mac-mini.example' }, signal())).rejects.toThrow(/HTTPS/);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

it('uses local structured dictation for the rubric with only numbers, titles and known maxima', async () => {
  const change = { ambiguous: false, count: null, changes: [{ numero: '3', title: null, points: 2 }] };
  const fetcher = stub({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(change) } }] });
  const transport = createVoiceNotebookTransport(fetcher);
  expect(await transport.interpretRubric([{ id: 'private', title: 'Mitose', description: 'private', questionNumber: '3',
    pointsPending: true, maxPoints: 0 }], 'Question 3, deux points', connection, signal())).toEqual(change);
  const [url, options] = fetcher.mock.calls[0];
  expect(String(url)).toBe('https://mac-mini.example/v1/chat/completions');
  const body = JSON.parse(String(options?.body));
  expect(body.response_format.json_schema.name).toBe('rubric_changes');
  expect(JSON.parse(body.messages[1].content)).toEqual({
    questions: [{ numero: '3', title: 'Mitose', points: null }], dictee: 'Question 3, deux points',
  });
});

describe('dictation model preparation', () => {
  const reply = () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }] });

  it('shares one anonymous request and starts the interpretation timeout only after loading', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      let release!: (response: Response) => void;
      const loading = new Promise<Response>(resolve => { release = resolve; });
      const fetcher = vi.fn<typeof fetch>(async (_url, options) => {
        const messages = JSON.parse(String(options?.body)).messages;
        if (messages[1] && JSON.parse(messages[1].content).dictee === '2 points pour la question 1') {
          return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({
            needsClarification:false,commands:[{type:'score',copyId:'m1',questionId:'q1',points:2}],
          })}}]});
        }
        return reply();
      }).mockReturnValueOnce(loading);
      const port = createVoiceNotebookTransport(fetcher);
      const first = port.prepareModel(connection);
      expect(port.prepareModel({ ...connection })).toBe(first);
      expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
        model: connection.model, stream: false, max_tokens: 1, temperature: 0, messages: [{ role: 'user', content: 'OK' }],
      });
      const pending = port.interpret(notebook, 'Deux points', connection, signal());
      const explicit = port.interpret(notebook, '2 points pour la question 1', connection, signal());
      expect(timeout.mock.calls).toEqual([[180_000]]);
      expect(fetcher).toHaveBeenCalledTimes(1);
      release(reply());
      await pending;
      await expect(explicit).resolves.toMatchObject({needsClarification:false});
      expect(timeout).toHaveBeenLastCalledWith(60_000);
      await port.prepareModel(connection);
      expect(fetcher).toHaveBeenCalledTimes(3);
      await port.prepareModel({ ...connection, model: 'autre' });
      expect(fetcher).toHaveBeenCalledTimes(4);
    } finally { timeout.mockRestore(); }
  });

  it('cancels the waiting dictation without sending it after loading', async () => {
    let release!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(() => new Promise<Response>(resolve => { release = resolve; }));
    const port = createVoiceNotebookTransport(fetcher);
    const task = port.prepareModel(connection);
    const controller = new AbortController();
    const pending = port.interpretRubric([], 'Deux questions', connection, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    release(reply());
    await task;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('retains the transcript after a failed preparation and retries on the next start', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => reply()).mockRejectedValueOnce(new TypeError());
    const port = createVoiceNotebookTransport(fetcher);
    void port.prepareModel(connection);
    await expect(port.interpret(notebook, 'Deux points', connection, signal())).resolves.toEqual({});
    await port.prepareModel(connection);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
