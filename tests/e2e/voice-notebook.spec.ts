import { readFile } from 'node:fs/promises';
import { jsPDF } from 'jspdf';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';
import { detailedRubricXlsx } from '../fixtures/detailedRubricXlsx.ts';

const transcript = 'Mia, deux points à la première. Finalement deux et demi. Je passe à Noah, un point à la deuxième.';
const requestOrigin = 'http://127.0.0.1:4173/test-voice';
const firstPoint = /1\. Connaissances scientifiques/;
const secondPoint = /2\. Raisonnement/;

async function openNotebook(page: Page) {
  const entry = page.getByRole('button', { name: 'Saisir les notes', exact: true });
  const title = await entry.locator('xpath=ancestor::article[1]').locator('.assignment-overview-title h3').innerText();
  await entry.click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
}

async function addCopy(page: Page, name: string) {
  const nameInput = page.getByLabel('Nom de la copie');
  await nameInput.fill(name);
  await nameInput.press('Enter');
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'Points · ' + name })).toBeVisible();
}

test.describe('assisted assignments without the Laboratory sidebar', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('carnet V5 · Espace, copie suivante et statistiques utilisent le même carnet', async ({ page }) => {
    await mockMicrophone(page);
    await page.route(requestOrigin + '/v1/audio/transcriptions', route =>
      route.fulfill({ json: { text: '2 points pour la question 1 et 1 point pour la question 2.' } }));
    await mockVoiceScores(page, () => [2,1]);
    await page.goto('/');
    await page.getByRole('button', { name: 'Saisir les notes' }).click();
    await addCopy(page, 'Anne');
    await addCopy(page, 'Noah');
    await configureVoice(page);
    await page.getByRole('button', { name: /^Anne\s/ }).click();
    await page.getByRole('button', { name: /Copie suivante/ }).click();
    await expect(page.getByRole('heading', { name: 'Points · Noah' })).toBeFocused();
    await page.keyboard.down('Space');
    await expect(page.getByText(/Relâchez Espace/)).toBeVisible();
    await page.keyboard.up('Space');
    await expect(page.getByLabel(firstPoint)).toHaveValue('2');
    await page.getByRole('button', { name: 'Statistiques', exact: true }).click();
    await page.getByRole('button', { name: 'Saisie des notes' }).click();
    await expect(page.getByLabel(firstPoint)).toHaveValue('2');
    await expect(page.getByRole('heading', { name: 'Points · Noah' })).toBeVisible();
  });

  test('manual grade entry saves three decimal places and survives reopening the notebook', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Saisir les notes' }).click();
    await addCopy(page, 'Mia');
    const score = page.getByLabel(firstPoint);
    await score.fill('1,125');
    await score.press('Enter');
    await expect(score).toHaveValue('1,125');
    await page.getByLabel(secondPoint).fill('0.375');
    await page.getByLabel(secondPoint).press('Enter');
    await expect(page.getByLabel(secondPoint)).toHaveValue('0,375');
    await score.fill('1,1255');
    await score.press('Enter');
    await expect(score).toHaveValue('1,125');
    await expect(page.getByText(/trois décimales/)).toBeVisible();
    await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByText('Mon carnet de notes').click();
    await page.reload();
    await page.getByRole('button', { name: /Saisir les notes|Reprendre la saisie|Voir les notes/ }).click();
    await expect(page.getByLabel(firstPoint)).toHaveValue('1,125');
    await expect(page.getByLabel(secondPoint)).toHaveValue('0,375');
  });

  test('bonus individuel ajouté après la notation : zéro par défaut, exceptions et rechargement', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Saisir les notes' }).click();
    await addCopy(page, 'Mia');
    for (const [label, value] of [[firstPoint, '5'], [secondPoint, '3'], [/3\. /, '2']] as const) {
      await page.getByLabel(label).fill(value);
      await page.getByLabel(label).press('Enter');
    }
    await addCopy(page, 'Noah');
    await page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Barème' }).click();
    await page.getByRole('button', { name: 'Ajouter un bonus individuel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Bonus individuel' });
    await expect(dialog.getByLabel('Points maximum du bonus')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Enregistrer le bonus' }).click();
    await expect(page.getByText('Bonus professeur', { exact: true })).toBeVisible();
    // The sample devoir is an older assignment using the advanced rubric by default.
    await page.getByRole('button', { name: 'Afficher le barème simple' }).click();
    await expect(page.getByRole('button', { name: 'Retirer le bonus individuel' })).toBeVisible();
    await page.getByRole('button', { name: 'Saisir les notes', exact: true }).click();
    await expect(page.getByLabel('Bonus professeur')).toHaveValue('0');
    await page.getByRole('button', { name: /^Mia\s/ }).click();
    await expect(page.getByLabel(firstPoint)).toHaveValue('5');
    await page.getByLabel('Bonus professeur').fill('2,625');
    await page.getByLabel('Bonus professeur').press('Enter');
    await expect(page.getByRole('button', { name: /^Mia\s/ })).toContainText('12,625 / 20');
    await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByText('Mon carnet de notes').click();
    await page.reload();
    await page.getByRole('button', { name: /Saisir les notes|Reprendre la saisie|Voir les notes/ }).click();
    await expect(page.getByLabel('Bonus professeur')).toHaveValue('2,625');
    await page.getByRole('button', { name: /^Noah\s/ }).click();
    await expect(page.getByLabel('Bonus professeur')).toHaveValue('0');
  });

  test('assignment filters reflect recorded marks and the assessment date', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Nouvelle correction/ }).click();
    await page.getByLabel(/Intitulé du devoir/).fill('Partiel de mitose');
    await page.getByLabel('Date de l’évaluation').fill('2026-10-07');
    await page.getByRole('button', { name: /Créer la correction/ }).click();
    const home = page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByText('Mon carnet de notes');
    const row = page.getByRole('row').filter({ hasText: 'Partiel de mitose' });
    const filter = (name: string) => page.getByLabel('Avancement').selectOption({ label: name });
    await home.click();
    await filter('Barème à préparer');
    await expect(row.getByRole('cell', { name: '07/10/2026' })).toBeVisible();
    await row.getByRole('button', { name: /Préparer le barème/ }).click();
    await expect(page.getByLabel('Intitulé de la question 1')).toBeFocused();
    await page.keyboard.type('Prophase');
    await home.click();
    await filter('Notes à saisir');
    await row.getByRole('button', { name: 'Saisir les notes' }).click();
    const copyName = page.getByLabel('Nom de la copie');
    await expect(copyName).toBeFocused();
    await page.keyboard.type('Mia');
    await page.keyboard.press('Enter');
    await expect(copyName).toBeFocused();
    await expect(copyName).toHaveValue('');
    await expect(page.getByRole('heading', { name: 'Points · Mia' })).toBeVisible();
    await page.getByLabel(/1\. Prophase/).fill('0');
    await page.getByLabel(/1\. Prophase/).press('Enter');
    await home.click();
    await filter('Notes complètes');
    await expect(row).toContainText('1/1 copie notée');
    await page.getByRole('button', { name: /Voir les notes/ }).click();
    await expect(copyName).toBeVisible();
    await expect(copyName).not.toBeFocused();
    await addCopy(page, 'Noah');
    await home.click();
    await filter('Notes complètes');
    await expect(row).toHaveCount(0);
    await filter('Saisie en cours');
    await expect(row).toContainText('1/2 copies notées');
    await expect(row.locator('.assignment-count')).toHaveCSS('font-size', '16px');
    await filter('Tous');
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(row.locator('time')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect((await page.getByRole('searchbox').boundingBox())!.height).toBeLessThan(64);
    }
  });


  for (const width of [1440, 390]) {
    test(`rubric stays aligned when adding and removing the first question at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await page.getByRole('button', { name: /Nouvelle correction/ }).click();
      await page.getByLabel(/Intitulé du devoir/).fill('Mitose');
      await page.getByRole('button', { name: /Créer la correction/ }).click();
      const panel = page.getByRole('region', { name: 'Questions et points' });
      const breadcrumb = page.getByRole('navigation', { name: 'Fil d’Ariane' });
      const checkLayout = async () => {
        // On desktop the vertical section tabs occupy the right-hand rail.
        const rail = await page.locator('.gb-open').evaluate(node => parseFloat(getComputedStyle(node).paddingInlineEnd));
        for (const element of [breadcrumb, panel]) {
          const { x, width: contentWidth } = await element.evaluate(node => node.getBoundingClientRect().toJSON());
          expect(contentWidth).toBeGreaterThan(width * 0.75);
          expect(Math.abs(2 * x + contentWidth + rail - width)).toBeLessThan(2);
        }
      };
      const first = panel.getByLabel('Intitulé de la question 1');
      await expect(first).toBeFocused();
      await expect(panel.getByText(/Total :/)).toHaveCount(0);
      const tabs = page.getByRole('navigation', { name: 'Rubriques du devoir' });
      await expect(tabs.getByRole('button', { name: 'Barème' })).toHaveCSS('writing-mode', width === 390 ? 'horizontal-tb' : 'vertical-rl');
      if (width === 390) {
        const add = panel.getByRole('button', { name: /Ajouter une question/ });
        expect((await first.boundingBox())!.y).toBeLessThan((await add.boundingBox())!.y);
      }
      await checkLayout();
      await page.keyboard.type('Mitose');
      await expect(first).toHaveValue('Mitose');
      await expect(panel.getByLabel('Intitulé de la question 1')).toBeFocused();
      await checkLayout();
      await panel.getByRole('button', { name: 'Supprimer la question 1' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Supprimer la question' }).click();
      await expect(first).toHaveValue('');
      await expect(first).toBeFocused();
      await checkLayout();
    });
  }
});

test('a new devoir opens the simple rubric and the same questions feed the notebook', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await page.getByLabel('Nom du devoir').fill('Schéma des cellules');
  await page.getByLabel('Classe', { exact: true }).fill('4e B');
  await page.getByLabel('Date du devoir').fill('2026-12-11');
  await page.getByRole('button', { name: /Préparer le barème/ }).click();
  await expect(page.getByRole('heading', { name: 'Barème', exact: true })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Questions et points' });
  const open = panel.getByRole('button', { name: 'Saisir les notes', exact: true });
  await expect(open).toBeDisabled();
  await expect(page.getByLabel('Nom du barème (distinct du devoir)')).toBeHidden();
  const add = panel.getByRole('button', { name: /Ajouter une question/ });
  const importer = panel.getByText('Importer un barème depuis un document', { exact: true });
  await expect(add).toBeVisible();
  expect(await add.evaluate((button) => Boolean(button.compareDocumentPosition(
    button.closest('section')!.querySelector('summary')!,
  ) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(panel.getByLabel('Intitulé de la question 1')).toBeFocused();
  await add.click();
  await expect(panel.getByLabel('Intitulé de la question 2')).toBeFocused();
  await panel.getByRole('button', { name: 'Supprimer la question 2' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer la question' }).click();
  await panel.getByRole('button', { name: 'Supprimer la question 1' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer la question' }).click();
  await expect(panel).toContainText('au clavier ou à la voix');
  const firstQuestion = panel.getByLabel('Intitulé de la question 1');
  await firstQuestion.fill('Ancienne question');
  const clearAll = panel.getByRole('button', { name: 'Supprimer toutes les questions', exact: true });
  await clearAll.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await expect(firstQuestion).toHaveValue('Ancienne question');
  await importer.click();
  const picker = page.locator('#rubric-file');
  await expect(picker).toBeEnabled();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const importBox = await importer.boundingBox();
    const questionBox = await firstQuestion.boundingBox();
    expect(importBox!.y + importBox!.height).toBeLessThan(questionBox!.y);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await picker.setInputFiles({ name: 'barème-invalide.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(panel.getByRole('region', { name: 'Étapes de l’import du barème' })).toHaveClass(/has-error/);
  await expect(firstQuestion).toHaveValue('Ancienne question');
  await picker.setInputFiles({
    name: 'bareme-fictif.csv', mimeType: 'text/csv', buffer: Buffer.from('Critère;Points max\nObserver;4\nPlacer les légendes;4'),
  });
  await expect(panel.getByLabel('Intitulé de la question 1')).toHaveValue('Observer');
  await expect(panel.getByLabel('Points max. question 2')).toHaveValue('4');
  await expect(panel.getByLabel('Intitulé de la question 3')).toHaveCount(0);
  await clearAll.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer toutes les questions' }).click();
  await expect(firstQuestion).toHaveValue('');
  await expect(panel.getByLabel('Intitulé de la question 2')).toHaveCount(0);
  await expect(clearAll).toBeHidden();
  await expect(panel.getByRole('region', { name: 'Étapes de l’import du barème' })).toBeHidden();
  await picker.setInputFiles({
    name: 'bareme-fictif.csv', mimeType: 'text/csv', buffer: Buffer.from('Critère;Points max\nObserver;4\nPlacer les légendes;4'),
  });
  await expect(firstQuestion).toHaveValue('Observer');
  await panel.getByRole('button', { name: /Ajouter une question/ }).click();
  await expect(panel.getByLabel('Intitulé de la question 3')).toBeFocused();
  await expect(open).toBeDisabled();
  await panel.getByLabel('Intitulé de la question 3').fill('Justifier');
  await panel.getByLabel('Points max. question 3').fill('12');
  await expect(panel.getByText('Total : 20 points')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByText('Détails pour la correction IA', { exact: true }).click();
  await expect(page.locator('.criterion-editor-summary').filter({ hasText: 'Justifier' })).toBeVisible();
  await page.getByText('Détails pour la correction IA', { exact: true }).click();
  await open.click();
  await addCopy(page, 'Camille');
  await expect(page.getByLabel(/3\. Justifier/)).toBeVisible();
  await page.getByLabel(/1\. Observer/).fill('3');
  await page.getByLabel(/1\. Observer/).press('Enter');
  await page.getByRole('button', { name: 'Mes devoirs', exact: true }).last().click();
  const card = page.locator('.assignment-overview-card').filter({ hasText: 'Schéma des cellules' });
  await expect(card).toContainText('4e B');
  await expect(card).toContainText('11/12/2026');
  await page.reload();
  await expect(card).toContainText('4e B');
  await card.getByRole('button', { name: 'Saisir les notes', exact: true }).click();
  await expect(page.getByLabel(/1\. Observer/)).toHaveValue('3');
  await page.getByRole('button', { name: 'Mes devoirs', exact: true }).last().click();
  await card.getByRole('button', { name: /Reprendre le devoir|Ouvrir le devoir/ }).click();
  await page.getByRole('tab', { name: 'Barème' }).click();
  await expect(panel.getByLabel('Intitulé de la question 1')).toBeDisabled();
  await expect(panel.locator('.simple-rubric-locked-maximum')).toHaveText(['4', '4', '12']);
  await expect(panel.locator('input[type="number"]')).toHaveCount(0);
  await expect(panel).toContainText('Ajuster le barème');
  await expect(clearAll).toBeHidden();
  await expect(importer).toBeHidden();

});

test('a PDF with a merged question cell reaches dictation as separately scored subquestions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockMicrophone(page);
  let spoken = 'Un point pour 1a, deux points pour 1b.';
  let letterModelCalls = 0;
  const children = [
    { questionNumber: '1a', title: 'Observation', description: 'Relever le changement.', maxPoints: 2.25 },
    { questionNumber: '1b', title: 'Justification', description: 'Relier au document.', maxPoints: 2.75 },
  ];
  const groupTitle = 'Analyse du document de référence et comparaison argumentée des observations réalisées au cours de plusieurs expériences indépendantes';
  const extracted = { title: 'Barème fictif', criteria: [
    { questionNumber: '1', title: groupTitle, description: 'Analyser le document.', maxPoints: 5, subcriteria: children },
  ] };
  const phases: string[] = [];
  await page.route('http://localhost:1234/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/models') return route.fulfill({ json: { models: [{ type: 'llm', capabilities: { vision: true }, key: 'barème-local:4b' }] } });
    if (path !== '/v1/chat/completions') return route.fulfill({ status: 404, json: {} });
    const body = route.request().postDataJSON();
    if (!body.stream && !body.response_format) return route.fulfill({ json: { choices: [{ message: { content: 'OK' } }] } });
    if (body.messages.some((message: { content: unknown }) => Array.isArray(message.content) && message.content.some(part => part.type === 'image_url'))) {
      phases.push('vision');
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ choices: [{
        delta: { content: 'Tableau : Q1 Analyse du document, cellule fusionnée sur 2 lignes, total 5 points. Ligne 1a Observation 2 points. Ligne 1b Justification 3 points.' }, finish_reason: 'stop',
      }] }) + '\n\ndata: [DONE]\n\n' });
    }
    phases.push('structuration');
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(extracted) }, finish_reason: 'stop' }] } });
  });
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => route.fulfill({ json: { text: spoken } }));
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    letterModelCalls++;
    const { copieActive, questions } = JSON.parse(route.request().postDataJSON().messages[1].content);
    expect(questions).toHaveLength(2);
    expect(questions.map((q: { ligneVocale: string }) => q.ligneVocale)).toEqual(['A','B']);
    const points = spoken.startsWith('Ligne A,1') ? [1.125,.375] : spoken.startsWith('Zéro') ? [0,0] : [1,2];
    const reply = spoken.startsWith('A 0') ? {needsClarification:true,clarificationReason:'points_missing',commands:[]} : spoken.includes('Ligne Z') ? {needsClarification:true,clarificationReason:'question_missing',commands:[]} : {
      needsClarification:false,clarificationReason:null,
      commands:children.map((child,index)=>({type:'score',copyId:copieActive,
        questionId:questions.find((q:{numero:string})=>q.numero===child.questionNumber).id,points:points[index]})),
    };
    return route.fulfill({ json: { choices: [{ finish_reason:'stop',message:{content:JSON.stringify(reply)} }] } });
  });

  await page.goto('/');
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Réglages IA' }).click();
  const settings = page.getByRole('region', { name: 'Réglages de l’intelligence artificielle' });
  await settings.getByRole('button', { name: 'Tester la connexion' }).click();
  await settings.getByLabel('Modèle principal').selectOption('barème-local:4b');
  await page.getByRole('button', { name: 'Terminé', exact: true }).click();
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await page.getByLabel('Nom du devoir').fill('Exercice avec sous-questions');
  await page.getByRole('button', { name: /Préparer le barème/ }).click();
  const panel = page.getByRole('region', { name: 'Questions et points' });
  await panel.getByText('Importer un barème depuis un document', { exact: true }).click();

  const pdf = new jsPDF();
  pdf.rect(20, 20, 160, 30);
  pdf.line(85, 20, 85, 50);
  pdf.line(85, 35, 180, 35); // No horizontal rule in the parent column (merged cell).
  pdf.text('Q1 Analyse du document', 23, 33);
  pdf.text('1a Observation : 2 points', 89, 29);
  pdf.text('1b Justification : 3 points', 89, 44);
  await page.locator('#rubric-file').setInputFiles({
    name: 'bareme-groupe.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')),
  });
  await expect(panel.getByRole('heading', { name: groupTitle })).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByLabel('Points max. question 1')).toHaveCount(0);
  await expect(panel.getByLabel(`Sous-total · ${groupTitle}`)).toHaveText('Sous-total : 5 pts');
  await expect(panel).toContainText('Total : 5 points');
  expect(phases).toEqual(['vision', 'structuration']);
  await panel.getByRole('button', { name: 'Saisir les notes', exact: true }).click();
  await addCopy(page, 'Copie fictive');
  const group = page.locator('.voice-notebook-question-group');
  const title = group.getByText(groupTitle, { exact: false });
  const subtotal = group.getByLabel('Sous-total question 1');
  await expect(group.locator('.voice-line-reference')).toHaveCount(0);
  await expect(page.locator('.voice-line-reference')).toHaveText(['A','B']);
  await expect(title).toHaveCSS('font-weight', '700');
  const leaf = page.locator('label').filter({ hasText: '1a. Observation' });
  await expect(leaf).toHaveCSS('font-weight', '400');
  const titleBox = (await title.boundingBox())!;
  const subtotalBox = (await subtotal.boundingBox())!;
  const groupBox = (await group.boundingBox())!;
  expect(Math.abs(titleBox.y - subtotalBox.y)).toBeLessThan(8);
  expect(titleBox.x + titleBox.width).toBeLessThan(subtotalBox.x);
  expect(Math.abs(groupBox.x + groupBox.width - subtotalBox.x - subtotalBox.width)).toBeLessThan(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(subtotal).toBeVisible();
  expect(await group.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await group.evaluate(el => el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await configureVoice(page);
  await speak(page);
  await expect(page.getByLabel(/1a\. Observation/)).toHaveValue('1');
  await expect(page.getByLabel(/1b\. Justification/)).toHaveValue('2');
  await expect(page.getByLabel(`1. ${groupTitle}`)).toHaveCount(0);
  await expect(page.getByLabel('Sous-total question 1')).toContainText('3 / 5');
  await expect(page.locator('.voice-total')).toContainText('3 / 5');
  const priorCalls = letterModelCalls;
  spoken = 'Ligne A,1,125 point. Ligne B,0,375 point.';
  await speak(page);
  await expect(page.getByLabel(/1a\. Observation/)).toHaveValue('1,125');
  await expect(page.getByLabel(/1b\. Justification/)).toHaveValue('0,375');
  await expect(subtotal).toContainText('1,5 / 5');
  spoken = 'A 0 B 2,165';
  await speak(page);
  await expect(page.getByLabel(/1a\. Observation/)).toHaveValue('0');
  await expect(page.getByLabel(/1b\. Justification/)).toHaveValue('2,165');
  await expect(subtotal).toContainText('2,165 / 5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  spoken = 'Ligne A, deux points. Ligne Z, un point.';
  await speak(page);
  await expect(page.getByRole('alert')).toContainText('Aucun point modifié');
  await expect(page.getByLabel(/1a\. Observation/)).toHaveValue('0');
  await expect(page.getByLabel(/1b\. Justification/)).toHaveValue('2,165');
  spoken = 'Zéro pour les deux premières questions.';
  await speak(page);
  await expect(page.getByLabel(/1a\. Observation/)).toHaveValue('0');
  await expect(page.getByLabel(/1b\. Justification/)).toHaveValue('0');
  expect(letterModelCalls).toBe(priorCalls+4);
  await page.getByRole('button', { name: 'Mes devoirs', exact: true }).last().click();
  await page.locator('.assignment-overview-card').filter({ hasText: 'Exercice avec sous-questions' })
    .getByRole('button', { name: /Reprendre le devoir|Ouvrir le devoir/ }).click();
  await page.getByRole('tab', { name: 'Barème' }).click();
  const lockedMaxima = panel.locator('.simple-rubric-locked-maximum');
  await expect(lockedMaxima).toHaveText(['2,25', '2,75']);
  await expect(panel.locator('input[type="number"]')).toHaveCount(0);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const score of await lockedMaxima.all()) {
      await expect(score).toBeVisible();
      expect(await score.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await score.evaluate(el => el.clientWidth));
    }
  }
});

async function microphoneAtRight(page: Page, name: string) {
  const toolbar = page.locator('.voice-notebook-desk-heading');
  const mic = toolbar.getByRole('button', { name, exact: true });
  const button = await mic.boundingBox();
  const header = await toolbar.boundingBox();
  expect(button).not.toBeNull();
  expect(header).not.toBeNull();
  expect(Math.abs(button!.x + button!.width - header!.x - header!.width)).toBeLessThan(2);
  return button!;
}

async function mockVoiceScores(page: Page, scores: () => readonly number[], onCall?: () => void) {
  await page.route(requestOrigin + '/v1/chat/completions', route => {
    onCall?.();
    const context = JSON.parse(route.request().postDataJSON().messages[1].content);
    return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      needsClarification:false,clarificationReason:null,
      commands:scores().map((points,index)=>({type:'score',copyId:context.copieActive,questionId:context.questions[index].id,points})),
    }) } }] } });
  });
}

async function speak(page: Page) {
  await page.getByRole('button', { name: 'Dicter', exact: true }).click();
  await page.getByRole('button', { name: 'Terminer la dictée', exact: true }).click();
}

async function configureVoice(page: Page, onPrepare?: () => Promise<void>) {
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    const body = route.request().postDataJSON();
    if (body.max_tokens !== 1) return route.fallback();
    expect(body.messages).toEqual([{ role: 'user', content: 'OK' }]);
    await onPrepare?.();
    await route.fulfill({ json: { choices: [{ finish_reason: 'length' }] } });
  });
  await page.route(requestOrigin + '/v1/models', async (route) => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().postData()).toBeNull();
    await route.fulfill({ json: { data: [{ id: 'test-llm' }] } });
  });
  const tools = page.getByRole('group', { name: 'Outils du carnet' });
  if (await tools.isVisible()) {
    await tools.getByRole('button', { name: 'Paramètres généraux' }).click();
  }
  await page.getByRole('button', { name: 'Réglages IA', exact: true }).click();
  await page.getByLabel('Adresse du relais Whisper').fill(requestOrigin);
  await page.getByLabel('Jeton du relais Whisper').fill('faux-jeton-test');
  await page.getByLabel('Adresse LM Studio pour la dictée', { exact: true }).fill(requestOrigin + '/v1/responses');
  await page.getByRole('button', { name: 'Détecter les modèles LM Studio' }).click();
  await expect(page.getByLabel('Modèle LM Studio pour la dictée')).toHaveValue('test-llm');
  await page.getByRole('button', { name: 'Terminé', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Copies du devoir' })).toBeVisible();
  await expect(page.getByLabel('Adresse du relais Whisper')).not.toBeVisible();
}

async function mockMicrophone(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => ({ getTracks: () => [{ stop: () => document.documentElement.dataset.voiceTrack = 'released' }] }),
      },
    });
    class Recorder {
      mimeType = 'audio/webm';
      state = 'inactive';
      ondataavailable: (event: { data: Blob }) => void = () => undefined;
      onstop: () => void = () => undefined;
      static isTypeSupported() { return true; }
      start() {
        this.state = 'recording';
        document.documentElement.dataset.voiceTrack = 'recording';
      }
      stop() {
        this.state = 'inactive';
        queueMicrotask(() => {
          this.ondataavailable({ data: new Blob(['audio-factice'], { type: 'audio/webm' }) });
          this.onstop();
        });
      }
    }
    Object.defineProperty(window, 'MediaRecorder', { value: Recorder });
  });
}

test('Whisper, LM Studio and version checks share the network inspector without persisting dictation', async ({ page }) => {
  await mockMicrophone(page);
  const spoken = 'Deux points à la question, enfin peut-être.';
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => route.fulfill({ json: { text: spoken } }));
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    const body = route.request().postDataJSON();
    expect(JSON.parse(body.messages[1].content).dictee).toBe(spoken);
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: '{"needsClarification":true,"commands":[]}' } }] } });
  });
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Navigation principale' });
  await openNotebook(page);
  await addCopy(page, 'Copie fictive');
  await configureVoice(page);
  await speak(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Aucun point modifié' })).toBeVisible();
  await navigation.getByRole('button', { name: 'Suivi & diagnostic' }).click();
  const lines = page.getByRole('list', { name: 'Requêtes HTTP' });
  const lm = lines.getByRole('listitem').filter({ hasText: 'Interpréter les notes avec LM Studio' });
  const whisper = lines.getByRole('listitem').filter({ hasText: 'Transcrire avec Whisper' });
  await expect(lines).toContainText('Vérifier la version publiée');
  await expect(lines).toContainText('Lister les modèles LM Studio');
  await expect(lm).toContainText('200');
  await expect(whisper).toContainText('200');
  await lm.click();
  await page.getByRole('button', { name: 'Payload', exact: true }).click();
  const payload = page.getByLabel('Request payload');
  await expect(payload).toContainText(spoken);
  await page.getByRole('button', { name: 'Message', exact: true }).click();
  await expect(page.getByLabel('Message reçu du modèle')).toContainText('needsClarification');
  await whisper.click();
  await page.getByRole('button', { name: 'Payload', exact: true }).click();
  await expect(payload).toContainText('1 point, 2 points, 0,25 point');
  await expect(payload).toContainText('[audio masqué]');
  await expect(payload).not.toContainText('audio-factice');
  await page.getByRole('button', { name: 'Response', exact: true }).click();
  await expect(page.getByLabel('Response body')).toContainText(spoken);
  await page.getByRole('button', { name: 'Headers', exact: true }).click();
  await expect(page.getByLabel('Request headers')).not.toContainText('faux-jeton-test');
  expect(await page.evaluate(() => localStorage.getItem('companion-correcteur:network-inspector:v1'))).not.toContain(spoken);
  await page.reload();
  await navigation.getByRole('button', { name: 'Suivi & diagnostic' }).click();
  await expect(lines).not.toContainText('/test-voice/');
});

test('the current rubric guides Whisper, and an ambiguous G cannot alter an existing mark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockMicrophone(page);
  let spoken = "J'ai 0,5 point.";
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => {
    const form = route.request().postData() ?? '';
    expect(form).toContain('Lettres du carnet : A,B,C,D,E,F,G.');
    expect(form).toContain('G 0,5 point');
    expect(form).not.toContain('Copie fictive');
    return route.fulfill({ json:{text:spoken} });
  });
  await page.route(requestOrigin + '/v1/chat/completions', route => {
    const context = JSON.parse(route.request().postDataJSON().messages[1].content);
    expect(context.dictee).toBe(spoken);
    expect(context.questions[6].ligneVocale).toBe('G');
    return route.fulfill({ json:{choices:[{finish_reason:'stop',message:{content:JSON.stringify({
      needsClarification:false, clarificationReason:null,
      commands:[{type:'score', copyId:context.copieActive, questionId:context.questions[6].id, points:0.5}],
    })}}]} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await page.getByLabel('Nom du devoir').fill('Dictée G');
  await page.getByRole('button', { name: /Préparer le barème/ }).click();
  const panel = page.getByRole('region', { name: 'Questions et points' });
  await panel.getByText('Importer un barème depuis un document', { exact:true }).click();
  await page.locator('#rubric-file').setInputFiles({
    name:'sept-questions.csv', mimeType:'text/csv',
    buffer:Buffer.from('Critère;Points max\n' + Array.from({length:7}, (_, i) => 'Critère '+(i+1)+';2').join('\n')),
  });
  await expect(panel.getByLabel('Intitulé de la question 7')).toHaveValue('Critère 7');
  await panel.getByRole('button', { name:'Saisir les notes', exact:true }).click();
  await addCopy(page,'Copie fictive');
  await expect(page.locator('.voice-line-reference')).toHaveText(['A','B','C','D','E','F','G']);
  const field = page.getByLabel(/7\. Critère 7/);
  await field.fill('1');
  await field.press('Enter');
  await configureVoice(page);
  await speak(page);
  await expect(page.getByRole('alert')).toContainText('Aucun point modifié');
  await expect(page.getByRole('alert')).toContainText('ligne G');
  await expect(field).toHaveValue('1');
  spoken = 'G 0,5 point.';
  await speak(page);
  await expect(field).toHaveValue('0,5');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a local LLM dictation applies the notes and logs the interpretation', async ({ page }) => {
  const spoken = '2 points pour la question 1';
  await mockMicrophone(page);
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => route.fulfill({ json: { text: spoken } }));
  let modelCalls = 0;
  await mockVoiceScores(page, () => [2], () => modelCalls++);
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Navigation principale' });
  await openNotebook(page);
  await addCopy(page, 'Copie fictive');
  await configureVoice(page);
  const idleMic = await microphoneAtRight(page, 'Dicter');
  await page.getByRole('button', { name: 'Dicter', exact: true }).click();
  const recordingMic = await microphoneAtRight(page, 'Terminer la dictée');
  expect(recordingMic.x).toBeCloseTo(idleMic.x, 0);
  const waveform = page.locator('.voice-notebook-waveform');
  await expect(waveform).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dictée des points' }).locator('..')).toContainText('Micro ouvert');
  await page.getByRole('button', { name: 'Terminer la dictée', exact: true }).click();
  await expect(waveform).toHaveCount(0);
  await expect(page.getByLabel(firstPoint)).toHaveValue('2');
  await expect(page.getByRole('status').filter({ hasText: '1 note enregistrée.' })).toBeVisible();
  await expect(page.getByLabel(firstPoint)).toHaveAccessibleDescription(/Saisi par dictée/);
  await expect(page.getByLabel(secondPoint)).toHaveAccessibleDescription(/À compléter/);
  await expect(page.getByLabel(secondPoint)).toHaveValue('');
  await expect(page.getByLabel('Texte à interpréter')).toHaveCount(0);

  await navigation.getByRole('button', { name: 'Suivi & diagnostic' }).click();
  const lines = page.getByRole('list', { name: 'Requêtes HTTP' });
  await expect(lines).toContainText('/test-voice/v1/audio/transcriptions');
  await expect(lines).toContainText('Interpréter les notes avec LM Studio');
  expect(modelCalls).toBe(1);
  await page.getByRole('button', { name: 'Effacer l’historique' }).click();
  await expect(lines).not.toContainText('/test-voice/');
  await page.reload();
  await navigation.getByRole('button', { name: 'Mes devoirs' }).click();
  await openNotebook(page);
  await expect(page.getByLabel(firstPoint)).toHaveValue('2');
});

test('numeric dictation needs no copy name when a copy is selected', async ({ page }) => {
  await mockMicrophone(page);
  let spoken = '2 points pour la question 1 et 1 point pour la question 2.';
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => route.fulfill({ json: { text: spoken } }));
  let modelCalls = 0;
  await mockVoiceScores(page, () => spoken.startsWith('Pour') ? [1] : [2,1], () => modelCalls++);
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Copie A');
  await addCopy(page, 'Copie B');
  const shortcut = page.locator('.voice-shortcut');
  await expect(shortcut.getByText('Espace')).toBeVisible();
  await expect(page.getByText(/Configurer la dictée dans/)).toHaveCount(0);
  await configureVoice(page);
  await page.getByRole('button', { name: /^Copie B\s/ }).click();
  await expect(page.locator('.voice-student h3')).toBeFocused();
  await page.keyboard.down('Space');
  await expect(page.getByText(/Relâchez Espace pour terminer/)).toBeVisible();
  await page.keyboard.up('Space');
  await expect(page.getByLabel(firstPoint)).toHaveValue('2');
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
  spoken = 'Pour la copie de Copie B, finalement je vais mettre un point pour la question 1.';
  await speak(page);
  await expect(page.getByLabel(firstPoint)).toHaveValue('1');
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
  expect(modelCalls).toBe(2);
});

test('a dictated score above the rubric names the question and maximum without saving', async ({ page }) => {
  await mockMicrophone(page);
  let spoken = 'Cent pour la question 2.';
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => route.fulfill({ json: { text: spoken } }));
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    const body = route.request().postDataJSON();
    expect(body.messages[0].content).toContain('même hors barème');
    const data = JSON.parse(body.messages[1].content);
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      needsClarification: false,
      commands: [{ type: 'score', copyId: data.copieActive, questionId: 'reasoning', points: 100 }],
    }) } }] } });
  });
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Copie fictive');
  await configureVoice(page);
  await page.getByLabel(secondPoint).fill('1');
  await page.getByLabel(secondPoint).press('Enter');
  await speak(page);
  const alert = page.getByRole('alert').filter({ hasText: 'hors barème' });
  await expect(alert).toContainText(/Raisonnement.*100 points hors barème \(maximum : \d+ points\)/);
  await expect(alert).toContainText('Aucune note modifiée');
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
  spoken = '99 pour la question 2.';
  await speak(page);
  await expect(alert).toContainText('99 points hors barème');
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
  await page.reload();
  await openNotebook(page);
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
});

test('the notebook keeps manual zero, saves multi-copy dictation directly and supports undo', async ({ page, browserName }) => {
  await mockMicrophone(page);
  await page.route(requestOrigin + '/**', async (route) => {
    if (route.request().url().endsWith('/v1/audio/transcriptions')) {
      expect(route.request().headers().authorization).toBe('Bearer faux-jeton-test');
      // WebKit's interception reports the multipart metadata but omits file bytes.
      expect(route.request().postData()).toContain('name="file"; filename="dictation.webm"');
      expect(route.request().postData()).toContain('name="language"');
      expect(route.request().postData()).toContain('name="prompt"');
      if (browserName === 'chromium') expect(route.request().postData()).toContain('audio-factice');
      await route.fulfill({ json: { text: transcript } });
      return;
    }
    const body = route.request().postDataJSON();
    expect(body.response_format.type).toBe('json_schema');
    expect(body.reasoning_effort).toBe('none');
    expect(body.model).toBe('test-llm');
    const context = JSON.parse(body.messages[1].content);
    expect(context.dictee).toBe(transcript);
    const mia = context.copies.find((copy: { label: string }) => copy.label === 'Mia').id;
    const noah = context.copies.find((copy: { label: string }) => copy.label === 'Noah').id;
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      needsClarification: false,
      commands: [
        { type: 'open', copyId: mia },
        { type: 'score', copyId: mia, questionId: 'knowledge', points: 2 },
        { type: 'score', copyId: mia, questionId: 'knowledge', points: 2.5 },
        { type: 'open', copyId: noah },
        { type: 'score', copyId: noah, questionId: 'reasoning', points: 1 },
      ],
    }) } }] } });
  });

  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Mia');
  await page.getByLabel(firstPoint).fill('0');
  await page.getByLabel(firstPoint).press('Enter');
  await expect(page.getByLabel(firstPoint)).toHaveValue('0');
  await addCopy(page, 'Noah');
  await configureVoice(page);
  await page.getByRole('button', { name: 'Dicter', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Micro ouvert' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajouter une copie' })).toBeDisabled();
  await page.getByRole('button', { name: 'Terminer la dictée' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-voice-track', 'released');
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
  await page.getByRole('button', { name: 'Annuler la dernière dictée' }).click();
  await expect(page.getByLabel(secondPoint)).toHaveValue('');
  await page.reload();
  await openNotebook(page);
  await page.getByRole('button', { name: /^Mia\s/ }).click();
  await expect(page.getByLabel(firstPoint)).toHaveValue('0');
  const storage = await page.evaluate(() => JSON.stringify(localStorage));
  expect(storage).not.toContain('faux-jeton-test');
  expect(storage).not.toContain(transcript);
});

test('returning to assignments stops the microphone and transcribing an error keeps existing grades', async ({ page }) => {
  await mockMicrophone(page);
  let uploads = 0;
  await page.route(requestOrigin + '/**', async (route) => {
    uploads += 1;
    await route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Mia');
  await page.getByLabel(firstPoint).fill('1');
  await page.getByLabel(firstPoint).press('Enter');
  await configureVoice(page);
  await page.getByRole('button', { name: 'Dicter', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Micro ouvert' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mes devoirs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-voice-track', 'released');
  expect(uploads).toBe(0);
  await openNotebook(page);
  // One connection setup serves every notebook during the session.
  await page.getByRole('button', { name: 'Dicter', exact: true }).click();
  await page.getByRole('button', { name: 'Terminer la dictée' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Whisper a refusé la demande (HTTP 503)' })).toBeVisible();
  expect(uploads).toBe(1);
  await expect(page.getByLabel(firstPoint)).toHaveValue('1');
});

test('leaving during interpretation ignores late results and an ambiguous order cannot be applied', async ({ page }) => {
  await mockMicrophone(page);
  let spoken = 'Mia, deux points à la première.';
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => route.fulfill({ json: { text: spoken } }));
  let releaseReply: () => void = () => undefined;
  const delayed = new Promise<void>((resolve) => { releaseReply = resolve; });
  let calls = 0;
  await page.route(requestOrigin + '/v1/chat/completions', async (route) => {
    const body = route.request().postDataJSON();
    const context = JSON.parse(body.messages[1].content);
    const copyId = context.copieActive;
    const second = ++calls === 2;
    if (!second) await delayed;
    // Chromium may reject fulfillment once the application aborts the request.
    const response = route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      needsClarification: second,
      clarificationReason: second ? 'question_missing' : null,
      commands: [{ type: 'score', copyId, questionId: 'knowledge', points: 2 }],
    }) } }] } });
    if (second) await response;
    else await response.catch(() => undefined);
  });

  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Mia');
  await configureVoice(page);
  await speak(page);
  await expect(page.getByRole('status').filter({ hasText: 'Lecture des notes dictées' })).toBeVisible();
  await expect(page.getByLabel(firstPoint)).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  try {
    await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mes devoirs', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
  } finally { releaseReply(); }

  await openNotebook(page);
  await expect(page.getByLabel(firstPoint)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Appliquer la dictée' })).toHaveCount(0);
  spoken = 'Deux points à la question, enfin peut-être.';
  await speak(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Aucun point modifié' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('La question n’a pas été identifiée. Dictez sa lettre de ligne, son numéro ou son intitulé.');
  await expect(page.getByLabel(firstPoint)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Appliquer la dictée' })).toHaveCount(0);
  await expect(page.getByLabel(firstPoint)).toHaveAccessibleDescription(/À compléter/);
  await page.getByLabel(firstPoint).fill('3');
  await page.getByLabel(firstPoint).press('Enter');
  await expect(page.getByLabel(firstPoint)).toHaveValue('3');
  await expect(page.getByLabel(firstPoint)).not.toHaveAccessibleDescription(/À compléter/);

});


test('LM Studio catalogue during navigation can be cancelled, retried and selected', async ({ page }) => {
  let reply: () => void = () => undefined;
  const delayed = new Promise<void>(resolve => { reply = resolve; });
  let calls = 0;
  await page.route(requestOrigin + '/v1/models', async route => {
    const call = ++calls;
    if (call === 1) {
      await delayed;
      await route.fulfill({ json: { data: [{ id: 'stale-model' }] } }).catch(() => undefined);
    } else if (call === 2) await route.fulfill({ status: 401 });
    else await route.fulfill({ json: { data: [{ id: 'alpha' }, { id: 'beta' }] } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Réglages IA', exact: true }).click();
  const testConnection = page.getByRole('button', { name: 'Détecter les modèles LM Studio' });
  await page.getByLabel('Adresse LM Studio pour la dictée', { exact: true }).fill(requestOrigin);
  await testConnection.click();
  await expect(testConnection).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  try {
    await page.getByRole('button', { name: 'Terminé', exact: true }).click();
    await page.getByRole('button', { name: 'Réglages IA', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Lecture du catalogue LM Studio' })).toBeVisible();
    await page.getByRole('button', { name: 'Arrêter le test LM Studio' }).click();
  } finally { reply(); }
  await testConnection.click();
  await expect(page.getByRole('alert').filter({ hasText: 'accès refusé' })).toBeVisible();
  await testConnection.click();
  const selection = page.getByLabel('Modèle LM Studio pour la dictée');
  await expect(selection).toBeEnabled();
  await expect(selection).toHaveValue('');
  await expect(selection.locator('option')).toHaveText(['Choisir un modèle', 'alpha', 'beta']);
  await selection.selectOption('beta');
  await page.getByRole('button', { name: 'Terminé', exact: true }).click();
  await page.getByRole('button', { name: 'Réglages IA', exact: true }).click();
  await expect(selection).toHaveValue('beta');
  await page.getByLabel('Adresse LM Studio pour la dictée', { exact: true }).fill('https://autre-mac.example');
  await expect(selection).toHaveValue('');
  await expect(selection).toBeDisabled();
});

test('dictation addresses and model survive reload, and the Whisper token requires opt-in', async ({ page }) => {
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Mia');
  await configureVoice(page);
  await page.reload();
  await page.getByRole('button', { name: 'Réglages IA', exact: true }).click();
  const address = page.getByLabel('Adresse du relais Whisper');
  const token = page.getByLabel('Jeton du relais Whisper');
  const model = page.getByLabel('Modèle LM Studio pour la dictée', { exact: true });
  await expect(address).toHaveValue(requestOrigin);
  await expect(model).toHaveValue('test-llm');
  await expect(token).toHaveValue('');
  await token.fill('jeton-demon-strictement-fictif');
  await page.getByRole('button', { name: 'Mémoriser le jeton Whisper sur cet appareil' }).click();
  await expect(page.getByText('Le jeton Whisper est mémorisé sur cet appareil.')).toBeVisible();
  await page.reload();
  await expect(token).toHaveValue('jeton-demon-strictement-fictif');
  await page.getByRole('button', { name: 'Oublier le jeton Whisper' }).click();
  await expect(token).toHaveValue('');
  await page.reload();
  await expect(address).toHaveValue(requestOrigin);
  await expect(token).toHaveValue('');
  await expect(model).toHaveValue('test-llm');
});

test('the mobile voice desk saves on the same screen and updates the average after dictation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockMicrophone(page);
  await page.route(requestOrigin + '/v1/audio/transcriptions',
    route => route.fulfill({ json: { text: '1,75 point pour la question 1' } }));
  await mockVoiceScores(page, () => [1.75]);
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Camille');
  await configureVoice(page);
  for (const field of [secondPoint, /3\. /]) {
    await page.getByLabel(field).fill('1');
    await page.getByLabel(field).press('Enter');
  }
  const averageRegion = page.getByRole('region', { name: 'Moyenne du devoir' });
  await expect(averageRegion).toContainText('0 copies entièrement notées sur 1');
  const desk = page.getByRole('region', { name: 'Dictée des points' });
  await expect(page.getByRole('button', { name: /Règles de correction/ })).toBeHidden();
  await expect(page.locator('.voice-student')).toContainText('Camille');
  await expect(page.getByLabel('Texte à interpréter')).toHaveCount(0);
  await expect(desk.getByText('Confidentialité et informations techniques', { exact: true })).toHaveCount(0);
  const voice = await desk.boundingBox();
  const copiesRegion = page.getByRole('region', { name: 'Copies du devoir' });
  const copies = await copiesRegion.boundingBox();
  const average = await page.getByRole('region', { name: 'Moyenne du devoir' }).boundingBox();
  expect(voice && average && copies && average.y < voice.y && voice.y < copies.y).toBe(true);
  await expect.poll(() => copiesRegion.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect.poll(() => desk.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);

  const idleMic = await microphoneAtRight(page, 'Dicter');
  await desk.getByRole('button', { name: 'Dicter', exact: true }).click();
  await expect(desk.getByRole('status')).toContainText('Micro ouvert');
  const recordingMic = await microphoneAtRight(page, 'Terminer la dictée');
  const waveform = await desk.locator('.voice-notebook-waveform').boundingBox();
  const heading = await desk.getByRole('heading', { name: 'Dictée des points' }).boundingBox();
  expect(recordingMic.x).toBeCloseTo(idleMic.x, 0);
  expect(waveform && heading && waveform.width >= 24 && heading.x < waveform.x &&
    Math.abs(waveform.y + waveform.height / 2 - heading.y - heading.height / 2) < 2).toBe(true);
  await desk.getByRole('button', { name: 'Terminer la dictée' }).click();
  await expect(desk.getByRole('status')).toContainText('1 note enregistrée.');
  await expect(desk.getByRole('button', { name: 'Appliquer la dictée' })).toHaveCount(0);
  await expect(page.getByLabel(firstPoint)).toHaveAccessibleDescription(/Saisi par dictée/);
  await expect(page.getByLabel(firstPoint)).toHaveValue('1,75');
  await expect(averageRegion).toContainText('3,75 / 20');
  await expect(copiesRegion.getByRole('button', { name: 'Camille' })).toContainText('3,75 / 20');
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mes devoirs', exact: true }).click();
  await expect(page.getByRole('button', { name: /Règles de correction/ })).toBeVisible();
});

test('keeps valid dictated scores when one question is over the limit, and supports undo', async ({ page }) => {
  await mockMicrophone(page);
  await page.route(requestOrigin + '/v1/audio/transcriptions',
    route => route.fulfill({ json: { text: 'Deux à la première, cent au raisonnement, zéro à la dernière.' } }));
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    const { copieActive, questions } = JSON.parse(route.request().postDataJSON().messages[1].content);
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      needsClarification: false, clarificationReason: null,
      commands: [2, 100, 0].map((points, index) => ({ type: 'score', copyId: copieActive, questionId: questions[index].id, points })),
    }) } }] } });
  });
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Copie fictive');
  await configureVoice(page);
  await page.getByLabel(secondPoint).fill('1');
  await page.getByLabel(secondPoint).press('Enter');
  await speak(page);
  const desk = page.getByRole('region', { name: 'Dictée des points' });
  await expect(desk.getByRole('status')).toContainText('2 notes enregistrées.');
  await expect(desk.getByRole('status')).toContainText(/Raisonnement.*100 points hors barème/);
  await expect(page.getByLabel(firstPoint)).toHaveValue('2');
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
  await expect(page.getByLabel(/3\. /)).toHaveValue('0');
  await expect(page.getByLabel(firstPoint)).toHaveAccessibleDescription(/Saisi par dictée/);
  await expect(page.getByLabel(secondPoint)).toHaveAccessibleDescription(/Note dictée non appliquée/);
  await desk.getByRole('button', { name: 'Annuler la dernière dictée' }).click();
  await expect(page.getByLabel(firstPoint)).toHaveValue('');
  await expect(page.getByLabel(secondPoint)).toHaveValue('1');
  await expect(page.getByLabel(/3\. /)).toHaveValue('');
});

test('assignment results show saved grades and the average observed as the teacher works', async ({ page }) => {
  await page.goto('/');
  await openNotebook(page);
  const copies = page.getByRole('region', { name: 'Copies du devoir' });
  const average = page.getByRole('region', { name: 'Moyenne du devoir' });
  await addCopy(page, 'Alix Bernard');
  const alix = copies.getByRole('button', { name: /^Alix Bernard\s/ });
  await expect(alix).toHaveAttribute('aria-pressed', 'true');
  await expect(alix).toHaveAccessibleName('Alix Bernard Copie active À corriger');
  await page.getByLabel(firstPoint).fill('0');
  await page.getByLabel(firstPoint).press('Enter');
  await expect(alix).toContainText('1 / 3 questions notées');
  await expect(average).toContainText('0 copies entièrement notées sur 1');
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();
  await expect(page.getByRole('row', { name: /Alix/ })).toContainText('En cours');
  await expect(page.getByText('La répartition apparaîtra',{ exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Retour au carnet' }).click();
  const score = async (label: RegExp, value: string) => {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press('Enter');
  };
  await score(secondPoint, '0');
  await score(/3\. /, '0');
  await expect(alix).toContainText('0 / 20');
  await expect(alix).not.toContainText('questions');
  await expect(average).toContainText('0,00 / 20');
  await addCopy(page, 'Camille Laurent');
  await score(firstPoint, '8');
  await score(secondPoint, '7');
  await score(/3\. /, '5');
  await expect(copies.getByRole('button', { name: 'Camille Laurent' })).toContainText('20 / 20');
  await expect(average).toContainText('10,00 / 20');
  await expect(average.getByRole('img')).toHaveAccessibleName(/De 0,00 \/ 20.*à 10,00 \/ 20/u);
  await alix.focus();
  await page.keyboard.press('Enter');
  await expect(alix).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Points · Alix Bernard' })).toBeVisible();
  await page.reload();
  await openNotebook(page);
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();

  await expect(page.getByRole('row', { name: /Alix/ })).toContainText('0 / 20');
  await expect(page.getByRole('row', { name: /Camille/ })).toContainText('20 / 20');
  await expect(page.getByRole('heading', { name: 'Évolution de la moyenne' })).toHaveCount(0);
  const distribution = page.getByRole('region', { name: 'Répartition des notes' });
  await expect(distribution.getByRole('listitem')).toHaveText([
    /0 à moins de 5.*1 copie/, /5 à moins de 10.*0 copies/, /10 à moins de 15.*0 copies/, /15 à 20.*1 copie/,
  ]);
  await expect(page.getByText('10 pt', { exact: true })).toBeVisible();
  const rates = page.getByRole('region', { name: 'Réussite par question' });
  await expect(page.getByRole('figure', { name: 'Boîte à moustaches' })).toHaveCount(0);
  await page.setViewportSize({ width: 1200, height: 900 });
  const wideBands = (await distribution.boundingBox())!;
  const wideRates = (await rates.boundingBox())!;
  expect(wideRates.x).toBeGreaterThan(wideBands.x + wideBands.width);
  expect(wideRates.y).toBeCloseTo(wideBands.y, 0);
  await page.getByRole('button', { name: /Statistiques détaillées/ }).click();
  await expect(distribution).toBeHidden();
  await expect(page.getByRole("heading", { name: "Analyse par question" })).toBeVisible();
  await expect(page.getByText("Meilleures copies", { exact:true })).toBeVisible();
  const tableHelp = page.getByText('Comment lire ce tableau ?', { exact:true });
  await tableHelp.click();
  await expect(page.getByText(/Les pourcentages indiquent/)).toBeVisible();
  await expect(page.getByText(/une question est surlignée/)).toHaveCount(0);
  await tableHelp.click();
  const box = page.getByRole('figure', { name: 'Boîte à moustaches' });
  await expect(box).toBeVisible();
  await expect(box.locator('dl > div')).toHaveText(['Minimum0', 'Q10', 'Médiane10', 'Q320', 'Maximum20']);
  const help = box.getByText('Le trait dans la boîte', { exact: false });
  await expect(help).toBeHidden();
  await box.getByText('Comment lire ce graphique ?', { exact: true }).click();
  await expect(help).toBeVisible();
  await page.getByRole('button', { name: /Retour aux résultats/ }).click();
  await expect(box).toBeHidden();
  await expect(page.getByRole('button', { name: 'Ajuster le barème' })).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => distribution.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const narrowBands = (await distribution.boundingBox())!;
  const narrowRates = (await rates.boundingBox())!;
  expect(narrowRates.y).toBeGreaterThan(narrowBands.y + narrowBands.height);
  await page.getByText('Historique des moyennes', { exact: true }).click();
  await expect(page.getByText('10 / 20 (2 copies)', { exact: true })).toBeVisible();
});


test('changing a question maximum in Results scales saved notes and persists without filling blanks', async ({ page }) => {
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Mia');
  for (const [label, value] of [[firstPoint, '4'], [secondPoint, '3'], [/3\. /, '2']] as const) {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press('Enter');
  }
  await addCopy(page, 'Noah');
  await page.getByLabel(firstPoint).fill('0');
  await page.getByLabel(firstPoint).press('Enter');
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();
  await expect(page.getByRole('row', { name: /Mia/ })).toContainText('9 / 20');
  await page.getByRole('button', { name: 'Ajuster le barème' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajuster le barème' });
  await expect(dialog).toBeVisible();
  const maximum = dialog.getByLabel(/Connaissances scientifiques : maximum/);
  await maximum.fill('0');
  await expect(dialog.getByRole('button', { name: 'Appliquer et recalculer' })).toBeDisabled();
  await maximum.fill('16');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('row', { name: /Mia/ })).toContainText('9 / 20');
  await expect(page.getByRole('button', { name: 'Justificatifs du barème' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ajuster le barème' }).click();
  await expect(maximum).toHaveValue('8');
  await maximum.fill('16');
  await expect(dialog).toContainText('9,00 → 9,29');
  await expect(dialog).toContainText('Impact sur 1 copie terminée');
  await expect(page.getByText('Barème total : 20 → 28 points.')).toBeVisible();
  await page.getByRole('button', { name: 'Appliquer et recalculer' }).click();
  await expect(page.getByRole('status')).toContainText('Les points déjà saisis ont été recalculés');
  await expect(page.getByRole('row', { name: /Mia/ })).toContainText('13 / 28');
  await expect(page.getByRole('row', { name: /Noah/ })).toContainText('En cours');
  await page.getByText('Historique des moyennes', { exact: true }).click();
  await page.getByText('Voir les relevés des anciens barèmes').click();
  await expect(page.getByText('9 / 20 (1 copie)', { exact: true })).toBeVisible();

  await page.reload();
  await openNotebook(page);
  await expect(page.getByLabel(firstPoint)).toHaveValue('0');
  await expect(page.getByLabel(secondPoint)).toHaveValue('');
  await page.getByRole('button', { name: /^Mia\s/ }).click();
  await expect(page.getByLabel(firstPoint)).toHaveValue('8');
  await expect(page.getByLabel(firstPoint)).toHaveAccessibleDescription(/Sur 16 points/);
  await expect(page.getByLabel(secondPoint)).toHaveValue('3');
  await expect(page.getByLabel(firstPoint)).toBeEnabled();
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();
  await page.getByRole('button', { name: 'Ajuster le barème' }).click();
  await maximum.fill('12');
  await dialog.getByRole('button', { name: 'Appliquer et recalculer' }).click();
  await expect(page.getByRole('row', {name:/Mia/})).toContainText('11 / 24');
  await page.reload();
  await openNotebook(page);
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();
  await page.getByRole('button', { name: 'Justificatifs du barème' }).click();
  const docs = page.getByRole('dialog', { name: 'Justificatifs du barème' });
  const comparison=docs.getByLabel('Comparaison du barème');
  await expect(comparison.locator('option:checked')).toHaveText('Barème initial → barème final');
  await expect(comparison).toContainText('Dernier ajustement');
  const common = page.waitForEvent('download');
  await docs.getByRole('button', { name: 'Télécharger le barème (PDF)' }).click();
  expect((await common).suggestedFilename()).toBe('modification-bareme.pdf');
  const copySelector = docs.getByRole('combobox', { name: 'Copie', exact: true });
  await copySelector.selectOption({ label: 'Mia' });
  await expect(copySelector.locator('option:checked')).toHaveText('Mia');
  const individual = page.waitForEvent('download');
  await docs.getByRole('button', { name: 'Télécharger la fiche élève (PDF)' }).click();
  expect((await individual).suggestedFilename()).toBe('justificatif-note.pdf');
  await expect(docs.getByRole('status')).toContainText('Le PDF est prêt');
});

test('copies can be added directly and removed only after confirming the identified copy', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Copie A');
  const nameInput = page.getByLabel('Nom de la copie');
  await nameInput.fill('Copie B');
  await page.getByRole('button', { name: 'Ajouter une copie' }).click();
  await expect(nameInput).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Points · Copie B' })).toBeVisible();
  for (const [label, value] of [[firstPoint, '0'], [secondPoint, '2'], [/3\. /, '1']] as const) {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press('Enter');
  }
  await expect(page.getByRole('region', { name: 'Moyenne du devoir' })).toContainText('1 copie entièrement notée sur 2');
  await page.getByRole('button', { name: 'Supprimer la copie' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette copie ?' });
  await expect(dialog).toContainText('Copie B');
  await expect(dialog).toContainText('ses 3 notes saisies');
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel(secondPoint)).toHaveValue('2');
  await page.getByRole('button', { name: 'Supprimer la copie' }).click();
  await dialog.getByRole('button', { name: 'Supprimer définitivement' }).click();
  await expect(page.getByRole('heading', { name: 'Points · Copie A' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Copie B\s/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Moyenne du devoir' })).toContainText('0 copies entièrement notées sur 1');
  await page.reload();
  await openNotebook(page);
  await expect(page.getByRole('heading', { name: 'Points · Copie A' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Copie B\s/ })).toHaveCount(0);
  await expect(page.getByLabel(secondPoint)).toHaveValue('');
  await page.getByRole('button', { name: 'Supprimer la copie' }).click();
  await expect(dialog).toContainText('ne contient aucune note');
  await dialog.getByRole('button', { name: 'Supprimer définitivement' }).click();
  await expect(page.getByText('Aucune copie pour l’instant.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dicter', exact: true })).toBeDisabled();
});

test('renommer un étudiant conserve les points et le nouveau nom après actualisation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Mia');
  await addCopy(page, 'Noah');
  for (const [label, value] of [[firstPoint, '0'], [secondPoint, '2'], [/3\. /, '1']] as const) {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press('Enter');
  }
  const action = page.getByRole('button', { name: 'Modifier le nom de l’étudiant' });
  await action.click();
  const dialog = page.getByRole('dialog', { name: 'Modifier le nom de l’étudiant' });
  const name = dialog.getByLabel('Nom de l’étudiant');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Noah');
  await name.fill('MÍA');
  await name.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('déjà utilisé');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('heading', { name: 'Points · Noah' })).toBeVisible();

  await action.click();
  await name.fill('Noa Dupont');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Points · Noa Dupont' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await openNotebook(page);
  await expect(page.getByRole('heading', { name: 'Points · Noa Dupont' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Noah\s/ })).toHaveCount(0);
  await expect(page.getByLabel(firstPoint)).toHaveValue('0');
  await expect(page.getByLabel(secondPoint)).toHaveValue('2');
  await expect(page.getByLabel(/3\. /)).toHaveValue('1');
});

test('automatically fills both a roster and a blank Excel template without sending grades', async ({ page }) => {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const worksheet = 'xl/worksheets/sheet1.xml';
  const workbookXml: Record<string, string> = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': `<Relationships xmlns="${pkg}"><Relationship Id="r1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Notes de classe" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pkg}"><Relationship Id="r1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    [worksheet]: `<worksheet xmlns="${ns}"><sheetData>
      <row r="3"><c r="A3" t="inlineStr"><is><t>Élève</t></is></c><c r="B3"><v>1</v></c>
      <c r="C3" t="inlineStr"><is><t>Argumentation</t></is></c><c r="D3" t="inlineStr"><is><t>Note finale</t></is></c></row>
      <row r="7"><c r="A7" t="inlineStr"><is><t>Élève fictif Éprouvette</t></is></c><c r="D7"><f>SUM(B7:C7)</f><v>0</v></c></row>
    </sheetData></worksheet>`,
  };
  const fixture = Buffer.from(zipSync(Object.fromEntries(
    Object.entries(workbookXml).map(([name, xml]) => [name, strToU8(xml)]),
  )));
  let modelCalls = 0;
  let releaseFirst!: () => void;
  const firstModelRequest = new Promise<void>(resolve => { releaseFirst = resolve; });
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    modelCalls++;
    const body = route.request().postDataJSON();
    const prompt = body.messages[1].content as string;
    expect(prompt).not.toContain('Éprouvette');
    expect(prompt).not.toContain('SUM(');
    const input = JSON.parse(prompt);
    expect(input.candidates[0].columns.map((column: { label: string }) => column.label)).toEqual(modelCalls === 4 ? ['1', 'Question 2', 'Note finale', 'Question 3'] : ['1', 'Argumentation', 'Note finale']);
    expect(input.targets.map((target: { target: number }) => target.target)).toContain(2);
    const first = modelCalls === 1;
    if (first) await firstModelRequest;
    if (modelCalls === 2) { await route.fulfill({ status: 503, body: 'unavailable' }); return; }
    const fulfillment = route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      ...(modelCalls === 4 ? { candidate: -1, suggestions: [] } : {
        candidate: 0, suggestions: [{ target: 0, column: 4 }, { target: 1, column: 2 }, { target: 2, column: 3 }],
      }),
    }) } }] } });
    if (first) await fulfillment.catch(() => undefined);
    else await fulfillment;
  });

  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Élève fictif Eprouvette');
  await configureVoice(page);
  await page.getByLabel(firstPoint).fill('0');
  await page.getByLabel(firstPoint).press('Enter');
  await page.getByLabel(secondPoint).fill('1,5');
  await page.getByLabel(secondPoint).press('Enter');
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();
  await page.getByRole('button', { name: 'Exporter vers Excel' }).click();
  const region = page.getByRole('region', { name: 'Classeur de notes' });
  const file = region.getByLabel('Classeur Excel');
  await file.setInputFiles({ name: 'illisible.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('pas un classeur') });
  await expect(region.getByRole('alert')).toContainText('Classeur illisible');
  await file.setInputFiles({ name: 'modele.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fixture });
  await expect.poll(() => modelCalls).toBe(1);
  await expect(file).toBeDisabled();
  await page.getByRole('button', { name: 'Retour au carnet', exact: false }).click();
  await expect(region).toBeHidden();
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();
  await expect(region.getByRole('status')).toContainText('Analyse du classeur par LM Studio');
  await region.getByRole('button', { name: 'Arrêter', exact: true }).click();
  releaseFirst();
  await expect(region.getByRole('status')).toContainText('Opération annulée');
  await expect(region.getByRole('button', { name: 'Télécharger la copie remplie' })).toHaveCount(0);
  const retry = region.getByRole('button', { name: 'Relancer le remplissage' });
  await retry.click();
  await expect(region.getByRole('alert')).toContainText('LM Studio');
  await expect(region.getByRole('button', { name: 'Télécharger la copie remplie' })).toHaveCount(0);
  await retry.click();
  await expect(region.getByRole('status')).toContainText('2 note(s) renseignée(s) pour 1 copie(s).');
  expect(modelCalls).toBe(3);
  const downloaded = page.waitForEvent('download');
  await region.getByRole('button', { name: 'Télécharger la copie remplie' }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('modele-rempli.xlsx');
  const output = unzipSync(await readFile((await download.path())!));
  const result = strFromU8(output[worksheet]);
  expect(result).toContain('<c r="B7"><v>0</v></c>');
  expect(result).toContain('<c r="C7"><v>1.5</v></c>');
  expect(result).toContain('<f>SUM(B7:C7)</f>');
  expect(strFromU8(output['xl/workbook.xml'])).toBe(workbookXml['xl/workbook.xml']);
  expect(strFromU8(unzipSync(fixture)[worksheet])).toBe(workbookXml[worksheet]);

  const empty = { ...workbookXml, [worksheet]: workbookXml[worksheet].replace(/<row r="7">[\s\S]*?<\/row>/, '').replace('Argumentation', 'Question 2')
      .replace('</row>', '<c r="E3" t="inlineStr"><is><t>Question 3</t></is></c></row>') };
  await file.setInputFiles({ name: 'vierge.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(zipSync(Object.fromEntries(Object.entries(empty).map(([name, xml]) => [name, strToU8(xml)])))) });
  await expect(region.getByRole('status')).toContainText('1 ligne(s) élève ajoutée(s)');
  await expect(region.getByText('LM Studio n’a pas proposé de tableau', { exact: false })).toBeVisible();
  const blankDownload = page.waitForEvent('download');
  await region.getByRole('button', { name: 'Télécharger la copie remplie' }).click();
  const filledBlank = strFromU8(unzipSync(await readFile((await (await blankDownload).path())!))[worksheet]);
  expect(filledBlank).toContain('Élève fictif Eprouvette');
  expect(filledBlank).toContain('<c r="B4"><v>0</v></c>');
  expect(filledBlank).toContain('<c r="C4"><v>1.5</v></c>');
  expect(modelCalls).toBe(4);

  const refresh = Buffer.from(zipSync({ ...output, [worksheet]: strToU8(
    result.replace('<c r="B7"><v>0</v></c>', '<c r="B7"><v>3</v></c>').replace('<c r="C7"><v>1.5</v></c>', ''),
  ) }));
  await region.getByRole('checkbox', { name: /Mettre à jour les notes déjà présentes/ }).check();
  await file.setInputFiles({ name: 'deja-rempli.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: refresh });
  await expect(region.getByRole('status')).toContainText('1 note(s) ajoutée(s), 1 note(s) mise(s) à jour');
  const updatedDownload = page.waitForEvent('download');
  await region.getByRole('button', { name: 'Télécharger la copie remplie' }).click();
  const updated = await updatedDownload;
  expect(updated.suggestedFilename()).toBe('deja-rempli-mis-a-jour.xlsx');
  const updatedXml = strFromU8(unzipSync(await readFile((await updated.path())!))[worksheet]);
  expect(updatedXml).toContain('<c r="B7"><v>0</v></c>');
  expect(updatedXml).toContain('<c r="C7"><v>1.5</v></c>');
  expect(updatedXml).toContain('<f>SUM(B7:C7)</f>');
  expect(strFromU8(unzipSync(refresh)[worksheet])).toContain('<c r="B7"><v>3</v></c>');
  expect(modelCalls).toBe(5);
  await file.setInputFiles({ name: updated.suggestedFilename(), mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await readFile((await updated.path())!) });
  await expect(region.getByRole('status')).toContainText('Aucune modification');
  await expect(region.getByRole('button', { name: 'Télécharger la copie remplie' })).toHaveCount(0);
  expect(modelCalls).toBe(6);
});

test('resumes the active copy from home and filters the roster without hiding questions', async ({ page }) => {
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Lucie');
  await addCopy(page, 'Inès');
  await page.getByLabel('Rechercher une copie').fill('luc');
  await expect(page.getByRole('button', { name: /^Lucie\s/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Inès\s/ })).toBeHidden();
  await expect(page.locator('.voice-notebook-score')).toHaveCount(3);
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByText('Mes devoirs').click();
  await expect(page.locator('.recent-notebook')).toContainText('Inès');
  await page.getByRole('button', { name: /Reprendre la dictée/ }).click();
  await expect(page.getByRole('heading', { name: 'Points · Inès' })).toBeVisible();
});

test('Enter makes each new copy ready for Space dictation', async ({ page }) => {
  await mockMicrophone(page);
  await page.route(requestOrigin + '/v1/audio/transcriptions', route =>
    route.fulfill({ json: { text: '2 points pour la question 1 et 1 point pour la question 2.' } }));
  await mockVoiceScores(page, () => [2,1]);
  await page.goto('/');
  await openNotebook(page);
  await configureVoice(page);
  const name = page.getByLabel('Nom de la copie');
  for (const student of ['Anne Marie', 'Noah']) {
    await name.fill(student);
    await name.press('Enter');
    await expect(page.getByRole('heading', { name: 'Points · ' + student })).toBeFocused();
    await expect(page.getByLabel(firstPoint)).toHaveValue('');
    await page.keyboard.down('Space');
    await expect(page.getByText(/Relâchez Espace/)).toBeVisible();
    await page.keyboard.up('Space');
    await expect(page.getByLabel(firstPoint)).toHaveValue('2');
  }
});

test('space respects text entry and Escape interrupts dictation without applying grades', async ({ page }) => {
  await mockMicrophone(page);
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Jules');
  await configureVoice(page);
  await page.getByLabel('Nom de la copie').press('Space');
  await expect(page.getByLabel('Nom de la copie')).toHaveValue(' ');
  await page.getByRole('heading', { name: 'Dictée des points' }).click();
  await page.keyboard.down('Space');
  await expect(page.getByText(/Relâchez Espace/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.up('Space');
  await expect(page.getByText(/Dictée interrompue/)).toBeVisible();
  await expect(page.getByLabel(firstPoint)).toHaveValue('');
});

test('results show individual scores, filter copies, return to a student and reach Excel', async ({ page }) => {
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page, 'Malo');
  await page.getByLabel(firstPoint).fill('0');
  await page.getByLabel(firstPoint).press('Enter');
  await addCopy(page, 'Julie');
  await page.getByRole('button', { name: 'Résultats détaillés' }).click();
  await expect(page.getByRole('region', { name: 'Réussite par question' })).toContainText('Connaissances scientifiques');
  await page.getByLabel('Rechercher un élève').fill('mal');
  await expect(page.getByRole('row', { name: /Julie/ })).toHaveCount(0);
  const cells = page.getByRole('row', { name: /Malo/ }).getByRole('cell');
  await expect(cells.nth(0)).toHaveText('0');
  await expect(cells.nth(1)).toHaveText('—');
  await page.getByRole('button', { name: 'Malo' }).click();
  await expect(page.getByRole('heading', { name: 'Points · Malo' })).toBeVisible();
  await page.getByRole('button', { name: 'Exporter vers Excel' }).click();
  await expect(page.getByRole('region', { name: 'Classeur de notes' })).toBeFocused();
});

test('teacher mode keeps a new rubric focused on the class and dictation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('companion:workspace-visibility:v1', JSON.stringify({ laboratory: false })));
  await page.goto('/');
  await page.getByRole('button', { name: /Nouvelle correction/ }).click();
  await page.getByLabel('Intitulé du devoir').fill('Mitose');
  await page.getByRole('dialog').getByLabel('Classe ou groupe', { exact: true }).fill('L1');
  await page.getByRole('button', { name: /Créer la correction/ }).click();
  await expect(page.getByLabel('Classe', { exact: true })).toHaveValue('L1');
  await expect(page.getByText('Détails pour la correction IA')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Continuer vers les copies/ })).toHaveCount(0);
  await expect(page.getByLabel('Intitulé de la question 1')).toBeFocused();
  await page.getByLabel('Intitulé de la question 1').fill('Identification');
  await page.getByLabel('Points max. question 1').fill('4');
  await page.getByRole('button', { name: 'Saisir les notes' }).click();
  await addCopy(page, 'Paul');
  await expect(page.getByLabel(/1\. Identification/)).toBeVisible();
});

test('target average previews a local scenario and leaves grades untouched on cancel', async ({page}) => {
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page,'Mia');
  for (const [label,value] of [[firstPoint,'8'],[secondPoint,'0'],[/3\. /,'2']] as const) {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press('Enter');
  }
  await page.getByRole('button',{name:'Résultats détaillés'}).click();
  await page.getByRole('button',{name:'Ajuster le barème'}).click();
  const dialog = page.getByRole('dialog',{name:'Ajuster le barème'});
  await dialog.getByRole('button',{name:'Objectif de moyenne'}).click();
  const goal = dialog.getByLabel('Moyenne souhaitée');
  await expect(dialog.getByText('Garder le devoir sur 20 points')).toBeVisible();
  await expect(dialog.getByText(/5 → 5,25 → 5,5 pts/)).toBeVisible();
  // The initial automatic search can disable the stepper between pointerdown and click.
  // Wait for a selectable result, as a teacher comparing successive scenarios would.
  await expect(goal).toHaveValue('11,00');
  await expect(dialog.getByRole('radio').first()).toBeChecked();
  await dialog.getByRole('button',{name:/Diminuer la moyenne/}).click();
  await expect(goal).toHaveValue('10,75');
  await goal.fill('9');
  await expect(dialog.getByText(/Pour viser moins de/)).toBeVisible();
  await goal.fill('10,75');
  await expect(dialog.getByRole('radio').first()).toBeChecked();
  await dialog.getByRole('button',{name:/Augmenter la moyenne/}).click();
  await expect(goal).toHaveValue('11,00');
  await expect(dialog.getByRole('radio').first()).toBeChecked();
  await dialog.getByRole('radio').nth(1).check();
  await expect(dialog.getByRole('radio').nth(1)).toBeChecked();
  await dialog.getByRole('radio').first().check();
  await expect(dialog.getByText('Objectif atteint au centième.')).toBeVisible();
  await dialog.getByRole('button',{name:'Prévisualiser les impacts'}).click();
  await expect(dialog).toContainText('10,00 → 11,00');
  await dialog.getByText(/Détail par copie/).click();
  const comparison = dialog.getByRole('table',{name:'Comparaison des notes sur 20'});
  await expect(comparison).toContainText('+1,00');
  await dialog.getByRole('button',{name:'En baisse (0)'}).click();
  await expect(dialog.getByText('Aucune copie dans cette catégorie.')).toBeVisible();
  await dialog.getByRole('button',{name:'Toutes (1)'}).click();
  const form = dialog.locator('form');
  expect((await comparison.boundingBox())!.width).toBeGreaterThan((await form.boundingBox())!.width*1.8);
  const impact = dialog.locator('.scale-impact');
  expect((await impact.boundingBox())!.x).toBeGreaterThan((await form.boundingBox())!.x);
  await page.setViewportSize({ width:390, height:844 });
  await expect.poll(async () => (await impact.boundingBox())!.y > (await form.boundingBox())!.y).toBe(true);
  await expect.poll(() => dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
  await dialog.getByRole('button',{name:'Annuler'}).click();
  await expect(page.getByRole('row',{name:/Mia/})).toContainText('10 / 20');
});

test('dictate a rubric in stages, edit, undo and cancel without affecting typed text', async ({ page }) => {
  await mockMicrophone(page);
  await page.goto('/');
  await openNotebook(page);
  await configureVoice(page);
  await page.getByRole('button', { name: 'Mes devoirs', exact: true }).last().click();
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await page.getByLabel('Nom du devoir').fill('Biologie cellulaire');
  await page.getByRole('button', { name: /Préparer le barème/ }).click();
  const panel = page.getByRole('region', { name: 'Questions et points' });
  const first = panel.getByLabel('Intitulé de la question 1');
  const second = panel.getByLabel('Points max. question 2');
  const open = panel.getByRole('button', { name: 'Saisir les notes' });
  await expect(first).toBeFocused();
  let calls = 0;
  let spoken = 'Deux questions. Question 1, Mitose, trois points. Question 2, Méiose.';
  await page.route(requestOrigin + '/v1/audio/transcriptions', route => route.fulfill({ json: { text: spoken } }));
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    const body = route.request().postDataJSON();
    expect(body.response_format.json_schema.name).toBe('rubric_changes');
    const prompt = JSON.parse(body.messages[1].content);
    expect(prompt.dictee).toBe(spoken);
    expect(prompt.questions).toHaveLength(calls === 0 ? 0 : 2);
    const patch = [
      { ambiguous: false, count: 2, changes: [
        { numero: '1', title: 'Mitose', points: 3 }, { numero: '2', title: 'Méiose', points: null },
      ] },
      { ambiguous: false, count: null, changes: [{ numero: '2', title: null, points: 4.5 }] },
      { ambiguous: true, count: null, changes: [] },
    ][calls++];
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(patch) } }] } });
  });
  const dictate = async () => {
    await page.keyboard.down('Space');
    await expect(panel.getByText(/Relâchez Espace/)).toBeVisible();
    await page.keyboard.down('Space');
    await page.keyboard.up('Space');
  };
  await dictate();
  await expect(first).toHaveValue('Mitose');
  await expect(second).toHaveValue('');
  await expect(open).toBeDisabled();
  await expect(panel.getByText('Total provisoire : 3 points')).toBeVisible();
  spoken = 'La question 2 vaut 4,5 points.';
  await dictate();
  await expect(second).toHaveValue('4.5');
  await expect(panel.getByText('Total : 7,5 points')).toBeVisible();
  await expect(open).toBeEnabled();
  await panel.getByRole('button', { name: 'Annuler la dernière dictée' }).click();
  await expect(second).toHaveValue('');
  await second.fill('5');
  await expect(open).toBeEnabled();
  await first.press('End');
  await page.keyboard.type(' et cycle');
  await expect(first).toHaveValue('Mitose et cycle');
  spoken = 'Je ne sais plus laquelle.';
  await panel.getByRole('button', { name: 'Dicter le barème' }).click();
  await panel.getByRole('button', { name: 'Terminer la dictée' }).click();
  await expect(panel.getByRole('alert')).toContainText('Barème inchangé');
  await panel.getByRole('button', { name: 'Dicter le barème' }).click();
  await expect(panel.getByRole('button', { name: 'Terminer la dictée' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel.getByText(/Dictée annulée/)).toBeVisible();
  await expect(first).toHaveValue('Mitose et cycle');
  await expect(second).toHaveValue('5');
  expect(calls).toBe(3);
  await open.click();
  await expect(page.getByLabel('Nom de la copie')).toBeFocused();
  await page.keyboard.type('Anne');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Points · Anne' })).toBeFocused();
  await expect(page.getByLabel(/2\. Méiose/)).toBeVisible();
});

