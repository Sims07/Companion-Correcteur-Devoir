import { expect, test, type Page } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

const pageImage = {
  base64: 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAYCAIAAAB8wupbAAAAKklEQVR4nGP8//8/AymAiSTVdNHAAmcxMjLiUQf3KuMw8PSohlENw1gDAAauCSuVwP8VAAAAAElFTkSuQmCC',
  mimeType: 'image/png',
  fileName: 'page-1.png',
};
const rubric = {
  title: 'Barème de biologie — exemple',
  criteria: [
    { id: 'knowledge', title: 'Connaissances scientifiques', description: 'Exactitude des notions et du vocabulaire.', maxPoints: 8 },
    { id: 'reasoning', title: 'Raisonnement', description: 'Qualité de l’argumentation et des liens logiques.', maxPoints: 7 },
    { id: 'clarity', title: 'Clarté de la réponse', description: 'Structure et lisibilité de la réponse.', maxPoints: 5 },
  ],
};
const proposal = {
  summary: 'Proposition prête à vérifier.',
  criteria: [
    { criterionId: 'knowledge', points: 6, rationale: 'Notions partiellement maîtrisées.', evidence: 'La réponse décrit les notions principales.', confidence: 'high' },
    { criterionId: 'reasoning', points: 5, rationale: 'Le raisonnement est cohérent.', evidence: 'Les étapes sont reliées.', confidence: 'high' },
    { criterionId: 'clarity', points: 4, rationale: 'La réponse est lisible.', evidence: 'Les phrases sont structurées.', confidence: 'high' },
  ],
  questionsForTeacher: [],
  finalScore: 15,
};

async function prepareLocalWorkspace(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false');
    localStorage.removeItem('companion:correction-ai:v1');
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      endpoint: 'https://ai.example/v1',
      apiCompatible: true,
      apiKey: 'test-token',
      visionModel: 'vision-model',
      analysisModel: 'analysis-model',
    }));
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
}

async function seedJobs(page: Page, jobs: Array<{ id: string; label: string; status: 'ready' | 'failed' | 'pending' | 'processing'; updatedAt: string; error?: string; pageCount?: number }>, readyProposal = proposal) {
  await page.evaluate(async ({ input, rubric: jobRubric, pageImage: image, proposal: readyProposal }) => {
    const request = indexedDB.open('companion-correcteur-devoir');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => reject(new Error('La base locale doit être initialisée avant le test.'));
    });
    const transaction = database.transaction('background-corrections', 'readwrite');
    for (const item of input) {
      const now = item.updatedAt;
      const images = Array.from({ length: item.pageCount ?? 1 }, (_, index) => ({ ...image, fileName: `page-${index + 1}.png` }));
      transaction.objectStore('background-corrections').put({
        id: item.id,
        assignmentId: 'assignment-default',
        label: item.label,
        question: 'Évaluez la réponse manuscrite à la question de biologie.',
        rubric: jobRubric,
        correctionMode: 'integrated',
        images,
        originalImages: images,
        subjectImages: [],
        detectTeacherAnnotations: false,
        annotationInkColor: 'none',
        annotationInkColorApplied: true,
        visionModel: 'vision-model',
        analysisModel: 'analysis-model',
        thinking: false,
        createdAt: now,
        updatedAt: now,
        status: item.status,
        phase: item.status === 'ready' ? 'complete' : item.status === 'pending' ? 'preparation' : item.status === 'processing' ? 'grading' : 'reading',
        completedPages: item.status === 'ready' || item.status === 'processing' ? images.length : 0,
        completedCriteria: item.status === 'ready' ? 3 : item.status === 'processing' ? 1 : 0,
        activeCriterionId: item.status === 'processing' ? 'reasoning' : null,
        totalCriteria: 3,
        transcription: item.status === 'ready' || item.status === 'processing' ? 'Transcription de test en cours.' : null,
        partialCriteria: item.status === 'ready' ? readyProposal.criteria : item.status === 'processing' ? [readyProposal.criteria[0]] : [],
        proposal: item.status === 'ready' ? readyProposal : null,
        error: item.error ?? null,
        imageFingerprint: null,
      });
    }
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  }, { input: jobs, rubric, pageImage, proposal: readyProposal });
}

