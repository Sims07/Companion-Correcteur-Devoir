import { env, pipeline, type TextGenerationPipeline } from '@huggingface/transformers';
import { LOCAL_JSON_MODEL, LOCAL_JSON_PROMPT, type JsonRequest, type JsonResponse } from '../../domain/localJsonProbe.ts';
let generator: TextGenerationPipeline | undefined;
const respond = (message: JsonResponse) => self.postMessage(message);
self.onmessage = async (event: MessageEvent<JsonRequest>) => {
  const request = event.data;
  const start = performance.now();
  try {
    if (request.kind === 'prepare') {
      env.allowLocalModels = request.offline;
      env.allowRemoteModels = !request.offline;
      env.useBrowserCache = true;
      env.useWasmCache = true;
      env.experimental_useCrossOriginStorage = false;
      env.cacheKey = 'companion-json-poc-v1';
      if (request.offline) env.fetch = async () => { throw new Error('Fichier absent du cache local. Préparez le modèle en ligne.'); };
      if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;
      generator = await pipeline('text-generation', LOCAL_JSON_MODEL.id, {
        revision: LOCAL_JSON_MODEL.revision, device:'wasm', dtype:LOCAL_JSON_MODEL.dtype,
        local_files_only: request.offline,
        progress_callback: progress => {
          if (progress.status === 'progress') respond({kind:'progress',message:'Chargement : ' + progress.file + ' (' + Math.round(progress.progress) + ' %)'});
        },
      });
      respond({kind:'prepared',elapsed:performance.now()-start});
    } else {
      if (!generator) throw new Error('Préparez le modèle avant de lancer le test.');
      const prompt = generator.tokenizer.apply_chat_template([{role:'system',content:LOCAL_JSON_PROMPT},{role:'user',content:request.text}], {tokenize:false,add_generation_prompt:true});
      if (typeof prompt !== 'string') throw new Error('Modèle de conversation indisponible.');
      const output = await generator(prompt, {
        max_new_tokens: LOCAL_JSON_MODEL.maxTokens, do_sample:false, return_full_text:false,
      });
      const first = output[0];
      if (!first || Array.isArray(first) || typeof first.generated_text !== 'string') throw new Error('Format de sortie inattendu.');
      respond({kind:'result',raw:first.generated_text,elapsed:performance.now()-start});
    }
  } catch (error) {
    respond({kind:'error',message:error instanceof Error ? error.message : 'Le modèle local a échoué.'});
  }
};