test('leaving a rubric during interpretation discards the delayed change', async ({ page }) => {
  await mockMicrophone(page);
  await page.goto('/');
  await openNotebook(page);
  await configureVoice(page);
  const home = page.getByRole('button', { name: 'Mes devoirs', exact: true }).last();
  await home.click();
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await page.getByLabel('Nom du devoir').fill('Barème interrompu');
  await page.getByRole('button', { name: /Préparer le barème/ }).click();
  const panel = page.getByRole('region', { name: 'Questions et points' });
  await page.route(requestOrigin + '/v1/audio/transcriptions', route =>
    route.fulfill({ json: { text: 'Question 1, Mitose, trois points.' } }));
  let release = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    calls++;
    await wait;
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      count: null, ambiguous: false, changes: [{ numero: '1', title: 'Mitose', points: 3 }],
    }) } }] } }).catch(() => undefined);
  });
  await panel.getByRole('button', { name: 'Dicter le barème' }).click();
  await panel.getByRole('button', { name: 'Terminer la dictée' }).click();
  try {
    await expect.poll(() => calls).toBe(1);
    await expect(panel.getByLabel('Intitulé de la question 1')).toBeDisabled();
    await expect(panel.getByRole('button', { name: /Lecture du barème/ })).toBeDisabled();
    await page.keyboard.press('Space');
    await home.click();
    await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
  } finally { release(); }
  await page.getByRole('row').filter({ hasText: 'Barème interrompu' }).getByRole('button', { name: /Préparer le barème/ }).click();
  await expect(panel.getByLabel('Intitulé de la question 1')).toHaveValue('');
  await expect(panel.getByRole('button', { name: 'Saisir les notes' })).toBeDisabled();
  expect(calls).toBe(1);
});

