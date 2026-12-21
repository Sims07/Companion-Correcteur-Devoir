// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';
import type { BiologyRadarObservation } from '../../src/evaluation/domain/biologyTeacherRadar.ts';
import { BiologyTeacherRadar } from '../../src/evaluation/ui/components/BiologyTeacherRadar.tsx';

const profiles = [{ id: 'qwen', name: 'Qwen', mode: 'single' as const,
  configuration: { ...defaultAiModelConfiguration, analysisModel: 'qwen:4b',
    generativeModel: 'qwen:4b', correctionMethod: 'generative' as const },
  updatedAt: '2026-11-11T10:00:00Z' }];
const records: BiologyRadarObservation[] = ['A','B','C'].map((caseId, index) => ({
  id: 'item:' + caseId, profileId: 'qwen', profile: 'Qwen', model: 'qwen:4b',
  provider: 'openai-compatible', method: 'generative', protocol: 'contract', caseId,
  recordedAt: '2026-11-11T10:00:00Z', status: 'success',
  score: [10,0,5][index]!, referenceScore: [10,0,5][index]!,
  decisions: Array.from({ length: 10 }, (_, i) => {
    const expected = index === 0 ? 1 : index === 1 ? 0 : i < 5 ? 1 : 0;
    return { id: 'p' + i, expected: expected as 0 | 1, awarded: expected };
  }),
}));

