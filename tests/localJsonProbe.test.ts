import { describe, expect, it } from 'vitest';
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