test('Space records immediately while the model loads and sends the transcript once ready', async ({ page }) => {
  await mockMicrophone(page);
  let preparations = 0, interpretations = 0;
  let release!: () => void;
  const loading = new Promise<void>(resolve => { release = resolve; });
  await page.route(requestOrigin + '/v1/audio/transcriptions', route =>
    route.fulfill({ json: { text: 'Mia, deux points à la première.' } }));
  await page.route(requestOrigin + '/v1/chat/completions', async route => {
    interpretations++;
    const data = JSON.parse(route.request().postDataJSON().messages[1].content);
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      needsClarification: false, commands: [{ type: 'score', copyId: data.copieActive, questionId: 'knowledge', points: 2 }],
    }) } }] } });
  });
  await page.goto('/');
  await openNotebook(page);
  await configureVoice(page, () => { preparations++; return loading; });
  await expect.poll(() => preparations).toBe(1);
  await page.getByLabel('Nom de la copie').fill('Mia');
  await page.getByLabel('Nom de la copie').press('Enter');
  await expect(page.getByRole('heading', { name: 'Points · Mia' })).toBeFocused();
  await page.keyboard.down('Space');
  await expect(page.getByText('Micro ouvert')).toBeAttached();
  await page.keyboard.up('Space');
  await expect(page.getByText('Préparation du modèle…')).toBeVisible();
  expect(interpretations).toBe(0);
  release();
  await expect(page.getByLabel(firstPoint)).toHaveValue('2');
  expect(preparations).toBe(1);
  expect(interpretations).toBe(1);
});