function copyNavigation(page: Page) {
  return page.getByRole('tab', { name: /Copies/ });
}



test('la dernière correction reste accessible après retour au suivi sans réafficher un état en attente', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'ready-older', label: 'Correction ancienne', status: 'ready', updatedAt: '2026-11-03T09:00:00.000Z' },
    { id: 'ready-latest', label: 'Correction la plus récente', status: 'ready', updatedAt: '2026-11-04T09:00:00.000Z' },
    { id: 'pending-newer', label: 'Copie non terminée', status: 'pending', updatedAt: '2026-11-05T09:00:00.000Z' },
  ]);
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();

  const latest = page.getByLabel('Dernière correction disponible');
  await expect(latest).toContainText('Correction la plus récente');
  await expect(latest).toContainText('15 / 20');
  for (const name of ['Vérifier la copie suivante', 'Ajouter des copies', 'Voir la dernière correction']) {
    const action = page.getByRole('button', { name, exact: true });
    await expect(action.locator('svg')).toBeVisible();
    await expect(action).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(action).toHaveCSS('box-shadow', 'none');
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await latest.getByRole('button', { name: 'Voir la dernière correction' }).click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Correction la plus récente');
  await expect(page.locator('.copy-review-header-score')).toContainText('15 / 20');
  await expect(page.getByText('Cette copie attend sa correction.', { exact: false })).toHaveCount(0);

  await copyNavigation(page).click();
  await expect(latest).toContainText('Correction la plus récente');
  await latest.getByRole('button', { name: 'Voir la dernière correction' }).click();
  await expect(page.locator('.copy-review-header-score')).toContainText('15 / 20');
});

test('a copy awaiting review is a compact responsive row with a clear primary action', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-review', label: 'Copie à vérifier', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z' },
  ]);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();

  const card = page.locator('.copy-overview-grid .correction-series-card');
  const verify = card.getByRole('button', { name: 'Vérifier la copie' });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Note proposée');
  await expect(card).toContainText('À vérifier');
  await expect(card).not.toContainText('Proposition prête à vérifier');
  await expect(page.getByLabel('Dernière correction disponible')).toHaveCount(0);
  const regrade = card.getByRole('button', { name: 'Recorriger' });
  const remove = card.getByRole('button', { name: 'Retirer la copie' });
  await expect(verify).toHaveText('Vérifier');
  for (const icon of [regrade, remove]) {
    await expect(icon).toHaveText('');
    await expect(icon).toHaveAttribute('title', /la copie/);
    await expect(icon.locator('svg')).toBeVisible();
    expect((await icon.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  }
  await expect(card.getByRole('button', { name: /Autres actions/ })).toHaveCount(0);
  for (const button of [verify, regrade, remove]) {
    await expect(button).toBeVisible();
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(button).toHaveCSS('box-shadow', 'none');
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect((await verify.boundingBox())!.y).toBe((await remove.boundingBox())!.y);
  expect(await card.evaluate((element) => getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length)).toBe(3);
  expect((await card.boundingBox())!.height).toBeLessThan(230);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await card.evaluate((element) => getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length)).toBe(1);
  await expect(verify).toBeVisible();
  await expect(regrade).toBeVisible();
  await expect(remove).toBeVisible();
  await verify.focus();
  await page.keyboard.press('Tab');
  await expect(regrade).toBeFocused();
  await expect(regrade).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Tab');
  await expect(remove).toBeFocused();
  expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await verify.click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie à vérifier');
});

