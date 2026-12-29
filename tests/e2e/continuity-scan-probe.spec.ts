import { expect, test } from '@playwright/test';
import { jsPDF } from 'jspdf';
import { openActiveAssignment } from './helpers/teacher-workspace.ts';
import { openCustomTests } from './helpers/evaluation-models.ts';

// Browser-level test of the native HTML input, not of Apple's OS-level menu.
test('the laboratory accepts a simulated scan without keeping a file or exposing the probe in teacher mode', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  const probe = page.locator('details').filter({ has: page.getByText('Test de numérisation depuis l’iPhone', { exact: true }) });
  await probe.locator('summary').click();
  const input = probe.getByLabel('Sélection native (PDF ou image)');
  await expect(input).toBeVisible();
  const file = { name: 'scan-test.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') };
  await input.setInputFiles(file);
  await expect(probe.getByRole('status')).toContainText('scan-test.pdf · application/pdf · 8 octets');
  await expect(input).toHaveValue('');
  await input.setInputFiles(file);
  await expect(probe.getByRole('status')).toContainText('Fichier reçu par le navigateur');
  await probe.getByRole('button', { name: 'Effacer le résultat du test' }).click();
  await expect(probe.getByRole('status')).toContainText('En attente');
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  const settings = page.getByRole('dialog', { name: 'Paramètres généraux' });
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).uncheck();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(probe).toHaveCount(0);
});

test.describe('Relais Rust HTTPS réel', () => {
  test.use({ ignoreHTTPSErrors: true });
  test('appaire deux navigateurs, transfère les octets et nettoie la session', async ({ page, browser, request }) => {
    const relay = process.env.SCAN_RELAY_TEST_URL;
    const secret = process.env.SCAN_RELAY_TEST_TOKEN;
    test.skip(!relay || !secret, 'Relais HTTPS disponible dans le workflow dédié');
    await page.goto('/');
    await page.getByRole('button', { name: 'Laboratoire' }).click();
    await openCustomTests(page);
    const probe = page.locator('details').filter({ has: page.getByText('Transfert depuis un smartphone (relais local)', { exact: true }) });
    await probe.locator('summary').click();
    await probe.getByLabel('Adresse HTTPS du relais').fill(relay!);
    await probe.getByLabel('Jeton du relais').fill(secret!);
    await probe.getByRole('button', { name: 'Vérifier le relais' }).click();
    await expect(probe.getByRole('status')).toContainText('Relais accessible');
    await probe.getByRole('button', { name: 'Créer un QR code' }).click();
    await expect(probe.getByRole('img', { name: 'QR code d’appairage du smartphone' })).toBeVisible();
    const url = await probe.getByRole('link', { name: 'Ouvrir la page d’envoi' }).getAttribute('href');
    expect(url).toBeTruthy();
    const id = new URL(url!).hash.slice(1).split('.')[0];
    const phoneContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width:390, height:844 }, isMobile:true, hasTouch:true });
    const phone = await phoneContext.newPage();
    await phone.goto(url!);
    await expect(phone.getByRole('heading', { name: 'Envoyer un fichier à Compagnon' })).toBeVisible();
    await expect(phone.locator('.scan-brand')).toHaveText('Compagnon');
    const bytes = Buffer.from('%PDF-1.7\n%Document fictif pour le test de transport\n');
    await phone.getByLabel('Fichier', { exact: true }).setInputFiles({ name:'essai.pdf', mimeType:'application/pdf', buffer:bytes });
    await phone.getByRole('button', { name:'Envoyer', exact:true }).click();
    await expect(phone.getByRole('status')).toContainText('Fichier envoyé');
    await expect(probe.getByRole('status')).toContainText('Le relais a été vidé');
    await expect(probe.getByText('essai.pdf', { exact: false })).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await probe.getByRole('link', { name: 'Télécharger le fichier reçu' }).click();
    const download = await downloadPromise;
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks)).toEqual(bytes);
    const remaining = await request.get(relay + '/v1/sessions/' + id, { headers:{ Authorization: 'Bearer ' + secret }, ignoreHTTPSErrors: true });
    expect(remaining.status()).toBe(410);
    await probe.getByRole('button', { name:'Effacer le résultat' }).click();
    await expect(probe.getByRole('link', { name:'Télécharger le fichier reçu' })).toHaveCount(0);
    // The persistent inspector is enabled by the ordinary E2E configuration.
    expect(await page.evaluate(token => JSON.stringify(localStorage).includes(token), new URL(url!).hash.split('.')[1])).toBe(false);
    await phoneContext.close();
  });
});