test('le barème localise le numéro refusé et permet la saisie longue depuis le bas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await page.goto('/');
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await page.getByLabel('Nom du devoir').fill('Grille de test');
  await page.getByLabel('Date du devoir').fill('2026-12-17');
  await page.getByRole('button', { name: /Préparer le barème/ }).click();
  const panel = page.getByRole('region', { name: 'Questions et points' });
  await panel.getByLabel('Intitulé de la question 1').fill('Introduction');
  await panel.locator('.simple-rubric-row-menu summary').click();
  await panel.getByRole('button', { name: 'Ajouter une sous-question à la question 1' }).click();
  const child = panel.getByLabel('Intitulé de la sous-question 1.1');
  await expect(child).toBeFocused();
  const original = 'Introduction et analyse du sujet. '.repeat(7).trim();
  await child.fill(original);
  const number = panel.getByLabel('Numéro de la sous-question 1.1');
  await number.fill('0');
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.getByRole('status').filter({ hasText: 'le numéro 0 n’est pas accepté' })).toContainText('Introduction et analyse');
  const open = panel.getByRole('button', { name: 'Saisir les notes', exact: true });
  await expect(open).toBeDisabled();
  await number.fill('1.1');
  await expect(open).toBeEnabled();
  const collapsed = (await child.boundingBox())!.height;
  await child.focus();
  await expect.poll(async () => (await child.boundingBox())!.height).toBeGreaterThan(collapsed + 15);
  await child.press('Tab');
  await expect.poll(async () => (await child.boundingBox())!.height).toBe(collapsed);
  await panel.getByRole('button', { name: '+ Nouvelle question', exact: true }).click();
  await expect(panel.getByLabel('Intitulé de la question 2')).toBeFocused();
  await expect(child).toHaveValue(original);
  await page.setViewportSize({ width: 390, height: 844 });
  await child.focus();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(panel.getByRole('button', { name: '+ Nouvelle question', exact: true })).toBeHidden();
  await expect(panel.getByRole('button', { name: '+ Ajouter une question', exact: true })).toBeVisible();
});