test('copy name itself opens the copy without a second oversized button', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [{ id: 'copy-title', label: 'Ma copie', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z' }]);
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();
  const card = page.locator('.copy-overview-grid .correction-series-card');
  await card.getByRole('button', { name: 'Ma copie', exact: true }).click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Ma copie');
});

test('a processing copy without an active worker is recovered as retryable after reload', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-processing', label: 'Copie en cours', status: 'processing', updatedAt: '2026-11-02T09:00:00.000Z' },
  ]);
  await page.addInitScript(() => {
    const operations: string[] = [];
    Object.defineProperty(window, '__queueCanonicalReads', { value: operations });
    const read = IDBObjectStore.prototype.get;
    const all = IDBObjectStore.prototype.getAll;
    const indexed = IDBIndex.prototype.getAll;
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === 'background-corrections') operations.push(String(key));
      return read.call(this, key);
    };
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'background-corrections') operations.push('getAll');
      return all.apply(this, args);
    };
    IDBIndex.prototype.getAll = function (...args) {
      if (this.objectStore.name === 'background-corrections') operations.push('getAll/index');
      return indexed.apply(this, args);
    };
  });
  const imageReads = () => page.evaluate(() =>
    (window as Window & { __queueCanonicalReads?: string[] }).__queueCanonicalReads ?? []);
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();

  // A reloaded browser cannot have the worker that owned this saved processing
  // state. It must not show a never-ending spinner or hide the retry action.
  await page.locator('.copy-overview-filters').getByRole('button', { name: /À reprendre/ }).click();
  const interruptedCard = page.locator('.copy-overview-grid .correction-series-card');
  await expect(interruptedCard).toContainText('Copie en cours');
  await expect(interruptedCard).toContainText('L’IA n’a pas terminé cette copie');
  await expect(interruptedCard.getByRole('button', { name: 'Relancer' })).toBeVisible();
  await expect.poll(imageReads).toEqual(['copy-processing']);
  await page.reload();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /À reprendre/ }).click();
  await expect(interruptedCard.getByRole('button', { name: 'Relancer' })).toBeVisible();
  expect(await imageReads()).toEqual([]);
  await interruptedCard.getByRole('button', { name: 'Ouvrir' }).click();

  await expect(page.getByRole('heading', { name: 'Correction interrompue' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Relancer la correction' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Correction en cours' })).toHaveCount(0);
});

test('adding a copy while another one is under review keeps the previous copy and opens the next copy by priority', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-older', label: 'Copie ancienne', status: 'ready', updatedAt: '2026-11-01T08:00:00.000Z' },
    { id: 'copy-newer', label: 'Copie récente', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z' },
  ]);
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();

  await expect(page.getByRole('button', { name: /À vérifier/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Vérifier la copie suivante' }).click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie récente');
  const copyPicker = page.getByRole('combobox', { name: /Choisir une copie/ });
  await expect(copyPicker).toBeVisible();
  await copyPicker.selectOption('copy-older');
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie ancienne');
  await copyPicker.selectOption('copy-newer');
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie récente');

  await copyNavigation(page).click();
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await expect(page.getByRole('heading', { name: 'Ajouter des copies' })).toBeVisible();

  await copyNavigation(page).click();
  await expect(page.locator('.copy-overview-grid').getByText('Copie récente')).toBeVisible();
  await expect(page.locator('.copy-overview-grid').getByText('Copie ancienne')).toBeVisible();
});

