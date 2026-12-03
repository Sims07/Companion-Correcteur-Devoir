import { expect, test, type Page } from '@playwright/test';

const copyRoute = '#/devoir/assignment-default/copie/queued-copy-browser-route';

async function seedCopy(page: Page) {
  await page.addInitScript(() => localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false'));
  await page.goto('/');
  // Let the application create its schema. Opening a fresh database from
  // the fixture first can commit an empty schema at the app's version.
  await expect.poll(() => page.evaluate(() => new Promise<boolean>((resolve, reject) => {
    const probe = indexedDB.open('companion-correcteur-devoir');
    probe.onupgradeneeded = () => probe.transaction?.abort();
    probe.onerror = () => {
      if (probe.error?.name === 'AbortError') resolve(false);
      else reject(probe.error);
    };
    probe.onsuccess = () => {
      const database = probe.result;
      const ready = database.objectStoreNames.contains('background-corrections');
      database.close();
      resolve(ready);
    };
  })), { message: 'Le stockage des corrections est initialisé', timeout: 10_000 }).toBe(true);
  await page.evaluate(async () => {
    const request = indexedDB.open('companion-correcteur-devoir');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rubric = { title: 'Biologie', criteria: [{ id: 'c1', title: 'Critère', description: '', maxPoints: 10 }] };
    const image = { fileName: 'copie.png', mimeType: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' };
    const proposal = { summary: 'Réponse', criteria: [{ criterionId: 'c1', points: 8, rationale: 'Correct', evidence: 'Présent', pageNumber: 1, confidence: 'high' }], questionsForTeacher: [], finalScore: 8 };
    const tx = database.transaction('background-corrections', 'readwrite');
    tx.objectStore('background-corrections').put({
      id: 'queued-copy-browser-route', assignmentId: 'assignment-default', label: 'Copie locale à retrouver',
      question: 'Question de biologie', rubric, correctionMode: 'integrated', images: [image],
      originalImages: [image], subjectImages: [], detectTeacherAnnotations: false,
      annotationInkColor: 'none', annotationInkColorApplied: true, visionModel: 'vision',
      analysisModel: 'analysis', thinking: false, createdAt: '2026-11-01T08:00:00.000Z',
      updatedAt: '2026-11-01T08:00:00.000Z', status: 'ready', phase: 'complete',
      completedPages: 1, completedCriteria: 1, totalCriteria: 1, transcription: 'Réponse',
      partialCriteria: proposal.criteria, proposal, reviewDraft: [], teacherQuestionsDraft: '',
      error: null, imageFingerprint: null,
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  });
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 1024 }]) {
  test(`teacher can navigate a correction by keyboard at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seedCopy(page);
    await page.goto('/' + copyRoute);
    await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie locale à retrouver');
    await expect(page.getByRole('navigation', { name: 'Fil d’Ariane' })).toBeVisible();

    const copiesTab = page.getByRole('tab', { name: 'Copies', exact: true });
    await copiesTab.focus();
    await expect(copiesTab).toBeFocused();
    await copiesTab.press('Enter');
    await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
    await expect(page).toHaveURL(/#\/devoir\/assignment-default\/copies$/);

    await page.goBack();
    await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie locale à retrouver');
    await expect(page.locator('.copy-review-position-label')).toHaveText('Copie 1 / 1');
    await expect(page.getByRole('button', { name: 'Copie précédente', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Copie suivante', exact: true })).toBeDisabled();
    await page.goForward();
    await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();

    const rubricTab = page.getByRole('tab', { name: 'Barème', exact: true });
    await rubricTab.focus();
    await rubricTab.press('Enter');
    await expect(page.getByRole('heading', { name: 'Devoir et barème' })).toBeVisible();
    await expect(page).toHaveURL(/#\/devoir\/assignment-default\/bareme$/);

    const library = page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Mes devoirs', exact: true });
    await library.focus();
    await library.press('Enter');
    await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
    await expect(page).toHaveURL(/#\/devoirs$/);
  });
}
