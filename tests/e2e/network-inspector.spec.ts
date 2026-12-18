import { openCustomTests } from './helpers/evaluation-models.ts';
import { expect, test } from '@playwright/test';

test.describe('capture réseau facultative', () => {
  test.use({ storageState: {
    cookies: [],
    origins: [{ origin: 'http://127.0.0.1:4173', localStorage: [
      { name: 'companion:workspace-visibility:v1', value: JSON.stringify({ laboratory: true, radar: true, observability: true }) },
    ] }],
  } });

  test('enregistre uniquement sur activation et conserve le réglage après F5', async ({ page }) => {
    await page.route('**/capture-opt-in-*', route => route.fulfill({ contentType: 'text/plain', body: 'OK' }));
    await page.goto('/#/reseau');
    const capture = page.getByText('Capture désactivée.', { exact: false });
    const settings = () => page.getByRole('button', { name: 'Paramètres généraux', exact: true }).click();
    const toggle = page.getByLabel('Enregistrer les requêtes réseau');
    const probe = (name: string) => page.evaluate(async marker => (await fetch('/capture-opt-in-' + marker)).text(), name);
    await expect(capture).toBeVisible();
    expect(await probe('avant')).toBe('OK');
    await settings();
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.keyboard.press('Escape');
    expect(await probe('pendant')).toBe('OK');
    await expect(page.getByRole('listitem').filter({ hasText: 'capture-opt-in-pendant' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'capture-opt-in-avant' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('listitem').filter({ hasText: 'capture-opt-in-pendant' })).toBeVisible();
    await settings();
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await page.keyboard.press('Escape');
    expect(await probe('apres')).toBe('OK');
    await page.reload();
    await expect(capture).toBeVisible();
    await settings();
    await toggle.check();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listitem').filter({ hasText: 'capture-opt-in-pendant' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'capture-opt-in-apres' })).toHaveCount(0);
  });
});

test('Debug exposes live HTTP requests and their response details', async ({ page }) => {
  await page.addInitScript(() => {
    const startedAt = new Date().toISOString();
    window.localStorage.setItem('companion-correcteur:network-inspector:v1', JSON.stringify([{
      id: 'network-inspector-intent-fixture',
      method: 'POST',
      url: 'http://127.0.0.1:4173/network-inspector-intent-fixture',
      intent: 'Vérifier le détail réseau',
      context: 'Test Playwright',
      startedAt,
      durationMs: 12,
      state: 'success',
      status: 200,
      statusText: 'OK',
      requestHeaders: {},
      responseHeaders: {},
      requestBody: '',
      responseBody: '',
      error: null,
    }, {
      id: 'network-inspector-timeout-fixture',
      method: 'POST',
      url: 'http://127.0.0.1:4173/ollama-timeout-fixture',
      intent: 'Évaluer les attendus du schéma',
      context: 'Modèle gemma4:12b',
      startedAt,
      durationMs: 1_200_000,
      state: 'error',
      status: null,
      statusText: '',
      requestHeaders: {},
      responseHeaders: {},
      requestBody: '',
      responseBody: '',
      error: 'Le modèle n’a pas envoyé de première réponse après 20 minutes.',
    }, {
      id: 'network-inspector-thinking-fixture',
      method: 'POST',
      url: 'https://localhost:11435/api/chat',
      intent: 'Vérifier et clarifier le barème',
      context: 'Modèle local : gemma4:12b',
      startedAt,
      durationMs: 5000,
      state: 'success',
      status: 200,
      statusText: 'OK',
      requestHeaders: {},
      responseHeaders: {},
      requestBody: '{"think":true,"stream":true}',
      responseBody: JSON.stringify({ message: { thinking: 'Je vérifie la cohérence scientifique.' }, done: false }) + '\n' +
        JSON.stringify({ message: { content: '{"score":' }, done: false }) + '\n' +
        JSON.stringify({ message: { content: '10}' }, done: false }) + '\n',
      thinkingBody: 'Je vérifie la cohérence scientifique.\n'.repeat(100),
      error: null,
    }]));
  });
  await page.route('**/network-inspector-probe', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ observed: true }) });
  });
  await page.goto('/');
  await page.evaluate(async () => {
    await fetch('/network-inspector-probe', { method: 'GET' });
  });

  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Suivi & diagnostic' }).click();
  await page.getByRole('navigation', { name: 'Détails du suivi' }).getByRole('button', { name: 'Inspecteur réseau' }).click();
  await expect(page.getByRole('heading', { name: 'Inspecteur réseau' })).toBeVisible();
  const request = page.getByRole('listitem').filter({ hasText: 'network-inspector-probe' });
  await expect(request).toBeVisible();
  await expect(request).toContainText('200');
  await expect(request).toContainText('Intention non renseignée');
  await expect(request).toContainText(/\d{2}:\d{2}:\d{2}/);
  await request.click();
  const details = page.getByRole('region', { name: 'Détail de la requête' });
  const intentDetails = details.getByRole('region', { name: 'Intention de la requête' });
  await expect(intentDetails).toContainText('Intention non renseignée');

  const annotatedRequest = page.getByRole('listitem').filter({ hasText: 'network-inspector-intent-fixture' });
  await annotatedRequest.click();
  await expect(intentDetails).toContainText('Vérifier le détail réseau');
  await expect(intentDetails).toContainText('Test Playwright');

  const abortedRequest = page.getByRole('listitem').filter({ hasText: 'ollama-timeout-fixture' });
  await abortedRequest.click();
  await page.getByRole('button', { name: 'Payload' }).click();
  await expect(intentDetails.getByRole('alert')).toContainText('première réponse après 20 minutes');
  await expect(intentDetails.getByRole('alert')).toContainText('sans réponse HTTP');

  await page.setViewportSize({ width: 1440, height: 1150 });
  const thinkingRequest = page.getByRole('listitem').filter({ hasText: 'Vérifier et clarifier le barème' });
  await thinkingRequest.click();
  await page.getByRole('button', { name: 'Thinking' }).click();
  await expect(details.getByRole('heading', { name: 'Thinking reçu du modèle' })).toBeVisible();
  await expect(details).toContainText('Je vérifie la cohérence scientifique.');
  // A long streamed thinking trace fills the available panel instead of stopping at 330 px.
  const thinkingArea = details.locator('.network-detail-section pre');
  const thinkingSize = await thinkingArea.evaluate((pre) => {
    const panel = pre.closest('.network-request-details')!.getBoundingClientRect();
    const content = pre.getBoundingClientRect();
    return { height: content.height, bottomGap: panel.bottom - content.bottom, scrollHeight: pre.scrollHeight, clientHeight: pre.clientHeight };
  });
  expect(thinkingSize.height).toBeGreaterThan(330);
  expect(thinkingSize.bottomGap).toBeLessThan(36);
  expect(thinkingSize.scrollHeight).toBeGreaterThan(thinkingSize.clientHeight);
  await page.getByRole('button', { name: 'Message' }).click();
  await expect(details.getByRole('heading', { name: 'Message reçu du modèle' })).toBeVisible();
  await expect(details).toContainText('"score": 10');
  const messageBottomGap = await details.locator('.network-detail-section pre').evaluate((pre) =>
    pre.closest('.network-request-details')!.getBoundingClientRect().bottom - pre.getBoundingClientRect().bottom);
  expect(messageBottomGap).toBeLessThan(36);

  // The live browser observer must decode local LM Studio SSE instead of
  // showing empty Message/Thinking tabs while Response contains data frames.
  const sse = [
    { choices: [{ delta: { role: 'assistant', content: '' } }] },
    { choices: [{ delta: { reasoning_content: 'Raisonnement local' } }] },
    { choices: [{ delta: { content: '{"grade":9.5}' }, finish_reason: 'stop' }] },
  ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n';
  await page.route('**/v1/chat/completions', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse });
  });
  await page.evaluate(async () => {
    await fetch('/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'google/gemma-4-12b-qat', stream: true, reasoning_effort: 'none',
        messages: [{ role: 'user', content: 'Note la copie' }] }),
    }).then(response => response.text());
  });
  const lmStudioRequest = page.getByRole('listitem').filter({ hasText: '/v1/chat/completions' });
  await expect(lmStudioRequest).toBeVisible();
  await lmStudioRequest.click();
  await expect(intentDetails).toContainText('Raisonnement demandé');
  await expect(intentDetails).toContainText('reasoning_effort: none');
  await page.getByRole('button', { name: 'Message' }).click();
  await expect(details.getByRole('heading', { name: 'Message reçu du modèle' })).toBeVisible();
  await expect(details.locator('.network-detail-section pre')).toContainText('"grade": 9.5');
  await page.getByRole('button', { name: 'Thinking' }).click();
  await expect(details.locator('.network-detail-section pre')).toContainText('Raisonnement local');

  await page.route('**/api/v1/chat', route => route.fulfill({ contentType: 'text/event-stream',
    body: 'event: message.delta\ndata: {"type":"message.delta","content":"Titre souligné"}\n\n' }));
  await page.evaluate(() => fetch('/api/v1/chat', { method: 'POST',
    body: JSON.stringify({ reasoning: 'off', previous_response_id: 'resp_first', input: 'Titre ?' }) }).then(r => r.text()));
  await page.getByRole('listitem').filter({ hasText: '/api/v1/chat' }).click();
  await expect(intentDetails).toContainText('reasoning: off');
  await page.getByRole('button', { name: 'Message' }).click();
  await expect(details.locator('.network-detail-section pre')).toContainText('Titre souligné');

  await request.click();
  await page.getByRole('button', { name: 'Response' }).click();
  await expect(page.getByText(/"observed": true/)).toBeVisible();
});

