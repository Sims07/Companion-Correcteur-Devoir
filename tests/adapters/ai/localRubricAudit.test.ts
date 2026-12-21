import { describe, expect, it, vi } from 'vitest';
import { auditLocalRubric } from '../../../src/correction/adapters/ai/localRubricAudit.ts';
import { rubricAuditTokenBudget } from '../../../src/correction/domain/rubricAuditGenerationBudget.ts';
import type { Rubric } from '../../../src/correction/domain/rubric.ts';
import { auditFrame as frame } from '../../helpers/auditFrame.ts';

const rubric: Rubric = { title: 'Mitose', criteria: [{ id: 'title', title: 'Titre', description: 'Titre descriptif', maxPoints: 1 }] };

describe('audit barème local IA', () => {
  it('n’envoie que le barème, sans images, puis vérifie la réponse', async () => {
    const mock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }>; stream: boolean; reasoning_effort: string; model: string };
      expect(payload.messages[0].content).toContain('Mitose');
      expect(payload.messages[0].content).not.toContain('base64');
      expect(payload.stream).toBe(true);
      expect(payload.reasoning_effort).toBe('none');
      expect(payload.model).toBe('qwen');
      return new Response(frame({ done: true, message: { content: '{"issues":[]}' } }), { status: 200 });
    });
    const report = await auditLocalRubric(rubric, { endpoint: 'http://localhost:1234', model: 'qwen' }, mock as typeof fetch);
    expect(report.issues).toEqual([]);
    expect(mock).toHaveBeenCalledOnce();
  });

  it('transmet exactement la préférence Thinking à l’audit du barème et à son enrichissement scientifique', async () => {
    const values: boolean[] = [];
    const budgets: Array<{ max_tokens: number; temperature: number }> = [];
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as { reasoning_effort: string; stream: boolean; response_format: { type: string }; temperature: number; max_tokens: number; messages: Array<{ content: string }> };
      values.push(request.reasoning_effort === 'medium');
      budgets.push({ temperature: request.temperature, max_tokens: request.max_tokens });
      expect(request.stream).toBe(true);
      expect(request.response_format.type).toBe('json_object');
      expect(request.messages[0].content).toContain('kind=scientific');
      return new Response(frame({ done: true, message: { content: '{"issues":[]}' } }), { status: 200 });
    });
    for (const thinking of [true, false]) {
      const result = await auditLocalRubric(rubric, { endpoint: 'http://localhost:1234', model: 'qwen', thinking }, fetcher);
      expect(result.issues).toEqual([]);
    }
    expect(values).toEqual([true, false]);
    expect(budgets).toEqual([
      { temperature: 0, max_tokens: 16384 },
      { temperature: 0, max_tokens: 3584 },
    ]);
    expect(rubricAuditTokenBudget(true).num_predict).toBeGreaterThan(rubricAuditTokenBudget(false).num_predict * 4);
  });

  it('propose des références scientifiques dans le même appel local, sans changer le barème', async () => {
    const mock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }>; model: string };
      expect(payload.messages[0].content).toContain('kind=scientific');
      expect(payload.messages[0].content).toContain('En une SEULE analyse');
      expect(payload.messages[0].content).toContain('Titre descriptif');
      return new Response(frame({ done: true, message: { content: JSON.stringify({ issues: [{
        kind: 'scientific', ref: 'C1', priority: 'high',
        reason: 'L’attendu scientifique peut être précisé.', question: 'Faut-il préciser les structures ?',
        options: ['Oui', 'Non'], suggestion: 'Vérifier la compatibilité de la structure et de la phase.',
      }] }) } }), { status: 200 });
    });
    const unchanged = JSON.stringify(rubric);
    const report = await auditLocalRubric(rubric, { endpoint: 'http://localhost:1234', model: 'qwen' }, mock as typeof fetch);
    expect(report.issues[0].kind).toBe('scientific');
    expect(mock).toHaveBeenCalledOnce();
    expect(JSON.stringify(rubric)).toBe(unchanged);
  });

  it('refuse les fournisseurs distants et les barèmes invalides sans contacter un modèle', async () => {
    const mock = vi.fn();
    await expect(auditLocalRubric(rubric, { endpoint: 'https://cloud.example.com', model: 'qwen' }, mock as typeof fetch)).rejects.toThrow(/locale/);
    await expect(auditLocalRubric({ ...rubric, criteria: [] }, { endpoint: 'http://localhost:1234', model: 'qwen' }, mock as typeof fetch)).rejects.toThrow(/critère/);
    expect(mock).not.toHaveBeenCalled();
  });

  it('annonce les étapes réellement observées, sans inventer de progression', async () => {
    const stages: string[] = [];
    const mock = vi.fn(async () => new Response(frame({ done: true, message: { content: '{"issues":[]}' } }), { status: 200 }));
    await auditLocalRubric(rubric, {
      endpoint: 'https://localhost:11435', model: 'qwen',
      onStage: (stage) => { stages.push(stage); },
    }, mock as typeof fetch);
    expect(stages).toEqual(['waiting', 'generating', 'validating']);
  });

  it('signale une réponse tronquée plutôt que de produire un faux audit', async () => {
    const fetcher = vi.fn(async () => new Response(frame({ done: true, done_reason: 'length', message: { content: '{"issues":[]}' } }), { status: 200 }));
    await expect(auditLocalRubric(rubric, { endpoint: 'http://127.0.0.1:11434', model: 'qwen' }, fetcher as typeof fetch)).rejects.toThrow(/3584 tokens maximum/);
    const thinkingFetcher = vi.fn(async () => new Response(frame({
      done: true, done_reason: 'length', eval_count: 16384,
      message: { thinking: 'raisonnement long', content: '{' },
    }), { status: 200 }));
    await expect(auditLocalRubric(rubric, {
      endpoint: 'http://127.0.0.1:11434', model: 'gemma4:12b', thinking: true,
    }, thinkingFetcher as typeof fetch)).rejects.toThrow(/16384 tokens maximum.*16384 tokens générés.*Thinking/);
  });
  it('reconstitue le JSON fragmenté, observe Thinking puis génération et fournit le compteur IA exact', async () => {
    const frames = [
      { message: { thinking: 'réflexion sur la mitose' }, done: false },
      { message: { thinking: ' puis clarification' }, done: false },
      { message: { content: '{"iss' }, done: false },
      { message: { content: 'ues":[]}' }, done: false },
      { done: true, done_reason: 'stop', eval_count: 42 },
    ].map(frame).join('');
    const bytes = new TextEncoder().encode(frames);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Deliberately split the JSON event and a Unicode sequence across reads.
        for (let offset = 0; offset < bytes.length; offset += 7) controller.enqueue(bytes.slice(offset, offset + 7));
        controller.close();
      },
    });
    const progress: Array<{ phase: string; thinkingCharacters: number; answerCharacters: number; generatedTokens?: number }> = [];
    const fetcher = vi.fn(async () => new Response(stream, { status: 200 }));
    const result = await auditLocalRubric(rubric, {
      endpoint: 'http://localhost:1234', model: 'gemma4:12b', thinking: true,
      onProgress: (event) => progress.push(event),
    }, fetcher as typeof fetch);
    expect(result.issues).toEqual([]);
    expect(progress.map((entry) => entry.phase)).toContain('thinking');
    expect(progress.map((entry) => entry.phase)).toContain('generating');
    expect(progress.at(-1)).toMatchObject({
      phase: 'validating', thinkingCharacters: 'réflexion sur la mitose puis clarification'.length,
      answerCharacters: '{"issues":[]}'.length, generatedTokens: 42,
    });
    expect(progress.find((entry) => entry.phase === 'thinking')?.answerCharacters).toBe(0);
  });

  it('rejette un flux interrompu sans événement final, même avec un JSON exploitable', async () => {
    const fetcher = vi.fn(async () => new Response(
      frame({ message: { content: '{"issues":[]}' }, done: false }) + '\n',
      { status: 200 },
    ));
    await expect(auditLocalRubric(rubric, {
      endpoint: 'http://localhost:1234', model: 'qwen',
    }, fetcher as typeof fetch)).rejects.toThrow(/interrompu avant sa confirmation/);
  });

  it('interrompt la lecture en cours de Thinking à la demande du professeur', async () => {
    const abort = new AbortController();
    const fetcher = vi.fn(async () => new Response(
      [frame({ message: { thinking: 'Je raisonne.' }, done: false }),
       frame({ message: { content: '{"issues":[]}' }, done: true })].join('\n') + '\n',
      { status: 200 },
    ));
    await expect(auditLocalRubric(rubric, {
      endpoint: 'http://localhost:1234', model: 'gemma4:12b', signal: abort.signal,
      onProgress: (progress) => { if (progress.phase === 'thinking') abort.abort(); },
    }, fetcher as typeof fetch)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('affiche une erreur IA renvoyée au milieu du stream, sans appliquer un résultat', async () => {
    const fetcher = vi.fn(async () => new Response(
      frame({ message: { thinking: 'analyse' }, done: false }) + '\n' +
      frame({ error: 'insufficient memory' }) + '\n',
      { status: 200 },
    ));
    await expect(auditLocalRubric(rubric, {
      endpoint: 'http://localhost:1234', model: 'gemma4:12b',
    }, fetcher as typeof fetch)).rejects.toThrow(/insufficient memory/);
  });

  it('masque les UUID dans le prompt et restaure les liens exacts depuis des références courtes', async () => {
    const scientificRubric: Rubric = { title: 'Mitose', criteria: [{
      id: 'criterion-113e-uuid', title: 'Titre', description: 'Titre commun aux quatre panneaux',
      maxPoints: 1, subcriteria: [{
        id: 'sub-uuid-72d1', title: 'Position', description: 'Sous la composition complète', maxPoints: 1,
      }],
    }] };
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      const prompt = request.messages[0].content;
      expect(prompt).toContain('C1.S1');
      expect(prompt).toContain('Sous la composition complète');
      expect(prompt).not.toContain('criterion-113e-uuid');
      expect(prompt).not.toContain('sub-uuid-72d1');
      expect(prompt).not.toContain('Répertoire exact des identifiants');
      const response = { issues: [{
        kind: 'clarification', ref: 'C1.S1', priority: 'high',
        reason: 'Un nom de phase ne suffit pas.', question: 'Quel titre est évalué ?',
        options: ['Titre global', 'Titre de phase'], suggestion: 'Évaluer uniquement le titre principal.',
      }] };
      return new Response(frame({ done: true, message: { content: JSON.stringify(response) } }), { status: 200 });
    });
    const report = await auditLocalRubric(scientificRubric, {
      endpoint: 'http://localhost:1234', model: 'gemma4:12b', thinking: true,
    }, fetcher as typeof fetch);
    expect(report.issues[0]).toMatchObject({
      criterionId: 'criterion-113e-uuid', subcriterionId: 'sub-uuid-72d1',
      suggestion: 'Évaluer uniquement le titre principal.',
    });
  });

});
it('uses authenticated Chat Completions on the same local host, without disclosing the key in the body', async () => {
  const request = vi.fn<typeof fetch>(async () => new Response(frame({ done: true, message: { content: '{"issues":[]}' } })));
  await auditLocalRubric(rubric, { endpoint: 'https://localhost:1234/api/v1/chat', apiKey: 'test-secret', model: 'vision' }, request);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe('https://localhost:1234/v1/chat/completions');
  expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-secret' });
  expect(init?.redirect).toBe('error');
  expect(init?.body).not.toContain('test-secret');
});