test.describe('Import de copies depuis un téléphone', () => {
  test.use({ ignoreHTTPSErrors: true });
  test('un QR pour deux PDF, pages conservées et import sans IA', async ({ page, browser, request }) => {
    const url = process.env.SCAN_RELAY_TEST_URL;
    const secret = process.env.SCAN_RELAY_TEST_TOKEN;
    test.skip(!url || !secret, 'Relais HTTPS disponible dans le workflow dédié');
    await page.goto('/');
    await openActiveAssignment(page);
    await page.getByRole('tab', { name: 'Copies', exact: true }).click();
    await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
    const intake = page.locator('#teacher-copy-intake');
    // Phone batches always use one file per copy, irrespective of the local picker grouping.
    await intake.getByRole('radio', { name: /Plusieurs fichiers pour une copie/ }).check();
    await intake.getByRole('button', { name: 'Importer depuis mon téléphone' }).click();
    await intake.getByLabel('Adresse HTTPS du relais').fill(url!);
    await intake.getByLabel('Jeton du relais').fill(secret!);
    await intake.getByRole('button', { name: 'Créer le QR code' }).click();
    await expect(intake.getByRole('img', { name:'QR code d’import des copies' })).toBeVisible();
    const phoneUrl = await intake.getByRole('link',{name:'Ouvrir la page d’envoi'}).getAttribute('href');
    const id = new URL(phoneUrl!).hash.slice(1).split('.')[0];
    const context = await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},hasTouch:true});
    try {
      const phone = await context.newPage();
      await phone.goto(phoneUrl!);
      await expect(phone.getByRole('heading', { name: 'Envoyer les copies à Compagnon' })).toBeVisible();
      await expect(phone.locator('.scan-brand')).toHaveText('Compagnon');
      const brand = await phone.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ds-color-brand-700').trim());
      expect(brand).toBe(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ds-color-brand-700').trim()));
      await expect(phone.getByRole('button',{name:'Envoyer les copies'})).toHaveCSS('background-color', 'rgb(161, 77, 55)');
      await expect.poll(() => phone.locator('.scan-brand img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
      const pdf = new jsPDF(); pdf.text('Copie fictive A', 15, 20); pdf.addPage(); pdf.text('Deuxieme page',15,20);
      const pdf2 = new jsPDF(); pdf2.text('Copie fictive B',15,20);
      await phone.getByLabel('Copies (PDF)').setInputFiles([
        {name:'etudiant-a.pdf',mimeType:'application/pdf',buffer:Buffer.from(pdf.output('arraybuffer'))},
        {name:'etudiant-b.pdf',mimeType:'application/pdf',buffer:Buffer.from(pdf2.output('arraybuffer'))},
      ]);
      await phone.getByRole('button',{name:'Envoyer les copies'}).click();
      await expect(phone.getByRole('status')).toContainText('2 copie(s) envoyée(s)');
      const cards = page.locator('.copy-overview-grid .correction-series-card');
      await expect(cards).toHaveCount(2,{timeout:30000});
      await expect(cards.filter({hasText:'etudiant-a.pdf'})).toContainText('2 pages');
      await expect(cards.filter({hasText:'etudiant-b.pdf'})).toContainText('1 page');
      await expect(page.getByText('2 copie(s) importée(s). Vous pouvez supprimer', {exact:false})).toBeVisible();
      const remaining = await request.get(url + '/v2/batches/' + id, {headers:{Authorization:'Bearer '+secret},ignoreHTTPSErrors:true});
      expect(remaining.status()).toBe(410);
      const metricsResponse = await request.get(url + '/v2/metrics', { headers: { Authorization: 'Bearer ' + secret }, ignoreHTTPSErrors: true });
      expect(metricsResponse.status()).toBe(200);
      const metrics = await metricsResponse.json();
      expect(metrics.pdfsReceived).toBeGreaterThanOrEqual(2);
      expect(metrics.filesReceived).toBeGreaterThanOrEqual(2);
      expect(metrics.bytesReceived).toBeGreaterThanOrEqual(pdf.output('arraybuffer').byteLength + pdf2.output('arraybuffer').byteLength);
      expect(metrics).not.toHaveProperty('files');
      await page.reload();
      await expect(cards).toHaveCount(2);
    } finally { await context.close(); }
  });
});

