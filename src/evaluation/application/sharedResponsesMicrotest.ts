import { sendLmStudioZoomDiagramTurn, type ZoomConversation } from '../../shared/adapters/ai/lmStudioDiagramZoom.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import type { ImageInput } from '../../shared/domain/imageInput.ts';
import { supportsSharedResponsesContext, type ResponsesRoundMetrics, type SharedResponsesRole } from '../../shared/domain/sharedResponsesContext.ts';
import { annotateNetworkRequest } from '../../shared/ports/networkRequestMetadata.ts';

function syntheticImage(): ImageInput {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponible pour le microtest.');
  ctx.fillStyle = 'blue';
  ctx.fillRect(0, 0, 320, 240);
  ctx.fillStyle = 'red';
  ctx.fillRect(80, 60, 160, 120);
  return { mimeType: 'image/png', base64: canvas.toDataURL('image/png').split(',')[1]! };
}

export async function runSharedResponsesMicrotest(config: AiModelConfiguration, signal: AbortSignal,
  onStage: (stage: string) => void, onRound: (round: ResponsesRoundMetrics) => void, fetchImpl: typeof fetch = fetch) {
  if (!supportsSharedResponsesContext(config)) throw new Error('Choisissez un profil Responses local.');
  const model = config.analysisModel.trim();
  if (!model) throw new Error('Choisissez un modèle d’analyse.');
  const image = syntheticImage();
  const marker = crypto.randomUUID();
  const category = 'OBSERVATION';
  const turn = async (role: SharedResponsesRole, conversation: ZoomConversation, content: string) => {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
    const response = await sendLmStudioZoomDiagramTurn(config.endpoint, config.apiKey, conversation, {
      model, contextRole: role, store: role === 'parent', onRound, think: false,
      omitReasoningParameter: config.omitReasoningParameter, options: { num_predict: role === 'parent' ? 16 : 96 },
      messages: [{ content, ...(role === 'parent' ? { images: ['data:image/png;base64,' + image.base64] } : {}) }],
    }, [], annotateNetworkRequest({ signal: deadline, redirect: 'error', credentials: 'omit' },
      'Microtest contexte partagé · ' + (role === 'parent' ? 'mère' : 'fille'), model), fetchImpl, () => {}, undefined, false);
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
