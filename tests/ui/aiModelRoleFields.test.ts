// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { defaultAiModelConfiguration, type AiModelConfiguration, type AiModelOption } from '../../src/shared/domain/aiModelProfiles.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiModelExpertFields, AiModelRoleFields } from '../../src/shared/ui/components/AiModelRoleFields.tsx';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const containers: Array<{ root: ReturnType<typeof createRoot>; node: HTMLDivElement }> = [];
afterEach(() => { for (const { root, node } of containers.splice(0)) { act(() => root.unmount()); node.remove(); } });
function render(overrides: Partial<AiModelConfiguration> & {
  prefix?: 'ai' | 'evaluation'; models?: AiModelOption[]; disabled?: boolean;
} = {}) {
  const node = document.createElement('div'); document.body.append(node);
  const root = createRoot(node); containers.push({ root, node });
  const { prefix = 'evaluation', models = [], disabled, ...settings } = overrides;
  const props = {
    prefix, models, disabled,
    configuration: { ...defaultAiModelConfiguration, generativeModel: 'qwen', decisionModel: 'tev1:4b', visionModel: 'ocr', ...settings },
    onChange: vi.fn(), onReasoning: vi.fn(),
  };
  act(() => root.render(createElement('div', {}, createElement(AiModelRoleFields, props), createElement(AiModelExpertFields, props))));
  return { node, props };
}