describe('biology teacher radar UI', () => {
  beforeEach(() => window.localStorage.clear());
  it('puts the professor score first, marks missing traps and launches the matching profile', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const root = createRoot(mount);
    const onEvaluate = vi.fn();
    const onShowTests = vi.fn();
    await act(async () => root.render(createElement(BiologyTeacherRadar,
      { history: records, profiles, busy: false, onEvaluate, onShowTests })));
    expect(mount.querySelector('[aria-label="Résultat biologique du LLM"]')?.textContent).toContain('Indice partiel');
    expect(mount.querySelector('[aria-label="Résultat biologique du LLM"]')?.textContent).toContain('5 / 6');
    expect(mount.querySelector('[aria-label="Radar de correction biologique"]')?.textContent).toContain('Cas pièges');
    expect(mount.querySelector('[aria-label="Classement de correction biologique"]')?.textContent).toContain('Aucun classement définitif');
    const launch = [...mount.querySelectorAll('button')].find((item) => item.textContent === 'Évaluer le modèle')!;
    await act(async () => (launch as HTMLButtonElement).click());
    expect(onEvaluate).toHaveBeenCalledWith('qwen');
    const more = [...mount.querySelectorAll('button')].find((item) => item.textContent === 'Voir les tests biologiques')!;
    await act(async () => (more as HTMLButtonElement).click());
    expect(onShowTests).toHaveBeenCalledWith('repeatability');
    await act(async () => root.unmount());
    mount.remove();
  });

  it('displays a finished radar and an explicit uncertainty warning after the E/F traps', async () => {
    const stressed: BiologyRadarObservation[] = ['D', 'E', 'F', 'G'].map((caseId) => ({
      ...records[0]!,
      id: 'stress:' + caseId, caseId, referenceScore: caseId === 'E' ? 10 : caseId === 'F' ? 7 : 0,
      score: caseId === 'E' ? null : caseId === 'F' ? 4 : 0,
      decisions: Array.from({ length: 10 }, (_, index) => {
        const expected = caseId === 'E' ? 1 : caseId === 'F' && index < 7 ? 1 : 0;
        const awarded = caseId === 'E' ? index < 7 ? null : 1 : caseId === 'F' && index < 4 ? 1 : 0;
        return { id: 'p' + index, expected: expected as 0 | 1, awarded };
      }),
    }));
    const mount = document.createElement('div');
    document.body.append(mount);
    const root = createRoot(mount);
    await act(async () => root.render(createElement(BiologyTeacherRadar,
      { history: [...records, ...stressed], profiles, busy: false, onEvaluate: vi.fn(), onShowTests: vi.fn() })));
    const headline = mount.querySelector('[aria-label="Résultat biologique du LLM"]')!;
    expect(headline.textContent).toContain('6 / 6');
    expect(headline.textContent).not.toContain('Indice partiel');
    expect(mount.textContent).toContain('7 décisions non tranchées');
    expect(mount.textContent).toContain('À vérifier');
    expect(mount.textContent).toContain('Absence d’erreur majeure');
    expect(mount.textContent).toContain('Pire écart de note observé');
    expect(mount.querySelector('.biology-radar-missing')).toBeNull();
    expect(mount.querySelector('[aria-label="Classement de correction biologique"]')?.textContent).toContain('qwen:4b');
    await act(async () => root.unmount());
    mount.remove();
  });

  it('never labels a configured but untested model as evaluated', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const root = createRoot(mount);
    await act(async () => root.render(createElement(BiologyTeacherRadar, {
      history: [], profiles, busy: false, onEvaluate: vi.fn(), onShowTests: vi.fn(),
    })));
    expect(mount.textContent).toContain('0 / 6');
    expect(mount.textContent).toContain('—');
    await act(async () => root.unmount());
    mount.remove();
  });
  it('remembers the tested LLM and protocol when returning from the test tab', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const other = { ...profiles[0]!, id: 'gemma', name: 'Gemma', configuration: {
      ...profiles[0]!.configuration, analysisModel: 'gemma:9b', generativeModel: 'gemma:9b',
    } };
    const props = { history: records, profiles: [...profiles, other], busy: false,
      onEvaluate: vi.fn(), onShowTests: vi.fn() };
    const first = createRoot(mount);
    await act(async () => first.render(createElement(BiologyTeacherRadar, props)));
    const llm = mount.querySelector<HTMLSelectElement>('select[aria-label="Choisir un LLM biologique"]')!;
    const chosen = [...llm.options].find((option) => option.textContent?.includes('Gemma · Think Off'))!.value;
    await act(async () => {
      llm.value = chosen;
      llm.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const protocol = mount.querySelector<HTMLSelectElement>('select[aria-label="Protocole du radar biologique"]')!;
    await act(async () => {
      protocol.value = 'standard';
      protocol.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => first.unmount());
    const second = createRoot(mount);
    await act(async () => second.render(createElement(BiologyTeacherRadar, props)));
    expect(mount.querySelector<HTMLSelectElement>('select[aria-label="Protocole du radar biologique"]')?.value).toBe('standard');
    // Changing protocol intentionally clears the model; choosing it again must survive navigation.
    const restored = mount.querySelector<HTMLSelectElement>('select[aria-label="Choisir un LLM biologique"]')!;
    await act(async () => {
      restored.value = chosen;
      restored.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => second.unmount());
    const third = createRoot(mount);
    await act(async () => third.render(createElement(BiologyTeacherRadar, props)));
    expect(mount.querySelector<HTMLSelectElement>('select[aria-label="Choisir un LLM biologique"]')?.value).toBe(chosen);
    await act(async () => third.unmount());
    mount.remove();
  });

});

it('the dashboard runs only missing traps and links the reference copies for the chosen LLM', async () => {
  const { EvaluationRadarHome } = await import('../../src/evaluation/ui/components/EvaluationRadarHome.tsx');
  const rootNode = document.createElement('div');
  const root = createRoot(rootNode);
  const runBiology = vi.fn();
  const campaigns = vi.fn();
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [], history: records, profiles, model: 'qwen:4b', choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns, runScience: vi.fn(), runBiology,
  })));
  const card = rootNode.querySelector('article[aria-label="Biologie"]')!;
  expect(card.textContent).toContain('5/6 axes');
  expect(card.textContent).toContain('100 / 100');
  const action = (text: string) => [...card.querySelectorAll('button')].find(button => button.textContent === text)!;
  action('Compléter les tests').click();
  expect(runBiology).toHaveBeenCalledWith('qwen', false, true);
  action('Voir les campagnes').click();
  expect(campaigns).toHaveBeenCalledWith('biology', 'qwen:4b', expect.arrayContaining(records.map(r => r.id)));
  await act(async () => root.unmount());
});
