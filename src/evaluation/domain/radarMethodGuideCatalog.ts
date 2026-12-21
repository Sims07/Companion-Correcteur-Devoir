import type { ScienceMethod } from './radarTimeline.ts';
import { scienceMethods } from './radarTimeline.ts';
import { biologyMethodLabels, type BiologyMethodId, type RadarMethodDomain } from './radarMethodExclusions.ts';
import {
  BIOLOGY_METHOD_DESCRIPTIONS, SCIENCE_METHOD_DESCRIPTIONS,
  type RadarMethodDescription,
} from './radarMethodDescriptions.ts';

export type MethodGuideIllustration =
  | 'small-tips' | 'long-shafts' | 'direct-graph' | 'guided' | 'graph-first'
  | 'relations-v2' | 'vision-analysis' | 'direct-grading' | 'thinking-grading' | 'systemone-grading'
  | 'parallel-no-zoom' | 'parallel-historical-zoom' | 'parallel-adaptive-zoom' | 'batch-grading' | 'logprob-grading' | 'hybrid-grading' | 'hybrid-zoom-grading' | 'decision-hybrid-grading'
  | 'question-contracts' | 'standard-rubric' | 'historical-pilot' | 'direct-correction';

export interface MethodGuidePresentation {
  title: string;
  summary: string;
  illustration: MethodGuideIllustration;
  visualFocus: string;
  visualCaption: string;
}

export interface MethodGuideEntry extends MethodGuidePresentation {
  id: string;
  label: string;
  science: RadarMethodDescription;
}

/** Display data is separate from the scientific facts and references canonical method IDs. */
export const SCIENCE_METHOD_PRESENTATION: Record<ScienceMethod, MethodGuidePresentation> = {
  'parallel-no-zoom': { title: 'Par sous-critère · sans zoom', summary: 'Évaluer chaque sous-critère avec la seule vue globale de la copie.', illustration: 'parallel-no-zoom', visualFocus: 'Décisions indépendantes', visualCaption: 'Les décisions sont assemblées selon le barème.' },
  'parallel-historical-zoom': { title: 'Par sous-critère · zoom historique', summary: 'Proposer au modèle un outil de recadrage dès la première requête de chaque sous-critère.', illustration: 'parallel-historical-zoom', visualFocus: 'Décisions indépendantes', visualCaption: 'Les décisions sont assemblées selon le barème.' },
  'parallel-adaptive-zoom': { title: 'Par sous-critère · zoom adaptatif', summary: 'Évaluer la vue globale puis inspecter les seules décisions visuellement ambiguës.', illustration: 'parallel-adaptive-zoom', visualFocus: 'Décisions indépendantes', visualCaption: 'Les décisions sont assemblées selon le barème.' },
  'direct-image-batch': {
    title: 'Correction batch parallèle ×4',
    summary: 'Quatre groupes indépendants au maximum, chacun recevant les images originales.',
    illustration: 'batch-grading',
    visualFocus: 'Quatre requêtes autonomes, une correction',
    visualCaption: 'Chaque groupe reçoit l’image et son barème ; les résultats sont rassemblés sans partager de conversation entre groupes.',
  },
  'image-direct-v1': {
    title: 'Correction directe sur image · référence',
    summary: 'Le LLM reçoit directement le schéma et le barème pour produire la correction.',
    illustration: 'direct-correction',
    visualFocus: 'Du schéma à la note, sans graphe intermédiaire',
    visualCaption: 'Image et barème entrent dans le même modèle multimodal. Il rend les décisions et la note ; aucun graphe ni détecteur ne précède la correction.',
  },
  'pixel-v1': {
    title: 'Détecteur des petites pointes',
    summary: 'Recherche des pointes discrètes dans les pixels avant vérification par Vision.',
    illustration: 'small-tips',
    visualFocus: 'Que regarde le détecteur ?',
    visualCaption: 'Zoom sur un trait et son extrémité : la pointe n’est qu’un indice. Le modèle Vision vérifie ensuite les objets reliés.',
  },
  'leaders-v1': {
    title: 'Détecteur des longs traits',
    summary: 'Vérifie une tête élargie et une hampe longue, fine et régulière.',
    illustration: 'long-shafts',
    visualFocus: 'Pourquoi suivre la hampe ?',
    visualCaption: 'Un long trait régulier accompagne une pointe possible ; les croisements et traits courts peuvent tromper la détection.',
  },
  'direct-v1': {
    title: 'Lecture directe du graphe',
    summary: 'Le modèle Vision extrait directement les objets et leurs relations.',
    illustration: 'direct-graph',
    visualFocus: 'De l’image à un graphe observé',
    visualCaption: 'Les éléments visibles deviennent des nœuds et des relations déclarées par le modèle, qui restent à comparer aux références.',
  },
  'guided-v1': {
    title: 'Examen guidé, trait par trait',
    summary: 'Inspecte chaque connexion indépendamment avant de conclure.',
    illustration: 'guided',
    visualFocus: 'Quelles vérifications sont demandées ?',
    visualCaption: 'Le guidage impose un ordre d’examen, sans ajouter de preuve géométrique indépendante aux pixels.',
  },
  'graph-first-v1': {
    title: 'Image → graphe → correction',
    summary: 'Sépare l’observation des relations du jugement selon le barème.',
    illustration: 'graph-first',
    visualFocus: 'Séparer observation et décision',
    visualCaption: 'Un graphe visuel erroné peut conduire à une décision erronée : la traçabilité ne suffit pas à garantir la justesse.',
  },
  'graph-first-v2': {
    title: 'Image → relations → correction (v2)',
    summary: 'Décrit les relations légendes-structures avant de corriger.',
    illustration: 'relations-v2',
    visualFocus: 'Légendes, structures et relations',
    visualCaption: 'Les liens extraits doivent correspondre aux traits visibles, pas seulement aux connaissances biologiques.',
  },
  'vision-then-analysis': {
    title: 'Vision puis analyse — deux étapes',
    summary: 'Un modèle lit les pixels, un autre corrige la transcription.',
    illustration: 'vision-analysis',
    visualFocus: 'Deux rôles distincts',
    visualCaption: 'Le modèle d’analyse reçoit le texte de Vision mais ne peut pas contrôler lui-même le dessin.',
  },
  'direct-image-generative-thinking': {
    title: 'Image → correction directe (Think ON)',
    summary: 'Même correction directe, raisonnement Think demandé au serveur local.',
    illustration: 'thinking-grading',
    visualFocus: 'Raisonnement demandé au modèle',
    visualCaption: 'Mêmes images et critères que Think OFF, mais avec le mode Think explicitement activé.',
  },
  'direct-image-logprobs': {
    title: 'Image → logprobs seuls',
    summary: 'Décisions fermées mesurées indépendamment de toute attribution de points.',
    illustration: 'logprob-grading',
    visualFocus: 'Décision visuelle expérimentale',
    visualCaption: 'Les propositions non confirmées restent distinctes des points attribués.',
  },
  'direct-image-hybrid': {
    title: 'Image → hybride logprobs + génératif',
    summary: 'Le moteur hybride de correction enseignant réserve la génération aux critères à approfondir.',
    illustration: 'hybrid-grading',
    visualFocus: 'Décision visuelle expérimentale',
    visualCaption: 'Les propositions non confirmées restent distinctes des points attribués.',
  },
  'direct-image-hybrid-zoom': {
    title: 'Image → hybride logprobs + génératif + zoom',
    summary: 'Le moteur hybride de correction enseignant réserve la génération aux critères à approfondir.',
    illustration: 'hybrid-zoom-grading',
    visualFocus: 'Décision visuelle expérimentale',
    visualCaption: 'Les propositions non confirmées restent distinctes des points attribués.',
  },
  'direct-image-decision-hybrid-zoom': {
    title: 'Image → hybride décisionnel + génératif + zoom',
    summary: 'Une décision A valide le sous-critère. Le génératif approfondit les autres réponses avec zoom sur demande.',
    illustration: 'decision-hybrid-grading',
    visualFocus: 'Décision A/B/C/D par sous-critère',
    visualCaption: 'Le Radar mesure séparément les faux positifs A et les requêtes génératives évitées.',
  },
  'direct-image-systemone': {
    title: 'Image → décisionnel System One',
    summary: 'Un modèle décisionnel visuel reçoit directement la photo.',
    illustration: 'systemone-grading',
    visualFocus: 'Décision directe sans OCR',
    visualCaption: 'Seul un modèle System One acceptant réellement des pixels peut utiliser ce parcours.',
  },
};

