import { describe, expect, it } from 'vitest';
import { modelTokenRate } from '../../src/shared/domain/modelTokenRate.ts';

describe('token rate diagnostics', () => {
  it('uses end-to-end throughput for Responses', () => {
    const record = { state: 'success', url: 'http://localhost:1234/v1/responses', durationMs: 2000, tokenUsage: { completionTokens: 50 } };
    expect(modelTokenRate(record)?.tokensPerSecond).toBe(25);
    expect(modelTokenRate({ ...record, durationMs: NaN })).toBeNull();
  });
  it('uses LM Studio tokens and full browser time, marked as end-to-end', () => {
    expect(modelTokenRate({ state: 'success', url: 'https://macmini.local:8443/v1/chat/completions',
      durationMs: 20_000, tokenUsage: { promptTokens: 900, completionTokens: 400 } }))
      .toEqual({ tokensPerSecond: 20, completionTokens: 400, promptTokens: 900, source: 'end-to-end' });
  });
  it('does not fabricate rates without tokens, valid durations, success or matching endpoint', () => {
    const url = 'https://macmini.local:8443/v1/chat/completions';
    expect(modelTokenRate({ state: 'success', url, durationMs: 20_000 })).toBeNull();
    expect(modelTokenRate({ state: 'success', url, durationMs: 0, tokenUsage: { completionTokens: 40 } })).toBeNull();
    expect(modelTokenRate({ state: 'success', url, durationMs: 20_000, tokenUsage: { completionTokens: 0 } })).toBeNull();
    expect(modelTokenRate({ state: 'error', url, durationMs: 20_000, tokenUsage: { completionTokens: 40 } })).toBeNull();
    expect(modelTokenRate({ state: 'success', url: '/api/health', durationMs: 20_000, tokenUsage: { completionTokens: 40 } })).toBeNull();
  });
});
