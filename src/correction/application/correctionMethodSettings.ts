import type { OperationalSelection, PublishedMethod } from '../../ai-engine/api/profile.ts';
import { assignedMethod, correctionWorkloads, resolveOperationalExecution, type CorrectionWorkload,
  type OperationalConfiguration, type OperationalCatalogues, type PublicationAvailability, type CorrectionExecutionSnapshot } from '../domain/operationalConfiguration.ts';
import { checkExecutionProfile } from './adoptExecutionProfile.ts';

export type CorrectionMethodCard = {
  category: CorrectionWorkload;
  method?: OperationalSelection;
  models: string[];
  assigned?: PublishedMethod;
  hasPrevious: boolean;
  compatibility?: string;
  choices: Array<{ method: PublishedMethod; issue?: string }>;
};

export function correctionMethodCards(configuration: OperationalConfiguration, catalogues: OperationalCatalogues,
  allMethods: PublishedMethod[], availability?: PublicationAvailability): CorrectionMethodCard[] {
  return correctionWorkloads.map(category => {
    const assigned = assignedMethod(configuration, category);
    const choices = allMethods.filter(item => item.profile.validatedWorkload === category ||
      (!item.profile.validatedWorkload && category !== 'mixed')).map(method => {
      try { checkExecutionProfile(configuration, method, catalogues, category); return { method }; }
      catch (error) { return { method, issue: error instanceof Error ? error.message : 'Méthode incompatible.' }; }
    });
    let run: CorrectionExecutionSnapshot | undefined;
    let compatibility: string | undefined;
    try {
      run = resolveOperationalExecution(configuration, catalogues, category, availability);
      compatibility = run.methods?.[category]?.fallback?.reason;
    } catch (error) {
      compatibility = configuration.primary.model ? (error instanceof Error ? error.message : 'Configuration incompatible.') : undefined;
    }
    const modelSettings = category === 'mixed' ? [run?.standard, run?.diagram] : [category === 'standard' ? run?.standard : run?.diagram];
    const models = [...new Set(modelSettings.flatMap(settings => settings?.analysisModel ? [settings.analysisModel] : []))];
    const history = configuration.assignments?.[category] ?? [];
    return { category, assigned, method: run?.methods?.[category], models, compatibility, choices,
      hasPrevious: history.length > (configuration.standardOverrides?.[category] ? 0 : 1) };
  });
}