test('teacher verifies a flagged criterion, validates the copy and lands on the next one', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-older', label: 'Copie ancienne', status: 'ready', updatedAt: '2026-11-01T08:00:00.000Z' },
    { id: 'copy-newer', label: 'Copie récente', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z' },
  ]);
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();

  await page.getByRole('button', { name: 'Vérifier la copie suivante' }).click();
  const studentName = page.locator('.copy-review-identity-title h2');
  await expect(studentName).toHaveText('Copie récente');

  const flaggedCard = page.locator('.review-card').filter({ has: page.getByRole('heading', { name: 'Connaissances scientifiques' }) });
  await expect(flaggedCard.locator('.review-card-result > strong')).toHaveText('6 / 8');
  await expect(flaggedCard.getByText('Point retiré', { exact: true })).toHaveCount(0);
  await flaggedCard.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.review-card').nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(flaggedCard).toBeFocused();
  const actions = flaggedCard.locator('.review-decision-actions');
  const adjustment = actions.locator('details.review-quick-edit');
  const toggle = adjustment.locator('summary');
  const confirm = actions.getByRole('button', { name: 'Garder la note proposée (6 / 8)', exact: true });
  await expect(adjustment).not.toHaveAttribute('open', '');
  await expect(toggle).toHaveText('Modifier la note ou ajouter un commentaire');
  await expect(toggle).not.toHaveClass(/secondary-button|ds-button/);
  await expect(toggle).toHaveCSS('text-decoration-line', 'underline');
  await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await actions.evaluate((element) => {
    const summary = element.querySelector('summary');
    const button = element.querySelector('.review-confirmation-action button');
    return Boolean(summary && button && (summary.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);
  await toggle.click();
  await flaggedCard.getByLabel('Votre note').fill('7');
  await flaggedCard.getByLabel('Commentaire enseignant').fill('Mitose expliquée partiellement ; point revu par le professeur.');
  await expect(flaggedCard.locator('.review-card-result > strong')).toHaveText('7 / 8');
  await expect(toggle).toContainText('Commentaire renseigné');
  await expect(confirm).toHaveCount(0);
  await actions.getByRole('button', { name: 'Confirmer la note et le commentaire (7 / 8)', exact: true }).click();
  await expect(flaggedCard).toHaveCount(0);
  await expect(page.locator('.copy-review-validation-bar')).toContainText('2 critères à examiner');

  await page.keyboard.press('Control+Enter');
  await page.getByRole('dialog', { name: 'Valider sans tout vérifier ?' })
    .getByRole('button', { name: 'Accepter les notes et valider' }).click();
  await expect(studentName).toHaveText('Copie ancienne');
  await expect(page.getByRole('heading', { name: 'Connaissances scientifiques' })).toBeVisible();

  // The single confirmation included both fields: the final local archive retains them together.
  const savedCriterion = await page.evaluate(async () => {
    const request = indexedDB.open('companion-correcteur-devoir');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction('local-corrections', 'readonly');
    const lookup = transaction.objectStore('local-corrections').getAll();
    const copies = await new Promise<any[]>((resolve, reject) => {
      lookup.onsuccess = () => resolve(lookup.result);
      lookup.onerror = () => reject(lookup.error);
    });
    database.close();
    return copies.find((entry) => entry.label === 'Copie récente')
      ?.snapshot?.review?.find((criterion: { criterionId: string }) => criterion.criterionId === 'knowledge') ?? null;
  });
  expect(savedCriterion).toMatchObject({
    teacherPoints: 7,
    teacherComment: 'Mitose expliquée partiellement ; point revu par le professeur.',
    reviewedByTeacher: true,
    decision: 'adjusted',
  });
});

test('a copy without alerts can be validated in one action and advances to the next copy', async ({ page }) => {
  await prepareLocalWorkspace(page);
  const fullCreditProposal = {
    ...proposal,
    criteria: rubric.criteria.map((criterion) => ({
      criterionId: criterion.id,
      points: criterion.maxPoints,
      rationale: 'Le critère est pleinement satisfait.',
      evidence: 'La réponse apporte une preuve précise et suffisante.',
      confidence: 'high' as const,
    })),
    finalScore: 20,
  };
  await seedJobs(page, [
    { id: 'copy-older', label: 'Copie suivante', status: 'ready', updatedAt: '2026-11-01T08:00:00.000Z' },
    { id: 'copy-newer', label: 'Copie sans alerte', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z' },
  ], fullCreditProposal);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();
  await page.getByRole('button', { name: 'Vérifier la copie suivante' }).click();

  const studentName = page.locator('.copy-review-identity-title h2');
  await expect(studentName).toHaveText('Copie sans alerte');
  await expect(page.locator('.copy-review-alert-strip')).toHaveCount(0);
  await expect(page.locator('.review-card')).toHaveCount(0);
  await expect(page.locator('.review-safe-summary-row')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tout confirmer' })).toHaveCount(0);
  await expect(page.locator('.copy-review-validation-bar')).toContainText('Prête à valider');
  const validate = page.getByRole('button', { name: 'Valider et passer à la suivante' }).first();
  await expect(validate).toBeEnabled();
  await validate.click();
  await expect(studentName).toHaveText('Copie suivante');
});

test('a failed copy remains À reprendre and the Relancer action starts a new attempt', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-failed', label: 'Copie en échec', status: 'failed', updatedAt: '2026-11-02T09:00:00.000Z', error: 'La correction n’a pas abouti. Vous pouvez corriger à nouveau cette copie.' },
  ]);
  let retryRequests = 0;
  await page.route('https://ai.example/**', async (route) => {
    retryRequests += 1;
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Service temporairement indisponible' }) });
  });
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();

  await page.locator('.copy-overview-filters').getByRole('button', { name: /À reprendre/ }).click();
  const failedCard = page.locator('.copy-overview-grid .correction-series-card');
  await expect(failedCard).toContainText('Copie en échec');
  await expect(failedCard).toContainText('L’IA n’a pas terminé cette copie. Vous pouvez relancer sa correction.');
  await failedCard.getByRole('button', { name: 'Relancer' }).click();

  await expect.poll(() => retryRequests).toBeGreaterThan(0);
  await expect(failedCard).toContainText('À reprendre');
});

