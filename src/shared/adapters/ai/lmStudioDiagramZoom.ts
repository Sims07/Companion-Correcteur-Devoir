import type { AiCallKind, AiCallTiming, ScheduleAiCall } from '../../domain/aiCallScheduling.ts';
import { rejectedResponsesContext, SharedResponsesContextLost, type ResponsesRoundMetrics, type SharedResponsesRole } from '../../domain/sharedResponsesContext.ts';
import { normalizeModelJson } from '../../domain/modelJson.ts';
import { inspectionQuestion, inspectionVerdict, redundantInspection, requestedInspection, withVisualInspectionSchema, type AdaptiveInspection } from '../../domain/adaptiveDiagramZoom.ts';
import { DEFAULT_ZOOM_BUDGET, parseZoomBudget } from '../../domain/smartZoomBudget.ts';
import { responsesEndpoint } from '../../domain/lmStudioTransport.ts';
import { isTokenCount, ResponsesOutput, responsesAtLimit, responsesMessage, responsesReasoning, type ResponsesOutputItem, type ResponsesPayload } from '../../domain/responsesOutput.ts';
import { ServerSentEvents } from '../../domain/serverSentEvents.ts';
import type { ImageInput } from '../../domain/imageInput.ts';
import { VISION_ANALYSIS_MAX_DIMENSION } from '../image/resizeVisionImage.ts';
import { cropOriginalDiagram, validateZoomRegion, type ZoomRegion, type ZoomEvidence } from '../image/cropOriginalDiagram.ts';
import { copyNetworkRequestMetadata, type SmartZoomRequestDiagnostics } from '../../ports/networkRequestMetadata.ts';

export interface ZoomDiagramTurn {
  model: string;
  schedule?: ScheduleAiCall;
  scheduledKind?: AiCallKind;
  scheduledAttempt?: number;
  contextRole?: SharedResponsesRole;
  onRound?: (round: ResponsesRoundMetrics) => void;
  store?: boolean;
  multimodalPrefix?: string;
  stream?: boolean;
  traceResponses?: boolean;
  criterionLabel?: string;
  zoomBudget?: number;
  messages: { content: string; images?: string[] }[];
  think: boolean | string;
  omitReasoningParameter?: boolean;
  roundKind?: ResponsesRoundMetrics['kind'];
  options: { num_predict?: number; temperature?: number; top_p?: number; top_k?: number };
  format?: unknown;
}
export interface ZoomTrace { criterion: string; region: ZoomRegion; cropWidth: number; cropHeight: number; status: 'inspected' | 'rejected'; }
export interface ZoomConversation { adaptive?: AdaptiveInspection; responseId?: string; inspectedResponseId?: string; zoomHistory?: ZoomTrace[]; zoomAttempts?: Record<string, number>; zoomRejections?: Record<string, number> }

const MAX_REJECTIONS = 3;
const CONCLUDE = 'Termine maintenant à partir des observations disponibles, sans appeler d’outil. Produis la réponse finale demandée et signale les incertitudes sans inventer de preuve.';

const TOOL = {
  type: 'function',
  name: 'inspect_region',
  description: 'Inspecter une zone ambiguë de la copie originale en haute résolution. Appeler UNIQUEMENT si un détail visuel empêche de conclure, notamment un trait de rappel. Un trait sans pointe de flèche peut être correct. Les coordonnées sont des fractions entre 0 et 1 de la page entière.',
  parameters: {
    type: 'object',
    properties: {
      page: { type: 'integer', description: 'Numéro de page (commence à 1)' },
      x: { type: 'number', description: 'Bord gauche de la zone, entre 0 et 1' },
      y: { type: 'number', description: 'Bord supérieur de la zone, entre 0 et 1' },
      width: { type: 'number', description: 'Largeur relative de la zone, 0.04 à 0.8' },
      height: { type: 'number', description: 'Hauteur relative de la zone, 0.04 à 0.8' },
    },
    required: ['page', 'x', 'y', 'width', 'height'],
    additionalProperties: false,
  },
} as const;

