/** Encode scenario responses for the Chat Completions wire format.
 * Preserve HTTP failures, explicit SSE streams and System One responses. */
export function completionServer(handler: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await handler(input, init);
    if (!String(input).endsWith('/v1/chat/completions') || !response.ok ||
      response.headers.get('Content-Type')?.includes('text/event-stream') || !response.body) return response;
    const streaming = JSON.parse(String(init?.body)).stream;
    if (!streaming) {
      const text = await response.text();
      let result;
      try { result = JSON.parse(text); } catch { return new Response(text); }
      return Response.json(result.message ? {
        choices: [{ message: result.message, finish_reason: result.done_reason ?? 'stop' }],
        usage: result.usage ?? { completion_tokens: result.eval_count },
      } : result);
    }
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let pending = '';
    function encode(line: string, controller: TransformStreamDefaultController<Uint8Array>) {
      if (!line.trim()) return;
      if (line.startsWith('data:')) { controller.enqueue(encoder.encode(line + '\n\n')); return; }
      const frame = JSON.parse(line);
      const event = frame.error ? { error: { message: frame.error } } : {
        choices: [{ delta: { content: frame.message?.content, reasoning_content: frame.message?.thinking },
          finish_reason: frame.done_reason ?? (frame.done ? 'stop' : null) }],
        usage: frame.usage ?? (frame.eval_count == null ? undefined : { prompt_tokens: frame.prompt_eval_count, completion_tokens: frame.eval_count }),
      };
      controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'));
    }
    return new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');
        pending = lines.pop() ?? '';
        lines.forEach(line => encode(line, controller));
      },
      flush(controller) { encode(pending + decoder.decode(), controller); },
    })), { headers: { 'Content-Type': 'text/event-stream' } });
  };
}

/** Read prompts, images and generation limits independently of multipart encoding. */
export function readCompletionRequest(serialized: string) {
  const body = JSON.parse(serialized);
  if (!Array.isArray(body.messages)) return body;
  type Part = { text?: string; image_url?: { url: string } };
  const messages = body.messages.map((message: { content: string | Part[] }) =>
    typeof message.content === 'string' ? message : {
      ...message,
      content: message.content.map(part => part.text ?? '').join(''),
      images: message.content.flatMap(part => part.image_url
        ? [part.image_url.url.replace(/^data:image\/[^;]+;base64,/, '')] : []),
    });
  return { ...body, messages,
    format: body.response_format?.json_schema?.schema ?? (body.response_format?.type === 'json_object' ? 'json' : undefined),
    think: body.reasoning_effort === 'none' ? false : body.reasoning_effort,
    options: Object.fromEntries(Object.entries({ num_predict: body.max_tokens ?? body.max_completion_tokens,
      temperature: body.temperature, top_p: body.top_p, stop: body.stop }).filter(([, value]) => value !== undefined)),
  };
}
