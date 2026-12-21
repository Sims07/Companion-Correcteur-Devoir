/** Chat Completions SSE fixture, including the final usage frame. */
export function auditFrame({ message, done, done_reason, eval_count, error }: {
  message?: { content?: string; thinking?: string }; done?: boolean;
  done_reason?: string; eval_count?: number; error?: string;
}) {
  const delta = { content: message?.content, reasoning_content: message?.thinking };
  const choices = [{ delta, finish_reason: done ? done_reason ?? 'stop' : null }];
  return 'data: ' + JSON.stringify({ choices, error, usage: { completion_tokens: eval_count } }) + '\n\n';
}
