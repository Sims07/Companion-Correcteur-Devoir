import { createContext, useContext, type ReactNode } from 'react';
import type { NetworkInspection } from '../../shared/ports/networkInspection.ts';
import type { BrowserOperations } from '../ports/browserOperations.ts';

// The composition root supplies concrete browser adapters; components never
// resolve them themselves. Tests may supply just the network port.
const NetworkContext = createContext<NetworkInspection | null>(null);
const BrowserContext = createContext<BrowserOperations | null>(null);

export function NetworkOperationsProvider({ network, children }: { network: NetworkInspection; children: ReactNode }) {
  return <NetworkContext.Provider value={network}>{children}</NetworkContext.Provider>;
}

export function BrowserOperationsProvider({ operations, children }: { operations: BrowserOperations; children: ReactNode }) {
  return <BrowserContext.Provider value={operations}>
    <NetworkOperationsProvider network={operations.network}>{children}</NetworkOperationsProvider>
  </BrowserContext.Provider>;
}

export function useNetworkCaptureSettings() {
  return useContext(NetworkContext)?.capture;
}

export function useNetworkOperations(): NetworkInspection {
  const network = useContext(NetworkContext);
  if (!network) throw new Error('Port de diagnostic réseau non configuré.');
  return network;
}

export function useBrowserOperations(): BrowserOperations {
  const operations = useContext(BrowserContext);
  if (!operations) throw new Error('Ports du navigateur non configurés.');
  return operations;
}
