import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const directory = new URL('./dist/', import.meta.url);
const js = readFileSync(new URL('poc.js', directory), 'utf8').replace(/<\/script/gi, '<\\/script');
const css = readFileSync(new URL('poc.css', directory), 'utf8').replace(/<\/style/gi, '<\\/style');
const hash = (x) => "sha256-" + createHash('sha256').update(x).digest('base64');
const csp = "default-src 'none'; script-src '" + hash(js) + "'; style-src '" + hash(css) + "'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";
writeFileSync(new URL('index.html', directory), '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="' + csp + '"><title>Compagnon · POC Continuité</title><style>' + css + '</style></head><body><div id="root"></div><script>' + js + '</script></body></html>');
