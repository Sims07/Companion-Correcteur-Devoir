import { createContext, useContext, type ReactNode } from 'react';
import type { ExperimentTransports } from '../ports/experimentTransports.ts';

const unavailable = async (): Promise<never> => { throw new Error('Ports expérimentaux non configurés.'); };
// Static component previews need no transport; an actual call without wiring fails closed.
const Context = createContext<ExperimentTransports>({
  sendChat: unavailable, sendZoom: unavailable, probeLogprobs: unavailable, readArrowPixels: unavailable,
});
export function ExperimentTransportsProvider({ transports, children }: { transports: ExperimentTransports; children: ReactNode }) {
  return <Context.Provider value={transports}>{children}</Context.Provider>;
}
export function useExperimentTransports(): ExperimentTransports {
  return useContext(Context);
}
