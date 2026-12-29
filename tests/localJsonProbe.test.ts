import { describe, expect, it } from 'vitest';
import { APPLE_NOTES_PREFIX, APPLE_NOTES_SHORTCUT_URL, buildAppleNotesPrompt, validateAppleNotesJson } from '../src/evaluation/domain/appleNotesProbe.ts';
import { APPLE_AUDIO_PREFIX, APPLE_AUDIO_SESSION_TTL_MS, buildAppleAudioShortcutUrl, createAppleAudioMarker, parseAppleAudioSession, validateAppleAudioResult } from '../src/evaluation/domain/appleAudioProbe.ts';
import { compareGradeFixture, localJsonExamples, validateGradeJson } from '../src/evaluation/domain/localJsonProbe.ts';
describe('POC JSON local',()=>{
  it('validates exact pairs, decimal points and zero without interpreting locally',()=>{
    const result=validateGradeJson('{"status":"ok","notes":[{"question":"Q3","points":0},{"question":"Q1","points":1.75}],"message":""}');
    expect(result.valid).toBe(true);
    if(result.valid){
      expect(compareGradeFixture(localJsonExamples[1].text,result.result)).toBe(true);
      expect(compareGradeFixture(localJsonExamples[0].text,result.result)).toBe(false);
      expect(compareGradeFixture('une dictée libre',result.result)).toBeUndefined();
    }
  });
  it('rejects markdown, strings, unknown questions, duplicates, excess and invented properties',()=>{
    const wrap=(notes:unknown)=>JSON.stringify({status:'ok',notes,message:''});
    for(const raw of [
      'Voici le JSON : '+wrap([{question:'Q1',points:1}]),
      wrap([{question:'Q1',points:'1,75'}]),wrap([{question:'Q4',points:1}]),
      wrap([{question:'Q2',points:1},{question:'Q2',points:2}]),wrap([{question:'Q1',points:5}]),
      wrap([{question:'Q1',points:-1}]),wrap([{question:'Q1',points:1,student:'Fictif'}]),wrap([])
    ]) expect(validateGradeJson(raw).valid).toBe(false);
  });
  it('distinguishes colon as dictated score and as separator in exact synthetic fixtures',()=>{
    for(const [text,points] of [[': pour la question 2',2],['Q2 : 1,5',1.5]] as const) {
      expect(compareGradeFixture(text,{status:'ok',notes:[{question:'Q2',points}],message:''})).toBe(true);
      expect(compareGradeFixture(text,{status:'ok',notes:[{question:'Q2',points:3}],message:''})).toBe(false);
    }
  });
  it('checks clarification on ambiguous and excessive input fixtures',()=>{
    const result=validateGradeJson('{"status":"clarification","notes":[],"message":"Question ou note incertaine."}');
    expect(result.valid).toBe(true);
    if(result.valid) for(const fixture of localJsonExamples.filter(example=>example.expected.status==='clarification')) expect(compareGradeFixture(fixture.text,result.result)).toBe(true);
    expect(validateGradeJson('{"status":"clarification","notes":[{"question":"Q1","points":1}],"message":"Ambigu"}').valid).toBe(false);
  });
});

describe('Apple Notes POC',()=>{
  it('uses the flat JSON returned by Apple for both real fictitious fixtures',()=>{
    for(const [text,raw] of [[localJsonExamples[0].text,'{"Q1":1,"Q2":2,"Q3":3}'],
      ['1,75 point pour Q1, zéro point pour Q2 et 2,5 points pour Q3','{"Q1":1.75,"Q2":0,"Q3":2.5}']] as const){
      const validated=validateAppleNotesJson(raw);
      expect(validated.valid).toBe(true);
      if(validated.valid) expect(compareGradeFixture(text,validated.result)).toBe(true);
    }
  });
  it('rejects duplicate keys, strings, unknown questions, bad bounds, Markdown and mixed clarifications',()=>{
    for(const raw of ['{"Q1":1,"Q1":2}','{"Q2":"1.5"}','{"Q4":2}','{"Q1":4.01}', '{"Q2":-1}', '{"Q1":{"points":1}}', '{"Q1":1,"clarification":"incertain"}','{}','[]','```json\n{"Q1":1}\n```']){
      expect(validateAppleNotesJson(raw).valid).toBe(false);
    }
    const clarification=validateAppleNotesJson('{"clarification":"Note incertaine : Q1"}');
    expect(clarification.valid).toBe(true);
    if(clarification.valid)expect(clarification.result.status).toBe('clarification');
  });
  it('builds a guarded fictitious prompt and keeps the URL free of all user text',()=>{
    const prompt=buildAppleNotesPrompt('Q1 : 0,25');
    expect(prompt.startsWith(APPLE_NOTES_PREFIX+'\n')).toBe(true);
    expect(prompt).toContain('"Q1 : 0,25"');
    expect(APPLE_NOTES_SHORTCUT_URL).toBe('shortcuts://run-shortcut?name=Compagnon%20Notes&input=clipboard');
    expect(APPLE_NOTES_SHORTCUT_URL).not.toContain('Q1');
    expect(()=>buildAppleNotesPrompt('  ')).toThrow();
    expect(()=>buildAppleNotesPrompt('x'.repeat(501))).toThrow();
  });
});

describe('Apple audio shortcut POC',()=>{
  const marker=APPLE_AUDIO_PREFIX+'a'.repeat(32);
  const old=APPLE_AUDIO_PREFIX+'b'.repeat(32);
  const now=1000000;
  it('uses only a fresh opaque marker in the URL, not a clipboard or grades',()=>{
    const first=createAppleAudioMarker();
    expect(first).not.toBe(createAppleAudioMarker());
    const url=new URL(buildAppleAudioShortcutUrl(marker));
    expect(url.protocol).toBe('shortcuts:');
    expect(url.searchParams.get('name')).toBe('Compagnon Notes Audio');
    expect(url.searchParams.get('input')).toBe('text');
    expect(url.searchParams.get('text')).toBe(marker);
    expect([...url.searchParams.keys()]).toEqual(['name','input','text']);
    expect(()=>buildAppleAudioShortcutUrl('Q1 : 2')).toThrow();
  });
  it('validates exact session and delegates flat score verification',()=>{
    for(const json of ['{"Q1":1.75,"Q2":0,"Q3":2.5}','{"clarification":"Q1 hors barème"}']){
      expect(validateAppleAudioResult(marker+'\n'+json,marker).valid).toBe(true);
      expect(validateAppleAudioResult(marker+'\r\n'+json,marker).valid).toBe(true);
    }
    for(const raw of ['{"Q1":1}',old+'\n{"Q1":1}',marker+'\n{"Q1":5}',marker+'\n{"Q1":1,"Q1":2}',marker+'\n{"Q2":"1"}',marker+'\n'+ 'x'.repeat(5000)]){
      expect(validateAppleAudioResult(raw,marker).valid).toBe(false);
    }
  });
  it('restores a pending session with only known fixture and a limited duration',()=>{
    const session={marker,fixture:1,startedAt:now};
    expect(parseAppleAudioSession(JSON.stringify(session),now+1000)).toEqual(session);
    for(const invalid of [{...session,fixture:9},{...session,fixture:1.5},{...session,marker:'Q1:1'},{...session,startedAt:now+1}]){
      expect(parseAppleAudioSession(JSON.stringify(invalid),now)).toBeUndefined();
    }
    expect(parseAppleAudioSession(JSON.stringify(session),now+APPLE_AUDIO_SESSION_TTL_MS)).toBeUndefined();
    expect(parseAppleAudioSession('oops',now)).toBeUndefined();
  });
});