test('native shell import creates a multipage copy and persists it without AI', async ({ page }) => {
  await page.addInitScript(() => {
    const native = window as unknown as { webkit: unknown; scanRequests: Array<{ action: string; requestId: string }> };
    native.scanRequests = [];
    Object.defineProperty(native, 'webkit', {configurable: true, value: {
      messageHandlers: { compagnonScanV1: { postMessage: (request: { action: string; requestId: string }) => native.scanRequests.push(request) } }
    }});
  });
  await page.goto('/');
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: 'Copies', exact: true }).click();
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  const panel = page.locator('#teacher-copy-intake');
  const scan = panel.getByRole('button', { name: 'Scanner depuis l’iPhone' });
  await scan.click();
  await expect(scan).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Importer depuis mon téléphone' })).toBeDisabled();
  await panel.getByRole('button', { name: 'Annuler', exact:true }).click();
  await expect(scan).toBeEnabled();
  await scan.click();
  const pdf = new jsPDF(); pdf.text('Page 1',15,20); pdf.addPage(); pdf.text('Page 2',15,20);
  const bytes = Buffer.from(pdf.output('arraybuffer'));
  await page.evaluate(async (encoded) => {
    const native = window as unknown as {
      scanRequests: Array<{action:string;requestId:string}>;
      compagnonNativeScanV1: {
        begin(meta: {requestId:string;size:number;pages:number;sha256:string}):boolean;
        push(id:string,index:number,encoded:string):boolean;
        finish(id:string):Promise<unknown>;
      };
    };
    const requestId = native.scanRequests.filter(item => item.action === 'prepare').at(-1)!.requestId;
    const data = Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), n=>n.toString(16).padStart(2,'0')).join('');
    native.compagnonNativeScanV1.begin({requestId, size:data.length, pages:2, sha256});
    native.compagnonNativeScanV1.push(requestId,0,encoded);
    await native.compagnonNativeScanV1.finish(requestId);
  }, bytes.toString('base64'));
  const cards = page.locator('.copy-overview-grid .correction-series-card');
  await expect(cards).toHaveCount(1, {timeout:30000});
  await expect(cards.first()).toContainText('2 pages');
  await page.reload();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('2 pages');
});

