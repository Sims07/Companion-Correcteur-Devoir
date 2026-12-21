import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createModelSelection({ modelSettings, copyPages }: Pick<WorkspaceBindings, 'modelSettings' | 'copyPages'>) {
  const {
    setGenerativeModel, visionModel, generativeModel, setVisionModel, correctionMethod, setDecisionModel,
  } = modelSettings;
  const { setTranscription } = copyPages;

  function changeGenerativeModel(model: string) {
    setGenerativeModel(model);
    if (!visionModel || visionModel === generativeModel) { setVisionModel(model); setTranscription(null); }
  }
  function setAnalysisModel(model: string) {
    if (correctionMethod === 'generative') changeGenerativeModel(model);
    else setDecisionModel(model);
  }

  return {
    changeGenerativeModel, setAnalysisModel,
  };
}
