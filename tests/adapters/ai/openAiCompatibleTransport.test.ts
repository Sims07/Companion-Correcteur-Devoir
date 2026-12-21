import { readGenerationStream } from '../../../src/correction/adapters/ai/generationStream.ts';
import { describe, expect, it, vi } from 'vitest';
import { createOpenAiCompatibleFetch } from '../../../src/shared/adapters/ai/openAiCompatibleTransport.ts';

describe('OpenAI-compatible chat transport', () => {
  it('sends bearer authentication and translates Ollama text requests', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: 'PRÊT' } }],
    }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({
      endpoint: 'https://ai.example/v1/chat/completions',
      apiKey: 'secret-token',
    }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'model-a', stream: false, messages: [{ role: 'user', content: 'Bonjour' }],
      }),
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.example/v1/chat/completions');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer secret-token');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'model-a', stream: false, messages: [{ role: 'user', content: 'Bonjour' }],
    });
    expect(await response.json()).toEqual({ message: { content: 'PRÊT' }, usage: undefined });
  });

  it('uses low image detail when requested by lightweight page classification', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    await request('http://localhost:11434/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'vision', stream: false, messages: [{ role: 'user', content: 'Classifie les pages', imageDetail: 'low', images: ['data:image/png;base64,abc'] }] }) });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.messages[0].content[1].image_url.detail).toBe('low');
  });

  it('falls back when a compatible server rejects low image detail', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported detail', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'vision', stream: false, messages: [{ role: 'user', content: 'Classifie', imageDetail: 'low', images: ['data:image/png;base64,abc'] }] }) });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).messages[0].content[1].image_url).toEqual({ url: 'data:image/png;base64,abc' });
    expect(response.ok).toBe(true);
  });

  it('maps transcription stop sequences, token limits, repetition penalties and usage metadata', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('data: [DONE]\n\n', {
      status: 200, headers: { 'Content-Type': 'text/event-stream' },
    }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example/v1/chat/completions', apiKey: '', repetitionPenaltyParameter: 'frequency_penalty', frequencyPenalty: 0.65 }, fetchMock);
    await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'vision', stream: true, messages: [{ role: 'user', content: 'Text Recognition:', images: ['data:image/png;base64,abc'] }],
        options: { temperature: 0, num_predict: 2048, stop: ['\n\n\n\n'], repeat_penalty: 1.05 },
      }),
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body).toMatchObject({
      model: 'vision',
      stream: true,
      temperature: 0,
      max_tokens: 2048,
      stop: ['\n\n\n\n'],
      messages: [{ role: 'user', content: [
        { type: 'text', text: 'Text Recognition:' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,abc', detail: 'high' } },
      ] }],
    });
    expect(body.frequency_penalty).toBe(0.65);
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  it('uses the configured repeat_penalty dialect when an OpenAI-compatible server supports it', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('data: [DONE]\\n\\n', {
      status: 200, headers: { 'Content-Type': 'text/event-stream' },
    }));
    const request = createOpenAiCompatibleFetch({
      endpoint: 'https://ai.example', apiKey: '', repetitionPenaltyParameter: 'repeat_penalty',
    }, fetchMock);
    await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({
        model: 'vision', stream: true, messages: [{ role: 'user', content: 'read' }],
        options: { repeat_penalty: 1.1 },
      }),
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.repeat_penalty).toBe(1.1);
    expect(body.frequency_penalty).toBeUndefined();
  });

  it('does not translate Ollama repeat_penalty into a frequency penalty unless explicitly configured', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('data: [DONE]\\n\\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    await request('http://localhost:11434/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'vision', stream: true, messages: [{ role: 'user', content: 'Lis' }], options: { repeat_penalty: 1.05 } }) });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.repeat_penalty).toBeUndefined();
    expect(body.frequency_penalty).toBeUndefined();
  });
  it('maps structured schema output to json_schema and falls back to json_object when rejected', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported response_format', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    const schema = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false };
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'vision', stream: false, format: schema, messages: [{ role: 'user', content: 'schema' }] }),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).response_format.type).toBe('json_schema');
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).response_format).toEqual({ type: 'json_object' });
    expect(response.ok).toBe(true);
  });

  it('retries streaming requests without stream_options when the server rejects usage metadata', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported stream_options', { status: 400 }))
      .mockResolvedValueOnce(new Response('data: [DONE]\\n\\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    const previews: string[] = [];
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '', onRequest: (payload) => previews.push(payload) }, fetchMock);
    await request('http://localhost:11434/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'vision', stream: true, messages: [{ role: 'user', content: 'read' }] }) });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).stream_options).toEqual({ include_usage: true });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).stream_options).toBeUndefined();
    expect(previews).toHaveLength(2);
    expect(previews[0]).toContain('stream_options');
    expect(previews[1]).not.toContain('stream_options');
  });

  it('never removes the configured output token ceiling after provider validation errors', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported max_completion_tokens', { status: 422 }))
      .mockResolvedValueOnce(new Response('unsupported max_tokens', { status: 422 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'analysis-model', stream: false, generation_token_parameter: 'max_completion_tokens',
        options: { num_predict: 2048 }, messages: [{ role: 'user', content: 'structure this rubric' }],
      }),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).max_completion_tokens).toBe(2048);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).max_tokens).toBe(2048);
    expect(response.status).toBe(422);
  });

  it('does not retry a context-window validation error with a different token parameter', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('maximum context length exceeded', { status: 422 }),
    );
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'analysis-model', stream: false, generation_token_parameter: 'max_completion_tokens',
        options: { num_predict: 768 }, messages: [{ role: 'user', content: 'bounded rubric block' }],
      }),
    });
    expect(response.status).toBe(422);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not retry compatible requests for authentication, rate-limit or server errors', async () => {
    for (const status of [401, 429, 500, 503]) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('failure', { status }));
      const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
      const response = await request('http://localhost:11434/v1/chat/completions', {
        method: 'POST',
        body: JSON.stringify({ model: 'vision', stream: true, format: { type: 'object' }, messages: [{ role: 'user', content: 'read' }] }),
      });
      expect(response.status).toBe(status);
      expect(fetchMock).toHaveBeenCalledOnce();
    }
  });

  it('translates image payloads to OpenAI image_url content blocks', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: 'lu' } }],
    }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'vision', messages: [{ role: 'user', content: 'Lis cette page', images: ['abc123'] }] }),
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.messages[0].content).toEqual([
      { type: 'text', text: 'Lis cette page' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,abc123', detail: 'high' } },
    ]);
  });

  it('retries without image detail when the compatible server rejects high-resolution image input', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported image detail', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'lu' } }] }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'vision', stream: false, messages: [{ role: 'user', content: 'Lis', images: ['abc123'] }] }),
    });
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    const fallbackBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(firstBody.messages[0].content[1].image_url.detail).toBe('high');
    expect(fallbackBody.messages[0].content[1].image_url).toEqual({ url: 'data:image/jpeg;base64,abc123' });
    expect(response.ok).toBe(true);
  });

  it('exposes a sanitized preview of the exact outgoing request without image bytes', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'lu' } }] }), { status: 200 }));
    let preview = '';
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: 'secret', onRequest: (value) => { preview = value; } }, fetchMock);
    await request('http://localhost:11434/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'vision', stream: false, messages: [{ role: 'user', content: 'Transcris', images: ['data:image/png;base64,PRIVATE_IMAGE_BYTES'] }], options: { temperature: 0, num_predict: 2048 } }) });
    expect(preview).toContain('vision');
    expect(preview).toContain('temperature');
    expect(preview).toContain('image/png');
    expect(preview).toContain('IMAGE REDACTED');
    expect(preview).not.toContain('PRIVATE_IMAGE_BYTES');
    expect(preview).not.toContain('secret');
  });
  it('reads OpenAI SSE deltas directly from the original response', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      'data: {"choices":[{"delta":{"content":"bon"}}]}\n\ndata: {"choices":[{"delta":{"content":"jour"},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":2,"total_tokens":4}}\n\ndata: [DONE]\n',
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    ));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example/v1/chat/completions', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'text', stream: true, messages: [{ role: 'user', content: 'test' }] }),
    });
    const chunks: string[] = [];
    const result = await readGenerationStream(response, chunk => { chunks.push(chunk); }, 'sse');
    expect(chunks).toEqual(['bon', 'jour']);
    expect(result).toMatchObject({ content: 'bonjour', completed: true, doneReason: 'stop', promptTokens: 2, generatedTokens: 2, totalTokens: 4 });
  });

  it('keeps the final SSE event when chunks split CRLF frames and the stream has no trailing newline', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"content":"débu',
      't"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":" fin"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\r\n\r\ndata: [DONE]',
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
        controller.close();
      },
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example/v1/chat/completions', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'text', stream: true, messages: [{ role: 'user', content: 'test' }] }),
    });
    const received: string[] = [];
    const result = await readGenerationStream(response, chunk => { received.push(chunk); }, 'sse');
    expect(received).toEqual(['début', ' fin']);
    expect(result).toMatchObject({ content: 'début fin', completed: true, doneReason: 'stop', promptTokens: 3, generatedTokens: 2, totalTokens: 5 });
  });

  it('does not intercept unrelated requests', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('ok'));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    await request('https://assets.example/file');
    expect(fetchMock).toHaveBeenCalledWith('https://assets.example/file', undefined);
  });
  it('uses max_completion_tokens for OpenAI-compatible generation and falls back to max_tokens for older endpoints', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported parameter: max_completion_tokens', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }] }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://ai.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'analysis',
        stream: false,
        options: { num_predict: 8192 },
        generation_token_parameter: 'max_completion_tokens',
        messages: [{ role: 'user', content: 'structure this rubric as JSON' }],
      }),
    });

    expect(response.ok).toBe(true);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ max_completion_tokens: 8192 });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ max_tokens: 8192 });
    expect(JSON.parse(await response.text()).done_reason).toBe('stop');
  });


  it('translates LM Studio Gemma 4 reasoning deltas without treating them as grading output', async () => {
    const events = [
      { choices: [{ delta: { reasoning_content: 'Internal composition analysis' } }] },
      { choices: [{ delta: { content: '{"points":' } }] },
      { choices: [{ delta: { content: '2}' }, finish_reason: 'stop' }] },
    ];
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n',
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    ));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://local.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'google/gemma-4-12b-qat', stream: true, think: false, messages: [{ role: 'user', content: 'Évaluer le schéma' }] }),
    });
    const chunks: string[] = [];
    const result = await readGenerationStream(response, chunk => { chunks.push(chunk); }, 'sse');
    expect(chunks).toEqual(['{"points":', '2}']);
    expect(result).toMatchObject({ content: '{"points":2}', completed: true, doneReason: 'stop', thinkingPresent: true });
    expect(JSON.stringify(result)).not.toContain('Internal composition analysis');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ reasoning_effort: 'none' });
  });

  it('reports reasoning-only token exhaustion without inventing final content', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response([
      'data: {"choices":[{"delta":{"reasoning_content":"Evaluating the drawing"}}]}',
      '',
      'data: {"choices":[{"delta":{},"finish_reason":"length"}]}',
      '',
      'data: [DONE]',
      '',
    ].join('\n'), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://local.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'gemma', stream: true, messages: [{ role: 'user', content: 'read' }] }),
    });
    const chunks: string[] = [];
    const result = await readGenerationStream(response, chunk => { chunks.push(chunk); }, 'sse');
    expect(chunks).toEqual([]);
    expect(result).toMatchObject({ content: '', completed: true, doneReason: 'length', thinkingPresent: true });
  });

  it('preserves reasoning-only diagnostics for non-streaming completions without exposing internal text', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '', reasoning_content: 'Private deliberation' }, finish_reason: 'length' }],
    }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://local.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'gemma', stream: false, messages: [{ role: 'user', content: 'read' }] }),
    });
    expect(await response.json()).toMatchObject({ message: { content: '', thinking: '[raisonnement interne]' }, done_reason: 'length' });
  });

  it('requests medium reasoning when the user enables Thinking in Chat Completions', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '{"grade":2}' }, finish_reason: 'stop' }],
    }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://local.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'google/gemma-4-12b-qat', stream: false, think: true, messages: [{ role: 'user', content: 'Note le schéma' }] }),
    });
    expect(response.ok).toBe(true);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ reasoning_effort: 'medium' });
    expect(await response.json()).toMatchObject({ message: { content: '{"grade":2}' } });
  });

  it('respects supported effort levels while leaving unspecified Thinking untouched', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({
      choices: [{ message: { content: 'OK' } }],
    }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://local.example', apiKey: '' }, fetchMock);
    for (const think of ['high', 'low', 'off', undefined]) {
      await request('http://localhost:11434/v1/chat/completions', {
        method: 'POST', body: JSON.stringify({ model: 'gemma', stream: false, think, messages: [{ role: 'user', content: 'read' }] }),
      });
    }
    const values = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).reasoning_effort);
    expect(values).toEqual(['high', 'low', 'none', undefined]);
  });

  it('retries enabled Thinking with an enable_thinking template option before removing unsupported parameters', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported reasoning_effort', { status: 400 }))
      .mockResolvedValueOnce(new Response('unsupported chat_template_kwargs', { status: 422 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://local.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'gemma', stream: false, think: true, messages: [{ role: 'user', content: 'read' }] }),
    });
    expect(response.ok).toBe(true);
    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies).toHaveLength(3);
    expect(bodies[0].reasoning_effort).toBe('medium');
    expect(bodies[1].reasoning_effort).toBeUndefined();
    expect(bodies[1].chat_template_kwargs).toEqual({ enable_thinking: true });
    expect(bodies[2].chat_template_kwargs).toBeUndefined();
  });

  it('retries thinking-disabled requests with a compatible template option then without extensions if rejected', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unsupported reasoning_effort', { status: 400 }))
      .mockResolvedValueOnce(new Response('unsupported chat_template_kwargs', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 }));
    const request = createOpenAiCompatibleFetch({ endpoint: 'https://local.example', apiKey: '' }, fetchMock);
    const response = await request('http://localhost:11434/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'gemma', stream: false, think: false, messages: [{ role: 'user', content: 'read' }] }),
    });
    expect(response.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies[0].reasoning_effort).toBe('none');
    expect(bodies[1].reasoning_effort).toBeUndefined();
    expect(bodies[1].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(bodies[2].chat_template_kwargs).toBeUndefined();
    expect(bodies[2].messages).toEqual(bodies[0].messages);
  });


  it('sends no reasoning extension for an Instruct model, even when Thinking is OFF', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      if ('reasoning_effort' in body || 'chat_template_kwargs' in body) {
        return new Response(JSON.stringify({ error: { message: 'Model does not expose reasoning configuration' } }), { status: 400 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Réponse' } }] }), { status: 200 });
    });
    const request = createOpenAiCompatibleFetch({
      endpoint: 'https://local.example', apiKey: '', omitReasoningParameter: true,
    }, fetchMock);
    for (const think of [false, true, 'low', 'high']) {
      const response = await request('http://localhost:11434/v1/chat/completions', {
        method: 'POST', body: JSON.stringify({ model: 'qwen3-vl-32b-instruct-mlx', stream: false, think,
          messages: [{ role: 'user', content: 'Évalue le dessin', images: ['abc123'] }] }),
      });
      expect(response.status).toBe(200);
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [, init] of fetchMock.mock.calls) {
      const body = JSON.parse(String(init?.body));
      expect(body).not.toHaveProperty('reasoning_effort');
      expect(body).not.toHaveProperty('chat_template_kwargs');
      expect(body.messages[0].content).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'image_url' }),
      ]));
    }
  });


});