test.describe('Barème dans le carnet de notes', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('importer une grille Excel affiche ses groupes, ses vrais points et les écarts', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Nouvelle correction/ }).click();
    await page.getByLabel(/Intitulé du devoir/).fill('Épreuve sur table');
    await page.getByLabel('Date de l’évaluation').fill('2026-12-17');
    await page.getByRole('button', { name: /Créer la correction/ }).click();
    await page.getByText('Importer un barème depuis un document', { exact: true }).click();
    await page.locator('#rubric-file').setInputFiles({
      name: 'grille.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(detailedRubricXlsx()),
    });
    const result = page.getByRole('region', { name: 'Étapes de l’import du barème' });
    await expect(result).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /les lignes notées donnent 3,75/ })).toBeVisible();
    const rubric = page.locator('.gb-rubric').getByRole('region', { name: 'Questions et points' });
    const part = rubric.getByRole('region', { name: 'Analyse', exact: true });
    await expect(part.getByRole('heading', { name: 'Analyse', exact: true })).toHaveCSS('font-weight', '700');
    await expect(part.getByText('Sous-total :', { exact: false })).toHaveCSS('font-weight', '700');
    await expect(rubric.getByRole('heading', { name: 'Introduction', exact: true })).toHaveCSS('font-weight', '400');
    const subquestion = part.getByLabel('Intitulé de la sous-question 2.2');
    await expect(subquestion).toHaveValue('Méthode · Justifier les résultats');
    await expect(subquestion).toHaveCSS('font-weight', '400');
    await expect(page.getByRole('button', { name: 'Saisir les notes', exact: true })).toBeEnabled();
  });
});

