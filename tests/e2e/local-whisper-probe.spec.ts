import { expect, test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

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