async function readResponsesPayload(response: Response, onToken?: () => void): Promise<ResponsesPayload & { streamedReasoning?: string }> {
  if (!/text\/event-stream/i.test(response.headers.get('content-type') ?? '')) {
    return await response.json() as ResponsesPayload;
  }
  if (!response.body) throw new Error('Flux LM Studio Responses absent.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const output = new ResponsesOutput();
  const events = new ServerSentEvents(data => {
    const event = JSON.parse(data);
    if (event.type === 'response.output_text.delta' && event.delta) onToken?.();
    output.consume(event);
    if (output.error) throw new Error(output.error);
  }, () => { throw new Error('Événement SSE LM Studio Responses trop volumineux.'); });
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      events.append(decoder.decode(value, { stream: true }));
    }
    events.append(decoder.decode());
    events.finish();
    if (!output.terminal) throw new Error('Flux LM Studio Responses interrompu avant la réponse finale.');
    return { ...output.reconcile(output.terminal), streamedReasoning: output.streamedReasoning };
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** LM Studio supports text-only function_call_output but some builds reject multimodal
 * function outputs. We therefore return a text tool result AND a separate user input_image. */
export async function sendLmStudioZoomDiagramTurn(
  endpoint: string, apiKey: string, conversation: ZoomConversation, turn: ZoomDiagramTurn,
  originalImages: readonly ImageInput[], init: RequestInit, fetchImpl: typeof fetch,
  preview: (metadata: unknown) => void,
  onCrop?: (evidence: ZoomEvidence) => void,
  enableZoom = true,
): Promise<Response> {
  const url = responsesEndpoint(endpoint);
  if (!url) throw new Error('Adresse LM Studio Responses incompatible.');
  if (enableZoom && !originalImages.length) throw new Error('La photo originale est nécessaire au zoom intelligent.');
  const signal = init.signal ?? undefined;
  signal?.throwIfAborted();
  // Keep the cap across length retries and JSON repairs of the same criterion.
  const criterion = turn.criterionLabel ?? 'Barème complet';
  conversation.zoomAttempts ??= {};
  const attempts = conversation.zoomAttempts;
  const adaptive = enableZoom ? conversation.adaptive : undefined;
  let initial = Boolean(adaptive);
  let inspectionStarted = false;
  let before: ReturnType<typeof inspectionVerdict>;
  const rejectionLimit = adaptive ? adaptive.rejectionLimit ?? 2 : MAX_REJECTIONS;
  const budget = parseZoomBudget(turn.zoomBudget) ?? (adaptive ? 2 : DEFAULT_ZOOM_BUDGET);
  conversation.zoomRejections ??= {};
  const rejections = conversation.zoomRejections;
  let rejected = adaptive?.leaf.rejected ?? rejections[criterion] ?? 0;
  let concluding = false;
  let recovered = false;
  const reject = () => { rejected++; if (adaptive) adaptive.leaf.rejected = rejected; rejections[criterion] = rejected; };
  const firstImage = conversation.responseId
    ? [] : (turn.messages[0]?.images ?? []).map(image_url => ({ type: 'input_image', image_url }));
  const schemaInstruction = (format: unknown) => format ? '\nRéponds avec un JSON conforme à ce schéma :\n' + JSON.stringify(format) : '';
  const prompt = (turn.messages[0]?.content ?? '') +
    (initial ? '\nÉvalue sur la vue globale. Si l’observation est certaine, renvoie la correction seule, même si l’attendu est absent. Si seul le barème est ambigu, renseigne questionForTeacher. Si un détail visuel empêche de conclure, ajoute inspection à la correction provisoire et précise le détail, la limite de la vue globale, la zone et ce qu’il faut vérifier.' : enableZoom ? `\nTu peux appeler inspect_region jusqu’à ${budget} fois pour CE critère. Ajuste ou élargis le cadre si nécessaire, mais ne redemande pas exactement la même zone. ` +
    'N’appelle pas cet outil lorsque tu peux déjà conclure. N’invente aucune connexion entre légende et structure. ' +
    'Si l’identification d’une structure biologique est incertaine, cadre la structure et les repères voisins utiles pour la distinguer, même sans légende. ' +
    'Si le zoom reste ambigu, indique que l’identification est incertaine. ' +
    'Si plusieurs dessins sont proches et que l’attribution d’une légende est ambiguë, cadre ensemble le dessin, le libellé et le trait de rappel entier. ' +
    'Si le trait sort du cadre ou si la légende est partagée, vérifie sur la vue d’ensemble et signale toute attribution encore incertaine. ' +
    'Après un zoom, interprète la nouvelle image dans le contexte de la page entière.' : '') + schemaInstruction(initial ? withVisualInspectionSchema(turn.format) : turn.format);
  let input: unknown[] = [{ role: 'user', content: [
    ...(turn.multimodalPrefix ? [{ type: 'input_text', text: turn.multimodalPrefix }] : []),
    ...firstImage,
    { type: 'input_text', text: prompt },
  ] }];
  let previousId = conversation.responseId;
  let inspections = adaptive?.leaf.used ?? attempts[criterion] ?? 0;
  const priorInspections = inspections;
  // Number of prepared crops included in the next request, not the whole history.
  let pendingCrops = 0;
  let totalInput = 0;
  let cachedInput: number | undefined = 0;
  let totalOutput = 0;
  let total = 0;
  let text = '';

  for (let turnIndex = 0; turnIndex < budget + rejectionLimit + 4; turnIndex++) {
    signal?.throwIfAborted();
    const toolsAllowed = enableZoom && !initial && !concluding && inspections < budget && rejected < rejectionLimit && (!adaptive || adaptive.copy.used < adaptive.copy.limit);
    if (enableZoom && !initial && !toolsAllowed && !concluding) {
      concluding = true;
      input.push({ role: 'user', content: [{ type: 'input_text', text: CONCLUDE }] });
    }
    const zoomDiagnostics: SmartZoomRequestDiagnostics | undefined = enableZoom ? {
      used: inspections, budget, rejected, rejectionBudget: rejectionLimit,
      phase: recovered ? 'recovery' : initial ? 'initial' : toolsAllowed ? 'exploration'
        : inspections >= budget || (adaptive && adaptive.copy.used >= adaptive.copy.limit) ? 'budget' : 'rejections',
    } : undefined;
    const body = {
      model: turn.model, stream: turn.stream ?? true, store: turn.store ?? true,
      ...(previousId ? { previous_response_id: previousId } : {}),
      input,
      ...(toolsAllowed ? { tools: [TOOL], tool_choice: 'auto' } : {}),
      ...(turn.options.num_predict !== undefined ? { max_output_tokens: turn.options.num_predict } : {}),
      ...(turn.options.temperature !== undefined ? { temperature: turn.options.temperature } : {}),
      ...(turn.options.top_p !== undefined ? { top_p: turn.options.top_p } : {}),
      // Responses has a different reasoning dialect from native Chat.
      ...(!turn.omitReasoningParameter ? { reasoning: { effort:
        !turn.think || turn.think === 'off' || turn.think === 'none' ? 'none' :
          turn.think === true || turn.think === 'on' ? 'medium' : turn.think } } : {}),
    };
    // Never persist copies or crops in the network request inspector.
    preview({ ...body, input: '[TEXT / IMAGE REDACTED]', tools: toolsAllowed ? ['inspect_region'] : [] });
    let responseStartedAt = performance.now();
    const serialized = JSON.stringify(body);
    const role = previousId && turnIndex > 0 && turn.contextRole === 'child' ? 'continuation' : turn.contextRole ?? 'independent';
    const sharedBranch = role === 'child' || role === 'continuation';
    const label = role === 'continuation' ? 'Continuation de la branche' : undefined;
    const requestInit = copyNetworkRequestMetadata(init, {
      ...init,
      method: 'POST', headers: { 'Content-Type': 'application/json',
        ...(apiKey.trim() ? { Authorization: 'Bearer ' + apiKey.trim() } : {}) },
      body: serialized,
    }, Boolean(turn.format), zoomDiagnostics, label);
    const round: ResponsesRoundMetrics | undefined = turn.onRound ? {
      role, kind: turn.roundKind, originalImages: turnIndex === 0 ? firstImage.length : 0, crops: pendingCrops,
      requestBodyBytes: new TextEncoder().encode(serialized).length, elapsedMs: 0, startedAt: responseStartedAt,
    } : undefined;
    let responseStatus = 200;
    const receive = async (timing?: AiCallTiming) => {
      responseStartedAt = performance.now();
      if (round) round.startedAt = responseStartedAt;
      const abortRead = timing ? new AbortController() : undefined;
      const roundSignal = abortRead
        ? AbortSignal.any([...(signal ? [signal] : []), abortRead.signal, AbortSignal.timeout(20 * 60_000)])
        : signal;
      let previousToken: number | undefined;
      const response = await fetchImpl(url, roundSignal === signal ? requestInit : copyNetworkRequestMetadata(requestInit, { ...requestInit, signal: roundSignal }));
      responseStatus = response.status;
      if (round) round.status = responseStatus;
      if (timing) timing.httpStatus = responseStatus;
      if (!response.ok) {
        if (round) round.error = 'HTTP ' + response.status;
        if (sharedBranch && [400, 404, 410, 422].includes(response.status)) {
          const detail = await response.clone().text().catch(() => '');
          if (response.status === 410 || rejectedResponsesContext(detail)) {
            throw new SharedResponsesContextLost('Contexte Responses indisponible ou rejeté · HTTP ' + response.status);
          }
        }
        if (timing) {
          // Downstream classification may still read the error payload.
          const text = await response.text();
          return new Response(text || null, { status: response.status, headers: response.headers });
        }
        return response;
      }
      const result = await readResponsesPayload(response, (round || timing) ? () => {
        const now = performance.now();
        if (round) round.ttftMs ??= now - responseStartedAt;
        if (timing) {
          timing.ttftMs ??= now - responseStartedAt;
          timing.interruptionMs ??= [];
          if (previousToken !== undefined && now - previousToken >= 500) {
            const gaps = timing.interruptionMs ??= [];
            if (gaps.length < 50) gaps.push(now - previousToken);
          }
          previousToken = now;
        }
      } : undefined).catch(cause => {
        abortRead?.abort(cause);
        throw cause;
      });
      if (timing) {
        const { usage } = result;
        timing.providerStatus = result.status;
        Object.assign(timing, {
          prefillMs: result.timings?.prompt_ms,
          inputTokens: usage?.input_tokens, outputTokens: usage?.output_tokens,
          cachedTokens: usage?.input_tokens_details?.cached_tokens,
          observedOutputSpanMs: previousToken !== undefined && timing.ttftMs !== undefined
            ? previousToken - responseStartedAt - timing.ttftMs : undefined,
        });
      }
      return result;
    };
    let payload: Awaited<ReturnType<typeof readResponsesPayload>>;
    try {
      const result = turn.schedule ? await turn.schedule({
        kind: turnIndex > 0 && enableZoom ? 'zoom' : turn.scheduledKind ?? 'generation',
        attempt: turn.scheduledAttempt, contextId: previousId,
        images: pendingCrops + (turnIndex === 0 ? firstImage.length : 0),
      }, receive) : await receive();
      if (result instanceof Response) return result;
      payload = result;
      signal?.throwIfAborted();
      if (round) {
        const { usage } = payload;
        const promptMs = payload.timings?.prompt_ms;
        if (typeof promptMs === 'number' && Number.isFinite(promptMs) && promptMs >= 0) round.promptEvaluationMs = promptMs;
        if (isTokenCount(usage?.input_tokens)) round.promptTokens = usage.input_tokens;
        if (isTokenCount(usage?.input_tokens_details?.cached_tokens)) round.cachedPromptTokens = usage.input_tokens_details.cached_tokens;
        if (isTokenCount(usage?.output_tokens)) round.generatedTokens = usage.output_tokens;
        if (payload.status && payload.status !== 'completed') round.error = payload.status;
      }
    } catch (error) {
      if (round) round.error = signal?.aborted ? 'Annulé' : error instanceof Error ? error.message : String(error);
      if (signal?.aborted) throw signal.reason;
      if (sharedBranch && error instanceof Error && !(error instanceof SharedResponsesContextLost) && rejectedResponsesContext(error.message)) {
        throw new SharedResponsesContextLost('Contexte Responses indisponible ou rejeté pendant la génération.');
      }
      if (error instanceof SyntaxError) throw new Error('Réponse LM Studio Responses illisible.');
      throw error;
    } finally {
      if (round) {
        round.elapsedMs = performance.now() - responseStartedAt;
        turn.onRound?.(round);
      }
    }
    if ((turn.store !== false && !payload.id?.startsWith('resp_')) || (!Array.isArray(payload.output) && !payload.output_text?.trim() && payload.status !== 'incomplete')) {
      throw new Error('LM Studio n’a pas retourné de réponse Responses exploitable.');
    }
    // Record only completed, readable provider responses. A prepared crop
    // is not evidence that the model received or interpreted its pixels.
    if (enableZoom || turn.traceResponses) preview({ smartZoomRound: {
      criterion, turn: turnIndex + 1, cropCount: pendingCrops,
      responseMs: Math.round(performance.now() - responseStartedAt),
      cachedTokens: payload.usage?.input_tokens_details?.cached_tokens,
      attachedImages: pendingCrops + (turnIndex === 0 ? firstImage.length : 0),
      previousResponseReferenced: Boolean(body.previous_response_id),
      toolSchemaCharacters: toolsAllowed ? JSON.stringify(TOOL).length : 0,
      inputTokens: payload.usage?.input_tokens, outputTokens: payload.usage?.output_tokens,
    } });
    pendingCrops = 0;
    previousId = payload.id;
    totalInput += payload.usage?.input_tokens ?? 0;
    const reportedCache = payload.usage?.input_tokens_details?.cached_tokens;
    cachedInput = cachedInput !== undefined && isTokenCount(reportedCache) ? cachedInput + reportedCache : undefined;
    totalOutput += payload.usage?.output_tokens ?? 0;
    total += payload.usage?.total_tokens ?? 0;
    const calls = (payload.output ?? []).filter((item): item is Extract<ResponsesOutputItem, { type: 'function_call' }> => item.type === 'function_call');
    if (turn.store === false && calls.length) throw new Error('Réponse inattendue : le modèle a demandé un outil.');
    const incomplete = payload.status === 'incomplete';
    if (payload.status && payload.status !== 'completed' && !incomplete) {
      throw new Error('LM Studio Responses : réponse non terminée (' + payload.status + ').');
    }
    if (incomplete && payload.incomplete_details?.reason !== 'max_output_tokens') {
      throw new Error('LM Studio Responses : génération incomplète (' + (payload.incomplete_details?.reason ?? 'cause inconnue') + ').');
    }
    if (calls.length === 0 || incomplete) {
      text = responsesMessage(payload);
      const atLimit = responsesAtLimit(payload, text, turn.options.num_predict);
      const request = initial && payload.status === 'completed' && !atLimit ? requestedInspection(text) : undefined;
      let inspectionText = text;
      if ((request || inspectionStarted) && payload.status === 'completed' && !atLimit) {
        try { inspectionText = normalizeModelJson(text, () => {}); }
        catch { /* The grading validator reports unreadable final JSON. */ }
      }
      if (request) {
        const queuedAt = performance.now();
        await adaptive?.enterInspection?.();
        signal?.throwIfAborted();
        preview({ inspectionWaitMs: performance.now() - queuedAt });
        before = inspectionVerdict(inspectionText);
        initial = false;
        inspectionStarted = true;
        input = [{ role: 'user', content: [{ type: 'input_text', text: 'Inspecte uniquement la zone indiquée avec inspect_region. Si le recadrage est indisponible ou si le doute persiste, indique la limite dans la preuve et renseigne questionForTeacher. Renvoie la correction finale sans propriété inspection.' + schemaInstruction(turn.format) }] }];
        continue;
      }
      const reasoning = responsesReasoning(payload) || payload.streamedReasoning;
      if (enableZoom && turn.store !== false && !atLimit && !text.trim() && !recovered && previousId?.startsWith('resp_')) {
        recovered = true;
        concluding = true;
        input = [{ role: 'user', content: [{ type: 'input_text', text: CONCLUDE }] }];
        continue;
      }
      if (inspectionStarted && !atLimit && inspections === priorInspections && turn.format && !inspectionQuestion(inspectionText)) {
        throw new Error('Inspection visuelle non résolue : aucun recadrage transmis et aucune question à l’enseignant [diagram-output:inspection].');
      }
      if (inspectionStarted && inspections > priorInspections && previousId && (text.trim() || atLimit)) conversation.inspectedResponseId = previousId;
      // Never promote reasoning or truncated JSON to a final answer.
      if (turn.store !== false && text.trim() && !atLimit) {
        conversation.responseId = previousId;
      }
      const after = before && inspectionVerdict(inspectionText);
      if (before && after && !atLimit) preview({ inspectionComparison: {
        subcriterionId: adaptive?.id, reason: 'visual', before: { points: before.points, confidence: before.confidence },
        after: { points: after.points, confidence: after.confidence }, pointsChanged: before.points !== after.points,
        evidenceChanged: before.evidence !== after.evidence, confidenceChanged: before.confidence !== after.confidence,
      } });
      const last = { message: { content: text, ...(reasoning ? { thinking: reasoning } : {}) },
        done: true, done_reason: atLimit ? 'length' : text.trim() ? 'stop' : 'no_verdict',
        provider_status: payload.status, reported_output_tokens: payload.usage?.output_tokens,
        reasoning_tokens: payload.usage?.output_tokens_details?.reasoning_tokens,
        prompt_eval_cached_count: cachedInput, prompt_eval_count: totalInput, eval_count: totalOutput, usage: { prompt_tokens: totalInput,
          completion_tokens: totalOutput, total_tokens: total || totalInput + totalOutput } };
      return new Response(JSON.stringify(last) + '\n', {
        status: responseStatus, headers: { 'Content-Type': 'application/x-ndjson' },
      });
    }
    const next: unknown[] = [];
    for (const call of calls) {
      const cropStartedAt = performance.now();
      if (!call.call_id) throw new Error('Appel de zoom sans identifiant.');
      if (!toolsAllowed || call.name !== 'inspect_region' || inspections >= budget || rejected >= rejectionLimit || (adaptive && adaptive.copy.used >= adaptive.copy.limit)) {
        next.push({ type: 'function_call_output', call_id: call.call_id,
          output: 'Outil non autorisé ou budget d’inspection atteint. ' + CONCLUDE });
        if (toolsAllowed && call.name !== 'inspect_region' && rejected < rejectionLimit) reject();
        if (enableZoom && call.name === 'inspect_region') preview({ smartZoom: { criterion, subcriterionId: adaptive?.id,
          globalUsed: adaptive?.copy.used, used: inspections, rejectionReason: 'Budget atteint ou outil indisponible.', status: 'rejected' } });
        continue;
      }
      let requestedRegion: ZoomRegion | undefined;
      try {
        const args = JSON.parse(call.arguments ?? '') as unknown;
        const region = validateZoomRegion(args, originalImages.length);
        requestedRegion = region;
        if (conversation.zoomHistory?.some(trace => trace.criterion === criterion && trace.status === 'inspected' &&
          trace.region.page === region.page && (['x', 'y', 'width', 'height'] as const).every(key => Math.abs(trace.region[key] - region[key]) < 0.005))) {
          throw new Error('Zone déjà inspectée : ajuste ou élargis le cadre');
        }
        if (adaptive?.leaf.inspected.some(previous => redundantInspection(previous, region))) throw new Error('Zone déjà inspectée ou très similaire.');
        // Reserve synchronously before decoding the original in another event-loop turn.
        if (adaptive) adaptive.copy.used++;
        let evidence: ZoomEvidence;
        try {
          evidence = await cropOriginalDiagram(originalImages[region.page - 1], region, signal);
          signal?.throwIfAborted();
          if (adaptive && Math.max(evidence.sourceWidth, evidence.sourceHeight) <= VISION_ANALYSIS_MAX_DIMENSION) throw new Error('La vue globale contient déjà tous les pixels disponibles.');
        } catch (error) {
          if (adaptive) adaptive.copy.used--;
          throw error;
        }
        if (adaptive) { adaptive.leaf.used++; adaptive.leaf.inspected.push(region); }
        inspections++;
        pendingCrops++;
        attempts[criterion] = inspections;
        next.push({ type: 'function_call_output', call_id: call.call_id,
          output: 'La région demandée est jointe dans le message image suivant. Compare-la au dessin d’ensemble.' });
        next.push({ role: 'user', content: [
          { type: 'input_text', text: 'Recadrage haute résolution de la page ' + region.page +
            ' (zone x=' + region.x + ', y=' + region.y + ', largeur=' + region.width +
            ', hauteur=' + region.height + '). Inspecte le détail sans inventer de trait.' },
          { type: 'input_image', image_url: 'data:' + evidence.image.mimeType + ';base64,' + evidence.image.base64 },
        ] });
        onCrop?.(evidence);
        conversation.zoomHistory ??= [];
        conversation.zoomHistory.push({ criterion, region, cropWidth: evidence.cropWidth,
          cropHeight: evidence.cropHeight, status: 'inspected' });
        const viewScale = Math.min(1, VISION_ANALYSIS_MAX_DIMENSION / Math.max(evidence.sourceWidth, evidence.sourceHeight));
        preview({ smartZoom: { criterion, subcriterionId: adaptive?.id,
          sourceWidth: evidence.sourceWidth, sourceHeight: evidence.sourceHeight,
          viewWidth: Math.max(1, Math.round(evidence.sourceWidth * viewScale)), viewHeight: Math.max(1, Math.round(evidence.sourceHeight * viewScale)),
          globalUsed: adaptive?.copy.used, used: inspections, region, cropWidth: evidence.cropWidth,
          cropHeight: evidence.cropHeight, status: 'inspected', cropMs: Math.round(performance.now() - cropStartedAt) } });
      } catch (error) {
        if (signal?.aborted) throw new DOMException('Zoom interrompu.', 'AbortError');
        reject();
        next.push({ type: 'function_call_output', call_id: call.call_id,
          output: 'Recadrage impossible : ' + (error instanceof Error ? error.message : 'zone incorrecte') +
            '. Choisis une autre zone si le budget le permet, sinon signale le doute.' });
        preview({ smartZoom: { criterion, subcriterionId: adaptive?.id, region: requestedRegion, used: inspections, globalUsed: adaptive?.copy.used, rejectionReason: error instanceof SyntaxError ? 'Arguments JSON invalides.' : error instanceof Error ? error.message : 'Zone incorrecte', status: 'rejected', cropMs: Math.round(performance.now() - cropStartedAt) } });
      }
    }
    if (!toolsAllowed) {
      if (recovered) throw new Error('LM Studio continue à demander des outils après le tour de conclusion.');
      recovered = true;
      concluding = true;
      next.push({ role: 'user', content: [{ type: 'input_text', text: CONCLUDE }] });
    }
    input = next;
  }
  throw new Error('La correction a dépassé la limite de tours des outils de zoom.');
}