test('bonus questions preview, reject an incomplete transfer, save and undo', async ({page}) => {
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page,'Mia');
  for (const [label,value] of [[firstPoint,'8'],[secondPoint,'0'],[/3\. /,'2']] as const) {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press('Enter');
  }
  await page.getByRole('button',{name:'Résultats détaillés'}).click();
  async function bonuses() {
    await page.getByRole('button',{name:'Ajuster le barème'}).click();
    await page.getByRole('button',{name:'Questions bonus'}).click();
    return page.getByRole('dialog',{name:'Questions bonus'});
  }
  const dialog = await bonuses();
  await dialog.getByRole('button',{name:/Raisonnement/}).click();
  const apply = dialog.getByRole('button',{name:'Appliquer les bonus'});
  await dialog.getByLabel(/Ajout pour/).first().fill('0');
  await expect(apply).toBeDisabled();
  await dialog.getByRole('button',{name:'Rétablir la proposition'}).click();
  await expect(dialog.getByText('Impact sur 1 copie terminée')).toBeVisible();
  await apply.click();
  await expect(page.getByText('Barème et notes mis à jour.')).toBeVisible();
  await bonuses();
  await dialog.getByRole('button',{name:/Retirer le dernier bonus/}).click();
  await dialog.getByRole('button',{name:'Confirmer le retrait'}).click();
  await expect(page.getByRole('region',{name:'Détail des notes'})).toContainText('10 / 20');
});