describe('shared AI model and expert fields', () => {
  it('has no invented decision catalogue before discovery, retaining only the saved identifier as text', () => {
    const { node } = render({ apiCompatible: true, endpoint: 'http://localhost:1234/v1/responses', decisionModel: 'previous-id' });
    const decision = node.querySelector<HTMLInputElement>('#evaluation-decision-model')!;
    expect(decision.tagName).toBe('INPUT');
    expect(decision.value).toBe('previous-id');
    expect(node.textContent).toContain('Aucun catalogue détecté');
  });

  it('preserves manually entered model names when the server lists different models', () => {
    const { node } = render({ models: [{ name: 'other' }] });
    expect(node.querySelector<HTMLSelectElement>('#evaluation-analysis-model')!.value).toBe('qwen');
    expect(node.querySelector<HTMLSelectElement>('#evaluation-decision-model')!.value).toBe('tev1:4b');
  });

  it('separates newly detected decision checkpoints and enables manual decision identifiers independently', () => {
    const { node, props } = render({ apiCompatible: true, endpoint: 'http://localhost:1234/v1/responses', decisionModel: 'pplx-decider-flash-v1.2',
      models: [{ name: 'qwen', decision: false }, { name: 'pplx-decider-flash-v1.2', decision: true, decisionInferred: true, vision: true },
        { name: 'unknown-decision', decision: true, vision: true }] });
    const generator = node.querySelector<HTMLSelectElement>('#evaluation-analysis-model')!;
    const decider = node.querySelector<HTMLSelectElement>('#evaluation-decision-model')!;
    expect(Array.from(generator.options).map(o => o.value)).toEqual(['', 'qwen']);
    expect(Array.from(decider.options).map(o => o.value)).toEqual(['', 'pplx-decider-flash-v1.2', 'unknown-decision']);
    expect(node.textContent).toContain('non confirmé par le catalogue natif');
    const manual = decider.closest('.evaluation-config-field')!.querySelector<HTMLButtonElement>('button')!;
    act(() => manual.click());
    expect(node.querySelector('#evaluation-decision-model')?.tagName).toBe('INPUT');
    expect(node.querySelector('#evaluation-analysis-model')?.tagName).toBe('SELECT');
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('shows a missing decision model without silently changing family', () => {
    const { node, props } = render({ correctionMethod: 'decision', decisionModel: '', apiCompatible: true });
    expect(node.textContent).toContain('Choisissez un modèle décisionnel');
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('exposes explicit reasoning levels for LM Studio', () => {
    const { node, props } = render({ prefix: 'ai' });
    const select = node.querySelector<HTMLSelectElement>('#ai-reasoning')!;
    expect(select.value).toBe('off');
    expect(Array.from(select.options).map(option => option.value)).toEqual(['default', 'off', 'low', 'medium', 'high']);
    act(() => { select.value = 'low'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(props.onReasoning).toHaveBeenCalledWith('low');
    expect(render({ disabled: true }).node.querySelector<HTMLSelectElement>('#evaluation-reasoning')?.disabled).toBe(true);
  });

  it('uses the native model metadata and keeps the saved choice readable', () => {
    const { node } = render({ apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat', analysisThinking: true, analysisReasoningEffort: 'high',
      models: [{ name: 'qwen', vision: true, tools: true, reasoningOptions: ['off', 'low'] }] });
    const select = node.querySelector<HTMLSelectElement>('#evaluation-reasoning')!;
    expect(select.value).toBe('high');
    expect(Array.from(select.options).map(option => option.value)).toEqual(['default', 'off', 'low', 'high']);
    expect(node.textContent).toContain('vision prise en charge');
    expect(node.textContent).toContain('modèle entraîné aux appels d’outils');
  });

  it('restores direct-image mode and visibly identifies an unsupported image model', () => {
    const { node } = render({ correctionMethod: 'visual-decision' });
    expect(node.querySelector<HTMLInputElement>('#evaluation-decision-model')!.value).toBe('tev1:4b');
    expect(node.textContent).toContain('Ce modèle n’est pas reconnu comme compatible');
  });

  it('restores the no-parameter choice for Instruct and exposes an explicit Thinking OFF on Responses', () => {
    const instruct = render({ apiCompatible: true, omitReasoningParameter: true, analysisThinking: true });
    expect(instruct.node.querySelector<HTMLSelectElement>('#evaluation-reasoning')?.value).toBe('default');
    const responses = render({ apiCompatible: true, endpoint: 'http://localhost:1234/v1/responses', analysisThinking: false });
    const select = responses.node.querySelector<HTMLSelectElement>('#evaluation-reasoning')!;
    expect(select.value).toBe('off');
    expect(select.querySelector('option[value="off"]')?.textContent).toBe('Désactivé');
    expect(responses.node.textContent).toContain('reasoning.effort = none');
    act(() => { select.value = 'default'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(responses.props.onReasoning).toHaveBeenCalledWith('default');
  });

  it('offers no imposed context threshold and supports a native Chat override', () => {
    const { node, props } = render({ apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat' });
    const input = node.querySelector<HTMLInputElement>('#evaluation-context-length')!;
    expect(input.value).toBe('');
    expect(input.placeholder).toContain('Automatique');
    expect(node.textContent).toContain('aucun context_length envoyé');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '16384');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(props.onChange).toHaveBeenCalledWith({ contextLength: 16384 });
    const preset = render({ apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat', contextLength: 16384 });
    expect(preset.node.querySelector<HTMLInputElement>('#evaluation-context-length')?.value).toBe('16384');
    expect(render({ apiCompatible: true, endpoint: 'https://server.example/v1/chat/completions' }).node.querySelector('#evaluation-context-length')).toBeNull();
    expect(render({ apiCompatible: false }).node.querySelector('#evaluation-context-length')).toBeNull();
    expect(render({ apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat', disabled: true })
      .node.querySelector<HTMLInputElement>('#evaluation-context-length')?.disabled).toBe(true);
  });

  it('offers a configurable zoom budget only for LM Studio generative mode', () => {
    const { node, props } = render({ apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat', smartZoom: true });
    const budget = node.querySelector<HTMLSelectElement>('#evaluation-zoom-budget')!;
    expect(budget.value).toBe('2');
    expect(Array.from(budget.options).map(option => Number(option.value))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    act(() => { budget.value = '8'; budget.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(props.onChange).toHaveBeenCalledWith({ smartZoomBudget: 8 });
    expect(render({ apiCompatible: true, endpoint: 'http://localhost:1234/v1/responses', smartZoom: true, smartZoomBudget: 4 }).node.querySelector<HTMLSelectElement>('#evaluation-zoom-budget')?.value).toBe('4');
    expect(render({ apiCompatible: true, endpoint: 'http://localhost:1234/v1/responses', smartZoom: false }).node.querySelector('#evaluation-zoom-budget')).toBeNull();
    expect(render({ endpoint: 'https://server.example/v1/chat/completions', smartZoom: true }).node.querySelector('#evaluation-zoom-budget')).toBeNull();
    expect(render({ apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat', smartZoom: true, correctionMethod: 'decision' })
      .node.querySelector('#evaluation-zoom-budget')).toBeNull();
  });
});
