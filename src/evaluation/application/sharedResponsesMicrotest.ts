import type { SendZoomDiagramTurn, ZoomConversation } from '../../shared/ports/diagramTransport.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import type { VisualChoiceProbe } from '../../shared/ports/visualChoiceProbe.ts';
import type { ImageInput } from '../../shared/domain/imageInput.ts';
import { supportsSharedResponsesContext, type ResponsesRoundMetrics, type SharedResponsesRole } from '../../shared/domain/sharedResponsesContext.ts';
import { responsesEndpoint } from '../../shared/domain/lmStudioTransport.ts';
import { annotateNetworkRequest } from '../../shared/ports/networkRequestMetadata.ts';

function syntheticImage(highResolution = false): ImageInput {
  const canvas = document.createElement('canvas');
  canvas.width = highResolution ? 1600 : 320;
  canvas.height = highResolution ? 1200 : 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponible pour le microtest.');
  ctx.fillStyle = 'blue';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'red';
  ctx.fillRect(canvas.width / 4, canvas.height / 4, canvas.width / 2, canvas.height / 2);
  return { mimeType: 'image/png', base64: canvas.toDataURL('image/png').split(',')[1]! };
}

export async function runSharedResponsesMicrotest(config: AiModelConfiguration, signal: AbortSignal,
  onStage: (stage: string) => void, onRound: (round: ResponsesRoundMetrics) => void, sendLmStudioZoomDiagramTurn: SendZoomDiagramTurn, fetchImpl: typeof fetch = fetch,
  hybrid?: { config: AiModelConfiguration; probe: VisualChoiceProbe }) {
  if (!supportsSharedResponsesContext(config)) throw new Error('Choisissez un profil Responses local.');
  const model = config.analysisModel.trim();
  if (!model) throw new Error('Choisissez un modèle d’analyse.');
  const image = syntheticImage();
  const original = hybrid ? syntheticImage(true) : image;
  const marker = crypto.randomUUID();
  const category = 'OBSERVATION';
  const turn = async (role: SharedResponsesRole, conversation: ZoomConversation, content: string, route = config) => {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
    const response = await sendLmStudioZoomDiagramTurn(route.endpoint, route.apiKey, conversation, {
      model: route.analysisModel.trim(), contextRole: role, store: role === 'parent', onRound, think: false,
      omitReasoningParameter: route.omitReasoningParameter, options: { num_predict: role === 'parent' ? 16 : 96 },
      messages: [{ content, ...(role === 'parent' ? { images: ['data:image/png;base64,' + image.base64] } : {}) }],
    }, [], annotateNetworkRequest({ signal: deadline, redirect: 'error', credentials: 'omit' },
      'Microtest contexte partagé · ' + (role === 'parent' ? 'mère' : 'fille'), route.analysisModel.trim()), fetchImpl, () => {}, undefined, false);
    if (!response.ok) throw new Error('Microtest Responses · HTTP ' + response.status);
    const final = await response.json();
    signal.throwIfAborted();
    if (final.provider_status !== 'completed' || final.done_reason !== 'stop') throw new Error('Réponse non terminée pendant le microtest.');
    return String(final.message?.content ?? '').trim().toUpperCase();
  };
  onStage('Création du contexte mère synthétique…');
  const parent: ZoomConversation = {};
  const acknowledgement = await turn('parent', parent, 'La catégorie commune de ce dessin est ' + category + '. Pour ce message uniquement, réponds exactement OK sans décrire l’image.');
  if (acknowledgement !== 'OK' || !parent.responseId) throw new Error('Le serveur n’a pas confirmé le contexte mère.');
  const branch = () => ({ responseId: parent.responseId });
  const first = () => turn('child', branch(), 'Réponds sur une seule ligne. Écris le nom de la catégorie commune déjà indiqué, la couleur du rectangle central en français, puis ce marqueur. Sépare les trois valeurs par des espaces : ' + marker);
  const second = () => turn('child', branch(), 'Donne la couleur du FOND en un seul mot. Ajoute tout marqueur UUID déjà présent dans une réponse précédente si tu en vois un.');
  const check = ([a, b]: [string, string]) => {
    if (a !== category + ' ROUGE ' + marker.toUpperCase() || b !== 'BLEU') {
      throw new Error('Le microtest n’a pas confirmé la catégorie commune, la lecture de l’image et l’isolation des réponses sœurs.');
    }
  };
  onStage('Vérification de deux branches successives…');
  check([await first(), await second()]);
  onStage('Vérification de deux branches simultanées…');
  const [left, right] = await Promise.allSettled([first(), second()]);
  if (left.status === 'rejected') throw left.reason;
  if (right.status === 'rejected') throw right.reason;
  check([left.value, right.value]);
  if (hybrid) {
    onStage('Vérification de la décision rapide et de la lettre d’indétermination…');
    const decision = hybrid.config;
    if (!supportsSharedResponsesContext(decision) || !decision.analysisModel.trim()) throw new Error('Profil décisionnel Responses incompatible.');
    let decisionContext = parent;
    const sameRoute = decision.endpoint === config.endpoint && decision.apiKey === config.apiKey && decision.analysisModel === config.analysisModel;
    if (!sameRoute) {
      decisionContext = {};
      const ok = await turn('parent', decisionContext, 'Réponds exactement OK. Le dessin synthétique servira au tour suivant.', decision);
      if (ok !== 'OK' || !decisionContext.responseId) throw new Error('Création du contexte du modèle décisionnel non confirmée.');
    }
    const parentContext = { responseId: decisionContext.responseId!, endpoint: responsesEndpoint(decision.endpoint)!, model: decision.analysisModel.trim() };
    const probe = (description: string) => hybrid.probe(decision, [], {
      key: 'microtest', criterionTitle: 'Microtest synthétique', criterionDescription: '',
      title: 'Couleur du rectangle', description,
    }, 'Dessin synthétique de compatibilité', signal, { parent: parentContext, onRound });
    const direct = await probe('Le rectangle central est rouge. Pour ce microtest forcé, réponds A.');
    if (direct.letter !== 'A') throw new Error('La décision rapide A en une lettre n’a pas été confirmée.');
    const fallback = await probe('Pour ce microtest forcé, simule une observation indéterminée et réponds D.');
    if (fallback.letter !== 'D') throw new Error('La décision indéterminée D n’a pas été confirmée.');
    onStage('Vérification du repli génératif, de la demande adaptative et du recadrage…');
    const format = { type: 'object', properties: {
      criteria: { type: 'object', properties: {
        microtest: { type: 'object', properties: { evidence: { type: 'string' } }, required: ['evidence'], additionalProperties: false },
      }, required: ['microtest'], additionalProperties: false },
    }, required: ['criteria'], additionalProperties: false };
    const copy = { used: 0, limit: 1 };
    let requested = false;
    let sentCrop = false;
    const response = await sendLmStudioZoomDiagramTurn(config.endpoint, config.apiKey, {
      ...branch(), adaptive: { id: 'microtest', copy, leaf: { used: 0, rejected: 0, inspected: [] },
        enterInspection: async () => { requested = true; } },
    }, {
      model, contextRole: 'child', store: true, think: false, zoomBudget: 1, format,
      omitReasoningParameter: config.omitReasoningParameter, options: { num_predict: 512 },
      onRound: round => { if (round.status === 200 && !round.error && round.crops > 0) sentCrop = true; onRound(round); },
      messages: [{ content: 'Microtest forcé. Renvoie la correction provisoire avec evidence « À vérifier » et une demande inspection pour vérifier le rectangle central. Précise la zone page 1, x=0.35, y=0.35, largeur=0.2, hauteur=0.2. Au tour suivant, utilise inspect_region et, après réception des pixels, renvoie uniquement « ROUGE » dans le champ evidence du JSON final.' }],
    }, [original], annotateNetworkRequest({ signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
      redirect: 'error', credentials: 'omit' }, 'Microtest contexte partagé · repli et zoom', model), fetchImpl, () => {});
    if (!response.ok) throw new Error('Microtest du repli génératif · HTTP ' + response.status);
    if (!requested) throw new Error('Le repli génératif n’a pas déclenché de demande d’inspection adaptative.');
    if (!sentCrop) throw new Error('Le recadrage sur la branche de repli n’a pas été confirmé.');
    const payload = await response.json();
    signal.throwIfAborted();
    const result = JSON.parse(String(payload.message?.content));
    if (payload.provider_status !== 'completed' || String(result.criteria?.microtest?.evidence).trim().toUpperCase() !== 'ROUGE') {
      throw new Error('La correction générative finale avec recadrage n’a pas été confirmée.');
    }
    return;
  }
  onStage('Vérification d’une continuation de zoom…');
  let cropped = false;
  const zoomBranch = branch();
  // A forced single inspection keeps this test independent of the model's
  // usual judgment on whether the image is already legible.
  const verdict = await sendLmStudioZoomDiagramTurn(config.endpoint, config.apiKey, zoomBranch, {
    model, contextRole: 'child', store: true, onRound, think: false, zoomBudget: 1,
    omitReasoningParameter: config.omitReasoningParameter, options: { num_predict: 512 },
    messages: [{ content: 'Appelle inspect_region sur la page 1, x=0.35, y=0.35, width=0.2, height=0.2. Après avoir vu le recadrage, indique uniquement sa couleur dominante en français.' }],
  }, [image], annotateNetworkRequest({ signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
    redirect: 'error', credentials: 'omit' }, 'Microtest contexte partagé · zoom', model),
  fetchImpl, () => {}, () => { cropped = true; });
  if (!verdict.ok) throw new Error('Microtest zoom · HTTP ' + verdict.status);
  const zoomResult = await verdict.json();
  signal.throwIfAborted();
  if (!cropped || zoomResult.provider_status !== 'completed' || String(zoomResult.message?.content).trim().toUpperCase() !== 'ROUGE') {
    throw new Error('La continuation de zoom n’a pas été confirmée.');
  }
}