test('deep searches prove the average and bonus before the teacher applies anything', async ({page}) => {
  await page.goto('/');
  await openNotebook(page);
  await addCopy(page,'Mia');
  for (const [label,value] of [[firstPoint,'8'],[secondPoint,'0'],[/3\. /,'2']] as const) {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press('Enter');
  }
  await page.getByRole('button',{name:'Résultats détaillés'}).click();
  await page.getByRole('button',{name:'Ajuster le barème'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Objectif de moyenne'}).click();
  const run = dialog.getByRole('button',{name:'Rechercher une meilleure solution'});
  await expect(dialog.getByText('Recherche rapide recommandée.',{exact:false})).toBeVisible();
  const limit = dialog.getByLabel('Temps maximal de recherche');
  await expect(limit).toHaveValue('30');
  await limit.selectOption('10');
  await run.click();
  await expect(dialog.getByText('Solution optimale démontrée.')).toBeVisible();
  await expect(dialog.getByText('Objectif atteint au centième.')).toBeVisible();
  await dialog.getByRole('button',{name:'Questions bonus'}).click();
  await dialog.getByRole('button',{name:/Raisonnement/}).click();
  await expect(limit).toHaveValue('30');
  await limit.selectOption('120');
  await run.click();
  await expect(dialog.getByText('Solution optimale démontrée.')).toBeVisible();
  await expect(dialog.getByLabel(/Ajout pour Connaissances/)).toHaveValue('7');
  await dialog.getByLabel(/Ajout pour Connaissances/).fill('6');
  await expect(dialog.getByText('Solution optimale démontrée.')).toHaveCount(0);
  await dialog.getByRole('button',{name:'Annuler'}).click();
  await expect(page.getByRole('row',{name:/Mia/})).toContainText('10 / 20');
});
