import { completionFixture } from './helpers/chatCompletions.ts';
import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

const rubric = { title: 'Barème mixte', criteria: [
  { id: 'text', title: 'Réponse rédigée', description: 'Expliquer le mécanisme.', analysisMode: 'text', maxPoints: 2 },
  { id: 'draw', title: 'Schéma', description: 'Représenter ce mécanisme.', analysisMode: 'scientific-diagram', maxPoints: 3 },
] };

for (const personal of [false, true]) {
  test('a mixed copy routes independent settings · ' + (personal ? 'personal diagram' : 'promoted diagram'), async ({ page }) => {
    await page.addInitScript(mixedRubric => {
      if (sessionStorage.getItem('mixed-methods-seeded')) return;
      sessionStorage.setItem('mixed-methods-seeded', 'true');
      const method = (category: 'standard' | 'diagram', model: string, temperature: number) => ({
        revision: category + '-test', profile: {
          version: 1, validatedWorkload: category, validatedTransport: 'openai',
          roles: { generation: { connectionId: 'primary', model }, ...(category === 'diagram' && { diagram: { connectionId: 'primary', model } }) },
          strategy: 'generative', scheduling: 'continuous', concurrency: 1, granularity: 'criterion',
          parameters: { thinking: false, criterionByCriterion: true, temperature }, required: [], fallback: 'none',
        },
      });
      const text = method('standard', 'texte:4b', .21);
      const diagram = method('diagram', 'croquis:4b', .63);
      localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
        primary: { provider: 'compatible', model: 'texte:4b', address: 'http://localhost:1234', token: '' },
        diagram: { enabled: true, model: 'croquis:4b' }, adopted: [],
        assignments: { standard: [text], diagram: [diagram] },
      }));
      localStorage.setItem('companion:radar-promotions:v1', JSON.stringify([text, diagram].map(item => ({
        id: item.revision, date: '2026-12-03', campaign: item.revision, model: item.profile.roles.generation.model,
        method: 'Générative', category: item.profile.validatedWorkload, score: 100, runs: 1, errors: 0, warnings: [],
        version: 1, active: true, profile: item.profile, events: [{ at: '2026-12-03', active: true }],
      }))));
      localStorage.setItem('companion-correcteur:assignments:v1', JSON.stringify([{
        id: 'assignment-default', title: 'Devoir mixte', question: 'Décrivez et représentez le mécanisme.',
        correctionMode: 'integrated', rubric: mixedRubric,
      }]));
    }, rubric);

    const observed: Array<{ model: string; temperature: number; prompt: string }> = [];
    await page.route('http://localhost:1234/**', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [] } });
      const path = new URL(route.request().url()).pathname;
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (path === '/api/tags') return route.fulfill({ headers, json: { models: [{ name: 'texte:4b' }, { name: 'croquis:4b' }] } });
      if (path === '/api/show') return route.fulfill({ headers, json: { capabilities: ['completion', 'vision'] } });
      if (path === '/api/ps') return route.fulfill({ headers, json: { models: [] } });
      if (path !== '/v1/chat/completions') return route.fulfill({ status: 404, headers, body: '{}' });
      const body = route.request().postDataJSON();
      if (body.format?.properties?.kind?.enum?.includes('mixed')) return route.fulfill({
        headers, json: { message: { content: JSON.stringify({ pageNumber: 1, kind: 'mixed', confidence: 1,
          reason: 'texte et schéma présents', suggestedRotation: 0, orientationConfidence: 1 }) } },
      });
      if (!body.stream) return route.fulfill({ headers, json: { message: { content: 'OK' } } });
      const temperature = body.options?.temperature;
      const prompt = body.messages.map((message: { content: string }) => message.content).join('\n');
      if (temperature === .21 || temperature === .63 || temperature === .41) observed.push({model: body.model, temperature, prompt});
      const graphic = body.model === 'croquis:4b';
      const criterion = { criterionId: graphic ? 'draw' : 'text', points: graphic ? 3 : 2,
        rationale: graphic ? 'Schéma complet' : 'Réponse complète', evidence: graphic ? 'Une flèche horizontale relie le cercle de gauche au carré de droite.' : 'Le mécanisme est expliqué.', confidence: 'high', questionForTeacher: '', annotationSuggestion: '' };
      const content = graphic ? JSON.stringify({ criteria: { draw: criterion } })
        : temperature === .21 ? JSON.stringify({ ...criterion, summary: 'Réponse complète', finalScore: 2, questionsForTeacher: [], criteria: [criterion] })
        : 'Le mécanisme est expliqué dans la réponse.';
      return route.fulfill({ headers, contentType: 'application/x-ndjson',
        body: JSON.stringify({ message: { content }, done: true, done_reason: 'stop' }) + '\n' });
    });

    await page.goto('/');
    await openActiveAssignment(page);
    if (personal) {
      await page.getByRole('button', { name: 'Réglages IA' }).click();
      const settings = page.locator('#teacher-ai-settings-panel');
      const expert = settings.getByRole('switch', { name: 'Mode expert' });
      await expert.check();
      const editor = settings.getByRole('group', { name: 'Réglages personnels · Schémas scientifiques' });
      await editor.getByLabel('Granularité').selectOption('criterion');
      await editor.getByText('Paramètres fins').click();
      const sampling = editor.getByLabel('Température', { exact: true });
      await sampling.fill('0.41');
      await sampling.blur();
      await editor.getByLabel('Utiliser mes réglages pour cette catégorie').check();
      await expert.uncheck();
      await settings.getByRole('button', { name: 'Terminé' }).click();
    }
    const image = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#ffffff';
      context.fillRect(0,0,32,32);
      context.fillStyle = '#101010';
      context.fillRect(5,15,22,2);
      return canvas.toDataURL('image/png').split(',')[1]!;
    }), 'base64');
    await page.locator('#copy-files').setInputFiles({ name: 'mixte.png', mimeType: 'image/png', buffer: image });
    await page.getByRole('button', { name: 'Corriger', exact: true }).click();
    const review = page.getByRole('region', { name: 'Vérification de la copie' });
    await expect(review.getByText('5 / 5', { exact: true })).toBeVisible();
    expect(observed.map(({model,temperature}) => [model,temperature])).toEqual([['croquis:4b',personal ? .41 : .63],['texte:4b',.21]]);
    expect(observed[0]?.prompt).not.toContain('Réponse rédigée');
    expect(observed[1]?.prompt).not.toContain('Représenter ce mécanisme.');
    await page.getByText('Méthode utilisée pour cette correction').click();
    await expect(page.getByText('Version : standard-test', { exact: true })).toBeVisible();
    await expect(page.getByText('Version : ' + (personal ? 'personal-diagram-v1' : 'diagram-test'), { exact: true })).toBeVisible();
  });
}