export const BIOLOGY_METHOD_PRESENTATION: Record<BiologyMethodId, MethodGuidePresentation> = {
  contract: {
    title: 'Contrats par question',
    summary: 'Évalue chaque attendu explicite avant de calculer la note.',
    illustration: 'question-contracts',
    visualFocus: 'Une décision par attendu',
    visualCaption: 'Les décisions individuelles se comparent au corrigé de référence, même si la note totale paraît correcte.',
  },
  standard: {
    title: 'Barème standard',
    summary: 'Compare la réponse directement aux critères de notation.',
    illustration: 'standard-rubric',
    visualFocus: 'La réponse confrontée au barème',
    visualCaption: 'Le score global n’est pas une preuve : les erreurs d’attribution de points sont contrôlées séparément.',
  },
  pilot: {
    title: 'Pilote historique',
    summary: 'Retrace les expériences antérieures, sans relancer un protocole obsolète.',
    illustration: 'historical-pilot',
    visualFocus: 'Lire les anciennes campagnes',
    visualCaption: 'Un résultat historique ne doit pas être attribué à une méthode actuelle sans information de provenance.',
  },
};

const scienceOrder: readonly ScienceMethod[] =
  ['image-direct-v1', 'pixel-v1', 'leaders-v1', 'direct-v1', 'guided-v1', 'graph-first-v1',
    'graph-first-v2', 'vision-then-analysis', 'direct-image-generative-thinking', 'direct-image-batch',
    'parallel-no-zoom', 'parallel-historical-zoom', 'parallel-adaptive-zoom', 'direct-image-systemone', 'direct-image-logprobs', 'direct-image-hybrid', 'direct-image-hybrid-zoom', 'direct-image-decision-hybrid-zoom'];

/** Includes excluded methods and strategies with no archived score. */
export function radarMethodGuideEntries(domain: RadarMethodDomain): MethodGuideEntry[] {
  if (domain === 'diagrams') return scienceOrder.map(id => ({
    id, label: scienceMethods[id].label, ...SCIENCE_METHOD_PRESENTATION[id],
    science: SCIENCE_METHOD_DESCRIPTIONS[id],
  }));
  return (Object.keys(biologyMethodLabels) as BiologyMethodId[]).map(id => ({
    id, label: biologyMethodLabels[id], ...BIOLOGY_METHOD_PRESENTATION[id],
    science: BIOLOGY_METHOD_DESCRIPTIONS[id],
  }));
}
