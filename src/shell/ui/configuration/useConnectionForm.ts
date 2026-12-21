import { aiTransport, endpointForTransport, type AiTransport } from '../../../shared/domain/lmStudioTransport.ts';
import { useRef, useState } from 'react';
import type { ReasoningMode } from '../../../shared/ui/components/AiModelRoleFields.tsx';
import type { StatusTone } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useConnectionForm({ modelSettings, copyPages }: Pick<WorkspaceBindings, 'modelSettings' | 'copyPages'>) {
  const {
    setDetectedModels, setEndpoint, endpoint, apiCompatible, analysisThinking, setOmitReasoningParameter,
    setApiCompatible, setApiKey, setAnalysisThinking, setAnalysisReasoningEffort,
  } = modelSettings;
  const { setTranscription } = copyPages;

  const [connectionMessage, setConnectionMessage] = useState('');
  const [connectingAi, setConnectingAi] = useState(false);
  const aiConnectionRequest = useRef<AbortController | null>(null);
  function resetAiConnectionResult() {
    aiConnectionRequest.current?.abort();
    setDetectedModels([]);
    setConnectionMessage('');
  }
  function stopAiConnection() {
    aiConnectionRequest.current?.abort();
    setConnectionTone('info');
    setConnectionMessage('Test de connexion annulé.');
  }
  function updateAiEndpoint(value: string) {
    setEndpoint(value);
    resetAiConnectionResult();
    setTranscription(null);
  }
  function updateAiTransport(transport: AiTransport) {
    updateAiEndpoint(endpointForTransport(endpoint, aiTransport(apiCompatible, endpoint), transport));
    if (!apiCompatible && transport !== 'ollama' && !analysisThinking) setOmitReasoningParameter(true);
    setApiCompatible(transport !== 'ollama');
  }
  function updateAiKey(value: string) {
    setApiKey(value);
    resetAiConnectionResult();
  }
  function updateReasoning(mode: ReasoningMode) {
    setOmitReasoningParameter(mode === 'default');
    setAnalysisThinking(mode !== 'default' && mode !== 'off');
    if ((mode === 'on' && apiCompatible) || mode === 'low' || mode === 'medium' || mode === 'high') setAnalysisReasoningEffort(mode);
  }
  const [connectionTone, setConnectionTone] = useState<StatusTone>('success');

  return {
    resetAiConnectionResult, aiConnectionRequest, setConnectingAi, setConnectionTone, setConnectionMessage,
    connectingAi, connectionMessage, connectionTone, updateReasoning, updateAiTransport, updateAiEndpoint,
    updateAiKey, stopAiConnection,
  };
}
