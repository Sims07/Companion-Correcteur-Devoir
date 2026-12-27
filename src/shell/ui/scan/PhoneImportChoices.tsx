import { useState } from 'react';
import { NativeCopyImport } from './NativeCopyImport.tsx';
import { PhoneCopyImport, useScanBatchState } from './PhoneCopyImport.tsx';
import { isScanBusy } from './scanBatchTask.ts';

export function PhoneImportChoices({ assignmentId, title, disabled, onImport }: { assignmentId: string; title: string; disabled: boolean; onImport: (files: File[]) => Promise<boolean> }) {
  const [nativeBusy, setNativeBusy] = useState(false);
  const qrBusy = isScanBusy(useScanBatchState());
  return <>
    <NativeCopyImport disabled={disabled || qrBusy} onBusyChange={setNativeBusy} onImport={onImport} />
    <PhoneCopyImport assignmentId={assignmentId} title={title} disabled={disabled || nativeBusy} onImport={onImport} />
  </>;
}
