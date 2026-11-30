import { aiModelRoles, type AiModelConfiguration } from './aiModelProfiles.ts';
import { configurationCompatibility, isRestricted, type ConfigurationPath } from './aiConfigurationCompatibility.ts';
import { readMeasuredCriterionLevel } from './concurrencyCalibration.ts';

export function recommendAiConfiguration(config: AiModelConfiguration,
  context: Parameters<typeof configurationCompatibility>[1], criterionCount?: number, read?: (key: string) => string | null) {
  const compatibility = configurationCompatibility(config, context);
  const model = aiModelRoles(config).generativeModel.trim();
  const diagramCalibration = (context.path === 'diagram' || context.path === 'laboratory') && criterionCount !== undefined
    && config.correctionMethod === 'generative' && config.criterionByCriterion && model
    && !config.hybridVisualChoice && !config.hybridVisualLogprobs && !config.sharedResponsesLab
    && !config.detailedJustifications && !config.smartZoom && !config.multimodalPrefixMode
    && config.diagramGranularity !== 'subcriterion';
  const level = diagramCalibration ? readMeasuredCriterionLevel({ ...config, analysisModel: model }, criterionCount, read) : undefined;
  if (level && (!config.diagramGranularity || config.diagramGranularity === 'auto') && level > criterionCount!) {
    return genericRecommendation(context.path, compatibility);
  }
  if (level) return {
    source: 'Calibration locale du laboratoire',
    scope: 'Cas synthétiques A, B et C · ' + (criterionCount! >= 8 ? 8 : 4) +
      ' groupes · même serveur, API, modèle et paramètres de calibration.',
    text: 'La calibration a retenu ×' + level + ' avec les seuils de qualité du benchmark.',
    level,
  };
  return genericRecommendation(context.path, compatibility);
}

function genericRecommendation(path: ConfigurationPath, compatibility: ReturnType<typeof configurationCompatibility>) {
  return {
    source: 'Conseil générique',
    text: path === 'copy' ? 'La correction générative par critère est un point de départ pour les copies transcrites.'
      : isRestricted(compatibility.methods.generative) ? compatibility.methods.generative.explanation
        : 'Commencez par un essai génératif sur votre barème. Comparez les durées et les écarts de notation sur le même modèle avant d’augmenter le parallélisme.',
    scope: 'Pour le parcours sélectionné.',
    level: undefined,
  };
}