test('local Whisper probe prepares a chosen backend, cancels and retries in the Laboratory', async ({ page }) => {
  await page.addInitScript(() => {
    const OriginalWorker = window.Worker;
    class FakeWhisperWorker {
      onmessage?: (event: { data: unknown }) => void;
      onerror?: (event: ErrorEvent) => void;
      private stopped = false;
      private model = 'tiny';
      postMessage(request: {kind: string; offline: boolean; model?: string}) {
        if (request.kind === 'transcribe') {
          setTimeout(() => { if (!this.stopped) this.onmessage?.({data:{kind:'transcript',text:this.model === 'tiny' ? 'Pour le moment, pour ' + Array(60).fill('3').join(', ') : 'Deux points à la première.',elapsed:123}}); }, 100);
          return;
        }
        this.model = request.model ?? 'tiny';
        setTimeout(() => {
          if (!this.stopped) this.onmessage?.({data: request.offline
            ? {kind: 'error', message: 'Fichier absent du cache local'}
            : {kind: 'prepared', elapsed: 420}});
        }, 1000);
      }
      terminate() { this.stopped = true; }
    }
    window.Worker = new Proxy(OriginalWorker, {
      construct(target, args) {
        return String(args[0]).includes('localWhisper.worker') ? new FakeWhisperWorker() : Reflect.construct(target, args);
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  const probe = page.locator('details').filter({ has: page.getByText('POC : dictée Whisper sur le téléphone', { exact: true }) });
  await probe.locator('summary').click();
  await probe.getByLabel('Moteur').selectOption('wasm');
  await probe.getByRole('button', {name:'Préparer en ligne'}).click();
  await expect(probe.getByRole('button', {name:'Préparer en ligne'})).toBeDisabled();
  await probe.getByRole('button', {name:'Annuler le test'}).click();
  await expect(probe.getByRole('status')).toContainText('Test arrêté');
  await probe.getByRole('button', {name:'Tester depuis le cache'}).click();
  await expect(probe.getByRole('alert')).toContainText('Fichier absent du cache local');
  await probe.getByRole('button', {name:'Préparer en ligne'}).click();
  await expect(probe.getByLabel('Réutiliser un audio fictif')).toBeEnabled();
  await expect(probe.getByText('moteur demandé wasm', {exact:false})).toBeVisible();
  // Valid short silent PCM WAV, no personal voice and no remote inference.
  const pcm = Buffer.alloc(44 + 16000);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(pcm.length - 8, 4); pcm.write('WAVEfmt ', 8);
  pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(16000, 24); pcm.writeUInt32LE(32000, 28); pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(16000, 40);
  await probe.getByLabel('Réutiliser un audio fictif').setInputFiles({name:'fixture.wav', mimeType:'audio/wav', buffer:pcm});
  await expect(probe.getByRole('status')).toContainText('Transcription locale terminée');
  await expect(probe.getByRole('alert')).toContainText('Transcription non fiable');
  await expect(probe.locator('p').filter({ hasText: 'Transcription : Pour le moment, pour ' + Array(60).fill('3').join(', ') })).toBeVisible();
  await expect(probe.locator('audio')).toHaveCount(1);
  await expect(probe.getByRole('link', {name:'Exporter cet audio localement'})).toHaveAttribute('download', 'dictee-fictive.wav');
  await probe.getByRole('button', {name:'Comparer avec Whisper Base (WASM)'}).click();
  await expect(probe.getByLabel('Modèle')).toHaveValue('base');
  await expect(probe.locator('p').filter({ hasText: 'Transcription : Deux points à la première.' })).toBeVisible();
  await expect(probe.getByRole('alert')).toHaveCount(0);
  await expect(probe.locator('audio')).toHaveCount(1);
  await probe.getByLabel('Modèle').selectOption('small');
  await expect(probe.getByText('Modèle expérimental lourd', {exact:false})).toContainText('280 Mo');
  await expect(probe.getByLabel('Moteur')).toHaveValue('wasm');
  await expect(probe.getByText('Modèle base, moteur demandé wasm', {exact:false})).toBeVisible();
  await probe.getByRole('button', {name:'Comparer le même audio avec le modèle choisi'}).click();
  await expect(probe.getByText('Modèle small, moteur demandé wasm', {exact:false})).toBeVisible();
  await expect(probe.locator('audio')).toHaveCount(1);
  await probe.getByLabel('Modèle').selectOption('turbo');
  await expect(probe.getByText('Modèle expérimental lourd', {exact:false})).toContainText('1120 Mo');
  await expect(probe.getByText('Modèle small, moteur demandé wasm', {exact:false})).toBeVisible();
  await probe.getByRole('button', {name:'Effacer le test et libérer le modèle'}).click();
  await expect(probe.getByLabel('Réutiliser un audio fictif')).toBeDisabled();
});

test('mobile Whisper microphone runs without a model and interrupted recording leaves only a diagnostic', async ({ page }) => {
  await page.addInitScript(() => {
    const testWindow = window as unknown as { captureEvents: string[] };
    testWindow.captureEvents = [];
    const track = { stop: () => testWindow.captureEvents.push('track-stopped') };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: async () => ({ getTracks: () => [track] }),
    } });
    const OriginalWorker = window.Worker;
    class FakeWhisperWorker {
      onmessage?: (event: {data: unknown}) => void;
      postMessage(request: {kind: string}) {
        testWindow.captureEvents.push(request.kind);
        setTimeout(() => this.onmessage?.({data: request.kind === 'prepare'
          ? {kind:'prepared', elapsed:123}
          : {kind:'transcript', text:'Un point.', elapsed:123}}), 50);
      }
      terminate() { testWindow.captureEvents.push('worker-terminated'); }
    }
    window.Worker = new Proxy(OriginalWorker, {
      construct(target, args) {
        return String(args[0]).includes('localWhisper.worker') ? new FakeWhisperWorker() : Reflect.construct(target, args);
      },
    });
    const wav = new Uint8Array(16044);
    const view = new DataView(wav.buffer);
    for (const [offset, label] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']] as const) {
      wav.set(new TextEncoder().encode(label), offset);
    }
    view.setUint32(4, wav.length - 8, true);
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true);
    view.setUint16(34, 16, true); view.setUint32(40, 16000, true);
    class Recorder {
      static isTypeSupported(type: string) { return type === 'audio/mp4'; }
      mimeType = 'audio/wav';
      state = 'inactive';
      ondataavailable: ((event: {data: Blob}) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() { this.state = 'recording'; testWindow.captureEvents.push('capture-start'); }
      stop() {
        this.state = 'inactive';
        setTimeout(() => {
          testWindow.captureEvents.push('final-data');
          this.ondataavailable?.({data: new Blob([wav], {type:'audio/wav'})});
          this.onstop?.();
        }, 100);
      }
    }
    Object.defineProperty(window, 'MediaRecorder', { configurable: true, value: Recorder });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  const probe = page.locator('details').filter({ has: page.getByText('POC : dictée Whisper sur le téléphone', { exact: true }) });
  await probe.locator('summary').click();
  await expect(probe.getByLabel('Moteur')).toHaveValue('wasm');
  await probe.getByRole('button', { name: 'Enregistrer une dictée' }).click();
  await expect(probe.getByRole('status')).toContainText('Écoute en cours');
  await probe.getByRole('button', { name: 'Terminer l’enregistrement' }).click();
  await expect(probe.getByRole('status')).toContainText('Audio reçu');
  await expect(probe.getByRole('button', { name: 'Transcrire l’audio' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as {captureEvents: string[]}).captureEvents)).toEqual(['capture-start', 'final-data', 'track-stopped']);
  await probe.getByRole('button', { name: 'Transcrire l’audio' }).click();
  await expect(probe.getByRole('status')).toContainText('Transcription locale terminée');
  await probe.getByRole('button', { name: 'Enregistrer une dictée' }).click();
  await expect(probe.getByRole('status')).toContainText('Écoute en cours');
  await probe.getByRole('button', { name: 'Terminer l’enregistrement' }).click();
  await expect(probe.getByRole('status')).toContainText('Transcription locale terminée');
  const events = await page.evaluate(() => (window as unknown as {captureEvents: string[]}).captureEvents);
  expect(events.filter(event => event === 'prepare')).toHaveLength(1);
  expect(events.filter(event => event === 'transcribe')).toHaveLength(2);
  expect(events).not.toContain('worker-terminated');
  await probe.getByRole('button', { name: 'Enregistrer une dictée' }).click();
  await expect(probe.getByRole('status')).toContainText('Écoute en cours');
  const checkpoint = await page.evaluate(() => JSON.parse(localStorage.getItem('companion:whisper-probe-checkpoint:v1')!));
  expect(Object.keys(checkpoint).sort()).toEqual(['backend', 'model', 'phase', 'time']);
  expect(checkpoint.phase).toBe('recording');
  await page.reload();
  if (!await probe.isVisible()) {
    await page.getByRole('button', { name: 'Laboratoire' }).click();
    await openCustomTests(page);
  }
  await expect(probe.getByRole('status')).toContainText('Dernière étape : enregistrement');
  await expect(probe.locator('audio')).toHaveCount(0);
});
