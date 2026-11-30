import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

test('le laboratoire annule, relance, compare et exporte le contexte partagé', async ({ page }) => {
  test.setTimeout(180_000);
  const image = Buffer.from('UklGRjoAAABXRUJQVlA4IC4AAACQAwCdASpAAEAAPm02mEkkIyKhIggAgA2JaQAAEDdTUAV4hbkAAP77IYAAAAAA', 'base64');
  let withZoom = false;
  let comparing = false;
  await page.route(/scientific-mitosis-(?:10|5|0)(?:-[^/?.]+)?\.webp(?:\?.*)?$/, route =>
    ['image', 'fetch'].includes(route.request().resourceType()) ? route.fulfill({ contentType: 'image/webp', body: image }) : route.continue());
  await page.addInitScript(configuration => {
    const profile = (id: string, endpoint: string, hybridVisualChoice = false) => ({
      id, name: id, mode: 'single', updatedAt: new Date().toISOString(),
      configuration: { ...configuration, endpoint, analysisModel: 'vision', apiCompatible: true, hybridVisualChoice },
    });
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([
      profile('Responses local', location.origin + '/v1/responses'),
      profile('Hybride Responses', location.origin + '/v1/responses', true),
      profile('Chat', location.origin + '/api/v1/chat'),
    ]));
  }, defaultAiModelConfiguration);

  let parents = 0;
  const children: string[] = [];
  let decisionCalls = 0;
  let stall = false;
  let zoomRequest = '';
  let cropSize: { width: number; height: number } | undefined;
  let releaseParent: (() => void) | undefined;
  const respond = (text: string, id?: string) => ({ id, status: 'completed', output_text: text,
    usage: { input_tokens: 100, output_tokens: 2, input_tokens_details: { cached_tokens: 0 } } });
  await page.route('**/v1/responses', async route => {
    const body = route.request().postDataJSON();
    if (body.previous_response_id === 'resp_inspection') {
      expect(body.tools[0].name).toBe('inspect_region');
      await route.fulfill({ json: { id: 'resp_tool', status: 'completed', output: [{
        type: 'function_call', name: 'inspect_region', call_id: 'crop',
        arguments: JSON.stringify({ page: 1, x: .1, y: .1, width: .2, height: .2 }),
      }] } });
      return;
    }
    if (body.previous_response_id === 'resp_tool') {
      expect(body.input[0]).toMatchObject({ type: 'function_call_output', call_id: 'crop' });
      const data = body.input[1].content.find((entry: { type: string }) => entry.type === 'input_image').image_url;
      expect(data).toMatch(/^data:image\/png;base64,/);
      const png = Buffer.from(data.split(',')[1], 'base64');
      cropSize = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
      await route.fulfill({ json: respond(zoomRequest, 'resp_cropped') });
      return;
    }
    const content = body.input[0].content;
    const prompt = content.at(-1).text;
    if (body.store && !body.previous_response_id) {
      const parent = 'resp_parent_' + ++parents;
      if (stall) await new Promise<void>(resolve => { releaseParent = resolve; });
      await route.fulfill({ json: respond('OK', parent) }).catch(() => {});
      return;
    }
    if (body.previous_response_id) {
      expect(content).toHaveLength(1);
      children.push(body.previous_response_id);
    }
    if (body.max_output_tokens === 1 && prompt.includes('Réponds par une seule lettre')) {
      const letter = ++decisionCalls <= 5 ? 'D' : 'A';
      await route.fulfill({ json: { ...respond(letter), usage: { input_tokens: 100, output_tokens: 1 } } });
      return;
    }
    if (!prompt.includes('Réponds avec un JSON conforme à ce schéma :')) {
      await route.fulfill({ json: respond('OK') });
      return;
    }
    const schema = JSON.parse(prompt.split('Réponds avec un JSON conforme à ce schéma :\n').at(-1));
    const criteria = schema.properties.criteria.properties;
    const key = Object.keys(criteria)[0]!;
    const leaves = criteria[key].properties.subcriteria.properties;
    const subcriteria = Object.fromEntries(Object.keys(leaves).map(sub => [sub, {
      points: 0, evidence: 'Non observé', ...(leaves[sub].properties.observations
        ? { observations: { underlined: false, framed: false, uppercase: false } } : {}),
    }]));
    const grading = {
      criteria: { [key]: { evidence: 'Non observé', confidence: 'high', questionForTeacher: '', subcriteria } },
    };
    if (withZoom && (!comparing || schema.properties.inspection)) {
      expect(body.previous_response_id).toBe('resp_parent_' + parents);
      expect(body.tools).toBeUndefined();
      expect(body.store).toBe(true);
      expect(schema.properties.inspection).toBeDefined();
      if (!zoomRequest) {
        zoomRequest = JSON.stringify(grading);
        await route.fulfill({ json: respond(JSON.stringify({ ...grading, inspection: {
          kind: 'visual', detail: 'Pointe', reason: 'Petit détail', zone: 'En haut à gauche', verify: 'Cible',
        } }), 'resp_inspection') });
        return;
      }
    }
    await route.fulfill({ json: respond(JSON.stringify(grading), withZoom ? 'resp_' + key : undefined) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Évaluer les modèles' }).click();
  const nav = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await nav.getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('group', { name: 'Parcours de test' }).getByRole('button', { name: /Schémas scientifiques/ }).click();
  await page.getByRole('link', { name: 'Cache multimodal et contexte partagé' }).click();
  const panel = page.getByRole('region', { name: 'Parallélisme des schémas' });
  await expect(panel).toBeFocused();
  await panel.getByLabel('Profil de correction').selectOption({ label: 'Chat' });
  await expect(panel.locator('option[value=shared]')).toHaveAttribute('disabled', '');
  await panel.getByLabel('Profil de correction').selectOption({ label: 'Responses local' });
  await panel.getByLabel('Campagne').selectOption('shared');
  await panel.getByLabel('Schéma', { exact: true }).selectOption('A');
  await panel.getByLabel('Concurrence maximale').selectOption('4');
  const start = panel.getByRole('button', { name: 'Lancer le test du contexte mère' });

  stall = true;
  await start.click();
  await expect(start).toBeDisabled();
  await expect.poll(() => parents).toBe(1);
  await nav.getByRole('button', { name: 'Radars' }).click();
  await nav.getByRole('button', { name: 'Tests', exact: true }).click();
  await panel.getByRole('button', { name: 'Arrêter la comparaison' }).click();
  await expect(panel.getByRole('status')).toContainText('arrêtée');
  stall = false;
  releaseParent?.();

  await start.click();
  await expect(panel.getByRole('status')).toContainText('Comparaison des préfixes terminée.', { timeout: 45_000 });
  await expect(panel.getByRole('row')).toHaveCount(2);
  expect(children).toHaveLength(19);
  expect(new Set(children)).toEqual(new Set(['resp_parent_2']));
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Exporter la comparaison JSON' }).click();
  const result = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(result).toMatchObject({ complete: true, outcome: 'completed', planned: 1,
    samples: [{ prefixExperiment: { mode: 'shared-parent-parallel', successful: true,
      responses: { requests: 20, originalImages: 1, cachedPromptTokens: 0 } } }],
  });

  await panel.getByLabel('Campagne').selectOption('prefix');
  await panel.getByRole('button', { name: 'Comparer les préfixes' }).click();
  await expect(panel.getByRole('status')).toContainText('Comparaison des préfixes terminée.', { timeout: 100_000 });
  await expect(panel.getByRole('row')).toHaveCount(13);
  expect(parents).toBe(5);
  expect(children).toHaveLength(4 * 19);

  await panel.getByLabel('Profil de correction').selectOption({ label: 'Hybride Responses' });
  await expect(panel.getByLabel('Campagne')).toHaveValue('shared');
  await panel.getByLabel('Concurrence maximale').selectOption('8');
  await expect(panel).toContainText('zoom désactivé');
  await start.click();
  await expect(panel.getByRole('status')).toContainText('Comparaison des préfixes terminée.', { timeout: 40_000 });
  await expect(panel.getByRole('cell', { name: '19 appels · 14 décisions acceptées · 5 replis' })).toBeVisible();
  expect(parents).toBe(6);
  expect(children.slice(4 * 19)).toEqual(Array(24).fill('resp_parent_6'));
  const hybridDownload = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Exporter la comparaison JSON' }).click();
  const hybrid = JSON.parse(await readFile((await (await hybridDownload).path())!, 'utf8'));
  expect(hybrid).toMatchObject({ outcome: 'completed', samples: [{ peak: 8, prefixExperiment: {
    execution: { requestedMethod: 'hybrid-choice', effectiveMethod: 'hybrid-choice' },
    hybrid: { decisionCalls: 19, accepted: 14, fallbacks: 5 }, responses: { requests: 25, originalImages: 1 },
  } }] });

  withZoom = true;
  decisionCalls = 0;
  await page.reload();
  await page.getByRole('button', { name: 'Évaluer les modèles' }).click();
  await nav.getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('group', { name: 'Parcours de test' }).getByRole('button', { name: /Schémas scientifiques/ }).click();
  await page.getByRole('link', { name: 'Cache multimodal et contexte partagé' }).click();
  await panel.getByLabel('Profil de correction').selectOption({ label: 'Hybride Responses' });
  await panel.getByLabel('Campagne').selectOption('shared');
  await panel.getByLabel('Schéma', { exact: true }).selectOption('D');
  await panel.getByLabel('Concurrence maximale').selectOption('8');
  await panel.getByLabel('Activer le zoom intelligent').check();
  await start.click();
  await expect(panel.getByRole('status')).toContainText('Comparaison des préfixes terminée.', { timeout: 45_000 });
  expect(cropSize).toEqual({ width: 360, height: 312 });
  await panel.getByText('Diagnostic du schéma D · Hybride · avec zoom').click();
  await expect(panel.getByRole('cell', { name: '1 recadrage(s) envoyé(s)', exact: true })).toBeVisible();
  await panel.getByText('Chronologie des requêtes').click();
  await expect(panel.getByRole('cell', { name: /^Inspection · / }).first()).toBeVisible();
  const zoomDownload = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Exporter la comparaison JSON' }).click();
  const zoomResult = JSON.parse(await readFile((await (await zoomDownload).path())!, 'utf8'));
  const serialized = JSON.stringify(zoomResult);
  expect(serialized).not.toMatch(/data:image|resp_parent_|resp_inspection|Petit détail|previous_response_id/);
  expect(zoomResult).toMatchObject({ complete: true, outcome: 'completed',
    samples: [{ level: 8, peak: 8, prefixExperiment: { successful: true, execution: { effectiveMethod: 'hybrid-choice', zoomEnabled: true },
      leaves: expect.arrayContaining([expect.objectContaining({
        zoom: expect.objectContaining({ requested: true, transmitted: 1, readableCrops: 1 }),
      })]),
      hybrid: { decisionCalls: 19, accepted: 14, fallbacks: 5 }, responses: { requests: 27, originalImages: 1, crops: 1 } } }],
  });
  comparing = true;
  decisionCalls = 0;
  zoomRequest = '';
  await panel.getByLabel('Campagne').selectOption('shared-comparison');
  await panel.getByLabel('Générative avec zoom', { exact: true }).uncheck();
  await panel.getByLabel('Hybride décisionnelle', { exact: true }).uncheck();
  await panel.getByLabel('Schéma A', { exact: true }).uncheck();
  await panel.getByLabel('Schéma B', { exact: true }).uncheck();
  await panel.getByLabel('Schéma C', { exact: true }).uncheck();
  await panel.getByLabel('Schéma D', { exact: true }).check();
  await panel.getByLabel('Répétitions', { exact: true }).selectOption('1');
  await panel.getByLabel('État initial du cache').selectOption('cold-confirmed');
  const compare = panel.getByRole('button', { name: 'Comparer les stratégies', exact: true });
  await expect(compare).toBeDisabled();
  await panel.getByLabel('État initial du cache').selectOption('unknown');
  await compare.click();
  await expect(panel.getByRole('status')).toContainText('Comparaison des stratégies terminée.', { timeout: 60_000 });
  await expect(panel.getByRole('cell', { name: 'A ×8 · Générative', exact: true })).toBeVisible();
  await expect(panel.getByRole('cell', { name: 'D ×8 · Hybride décisionnelle avec zoom', exact: true })).toBeVisible();
  const comparisonDownload = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Exporter les stratégies JSON' }).click();
  const comparison = JSON.parse(await readFile((await (await comparisonDownload).path())!, 'utf8'));
  expect(comparison).toMatchObject({ complete: true, outcome: 'completed', protocol: { cache: 'unknown', warmups: 0 } });
  expect(comparison.samples).toHaveLength(2);

});
