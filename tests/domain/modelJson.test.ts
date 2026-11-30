import { describe, expect, it } from 'vitest';
import { normalizeModelJson, parseModelJson } from '../../src/shared/domain/modelJson.ts';
import { titleHorizontalResponse } from '../fixtures/directDiagramResponse.ts';

describe('small-model JSON fixtures', () => {
  it.each([
    ['Markdown autour du JSON', '\x60\x60\x60json\n{"ok":true}\n\x60\x60\x60', { ok: true }],
    ['balises think', '<think>raisonnement</think>{"ok":true}', { ok: true }],
    ['texte avant le JSON', 'Voici le résultat : {"ok":true} fin', { ok: true }],
    ['objet simple', '{"ok":true}', { ok: true }],
    ['tableau', '[{"ok":true}]', [{ ok: true }]],
  ])('extrait %s', (_label, raw, expected) => {
    expect(parseModelJson(raw)).toEqual(expected);
  });

  it.each([
    ['texte sans JSON', 'aucune donnée', /aucun objet JSON/],
    ['JSON tronqué', '{"ok":', /tronquée/],
    ['JSON mal formé', '{bad}', /JSON invalide/],
  ])('signale explicitement %s', (_label, raw, error) => {
    expect(() => parseModelJson(raw)).toThrow(error);
  });
});

describe('réparation locale explicite', () => {
  it.each([
    ['{"criteria":{"c":{"points":0}}}**', 'markdown-suffix'],
    ['{"criteria":{"c":{"points":0}}', 'missing-root-brace'],
    ['{"criteria":{"c":{"points":0}}**', 'missing-root-brace-and-markdown-suffix'],
  ])('conserve le contenu de %s', (raw, expectedRepair) => {
    const repairs: string[] = [];
    expect(parseModelJson(raw, repair => repairs.push(repair))).toEqual({ criteria: { c: { points: 0 } } });
    expect(repairs).toEqual([expectedRepair]);
  });

  it('ajoute uniquement l’accolade manquante de la réponse réelle', () => {
    const normalized = normalizeModelJson(titleHorizontalResponse, () => {});
    expect(normalized).toBe(titleHorizontalResponse + '}');
    expect(normalizeModelJson(normalized, () => { throw new Error('Réparation inutile'); })).toBe(normalized);
  });

  it.each([
    ['{"n":0.3300,"a":[{"b":true,},],}', '{"n":0.3300,"a":[{"b":true}]}'],
    ['{"a":[{"b":true}', '{"a":[{"b":true}]}'],
    ['{"a":"preuve"} }} bruit', '{"a":"preuve"}'],
    ['\x60\x60\x60json\n{"a":[1,]**\n\x60\x60\x60', '{"a":[1]}'],
    ['[{"n":-1}', '[{"n":-1}]'],
  ])('ne modifie que les délimiteurs de %s', (raw, expected) => {
    expect(normalizeModelJson(raw, () => {})).toBe(expected);
  });

  it('préserve les accolades, guillemets échappés et balises dans les preuves', () => {
    const evidence = 'Le libellé "{racine}, [\\" comporte <think>un mot</think>.';
    const valid = JSON.stringify({ evidence, points: 0.33 });
    const malformed = valid.slice(0, -1) + ',}**';
    expect(normalizeModelJson(malformed, () => {})).toBe(valid);
    expect(parseModelJson(malformed, () => {})).toEqual({ evidence, points: 0.33 });
  });

  it.each(['{"criteria":{"c":"texte**', '{"criteria":{} texte', '{"n":0.', '{"n":', '{"n":0,',
    '{"n":1 "p":2}', '{"a":[1}', '{,}', '{"a":[,]}', '{"a":[1,,]}', '{"a":[tru'])(
    'rejette une sortie ambiguë (%s)', raw => {
      expect(() => parseModelJson(raw, () => {})).toThrow();
    },
  );
  it.each(['{"n":0', '{"n":0,}'])('requiert une autorisation pour réparer %s', raw => {
    expect(() => parseModelJson(raw)).toThrow();
  });
});
