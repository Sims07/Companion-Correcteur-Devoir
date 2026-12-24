import { createContext, useContext, type ReactNode } from 'react';
import type { ScanRelay } from '../ports/scanRelay.ts';

const unavailable = async (): Promise<never> => { throw new Error('Relais expérimental non configuré.'); };
const Context = createContext<ScanRelay>({ verify: unavailable, pair: unavailable, status: unavailable, receive: unavailable, close: unavailable });

export function ScanRelayProvider({ relay, children }: { relay: ScanRelay; children: ReactNode }) {
  return <Context.Provider value={relay}>{children}</Context.Provider>;
}
export const useScanRelay = () => useContext(Context);