test('HTTP 200 and a reasoning-only Responses result have separate diagnostics', async ({ page }) => {
  await page.route('**/v1/responses', route => route.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: [
      { type: 'response.reasoning_text.delta', delta: 'Analyse' },
      { type: 'response.completed', response: { output: [], usage: {
        output_tokens: 18, output_tokens_details: { reasoning_tokens: 18 },
      } } },
    ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
  }));
  await page.goto('/');
  await page.evaluate(async () => {
    const response = await fetch('/v1/responses', {
      method: 'POST',
      body: JSON.stringify({ stream: true, max_output_tokens: 20, reasoning: { effort: 'none' } }),
    });
    await response.text();
  });
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Suivi & diagnostic' }).click();
  await page.getByRole('navigation', { name: 'Détails du suivi' }).getByRole('button', { name: 'Inspecteur réseau' }).click();
  const row = page.getByRole('listitem').filter({ hasText: '/v1/responses' });
  await expect(row).toContainText('200');
  await row.click();
  await page.getByRole('region', { name: 'Détail de la requête' }).getByText('Détails techniques', { exact: true }).click();
  const diagnostics = page.getByLabel('Génération Responses');
  await expect(diagnostics).toContainText('Aucun verdict produit');
  await expect(diagnostics).toContainText('Statut fournisseur completed');
  await expect(diagnostics).toContainText('Budget de génération 20');
  await expect(diagnostics).toContainText('Tokens de raisonnement 18');
  await expect(diagnostics).toContainText('Tokens de sortie hors raisonnement 0');
});