describe('direct grading stream', () => {
  it('retains usage after the finish frame and accepts multipart content', async () => {
    const response = new Response([
      'data: {"choices":[{"delta":{"content":[{"type":"text","text":"été"}]},"finish_reason":"stop"}]}',
      'data: {"choices":[],"usage":{"prompt_tokens":12,"prompt_tokens_details":{"cached_tokens":5},"completion_tokens":2}}',
      'data: [DONE]',
    ].join('\n\n'));
    await expect(readGenerationStream(response, undefined, 'sse')).resolves.toMatchObject({
      completed: true, doneReason: 'stop', content: 'été', promptTokens: 12, cachedPromptTokens: 5, generatedTokens: 2,
    });
  });

  it('distinguishes a truncated response from a terminal marker without a finish reason', async () => {
    const prefix = 'data: {"choices":[{"delta":{"content":"partiel"}}]}\n\n';
    for (const completed of [false, true]) {
      const response = new Response(prefix + (completed ? 'data: [DONE]' : ''));
      await expect(readGenerationStream(response, undefined, 'sse')).resolves.toMatchObject({ content: 'partiel', completed });
    }
  });

  it('stops the upstream stream immediately on drift, even within one packet', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: {"choices":[{"delta":{"content":"b"}}]}\n\n'));
      },
      cancel,
    }));
    await expect(readGenerationStream(response, () => true, 'sse')).resolves.toMatchObject({ content: 'a', suspiciousStop: true });
    expect(cancel).toHaveBeenCalledOnce();
  });
});
