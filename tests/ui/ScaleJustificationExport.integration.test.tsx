// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ScaleJustificationExport } from '../../src/correction/ui/ScaleJustificationExport.tsx';
import { createNotebook, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { recordScaleJustification } from '../../src/correction/domain/scaleJustification.ts';
import type { ScalePdfPort } from '../../src/correction/ports/scaleJustification.ts';

it('exports only the requested student, handles double clicks, failure, retry and cancellation',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('URL',{createObjectURL:()=> 'blob:test',revokeObjectURL:()=>{}});
  const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  const dialog=HTMLDialogElement.prototype;
  const show=dialog.showModal, close=dialog.close;
  dialog.showModal=function(){this.open=true;};
  dialog.close=function(){this.open=false;};
  const container=document.createElement('div');
  document.body.append(container);
  const root=createRoot(container);
  const before=createNotebook('x',[{id:'a',label:'Mitose',maxPoints:4}]);
  before.copies=[{id:'1',label:'Mia',points:{a:2}},{id:'2',label:'Noah',points:{a:3}}];
  const intermediate=recordScaleJustification(before,reweightNotebook(before,new Map([['a',8]])),'2026-12-29T10:00:00Z');
  const notebook=recordScaleJustification(intermediate,reweightNotebook(intermediate,new Map([['a',12]])),'2026-12-29T11:00:00Z');
  const port=vi.fn<ScalePdfPort>().mockRejectedValueOnce(new Error('Échec export')).mockResolvedValue(new Blob());
  const button=(label:string)=>[...container.querySelectorAll('button')].find(x=>x.textContent===label)!;
  try {
    await act(async()=>root.render(<ScaleJustificationExport notebook={notebook} title="Examen" exportPdf={port}/>));
    await act(async()=>button('Justificatifs du barème').click());
    const select=container.querySelectorAll('select')[1];
    await act(async()=>{select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));});
    const exportButton=button('Télécharger la fiche élève (PDF)');
    await act(async()=>{exportButton.click();exportButton.click();});
    expect(port).toHaveBeenCalledTimes(1);
    expect(port.mock.calls[0][0].copies.map(c=>c.id)).toEqual(['1']);
    expect(port.mock.calls[0][0].comparison).toBe('initial-final');
    expect(port.mock.calls[0][0].snapshot.questions[0]).toMatchObject({before:4,after:12});
    expect(port.mock.calls[0][0].snapshot.copies[0]).toEqual({id:'1',before:[2],after:[6]});
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Échec export');
    await act(async()=>exportButton.click());
    expect(click).toHaveBeenCalledTimes(1);
    let resolve!: (blob:Blob)=>void;
    port.mockReturnValueOnce(new Promise(done=>{resolve=done;}));
    await act(async()=>exportButton.click());
    expect(exportButton.disabled).toBe(true);
    await act(async()=>button('Arrêter').click());
    expect(port.mock.calls[2][1].aborted).toBe(true);
    await act(async()=>resolve(new Blob()));
    expect(click).toHaveBeenCalledTimes(1);
    expect(exportButton.disabled).toBe(false);
    const comparison=container.querySelectorAll('select')[0];
    await act(async()=>{comparison.value='1';comparison.dispatchEvent(new Event('change',{bubbles:true}));});
    await act(async()=>button('Télécharger le barème (PDF)').click());
    expect(port.mock.calls[3][0].comparison).toBeUndefined();
    expect(port.mock.calls[3][0].snapshot.questions[0]).toMatchObject({before:8,after:12});
  } finally {
    await act(async()=>root.unmount());
    container.remove();
    dialog.showModal=show;dialog.close=close;
    vi.restoreAllMocks();vi.unstubAllGlobals();
  }
});