test('exports HTTP and generation errors without private content', async ({ page }) => {
  await page.addInitScript(() => {
    const common = {
      method: 'POST', url: 'https://private-server.local/v1/responses', intent: 'Évaluer les attendus du schéma · 1/4 · PRIVATE_COPY',
      context: 'PRIVATE_STUDENT', startedAt: new Date().toISOString(), durationMs: 532,
      statusText: '', requestHeaders: { authorization: 'SECRET' }, responseHeaders: {},
      requestBody: JSON.stringify({ model: 'qwen/qwen3.8-27b@4bit', input: 'PRIVATE_PROMPT' }), error: null,
    };
    localStorage.setItem('companion-correcteur:network-inspector:v1', JSON.stringify([
      { ...common, id: 'http-error', state: 'error', status: 500,
        responseBody: JSON.stringify({ error: { message: 'Model does not exist.', type: 'internal_error', code: 'unknown' } }) },
      { ...common, id: 'generation-error', state: 'success', status: 200, responseBody: 'PRIVATE_OUTPUT',
        messageBody: '{"PRIVATE_ANSWER":', messageCharacters: 18,
        responsesDiagnostics: { outcome: 'json-invalid', providerStatus: 'completed' } },
      { ...common, id: 'success', state: 'success', status: 200, responseBody: 'PRIVATE_OUTPUT',
        responsesDiagnostics: { outcome: 'json-valid' } },
    ]));
  });
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Suivi & diagnostic' }).click();
  const inspector = page.getByRole('region', { name: 'Inspecteur réseau' });
  await inspector.getByRole('button', { name: 'Erreurs', exact: true }).click();
  await expect(inspector.getByRole('listitem')).toHaveCount(2);
  const downloadPromise = page.waitForEvent('download');
  await inspector.getByRole('button', { name: 'Exporter les erreurs (2)', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^companion-erreurs-reseau-.*\.json$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString('utf8');
  const report = JSON.parse(raw);
  expect(report.errors).toHaveLength(2);
  expect(report.errors).toEqual(expect.arrayContaining([
    expect.objectContaining({ httpStatus: 500, errorMessage: 'Model does not exist.' }),
    expect.objectContaining({ httpStatus: 200, outcome: 'json-invalid' }),
  ]));
  expect(raw).not.toMatch(/PRIVATE_|SECRET|private-server/);
  const includeAnswers = inspector.getByRole('checkbox', { name: /Inclure les réponses du modèle en erreur/ });
  await expect(includeAnswers).not.toBeChecked();
  await includeAnswers.check();
  const detailedPromise = page.waitForEvent('download');
  await inspector.getByRole('button', { name: 'Exporter les erreurs (2)', exact: true }).click();
  const detailedStream = await (await detailedPromise).createReadStream();
  const detailedChunks: Buffer[] = [];
  for await (const chunk of detailedStream) detailedChunks.push(Buffer.from(chunk));
  const detailedRaw = Buffer.concat(detailedChunks).toString('utf8');
  expect(JSON.parse(detailedRaw)).toMatchObject({ modelAnswersIncluded: true });
  expect(detailedRaw).toContain('PRIVATE_ANSWER');
  expect(detailedRaw).not.toMatch(/PRIVATE_OUTPUT|PRIVATE_PROMPT|PRIVATE_COPY|PRIVATE_STUDENT|SECRET|private-server/);
});

test('keeps the Responses message and raw stream readable when grading fails on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 680 });
  await page.addInitScript(() => {
    const target = { correctionId: 'fixture-correction', targetId: 'fixture-target', kind: 'subcriterion', index: 9, total: 19 };
    const call = { id: 'fixture-call', target, networkId: 'fixture-request', attempt: 1, purpose: 'grading', validation: 'not-run' };
    const message = '{"observation":"Titre lisible"}**';
    localStorage.setItem('companion-correcteur:grading-diagnostics:v1', JSON.stringify([{ target, result: 'failed', attempts: 1, calls: [call] }]));
    localStorage.setItem('companion-correcteur:network-inspector:v1', JSON.stringify([{
      id: 'fixture-request', method: 'POST', url: 'https://fixture.local/v1/responses', state: 'success',
      status: 200, statusText: 'OK', startedAt: new Date().toISOString(), durationMs: 2730, intent: 'Évaluer les attendus du schéma',
      context: 'Modèle local · analyse sans relecture des images', requestHeaders: {}, responseHeaders: {}, error: null,
      requestBody: '{"reasoning":{"effort":"none"}}',
      responseBody: 'event: response.in_progress\ndata: {"type":"response.in_progress"}\n\nevent: response.output_text.delta\ndata: ' + JSON.stringify({ type: 'response.output_text.delta', delta: message }) + '\n\n',
      messageBody: message, tokenUsage: { completionTokens: 114, reasoningTokens: 0 }, generationBudget: 2048,
      smartZoom: { used: 0, budget: 2, rejected: 2, rejectionBudget: 2, phase: 'rejections' },
      responsesDiagnostics: { outcome: 'json-repairable', providerStatus: 'completed' },
      gradingLink: { targetId: target.targetId, callId: call.id },
    }]));
  });
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Suivi & diagnostic' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Évaluer les attendus du schéma' }).click();
  const details = page.getByRole('region', { name: 'Détail de la requête' });
  const disclosure = details.locator('details');
  const message = details.getByLabel('Message reçu du modèle', { exact: true });
  await expect(details.getByRole('button', { name: 'Message', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(disclosure.locator('summary')).toContainText('Échec définitif');
  await expect(disclosure).not.toHaveAttribute('open', '');
  await expect(message).toHaveText('{"observation":"Titre lisible"}**');
  expect((await message.boundingBox())!.height).toBeGreaterThan(140);

  await disclosure.locator('summary').click();
  await expect(details.getByRole('region', { name: 'Diagnostic de correction' })).toContainText('Validation métier non exécutée');
  await expect(details.getByLabel('Génération Responses')).toContainText('Tokens générés 114');
  await details.getByRole('button', { name: 'Response', exact: true }).click();
  const raw = details.getByLabel('Response body', { exact: true });
  await expect(raw).toContainText('event: response.output_text.delta');
  expect((await raw.boundingBox())!.height).toBeGreaterThan(140);
  await raw.scrollIntoViewIfNeeded();
  await expect(raw).toBeInViewport({ ratio: 0.5 });

  await page.setViewportSize({ width: 1024, height: 680 });
  await raw.scrollIntoViewIfNeeded();
  await expect(raw).toBeInViewport({ ratio: 0.5 });
});
