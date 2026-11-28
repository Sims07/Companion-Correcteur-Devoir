import { expect, test } from '@playwright/test';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

test('le benchmark conserve une exécution en navigation et permet un nouvel essai', async ({page}) => {
  test.setTimeout(180_000);
  // This is a transport/queue test, not a visual recognition benchmark.
  // Keep actual image decoding and image-bearing HTTP calls but use a small
  // valid WebP so 16 simultaneous copies cannot exhaust the CI browser.
  const image = Buffer.from('UklGRjoAAABXRUJQVlA4IC4AAACQAwCdASpAAEAAPm02mEkkIyKhIggAgA2JaQAAEDdTUAV4hbkAAP77IYAAAAAA', 'base64');
  await page.route(/scientific-mitosis-(?:10|5|0)(?:-[^/?.]+)?\.webp(?:\?.*)?$/, route =>
    route.fulfill({ contentType: 'image/webp', body: image }));
  await page.addInitScript(configuration => {
    if (location.origin === 'null') return;
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id:'parallel-test', name:'Vision test', mode:'single', updatedAt:new Date().toISOString(),
      configuration:{...configuration,endpoint:location.origin+'/api/v1/chat',analysisModel:'vision',apiCompatible:true},
    }]));
  }, defaultAiModelConfiguration);
  page.on('pageerror', error => console.error('DIAGRAM PAGEERROR', error.stack || error.message));
  page.on('console', message => { if (message.type() === 'error') console.error('DIAGRAM CONSOLE', message.text()); });
  const response = await page.goto('/');
  console.log('DIAGRAM STARTUP', JSON.stringify({
    url: page.url(), status: response?.status(), title: await page.title(),
    body: (await page.locator('body').innerText()).slice(0, 1500),
    html: (await page.locator('body').innerHTML()).slice(0, 1500),
    scripts: await page.locator('script').evaluateAll(items => items.map(item => (item as HTMLScriptElement).src)),
  }));
  await page.screenshot({ path: 'test-results/diagram-concurrency-debug.png', fullPage: true });
  await expect(page.getByRole('button',{name:'Évaluer les modèles'})).toBeVisible({timeout:30_000});
  await page.getByRole('button',{name:'Évaluer les modèles'}).click();
  const nav = page.getByRole('navigation',{name:'Espaces de l’évaluation'});
  const tests = nav.getByRole('button',{name:'Tests',exact:true});
  await tests.click();
  await page.getByRole('group',{name:'Parcours de test'}).getByRole('button',{name:/Schémas scientifiques/}).click();
  const panel = page.getByRole('region',{name:'Parallélisme des schémas'});
  const start = panel.getByRole('button',{name:'Comparer les niveaux de concurrence'});
  let fail = false;
  await page.route('**/api/v1/chat', route => fail ? route.fulfill({status:503,body:'indisponible'}) : undefined);
  await start.click();
  await expect(start).toBeDisabled();
  await nav.getByRole('button',{name:'Radars'}).click();
  await tests.click();
  await panel.getByRole('button',{name:'Arrêter la comparaison'}).click();
  await expect(panel.getByRole('status')).toContainText('arrêtée');
  fail = true;
  await start.click();
  await expect(panel.getByRole('status')).toContainText('Échec', { timeout: 20_000 });
  await expect(start).toBeEnabled();

  await page.unroute('**/api/v1/chat');
  let calls = 0;
  let attempts = 0;
  let transientFailures = 1;
  const requests: Array<{ id: string; previous?: string; hasImage: boolean; preparation: boolean }> = [];
  await page.route('**/api/v1/chat', async route => {
    attempts += 1;
    if (transientFailures > 0) {
      transientFailures -= 1;
      return route.fulfill({ status: 503, body: 'serveur temporairement occupé' });
    }
    const body = route.request().postDataJSON();
    const id = 'resp_' + ++calls;
    const prompt = body.input.find((item: { type: string }) => item.type === 'text').content;
    const preparation = prompt.startsWith('Conserve ces pages');
    requests.push({ id, previous: body.previous_response_id,
      hasImage: body.input.some((item: { type: string }) => item.type === 'image'), preparation });
    let answer = 'OK';
    if (!preparation) {
      const schema = JSON.parse(prompt.split('Schéma JSON de la réponse attendue :\n').at(-1));
      const criteria = schema.properties.criteria.properties;
      const key = Object.keys(criteria)[0];
      const leaves = criteria[key].properties.subcriteria.properties;
      const subcriteria = Object.fromEntries(Object.keys(leaves).map(sub => [sub, {
        points: 0, evidence: 'Non observé', ...(leaves[sub].properties.observations
          ? { observations: { underlined:false, framed:false, uppercase:false } } : {}),
      }]));
      answer = JSON.stringify({criteria:{[key]:{evidence:'Non observé',confidence:'high',questionForTeacher:'',subcriteria}}});
    }
    const events = [{ type:'message.delta', content:answer },
      { type:'chat.end', result:{response_id:id, stats:{input_tokens:100,total_output_tokens:30}} }];
    await route.fulfill({contentType:'text/event-stream',body:events.map(e => 'data: '+JSON.stringify(e)+'\n\n').join('')});
  });
  await panel.getByLabel('Concurrence maximale').selectOption('2');
  await start.click();
  await expect(panel.getByRole('status')).toContainText('Comparaison terminée.', {timeout:20_000});
  // Warm-up and A/B/C at level 1 keep four cumulative conversations.
  // A/B/C at level 2 start twelve independent image-bearing requests.
  expect(attempts).toBe(29);
  expect(requests).toHaveLength(28);
  expect(requests.every(request => !request.preparation)).toBe(true);
  for (let offset = 0; offset < 16; offset += 4) {
    const group = requests.slice(offset, offset + 4);
    expect(group.map(request => request.hasImage)).toEqual(offset === 0
      ? [true, true, false, false]
      : [true, false, false, false]);
    expect(group[0]!.previous ?? null).toBeNull();
    const firstContinuation = offset === 0 ? 2 : 1;
    if (offset === 0) expect(group[1]!.previous ?? null).toBeNull();
    for (let i = firstContinuation; i < group.length; i++) expect(group[i]!.previous).toBe(group[i - 1]!.id);
  }
  for (const request of requests.slice(16)) {
    expect(request.hasImage).toBe(true);
    expect(request.previous ?? null).toBeNull();
  }
  await expect(panel.getByRole('row')).toHaveCount(7);
  await expect(panel.getByRole('button',{name:'Exporter la comparaison JSON'})).toBeEnabled();

  const storedCalibration = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('companion:diagram-concurrency:')));
  const before = requests.length;
  await panel.getByLabel('Campagne').selectOption('targeted');
  await panel.getByLabel('Niveau à tester').selectOption('16');
  await panel.getByRole('button',{name:'Lancer le test ciblé'}).click();
  await expect(panel.getByRole('status')).toContainText('Aucun réglage automatique modifié.', {timeout:60_000});
  await expect(panel.getByRole('row')).toHaveCount(4);
  await expect(panel.getByRole('cell',{name:'16 / 16',exact:true})).toHaveCount(3);
  expect(requests.slice(before)).toHaveLength(48);
  expect(requests.slice(before).every(request => request.hasImage && !request.previous && !request.preparation)).toBe(true);
  expect(await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('companion:diagram-concurrency:')))).toEqual(storedCalibration);

  // The real leaf-worker mode must submit all 19 decisions per fixture
  // using independent image-bearing requests, with a measured peak of 8.
  const beforeLeaves = requests.length;
  await panel.getByLabel('Granularité du benchmark').selectOption('subcriterion');
  await panel.getByLabel('Niveau à tester').selectOption('8');
  await panel.getByRole('button',{name:'Lancer le test ciblé'}).click();
  await expect(panel.getByRole('status')).toContainText('Aucun réglage automatique modifié.', {timeout:60_000});
  await expect(panel.getByRole('row')).toHaveCount(4);
  await expect(panel.getByRole('cell',{name:'8 / 8',exact:true})).toHaveCount(3);
  expect(requests.slice(beforeLeaves)).toHaveLength(57);
  expect(requests.slice(beforeLeaves).every(request => request.hasImage && !request.previous && !request.preparation)).toBe(true);
  expect(await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('companion:diagram-concurrency:')))).toEqual(storedCalibration);
});
