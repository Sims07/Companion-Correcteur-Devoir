import { expect, test } from '@playwright/test';

test('le PDF original est envoyé seul et le résultat ne remplace pas le barème', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
    endpoint: location.origin + '/v1/chat/completions', apiCompatible: true, visionModel: 'vision', analysisModel: 'vision',
  })));
  const pdf = Buffer.from('%PDF-1.7\nSynthetic rubric.\n%%EOF');
  const requests: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  let fail = false;
  await page.route('**/v1/responses', async route => {
    const body = route.request().postDataJSON();
    requests.push(body.input[0].content[1].file_data);
    if (fail) return route.fulfill({ status: 400, json: { error: { code: 'invalid_union', param: 'input' } } });
    await wait;
    return route.fulfill({ json: { status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text',
      text: JSON.stringify({ pages: [{ page: 1, printedTotal: '1.5', warnings: [], rows: [
        { number: '1', section: 'I. Groupe test', group: 'A. Thème', label: 'Attendu synthétique', points: '1.5', bonus: false },
      ] }] }),
    }] }] } });
  });
  await page.goto('/');
  await page.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  await page.getByRole('tab', { name: 'Barème', exact: true }).click();
  await page.getByText('Importer un barème depuis un document', { exact: true }).click();
  await page.getByText('Essayer avec le PDF original', { exact: true }).click();
  const picker = page.locator('#rubric-original-pdf');
  const before = await page.evaluate(() => localStorage.getItem('companion-correcteur:assignments:v1'));
  const selected = { name: 'grille-fictive.pdf', mimeType: 'application/pdf', buffer: pdf };
  await picker.setInputFiles(selected);
  await expect(page.getByText('PDF envoyé au modèle. Réponse en attente…')).toBeVisible();
  await expect(picker).toBeDisabled();
  release();
  const outcome = page.getByRole('region', { name: 'Résultat du test PDF original' });
  await expect(outcome).toContainText('Attendu synthétique');
  await expect(outcome).toContainText('1,5 pts hors bonus');
  expect(requests).toEqual([`data:application/pdf;base64,${pdf.toString('base64')}`]);
  expect(await page.evaluate(() => localStorage.getItem('companion-correcteur:assignments:v1'))).toEqual(before);
  fail = true;
  await picker.setInputFiles(selected);
  await expect(page.getByText(/HTTP 400 · invalid_union · input/)).toBeVisible();
  await expect(outcome).toContainText('Attendu synthétique');
  expect(requests).toHaveLength(2);
});
