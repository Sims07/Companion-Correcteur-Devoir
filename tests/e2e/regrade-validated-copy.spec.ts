import { expect, test } from '@playwright/test';

for (const { staleAttempt, batch, append, release } of [
  { staleAttempt: false, batch: false }, { staleAttempt: true, batch: false }, { staleAttempt: true, batch: true },
  { staleAttempt: true, batch: true, append: true },
  { staleAttempt: false, batch: false, release: true },
]) {
test(release ? 'a closed saved copy reloads only its archived pages on browser Back' : append ? 'adds a question to a locked notebook and regrades the existing copies'
  : batch ? 'a batch reuses imported pages and sends the saved assignment instruction to every latest copy'
  : `a validated copy uses the edited rubric (${staleAttempt ? 'existing stale attempt' : 'first attempt'})`, async ({ page }) => {
  await page.route('https://ai.example/**', (route) => route.abort());
  if (batch) await page.route('http://localhost:1234/**', route => route.abort());
  await page.goto('/');
  await page.evaluate(async ({ staleAttempt, batch, append }) => {
    const request = indexedDB.open('companion-correcteur-devoir');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('local-corrections')) {
          const store = request.result.createObjectStore('local-corrections', { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!request.result.objectStoreNames.contains('background-corrections')) {
          const store = request.result.createObjectStore('background-corrections', { keyPath: 'id' });
          store.createIndex('assignmentId', 'assignmentId', { unique: false });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
    });

    const historicalRubric = {
      title: 'Barème initial',
      criteria: [{ id: 'old-criterion', title: 'Ancien critère', description: '', maxPoints: 4 }],
    };
    const image = {
      base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQ6dH4DwADSAHIPzDQUwAAAABJRU5ErkJggg==',
      mimeType: 'image/png', fileName: 'copie-archivee.png',
    };
    const criterion = {
      criterionId: 'old-criterion', points: 3, teacherPoints: 3, teacherComment: '',
      decision: 'accepted', confidence: 'high', evidence: 'Ancienne preuve', rationale: append ? 'Le fuseau est absent.' : '',
    };
    const transaction = database.transaction(['local-corrections', 'background-corrections'], 'readwrite');
    transaction.objectStore('local-corrections').put({
      id: 'validated-copy', label: 'Copie déjà validée',
      rubricTitle: 'Barème initial', rubricFingerprint: 'initial-4-points',
      createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z',
      assignmentId: 'assignment-default', assignmentTitle: 'Biologie',
      snapshot: {
        assignmentTitle: 'Biologie', question: 'Consigne initiale',
        rubric: historicalRubric,
        proposal: {
          summary: 'Proposition initiale', criteria: [criterion],
          finalScore: 3, questionsForTeacher: [],
        },
        review: [criterion], teacherQuestions: '',
        images: [image], originalImages: [image],
        transcription: 'Ancienne lecture', subjectImages: [], subjectTranscription: null,
        correctionMode: 'integrated', maximumPoints: 4,
      },
    });
    if (batch) {
      const store = transaction.objectStore('local-corrections');
      const read = store.get('validated-copy');
      read.onsuccess = () => store.put({ ...read.result, id: 'other-copy', label: 'Deuxième copie',
        snapshot: { ...read.result.snapshot, images: [{ ...image, fileName: 'autre-copie.png' }] },
      });
    }
    if (staleAttempt) {
      transaction.objectStore('background-corrections').put({
        id: 'stale-attempt', assignmentId: 'assignment-default', regradeOfCorrectionId: 'validated-copy',
        label: 'Tentative précédente', rubric: historicalRubric, question: 'Consigne initiale',
        correctionMode: 'integrated', images: [image], originalImages: [image], subjectImages: [],
        detectTeacherAnnotations: false, annotationInkColor: 'none', annotationInkColorApplied: true,
        visionModel: 'vision-model', analysisModel: 'analysis-model', thinking: false,
        createdAt: '2026-11-01T11:00:00.000Z', updatedAt: '2026-11-01T11:00:00.000Z',
        status: 'ready', phase: 'complete', completedPages: 1, completedCriteria: 1, totalCriteria: 1,
        transcription: 'Ancienne lecture', partialCriteria: [criterion],
        proposal: { summary: 'Ancienne proposition', criteria: [criterion], finalScore: 3, questionsForTeacher: [] },
        reviewDraft: [criterion], teacherQuestionsDraft: 'Ancienne question',
        error: null, imageFingerprint: null,
      });
    }
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();

    if (append) {
      localStorage.removeItem('companion:workspace-visibility:v1');
      localStorage.setItem('companion-correcteur:voice-notebook:v1:assignment-default', JSON.stringify({
        assignmentId: 'assignment-default', revision: 1, activeCopyId: 'archive:validated-copy',
        questions: [{ id: 'old-criterion', label: 'Ancien critère', maxPoints: 4 }],
        copies: [{ id: 'archive:validated-copy', label: 'Copie déjà validée', points: { 'old-criterion': 3 },
          archivedCorrection: { rootId: 'validated-copy', id: 'validated-copy', manualQuestions: [] } }],
      }));
    }
    localStorage.setItem('companion-correcteur:assignments:v1', JSON.stringify([{
      id: 'assignment-default', title: 'Biologie', question: 'Consigne actuelle',
      correctionMode: 'integrated', kind: 'standard', simpleRubric: append === true,
      rubric: append ? historicalRubric : {
        title: 'Barème actualisé',
        criteria: [{ id: 'new-criterion', title: 'Nouveau critère', description: '', maxPoints: 10 }],
      },
    }]));
    localStorage.setItem('companion-correcteur:active-assignment:v1', 'assignment-default');
    localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false');
    if (batch) localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
      primary: { provider: 'compatible', model: 'analysis-model', address: 'http://localhost:1234', token: '' },
      transcription: 'vision-model', adopted: [],
    }));
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      endpoint: 'https://ai.example', apiCompatible: true,
      apiKey: 'test-token', visionModel: 'vision-model', analysisModel: 'analysis-model',
    }));
  }, { staleAttempt, batch, append });

  await page.reload();
  if (append) {
    await page.getByRole('button', { name: 'Mon carnet de notes', exact: true }).click();
    await page.getByRole('button', { name: 'Barème', exact: true }).click();
    const rubric = page.getByRole('region', { name: 'Questions et points' });
    await expect(rubric.getByLabel('Intitulé de la question 1')).toBeDisabled();
    await rubric.getByRole('button', { name: 'Ajouter une question', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Ajouter une question au barème' });
    await expect(form.getByRole('button', { name: 'Ajouter la question' })).toBeDisabled();
    await form.getByLabel('Intitulé').fill('Question supplémentaire');
    await form.getByLabel('Points maximum').fill('1,25');
    await form.getByLabel('Éléments attendus (facultatif)').fill('Justifier la réponse.');
    await form.getByRole('button', { name: 'Ajouter la question' }).click();
    await expect(form).toBeHidden();
    await page.reload();
    await expect(rubric.getByLabel('Intitulé de la question 2')).toHaveValue('Question supplémentaire');
    await page.getByRole('button', { name: 'Saisie des notes', exact: true }).click();
    await expect(page.locator('#voice-point-0')).toHaveValue('3');
    await expect(page.locator('#voice-point-1')).toHaveValue('');
    const explanation = page.getByText('Le fuseau est absent.', { exact: true });
    await expect(explanation).toBeVisible();
    await page.getByRole('button', { name: 'Points perdus (1)' }).click();
    await expect(page.locator('#voice-point-1')).toHaveCount(0);
    await page.getByRole('button', { name: 'Voir sur la copie' }).click();
    const comparison = page.getByRole('dialog', { name: 'Ancien critère' });
    await expect(comparison.getByRole('img')).toBeVisible();
    await comparison.getByRole('button', { name: 'Retour au carnet' }).click();
    await expect(page.locator('#voice-point-0')).toHaveValue('3');
    await page.getByRole('button', { name: 'Masquer', exact: true }).click();
    await expect(explanation).toHaveCount(0);
    await expect(page.locator('#voice-point-1')).toBeVisible();
    await page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Barème' }).click();
    await page.getByRole('button', { name: 'Recorriger les copies', exact: true }).click();
  } else {
    await page.getByRole('button', { name: /Reprendre le devoir/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
  if (batch) {
    if (!append) await page.getByRole('button', { name: 'Consigne du devoir' }).click();
    const dialog = page.getByRole('dialog', { name: 'Consigne du devoir' });
    await expect(dialog.getByLabel('Consigne de correction')).toHaveValue('Consigne actuelle');
    await dialog.getByLabel('Consigne de correction').fill('Examen en temps limité. Ne pénalisez pas la forme si le sens est clair.');
    await dialog.getByRole('button', { name: 'Enregistrer et recorriger (2)', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('companion-correcteur-devoir');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = db.transaction(['local-corrections', 'background-corrections'], 'readonly');
      const read = (store: string) => new Promise<any[]>((resolve, reject) => {
        const request = transaction.objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [copies, attempts] = await Promise.all([read('local-corrections'), read('background-corrections')]);
      db.close();
      const profiles = JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1') ?? '[]');
      return {
        saved: profiles.find((row: { id: string }) => row.id === 'assignment-default')?.question,
        attempts: attempts.map(job => [job.regradeOfCorrectionId, job.question.includes('Examen en temps limité'),
          job.images.length, !job.holdForTeacher]).sort(([a], [b]) => String(a).localeCompare(String(b))),
        rubrics: attempts.map(job => job.rubric.criteria.map((item: { title: string; maxPoints: number; description: string }) =>
          [item.title, item.maxPoints, item.description])),
        originalScores: copies.filter(copy => ['validated-copy', 'other-copy'].includes(copy.id))
          .map(copy => copy.snapshot?.proposal.finalScore),
      };
    })).toEqual({
      saved: 'Examen en temps limité. Ne pénalisez pas la forme si le sens est clair.',
      attempts: [['other-copy', true, 1, true], ['validated-copy', true, 1, true]],
      rubrics: Array.from({ length: 2 }, () => append
        ? [['Ancien critère', 4, ''], ['Question supplémentaire', 1.25, 'Justifier la réponse.']]
        : [['Nouveau critère', 10, '']]),
      originalScores: [3, 3],
    });
    return;
  }
  await page.locator('.copy-overview-filters').getByRole('button', { name: /Corrigées/ }).click();
  await expect(page.getByRole('button', { name: 'Recorriger', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Consulter la correction' }).click();
  await expect(page.getByRole('button', { name: 'Recorriger la copie' })).toBeVisible();

  if (release) {
    await expect(page.getByRole('img', { name: "Page de travail 1 de la copie" }).first()).toBeVisible();
    await page.evaluate(() => {
      const instrumented = window as Window & { archivePageReads?: string[] };
      instrumented.archivePageReads = [];
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        if (this.name === 'local-corrections') instrumented.archivePageReads!.push(String(key));
        return get.call(this, key);
      };
    });
    const archiveReads = () => page.evaluate(() => (window as Window & { archivePageReads?: string[] }).archivePageReads);
    for (let cycle = 0; cycle < 2; cycle++) {
      await page.getByRole('button', { name: 'Voir les copies corrigées' }).click();
      await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
      await expect(page.getByRole('img', { name: "Page de travail 1 de la copie" }).first()).toHaveCount(0);
      expect(await archiveReads()).toHaveLength(cycle);
      await page.goBack();
      await expect(page.getByRole('button', { name: 'Recorriger la copie' })).toBeVisible();
      await expect(page.getByRole('img', { name: "Page de travail 1 de la copie" }).first()).toBeVisible();
      expect(await archiveReads()).toEqual(Array(cycle + 1).fill('validated-copy'));
    }
    return;
  }

  // Merely opening an old archive must not revert the teacher's current rubric.
  const currentRubricBefore = await page.evaluate(() => {
    const profiles = JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1') ?? '[]');
    return profiles.find((profile: { id: string }) => profile.id === 'assignment-default')?.rubric.title;
  });
  expect(currentRubricBefore).toBe('Barème actualisé');

  // Leaving the old review must restore an editable rubric, not lock the
  // assignment into its historical saved version.
  await page.getByRole('tab', { name: 'Barème' }).click();
  await expect(page.locator('#rubric-title')).toHaveValue('Barème actualisé');
  await page.locator('#rubric-title').fill('Barème actualisé corrigé');
  await expect.poll(async () => page.evaluate(() => {
    const profiles = JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1') ?? '[]');
    return profiles.find((profile: { id: string }) => profile.id === 'assignment-default')?.rubric.title;
  })).toBe('Barème actualisé corrigé');

  await page.getByRole('tab', { name: 'Copies' }).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /Corrigées/ }).click();
  await page.getByRole('button', { name: 'Consulter la correction' }).click();
  await page.getByRole('button', { name: 'Recorriger la copie' }).click();
  await expect.poll(async () => page.evaluate(async () => {
    const request = indexedDB.open('companion-correcteur-devoir');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = db.transaction(['background-corrections', 'local-corrections'], 'readonly');
    const jobsRequest = transaction.objectStore('background-corrections').getAll();
    const correctionRequest = transaction.objectStore('local-corrections').get('validated-copy');
    const jobs = await new Promise<Array<{
      regradeOfCorrectionId?: string;
      rubric: { title: string; criteria: Array<{ id: string }> };
      images: Array<{ base64: string }>;
    }>>((resolve, reject) => {
      jobsRequest.onsuccess = () => resolve(jobsRequest.result);
      jobsRequest.onerror = () => reject(jobsRequest.error);
    });
    const historical = await new Promise<{ snapshot: { rubric: { title: string }; proposal: { finalScore: number } } }>((resolve, reject) => {
      correctionRequest.onsuccess = () => resolve(correctionRequest.result);
      correctionRequest.onerror = () => reject(correctionRequest.error);
    });
    db.close();
    const attempt = jobs.find((job) => job.regradeOfCorrectionId === 'validated-copy');
    return {
      currentRubric: attempt?.rubric.title ?? null,
      criterionId: attempt?.rubric.criteria[0]?.id ?? null,
      pages: attempt?.images.length ?? 0,
      attemptCount: jobs.filter((job) => job.regradeOfCorrectionId === 'validated-copy').length,
      archivedRubric: historical.snapshot.rubric.title,
      previousScore: historical.snapshot.proposal.finalScore,
    };
  })).toEqual({
    currentRubric: 'Barème actualisé corrigé',
    criterionId: 'new-criterion',
    pages: 1,
    attemptCount: 1,
    archivedRubric: 'Barème initial',
    previousScore: 3,
  });
});
}
