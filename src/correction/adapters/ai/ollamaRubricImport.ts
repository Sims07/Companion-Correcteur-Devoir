import { promptTrace } from '../../../shared/adapters/ai/prompts/promptRegistry.ts';
import { buildRubricPageTranscriptionPrompt } from './prompts/visionPrompts.ts';
import type { ImageInput, OllamaSettings } from '../../ports/aiProvider.ts';
import { sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import { type RubricCriterion } from '../../domain/rubric.ts';
import { createOpenAiCompatibleFetch } from '../../../shared/adapters/ai/openAiCompatibleTransport.ts';
import { currentFetch } from '../../../shared/adapters/ai/currentFetch.ts';
import { annotateNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import { buildRubricStructuringPrompt, formatRubricTranscriptionChunk, hasRunawayRubricDecimal, RUBRIC_POINTS_DECIMAL_PATTERN, RUBRIC_STRUCTURING_CHUNK_OUTPUT_TOKENS, RUBRIC_STRUCTURING_MAX_OUTPUT_TOKENS, splitRubricTranscriptions } from './rubricStructuring.ts';
import { recoverRubricResponse } from './rubricResponseRecovery.ts';
import { restoreExplicitRubricGroups } from './rubricExplicitGroups.ts';
import { validateRubric, type Rubric } from '../../domain/rubric.ts';
import type { ImportedRubric, RubricImportProgress } from '../../ports/correctionWorkspace.ts';
import { hasTranscriptionDrift, readOllamaStream, cleanTranscription, type OllamaChatResponse } from './ollamaStream.ts';
import { normalizedEndpoint } from './ollamaModels.ts';

function rubricSlug(value: string, index: number): string {
  const slug = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return slug.slice(0, 100).replace(/-$/, '') || `critere-${index + 1}`;
}

/** Read each page, then structure the transcriptions with a JSON schema; no provider fallback. */
export async function importRubricImageWithOllama(
  inputImages: ImageInput[] | ImageInput,
  settings: OllamaSettings,
  fetchImpl: typeof fetch = currentFetch,
  onProgress?: (progress: RubricImportProgress) => void,
  signal?: AbortSignal,
): Promise<ImportedRubric> {
  const endpoint = normalizedEndpoint(settings.endpoint);
  const requestFetch = settings.apiCompatible
    ? createOpenAiCompatibleFetch({ endpoint: settings.endpoint, apiKey: settings.apiKey ?? '', repetitionPenaltyParameter: settings.transcriptionPenaltyParameter, frequencyPenalty: settings.transcriptionFrequencyPenalty, omitReasoningParameter: settings.omitReasoningParameter }, fetchImpl)
    : fetchImpl;
  const visionModel = settings.visionModel?.trim() || settings.model?.trim() || '';
  const analysisModel = settings.analysisModel?.trim();
  const images = Array.isArray(inputImages) ? inputImages : [inputImages];
  if (images.length === 0) throw new Error('Aucune page du barème n’a pu être préparée.');
  if (!visionModel) throw new Error('Choisissez un modèle de vision Ollama pour lire le barème.');
  if (!analysisModel) throw new Error('Choisissez un modèle d’analyse Ollama pour structurer le barème.');
  if (images.some((image) => !image.base64 || !/^image\/(jpeg|png|webp)$/i.test(image.mimeType))) {
    throw new Error('L’import IA du barème attend des pages JPEG, PNG ou WebP.');
  }

  // Phase 1: the vision model transcribes each page faithfully. Keep pages separate
  // so page order and question numbering are not accidentally inferred from one image.
  const transcriptions: string[] = [];
  for (const [index, image] of images.entries()) {
    if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
    const page = index + 1;
    onProgress?.({
      stage: 'sending',
      page,
      totalPages: images.length,
      message: `Envoi de la page ${page} sur ${images.length} au modèle de vision « ${visionModel} »…`,
    });
    const visionStartedAt = Date.now();
    let response: Response;
    try {
      response = await requestFetch(`${endpoint}/api/chat`, annotateNetworkRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: visionModel,
          stream: true,
          think: false,
          options: {
            temperature: 0,
            num_predict: Math.min(2048, Math.max(128, Math.floor(settings.transcriptionTokenLimit ?? 2048))),
            stop: ['\n\n\n\n'],
            repeat_penalty: settings.transcriptionRepeatPenalty ?? 1.05,
          },
          messages: [{
            role: 'user',
            content: buildRubricPageTranscriptionPrompt(page, images.length, image.fileName),
            images: [settings.apiCompatible ? `data:${image.mimeType};base64,${image.base64}` : image.base64],
          }],
        }),
      }, 'Lire et transcrire une page du barème', `${image.fileName ?? 'Barème'} · page ${page}/${images.length}`));
    } catch (cause) {
      if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
      const detail = cause instanceof Error ? cause.message : 'erreur réseau inconnue';
      throw new Error(`Impossible de joindre le modèle de vision Ollama pour lire la page ${page}. Détail : ${detail}`);
    }
    onProgress?.({ stage: 'vision-reading', page, totalPages: images.length, message: `Lecture de la page ${page} par le modèle de vision…` });
    if (!response.ok) throw new Error(`Le modèle de vision a refusé la page ${page} (HTTP ${response.status}).`);
    let rawTranscription = '';
    const streamed = await readOllamaStream(response, (chunk) => {
      rawTranscription += chunk;
      return hasTranscriptionDrift(rawTranscription);
    });
    rawTranscription = streamed.content;
    const transcription = cleanTranscription(rawTranscription);
    if (!transcription) throw new Error(`Le modèle de vision n’a retourné aucune transcription pour la page ${page}.`);
    const doubtful = streamed.suspiciousStop || streamed.doneReason === 'length' || /(?:\r?\n){4}$/.test(rawTranscription);
    transcriptions.push(` ${transcription}${doubtful ? ' [LECTURE DOUTEUSE : transcription possiblement interrompue par une longue zone blanche ou la limite de génération]' : ''}`.trim());
    onProgress?.({
      stage: 'vision-reading',
      page,
      totalPages: images.length,
      message: `Transcription visuelle reçue pour la page ${page} sur ${images.length}.`,
      rawResponse: transcription,
      rawResponseStage: 'vision',
      diagnosticRun: {
        kind: 'vision',
        ...promptTrace('vision.rubric-transcription'),
        model: visionModel,
        elapsedMs: Math.max(0, Date.now() - visionStartedAt),
        raw: transcription,
        ...(streamed.promptTokens !== undefined ? { promptTokens: streamed.promptTokens } : {}),
        ...(streamed.generatedTokens !== undefined ? { generatedTokens: streamed.generatedTokens } : {}),
        ...(streamed.totalTokens !== undefined ? { totalTokens: streamed.totalTokens } : {}),
        ...(streamed.doneReason ? { doneReason: streamed.doneReason } : {}),
      },
    });
    onProgress?.({ stage: 'page-complete', page, totalPages: images.length, message: `Lecture de la page ${page} sur ${images.length} terminée.` });
  }

  if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');

  // Phase 2: structure bounded transcription chunks sequentially, then consolidate them.
  const chunks = splitRubricTranscriptions(transcriptions);
  if (chunks.length === 0) throw new Error('Aucun texte exploitable n’a été transcrit depuis le barème.');
  const fileName = images[0]?.fileName?.replace(/ · page \d+$/, '') ?? 'barème';
  const decimalPoints = { type: 'string', pattern: RUBRIC_POINTS_DECIMAL_PATTERN };
  const subcriterionSchema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      questionNumber: { type: ['string', 'null'] },
      maxPoints: decimalPoints,
    },
    required: ['title', 'description', 'questionNumber', 'maxPoints'],
    additionalProperties: false,
  };
  const schema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      criteria: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            questionNumber: { type: ['string', 'null'] },
            maxPoints: { anyOf: [decimalPoints, { type: 'null' }] },
            subcriteria: { type: 'array', items: subcriterionSchema },
          },
          required: ['title', 'description', 'questionNumber', 'maxPoints', 'subcriteria'],
          additionalProperties: false,
        },
      },
    },
    required: ['title', 'criteria'],
    additionalProperties: false,
  };
  let analysisRequestCount = 0;
  const recoveryWarnings: string[] = [];
  const runStructuringRequest = async (mode: 'extract' | 'merge', source: string, ollamaOutputTokens: number): Promise<string> => {
    if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
    analysisRequestCount += 1;
    const requestNumber = analysisRequestCount;
    const analysisStartedAt = Date.now();
    onProgress?.({
      stage: 'structuring',
      page: images.length,
      totalPages: images.length,
      message: mode === 'extract'
        ? `Structuration du bloc ${requestNumber} sur ${chunks.length}…`
        : `Consolidation des critères (étape ${requestNumber})…`,
    });
    let response: Response;
    try {
      response = await requestFetch(`${endpoint}/api/chat`, annotateNetworkRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: analysisModel,
          stream: false,
          think: settings.thinking ? (settings.thinkingLevel ?? true) : false,
          // The old compact budgets protect native Ollama configurations with small
          // context windows. Compatible servers (e.g. LM Studio) own their budget.
          options: settings.apiCompatible ? { temperature: 0 } : { temperature: 0, num_predict: ollamaOutputTokens },
          format: schema,
          messages: [{
            role: 'user',
            content: buildRubricStructuringPrompt(mode, source, fileName),
          }],
        }),
      }, mode === 'extract' ? 'Structurer le barème transcrit' : 'Consolider les critères du barème', `${fileName} · bloc ${requestNumber}/${chunks.length}`));
    } catch (cause) {
      if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
      const detail = cause instanceof Error ? cause.message : 'erreur réseau inconnue';
      const safeDetail = detail.replace(/(?:Bearer\s+)[^\s"']+/gi, 'Bearer [masqué]').slice(0, 500);
      onProgress?.({
        stage: 'error',
        page: images.length,
        totalPages: images.length,
        message: `Échec de l’appel au modèle d’analyse : ${safeDetail}`,
        rawResponse: safeDetail,
        rawResponseStage: 'analysis',
        diagnosticRun: { kind: 'model', ...promptTrace('rubric.structuring'), model: analysisModel, elapsedMs: Math.max(0, Date.now() - analysisStartedAt), raw: safeDetail, error: safeDetail, doneReason: 'network_error' },
      });
      throw new Error(`Impossible de joindre le modèle d’analyse pour structurer le barème. Détail : ${safeDetail}`);
    }
    if (!response.ok) {
      let detail = '';
      try {
        const errorPayload = await response.clone().json() as { error?: { message?: string } | string; message?: string; detail?: string };
        detail = typeof errorPayload.error === 'string' ? errorPayload.error : errorPayload.error?.message ?? errorPayload.message ?? errorPayload.detail ?? '';
      } catch {
        try { detail = (await response.clone().text()).slice(0, 500); } catch { /* No readable provider detail. */ }
      }
      const safeDetail = detail.replace(/(?:Bearer\s+)[^\s"']+/gi, 'Bearer [masqué]').trim().slice(0, 500);
      const failureMessage = `HTTP ${response.status}${safeDetail ? ` : ${safeDetail}` : ' : réponse d’erreur sans détail fourni par le serveur'}`;
      onProgress?.({
        stage: 'error',
        page: images.length,
        totalPages: images.length,
        message: `Échec de l’appel au modèle d’analyse : ${failureMessage}`,
        rawResponse: safeDetail || failureMessage,
        rawResponseStage: 'analysis',
        diagnosticRun: { kind: 'model', ...promptTrace('rubric.structuring'), model: analysisModel, elapsedMs: Math.max(0, Date.now() - analysisStartedAt), raw: safeDetail || failureMessage, error: failureMessage, doneReason: `http_${response.status}` },
      });
      throw new Error(`Le modèle d’analyse a refusé de structurer le barème (${failureMessage}).`);
    }
    const payload = await response.json() as OllamaChatResponse;
    if (payload.error) throw new Error('Le modèle d’analyse a signalé une erreur pendant la structuration du barème.');
    const result = payload.message?.content?.trim() ?? '';
    const trace = {
      kind: 'model' as const,
      ...promptTrace('rubric.structuring'),
      model: analysisModel,
      elapsedMs: Math.max(0, Date.now() - analysisStartedAt),
      raw: result,
      ...(payload.usage?.prompt_tokens !== undefined ? { promptTokens: payload.usage.prompt_tokens } : {}),
      ...(payload.usage?.completion_tokens !== undefined ? { generatedTokens: payload.usage.completion_tokens } : {}),
      ...(payload.usage?.total_tokens !== undefined ? { totalTokens: payload.usage.total_tokens } : {}),
      ...(payload.done_reason ? { doneReason: payload.done_reason } : {}),
    };
    if (hasRunawayRubricDecimal(result)) {
      const message = 'Le modèle d’analyse a répété des zéros dans un nombre de points. Le barème précédent est conservé. Relancez l’import.';
      onProgress?.({ stage: 'error', page: images.length, totalPages: images.length, message,
        rawResponse: result, rawResponseStage: 'analysis', diagnosticRun: { ...trace, doneReason: 'invalid_decimal', error: message } });
      throw new Error(message);
    }
    if (payload.done_reason === 'length') {
      onProgress?.({ stage: 'response', page: images.length, totalPages: images.length, message: 'Réponse du modèle d’analyse interrompue par la limite de génération.', rawResponse: result, rawResponseStage: 'analysis', diagnosticRun: trace });
      const limit = settings.apiCompatible ? 'du serveur IA' : `(${ollamaOutputTokens} tokens)`;
      throw new Error(`La structuration du barème a été interrompue : la limite de génération ${limit} a été atteinte. Réduisez le document à importer ou augmentez la sortie autorisée par le serveur.`);
    }
    onProgress?.({ stage: 'response', page: images.length, totalPages: images.length, message: 'Réponse reçue du modèle d’analyse. Vérification du JSON et des critères…' });
    onProgress?.({
      stage: 'parsing',
      page: images.length,
      totalPages: images.length,
      message: mode === 'extract' ? `Bloc ${requestNumber} structuré ; vérification du JSON…` : 'Consolidation reçue ; vérification du JSON…',
      rawResponse: result,
      rawResponseStage: 'analysis',
      diagnosticRun: trace,
    });
    if (!result) throw new Error('Le modèle d’analyse n’a retourné aucun barème structuré.');
    const recovered = recoverRubricResponse(result, fileName);
    recoveryWarnings.push(...recovered.warnings);
    return JSON.stringify({ title: recovered.title, criteria: recovered.criteria });
  };

  const partialRubrics: string[] = [];
  for (const chunk of chunks) {
    const source = formatRubricTranscriptionChunk(chunk);
    partialRubrics.push(await runStructuringRequest(
      'extract',
      source,
      chunks.length === 1 ? RUBRIC_STRUCTURING_MAX_OUTPUT_TOKENS : RUBRIC_STRUCTURING_CHUNK_OUTPUT_TOKENS,
    ));
  }

  let currentLevel = partialRubrics;
  while (currentLevel.length > 1) {
    const nextLevel: string[] = [];
    for (let index = 0; index < currentLevel.length; index += 2) {
      if (index + 1 >= currentLevel.length) {
        nextLevel.push(currentLevel[index]);
        continue;
      }
      const isFinalMerge = currentLevel.length === 2;
      nextLevel.push(await runStructuringRequest(
        'merge',
        [`<partial_rubric_1>\n${currentLevel[index]}\n</partial_rubric_1>`, `<partial_rubric_2>\n${currentLevel[index + 1]}\n</partial_rubric_2>`].join('\n\n'),
        isFinalMerge ? RUBRIC_STRUCTURING_MAX_OUTPUT_TOKENS : RUBRIC_STRUCTURING_CHUNK_OUTPUT_TOKENS,
      ));
    }
    currentLevel = nextLevel;
  }
  const content = currentLevel[0];
  const recovered = recoverRubricResponse(content, fileName);
  recoveryWarnings.push(...recovered.warnings);
  const seenIds = new Set<string>();
  const criteria: RubricCriterion[] = restoreExplicitRubricGroups(recovered.criteria, transcriptions).map((criterion, index) => {
    const baseId = rubricSlug(criterion.title.trim(), index);
    let id = baseId;
    let suffix = 2;
    while (seenIds.has(id)) { id = `${baseId}-${suffix}`; suffix += 1; }
    seenIds.add(id);
    const subcriteria = criterion.subcriteria?.map((child, childIndex) => ({
      ...child, id: `${id}-subcriterion-${childIndex + 1}`,
    }));
    return {
      id,
      title: criterion.title.trim(),
      description: criterion.description.trim(),
      maxPoints: criterion.maxPoints ?? sumGradeScores((subcriteria ?? []).map(child => child.maxPoints)),
      ...(criterion.questionNumber ? { questionNumber: criterion.questionNumber } : {}),
      ...(subcriteria?.length ? { subcriteria } : {}),
    };
  });
  const rubric: Rubric = { title: recovered.title, criteria };
  const validation = validateRubric(rubric);
  if (!validation.valid) throw new Error(`Le barème extrait doit être vérifié : ${validation.errors.join(' ')}`);
  onProgress?.({ stage: 'complete', page: images.length, totalPages: images.length, message: `Barème structuré : ${criteria.length} critère(s) à vérifier dans l’éditeur.` });
  return {
    rubric,
    warnings: [
      `Barème lu par le modèle de vision local « ${visionModel} », puis structuré par le modèle d’analyse local « ${analysisModel} ».`,
      'Vérifiez chaque intitulé, description, sous-critère et maximum de points sur les pages originales avant utilisation.',
      ...new Set(recoveryWarnings),
    ],
  };
}
