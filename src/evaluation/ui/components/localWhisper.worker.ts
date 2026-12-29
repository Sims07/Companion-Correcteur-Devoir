import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { localWhisperModels, type WhisperRequest, type WhisperResponse } from '../../domain/localWhisperProbe.ts';

let transcriber: AutomaticSpeechRecognitionPipeline | undefined;
const respond = (message: WhisperResponse) => self.postMessage(message);
self.onmessage = async (event: MessageEvent<WhisperRequest>) => {
  const request = event.data;
  const start = performance.now();
  try {
    if (request.kind === 'prepare') {
      env.allowLocalModels = request.offline;
      env.useBrowserCache = true;
      env.useWasmCache = true;
      env.experimental_useCrossOriginStorage = false;
      env.cacheKey = 'companion-whisper-poc-v1';
      env.allowRemoteModels = !request.offline;
      if (request.offline) env.fetch = async () => { throw new Error("Fichier absent du cache local. Préparez le modèle en ligne."); };
      if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;
      const model = localWhisperModels[request.model];
      if (request.backend === 'webgpu' && !await navigator.gpu?.requestAdapter()) throw new Error('WebGPU indisponible sur cet appareil. Essayez WASM.');
      transcriber = await pipeline('automatic-speech-recognition', model.id, {
        revision: model.revision, device: request.backend, dtype: 'q8',
        local_files_only: request.offline,
        progress_callback: progress => {
          if (progress.status === 'progress') respond({ kind: 'progress', message: 'Chargement : ' + progress.file + ' (' + Math.round(progress.progress) + ' %)' });
        },
      });
      respond({ kind: 'prepared', elapsed: performance.now() - start });
    } else {
      if (!transcriber) throw new Error('Préparez le modèle avant la transcription.');
      // 4.4.0 exposes prompt_ids in its config but does not apply it in Whisper.generate.
      // Do not falsely claim conditioning; French is a supported option.
      const result = await transcriber(request.audio, { language: 'french', task: 'transcribe', return_timestamps: false, max_new_tokens: 128 });
      if (Array.isArray(result)) throw new Error('Résultat inattendu.');
      respond({ kind: 'transcript', text: result.text.trim(), elapsed: performance.now() - start });
    }
  } catch (error) {
    respond({ kind: 'error', message: error instanceof Error ? error.message : 'Transcription locale indisponible.' });
  }
};
