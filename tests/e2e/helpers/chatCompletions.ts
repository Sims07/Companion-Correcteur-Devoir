import type { Route } from '@playwright/test';

/** Let scenario fixtures assert prompt, image and schema independently of SSE framing. */
export function completionFixture(route: Route): Route {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  if (path !== '/v1/chat/completions' || request.method() !== 'POST') return route;
  const body = request.postDataJSON();
  const messages = body.messages.map((message: { role: string; content: string | Array<{ text?: string; image_url?: { url: string } }> }) =>
    typeof message.content === 'string' ? message : {
      role: message.role,
      content: message.content.map(part => part.text ?? '').join(''),
      images: message.content.flatMap(part => part.image_url ? [part.image_url.url] : []),
    });
  const parsed = { ...body, messages, format: body.response_format?.json_schema?.schema ?? body.response_format?.type,
    think: body.reasoning_effort !== 'none' && body.reasoning_effort,
    options: { temperature: body.temperature, num_predict: body.max_tokens ?? body.max_completion_tokens } };
  const fixtureRequest = new Proxy(request, { get: (target, key) => key === 'postDataJSON' ? () => parsed : Reflect.get(target, key) });
  const fulfill: Route['fulfill'] = async (options = {}) => {
    if ((options.status ?? 200) >= 300) return route.fulfill(options);
    const frames = options.json ? [options.json] : String(options.body ?? '').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    if (!frames.some(frame => frame.message)) return route.fulfill(options);
    const headers = { ...options.headers };
    delete headers['content-type'];
    if (!body.stream) return route.fulfill({ headers, json: { choices: [{ message: frames[0].message, finish_reason: 'stop' }] } });
    const data = frames.map(frame => ({
      choices: [{ delta: { content: frame.message?.content, reasoning_content: frame.message?.thinking },
        finish_reason: frame.done ? frame.done_reason ?? 'stop' : null }],
      usage: frame.eval_count ? { prompt_tokens: frame.prompt_eval_count, completion_tokens: frame.eval_count } : undefined,
    }));
    return route.fulfill({ headers, contentType: 'text/event-stream',
      body: data.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n' });
  };
  return new Proxy(route, { get: (target, key) => key === 'request' ? () => fixtureRequest : key === 'fulfill' ? fulfill : Reflect.get(target, key) });
}
