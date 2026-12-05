'use strict';
// Cada código de erro usado no painel, no ExtendScript, no ajudante e nos módulos está no catálogo (com explicação),
// e o catálogo não guarda código que ninguém usa. Felix 04/12: "detalhe os erros, não descreva erros genéricos".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { CODES, FAMILIES, explain } = require('../src/error-codes.cjs');

const ROOT = path.join(__dirname, '..');
const SOURCES = ['cep/host.js', 'cep/keys.ps1', 'cep/keys-mac.js', 'jsx/fluss.jsx', ...fs.readdirSync(path.join(ROOT, 'src')).filter(f => /\.c?js$/.test(f) && f !== 'error-codes.cjs').map(f => 'src/' + f)];
const used = new Map();
for (const f of SOURCES)
  for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/FLUSS_[A-Z0-9_]+/g)) used.set(m[0], f);

test('todo código usado está no catálogo, com explicação', () => {
  const missing = [...used.keys()].filter(c => c.endsWith('_') ? !FAMILIES[c] : !CODES[c]);
  assert.deepStrictEqual(missing, [], missing.map(c => c + ' (' + used.get(c) + ')').join(', '));
  for (const c of Object.keys(CODES)) assert.ok(CODES[c].length >= 15, c);
});

test('o catálogo não tem código sem uso', () => {
  assert.deepStrictEqual(Object.keys(CODES).filter(c => !used.has(c)), []);
});

test('nenhum código genérico de etapa (FLUSS_<ETAPA>_FAILED) ou de aplicação', () => {
  assert.deepStrictEqual([...used.keys()].filter(c => /_FAILED$/.test(c) && c !== 'FLUSS_PANEL_START_FAILED' && c !== 'FLUSS_AGENT_START_FAILED' && c !== 'FLUSS_WARMUP_OPEN_FAILED' && c !== 'FLUSS_SELECTION_UNDO_FAILED'), []);
  assert.ok(!used.has('FLUSS_APPLY_FAILED') && !used.has('FLUSS_READ_TARGET'));
});

test('códigos com parte variável têm explicação da família', () => {
  for (const c of ['FLUSS_SCRIPT_ERROR_IN_IMPORTHELPER', 'FLUSS_PANEL_ERROR_IN_MODEL_BUILD', 'FLUSS_AGENT_ERROR_IN_COPY', 'FLUSS_FILE_EPERM'])
    assert.ok(explain(c).length > 15, c);
  assert.strictEqual(explain('FLUSS_NADA_DISSO'), '');
});