test('adding another copy automatically saves the imported foreground copy in the overview', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await openActiveAssignment(page);
  await page.locator('#copy-files').setInputFiles({
    name: 'copie-a-conserver.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pageImage.base64, 'base64'),
  });
  await expect(page.getByRole('button', { name: 'Agrandir la page 1' })).toBeVisible();

  await copyNavigation(page).click();
  await expect(page.getByText('copie-a-conserver.png')).toBeVisible();
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await expect(page.getByRole('heading', { name: 'Ajouter des copies' })).toBeVisible();

  await copyNavigation(page).click();
  await expect(page.getByText('copie-a-conserver.png')).toBeVisible();
  await expect(page.getByRole('button', { name: /En attente/ })).toContainText('1');
});


test('opening a queued copy never displays a fictitious zero grade', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-queued', label: 'Copie non évaluée', status: 'pending', updatedAt: '2026-11-02T08:00:00.000Z' },
  ]);
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();
  await page.locator('.copy-overview-grid .correction-series-card').getByRole('button', { name: 'Ouvrir' }).click();

  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie non évaluée');
  await expect(page.locator('.copy-review-header-score')).toHaveText('Note à venir');
  await expect(page.getByText('Cette copie attend sa correction. Aucune note n’a encore été attribuée.', { exact: true })).toBeVisible();
});

test('teacher can explicitly start correction for copies already loaded in the assignment', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-pending-1', label: 'Copie en attente 1', status: 'pending', updatedAt: '2026-11-02T08:00:00.000Z' },
    { id: 'copy-pending-2', label: 'Copie en attente 2', status: 'pending', updatedAt: '2026-11-02T09:00:00.000Z' },
  ]);
  let correctionRequests = 0;
  await page.route('https://ai.example/**', async (route) => {
    correctionRequests += 1;
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Service temporairement indisponible' }) });
  });
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();

  const launch = page.getByRole('button', { name: 'Démarrer les corrections (2)' });
  await expect(launch).toBeVisible();
  await expect(launch).toBeEnabled();
  await launch.click();
  await expect.poll(() => correctionRequests).toBeGreaterThan(0);
  await expect(page.locator('.copy-overview-grid .correction-series-card').filter({ hasText: 'Copie en attente 1' })).toBeVisible();
  await expect(page.locator('.copy-overview-grid .correction-series-card').filter({ hasText: 'Copie en attente 2' })).toBeVisible();
});

