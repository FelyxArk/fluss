const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/curve-library.js');

const mine = [{ name: 'Minha', b: [0.2, 0, 0.3, 1] }, { name: 'Outra', b: [0.5, 0.1, 0.5, 0.9] }];

test('exportar e importar de volta: mesmas curvas, sem repetir as que já existem', () => {
  const text = L.exportCurves(mine);
  const data = JSON.parse(text);
  assert.strictEqual(data.fluss, 'curvas');
  assert.strictEqual(data.curvas.length, 2);
  assert.deepStrictEqual(data.curvas[0], { nome: 'Minha', bezier: [0.2, 0, 0.3, 1] });
  const empty = L.importCurves(text, []);
  assert.strictEqual(empty.added, 2);
  assert.deepStrictEqual(empty.favorites, mine);
  const again = L.importCurves(text, mine);
  assert.strictEqual(again.added, 0);
  assert.strictEqual(again.favorites.length, 2);
});

test('importar: lista solta, nomes vazios ou longos, curvas inválidas puladas', () => {
  const text = JSON.stringify([
    { name: '', b: [0.1, 0, 0.9, 1] },
    { nome: 'x'.repeat(80), bezier: [0.3, 0, 0.7, 1] },
    { nome: 'fora', bezier: [1.5, 0, 0.5, 1] },
    { nome: 'texto', bezier: ['0.1', 0, 0.5, 1] },
    null
  ]);
  const r = L.importCurves('﻿' + text, mine);
  assert.strictEqual(r.added, 2);
  assert.strictEqual(r.favorites[2].name, 'Curva 3');
  assert.strictEqual(r.favorites[3].name.length, 48);
});

test('importar: arquivo que não é de curvas devolve erro e não muda nada', () => {
  assert.ok(L.importCurves('não é json', mine).error);
  assert.ok(L.importCurves('{"outra":"coisa"}', mine).error);
  assert.ok(L.importCurves('{"curvas":[{"bezier":[9,9,9,9]}]}', mine).error);
  assert.ok(L.importCurves('x'.repeat(2 * 1024 * 1024), mine).error);
});

test('importar: no máximo 500 curvas salvas', () => {
  const many = Array.from({ length: 600 }, (_, i) => ({ nome: 'c' + i, bezier: [i / 1000, 0, 0.5, 1] }));
  const r = L.importCurves(JSON.stringify({ curvas: many }), []);
  assert.strictEqual(r.favorites.length, L.MAX_CURVES);
});
