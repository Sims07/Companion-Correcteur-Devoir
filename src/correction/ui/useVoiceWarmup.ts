import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceNotebookConnection, VoiceNotebookPort } from '../ports/voiceNotebook.ts';

export function useVoiceWarmup(voice?: VoiceNotebookPort, connection?: VoiceNotebookConnection) {
  const { endpoint, model, token } = connection ?? {};
  const prepare = voice?.prepareModel;
  const [loading, setLoading] = useState(false);
  const current = useRef<Promise<void> | null>(null);
  const start = useCallback(() => {
    if (!prepare || !endpoint || !model || token === undefined) return;
    const task = prepare({ endpoint, model, token });
    current.current = task;
    setLoading(true);
    void task.then(() => {
      if (current.current === task) setLoading(false);
    });
  }, [prepare, endpoint, model, token]);

  useEffect(() => {
    start();
    return () => { current.current = null; };
  }, [start]);
  return { start, loading };
}