test('the copy search has one border and a single accessible focus ring', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'search-target', label: 'Copie ciblée', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z' },
    { id: 'search-other', label: 'Copie de contrôle', status: 'ready', updatedAt: '2026-11-02T08:00:00.000Z' },
  ]);
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /Toutes/ }).click();

  const search = page.getByRole('searchbox', { name: 'Rechercher par nom d’étudiant ou libellé' });
  const container = page.locator('.copy-overview-search');
  await expect(search).toBeVisible();
  await expect.poll(() => search.evaluate((input) => getComputedStyle(input).borderTopWidth)).toBe('0px');
  await expect.poll(() => search.evaluate((input) => getComputedStyle(input).boxShadow)).toBe('none');

  await search.focus();
  await expect.poll(() => search.evaluate((input) => getComputedStyle(input).borderTopWidth)).toBe('0px');
  await expect.poll(() => search.evaluate((input) => getComputedStyle(input).boxShadow)).toBe('none');
  await expect.poll(() => container.evaluate((label) => getComputedStyle(label).boxShadow)).not.toBe('none');

  await search.fill('ciblée');
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(1);
  await expect(page.locator('.copy-overview-grid')).toContainText('Copie ciblée');
  await expect(page.locator('.copy-overview-grid')).not.toContainText('Copie de contrôle');
});

test('bulk validation remains blocked when at least one mark was not assessed', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-missing-mark', label: 'Copie avec note manquante', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z' },
  ], { ...proposal, criteria: proposal.criteria.map((criterion, index) => index === 0
    ? { ...criterion, assessmentStatus: 'not-evaluated', points: 0 } : criterion), finalScore: 9 });
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();
  await page.getByRole('button', { name: 'Vérifier la copie suivante' }).click();
  const bar = page.locator('.copy-review-validation-bar');
  await expect(bar).toContainText('à noter manuellement');
  await expect(bar.getByRole('button', { name: 'Valider et passer à la suivante' })).toBeDisabled();
  await bar.getByRole('button', { name: /Voir les? points? à vérifier/ }).focus();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('dialog', { name: 'Valider sans tout vérifier ?' })).toHaveCount(0);
});

test('an unchecked criterion requires an explicit override and a validated copy can be exported without annotations', async ({ page }) => {
  await prepareLocalWorkspace(page);
  await seedJobs(page, [
    { id: 'copy-open-question', label: 'Copie à arbitrer', status: 'ready', updatedAt: '2026-11-02T09:00:00.000Z', pageCount: 5 },
  ], { ...proposal, criteria: proposal.criteria.map((criterion, index) => index === 0 ? { ...criterion, pageNumber: 5 } : criterion) });
  await page.reload();
  await openActiveAssignment(page);
  await copyNavigation(page).click();
  await page.getByRole('button', { name: 'Vérifier la copie suivante' }).click();
  const bar = page.locator('.copy-review-validation-bar');
  const flagged = page.locator('.review-card.is-flagged').first();
  const dialog = page.getByRole('dialog', { name: 'Valider sans tout vérifier ?' });
  await bar.getByRole('button', { name: /Voir les? points? à vérifier/ }).click();
  await expect(flagged).toBeFocused();
  await flagged.getByRole('button', { name: 'Ouvrir la page 5' }).click();
  const chooser = page.getByRole('combobox', { name: 'Aller à une page de la copie' });
  await expect(chooser).toHaveValue('5');
  await page.getByRole('button', { name: 'Agrandir la page sélectionnée' }).click();
  const viewer = page.getByRole('dialog', { name: 'Visualiseur de la page 5' });
  await expect(viewer).toContainText('Page 5 / 5');
  await viewer.getByRole('button', { name: 'Fermer le visualiseur' }).click();
  await bar.getByRole('button', { name: 'Valider et passer à la suivante' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Revenir aux points à vérifier' }).click();
  await expect(flagged).toBeFocused();
  await expect(bar).toContainText('Note proposée');
  await page.keyboard.press('Control+Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Accepter les notes et valider' }).click();
  await expect(bar).toContainText('Note validée');
  await expect(flagged).toHaveCount(0);
  await expect(page.getByText('Accepté sans vérification', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Annotations' })).not.toBeChecked();
  await bar.getByRole('button', { name: 'Télécharger la copie corrigée' }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click();
  expect((await downloaded).suggestedFilename()).toBe('Copie à arbitrer-corrigee.pdf');
  await expect(page).toHaveURL(/\/copie\/correction-/);
  await page.reload();
  await expect(bar).toContainText('Note validée');
  await expect(page.getByText('Accepté sans vérification', { exact: true }).first()).toBeVisible();
});
