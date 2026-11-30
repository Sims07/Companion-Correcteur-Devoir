import { expect, test, type Page } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

const profilesKey = 'companion-correcteur:ollama-profiles:v1';
const currentKey = 'companion-correcteur:ollama-configuration:v1';

async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  await page.getByRole('button', { name: 'Gérer les configurations' }).click();
  await page.getByRole('dialog', { name: 'Gérer les configurations IA' })
    .getByRole('button', { name: 'Modifier les réglages courants' }).click();
  return page.getByRole('dialog', { name: 'Créer ou modifier une configuration IA' });
}

test('applies and personalizes a preset, resolves the API explicitly and only saves on request', async ({ page }) => {
  const profile = {
    id: 'presets-profile', name: 'Profil de référence', mode: 'single', updatedAt: '2026-11-30',
    configuration: {
      endpoint: 'http://localhost:1234/api/v1/chat', apiCompatible: true, apiKey: 'test-token',
      visionModel: 'reader', analysisModel: 'qwen-demo', generativeModel: 'qwen-demo',
      secondAnalysisModel: '', arbitratorModel: '', diagnosticStrategy: 'single', analysisThinking: true,
      criterionByCriterion: true, criterionConcurrency: 2, contextLength: 20_000, analysisTemperature: .4,
    },
  };
  await page.addInitScript(({ key, profile }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([profile]));
  }, { key: profilesKey, profile });

  await page.goto('/');
  let editor = await openEditor(page);
  await editor.getByLabel('Charger un profil existant').selectOption(profile.id);
  const cache = editor.getByRole('button', { name: 'Appliquer Cache multimodal' });
  await expect(cache).toBeDisabled();
  await expect(cache).toHaveAccessibleDescription(/Chat natif LM Studio.*Responses/);
  await editor.getByRole('button', { name: 'Appliquer Correction rapide' }).click();
  await expect(editor.getByRole('radio', { name: '×4', exact: true })).toBeChecked();
  await expect(editor.getByRole('switch', { name: 'Thinking' })).not.toBeChecked();
  await editor.getByRole('radio', { name: '×8', exact: true }).check();
  await expect(editor.getByRole('button', { name: 'Personnalisée' })).toHaveAttribute('aria-pressed', 'true');
  await editor.getByRole('button', { name: 'Utiliser Responses sur ce serveur' }).first().click();
  await expect(editor.getByLabel('API des schémas')).toHaveValue('lmstudio-responses');
  await cache.click();
  await expect(editor.getByRole('switch', { name: 'Contexte mère partagé' })).toBeChecked();
  await editor.getByLabel('API des schémas').selectOption('lmstudio-chat');
  await expect(editor.getByRole('switch', { name: 'Contexte mère partagé' })).toBeChecked();
  await expect(editor.getByRole('switch', { name: 'Contexte mère partagé' })).toBeDisabled();
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '[]'), profilesKey)).toEqual([profile]);
  await editor.getByRole('button', { name: 'Retirer le contexte mère demandé' }).click();
  await editor.getByRole('radio', { name: '×8', exact: true }).check();
  await expect(editor.getByRole('radio', { name: 'Continu', exact: true })).toBeChecked();
  await editor.getByRole('radio', { name: 'Vagues synchronisées (expérimental)' }).check();
  await editor.getByRole('button', { name: 'Enregistrer la configuration' }).click();
  await page.reload();
  editor = await openEditor(page);
  await editor.getByLabel('Charger un profil existant').selectOption(profile.id);
  await expect(editor.getByRole('radio', { name: '×8', exact: true })).toBeChecked();
  await expect(editor.getByRole('radio', { name: 'Vagues synchronisées (expérimental)' })).toBeChecked();
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}'), currentKey)).toMatchObject({
    callScheduling: 'synchronized-waves',
    endpoint: profile.configuration.endpoint, apiKey: profile.configuration.apiKey, analysisModel: 'qwen-demo',
    contextLength: 20_000, analysisTemperature: .4, sharedResponsesLab: false, criterionConcurrency: 8,
  });
});
