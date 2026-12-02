import { createContext, useContext, type ReactNode } from 'react';
import type { RubricAuditor } from '../ports/rubricAudit.ts';

const Context = createContext<RubricAuditor>(async () => { throw new Error('Port de vérification du barème non configuré.'); });
export function RubricAuditProvider({ auditor, children }: { auditor: RubricAuditor; children: ReactNode }) {
  return <Context.Provider value={auditor}>{children}</Context.Provider>;
}
export function useRubricAuditor(): RubricAuditor { return useContext(Context); }
