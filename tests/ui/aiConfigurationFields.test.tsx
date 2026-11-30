// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { AiConfigurationFields } from '../../src/shared/ui/components/AiConfigurationFields.tsx';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('common AI configuration editor', () => {
  it.each(['ai', 'evaluation'] as const)('updates the %s editor and summary through controlled fields', prefix => {
    const node = document.createElement('div');
    document.body.append(node);
    const root = createRoot(node);
    const noop = vi.fn();
    function Editor() {
      const [configuration, update] = useState({
        ...defaultAiModelConfiguration, endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
        analysisModel: 'qwen/qwen3.8-27b@4bit', visionModel: 'reader',
      });
      return <AiConfigurationFields prefix={prefix} offerLaboratoryContext={prefix === 'evaluation'} configuration={configuration}
        models={[]} profileFields={null} disabled={false} connecting={false} connectionMessage="" connectionTone="info"
        onChange={patch => update(current => ({ ...current, ...patch }))}
        onReasoning={mode => update(current => ({ ...current, analysisThinking: mode !== 'off' && mode !== 'default' }))}
        onTransport={noop} onEndpoint={noop} onApiKey={noop} onConnect={noop} onCancel={noop} />;
    }
    const field = (label: string) => node.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    const click = (label: string) => { act(() => field(label).click()); };
    const summary = () => node.querySelector('.ai-config-summary')?.textContent;
    try {
      act(() => root.render(<Editor />));
      expect(summary()).toContain('qwen/qwen3.8-27b@4bit');
      expect(field('Générative').checked).toBe(true);
      click('Hybride logprobs');
      expect(field('Générative').checked).toBe(false);
      expect(field('Correction globale').disabled).toBe(true);
      expect(summary()).toContain('Hybride logprobs');
      click('Par sous-critère');
      click('×4');
      click('Zoom intelligent');
      click('Thinking');
      expect(summary()).toContain('GranularitéPar sous-critèreParallélisme×4ZoomActivéThinkingActivé');
      click('Préfixe multimodal expérimental');
      click('Séquentiel avec préfixe stable');
      expect(summary()).toContain('Parallélisme×1');
      expect(summary()).toContain('Préfixe multimodal stable');
      click('Requêtes indépendantes');
      expect(field('×4').checked).toBe(true);
      const experts = node.querySelector<HTMLDetailsElement>('.ai-config-experts')!;
      expect(experts.open).toBe(false);
      act(() => experts.querySelector('summary')!.click());
      expect(experts.open).toBe(true);
      expect(experts.querySelector<HTMLInputElement>('[id$="-temperature"]')?.value).toBe('');
      if (prefix === 'evaluation') {
        expect(field('Contexte mère partagé').disabled).toBe(true);
        click('Générative');
        click('Contexte mère partagé');
        expect(summary()).toContain('Présélectionné au laboratoire');
      } else {
        expect(field('Contexte mère partagé')).toBeNull();
      }
      click('Décisionnelle sur texte');
      expect(field('Zoom intelligent').disabled).toBe(true);
      expect(summary()).toContain('ZoomNon applicable');
    } finally {
      act(() => root.unmount());
      node.remove();
    }
  });
});

it('applies a preset, explains an incompatible API and resolves it explicitly', async () => {
  const node = document.createElement('div');
  document.body.append(node);
  const root = createRoot(node);
  const noop = vi.fn();
  const writeText = vi.fn().mockResolvedValue(undefined);
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const initial = {
    ...defaultAiModelConfiguration, apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat',
    apiKey: 'secret-token', analysisModel: 'local-model', analysisThinking: true, criterionConcurrency: 2 as const,
  };
  function Editor() {
    const [configuration, update] = useState(initial as typeof defaultAiModelConfiguration);
    return <AiConfigurationFields prefix="evaluation" path="laboratory" configuration={configuration}
      savedConfiguration={initial} offerLaboratoryContext models={[]} profileFields={null} disabled={false}
      connecting={false} connectionMessage="" connectionTone="info"
      onChange={patch => update(current => ({ ...current, ...patch }))}
      onTransport={() => update(current => ({ ...current, endpoint: 'http://localhost:1234/v1/responses' }))}
      onReasoning={noop} onEndpoint={noop} onApiKey={noop} onConnect={noop} onCancel={noop} />;
  }
  const button = (name: string) => node.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const click = (element: HTMLElement) => act(() => element.click());
  try {
    act(() => root.render(<Editor />));
    expect(button('Appliquer Cache multimodal').disabled).toBe(true);
    expect(node.textContent).toContain('Ce profil utilise Chat natif LM Studio');
    click(button('Appliquer Correction rapide'));
    expect(button('Appliquer Correction rapide').getAttribute('aria-pressed')).toBe('true');
    click(node.querySelector<HTMLInputElement>('input[aria-label="×8"]')!);
    expect(button('Personnalisée').getAttribute('aria-pressed')).toBe('true');
    click([...node.querySelectorAll('button')].find(item => item.textContent === 'Utiliser Responses sur ce serveur')!);
    click(button('Appliquer Cache multimodal'));
    expect(node.querySelector<HTMLInputElement>('input[aria-label="Contexte mère partagé"]')?.checked).toBe(true);
    click(node.querySelector<HTMLElement>('.ai-config-summary-details > summary')!);
    await act(async () => [...node.querySelectorAll('button')].find(item => item.textContent === 'Copier le résumé')!.click());
    expect(writeText.mock.calls[0]?.[0]).toContain('Configuration enregistrée');
    expect(writeText.mock.calls[0]?.[0]).not.toMatch(/secret-token|localhost/);
  } finally {
    act(() => root.unmount());
    node.remove();
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
