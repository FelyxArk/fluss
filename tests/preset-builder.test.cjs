'use strict';
const test = require('node:test');
const assert = require('node:assert');
const curve = require('../src/curve.js');
const { buildPresetFile, keyframes, params, TICKS_PER_SECOND } = require('../src/preset-builder.cjs');

const S = TICKS_PER_SECOND;
const parse = text => text.replace(/;$/, '').split(';').map(k => k.split(','));

test('ida e volta: campos do Premiere reconstroem a cubic-bezier', () => {
  for (const b of [[0.25, 0, 0.75, 1], [0.16, 1, 0.3, 1], [0.34, 1.56, 0.64, 1], [0.5, 0, 5 / 6, 5 / 6]]) {
    const back = curve.fromPremiere(curve.toPremiere(b, 10, 250, 0.8), 10, 250, 0.8);
    back.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${b} -> ${back}`));
  }
});

test('referencia KP Zoom Out 2: os campos gravados equivalem a um ease-out forte', () => {
  const seconds = (576345369600 - 330551020800) / S;
  const b = curve.fromPremiere({ outSpeed: -105.90590965473102, outInfluence: 1 / 6, inSpeed: 0.48876880368382558, inInfluence: 1 }, 153, 100, seconds);
  assert.ok(Math.abs(b[0] - 1 / 6) < 1e-9 && Math.abs(b[1] - 0.3223) < 1e-3 && b[2] === 0 && Math.abs(b[3] - 1.0089) < 1e-3);
});

test('ease com velocidade 0 nas pontas nao depende de valores nem de duracao', () => {
  const b = curve.fromPercent(40, 70);
  for (const [from, to, s] of [[0, 100, 1], [37, -12, 3.2], [100, 120, 0.25]]) {
    const f = curve.toPremiere(b, from, to, s);
    assert.strictEqual(f.outSpeed, 0);
    assert.strictEqual(f.inSpeed, 0);
    assert.ok(Math.abs(f.outInfluence - 0.4) < 1e-12 && Math.abs(f.inInfluence - 0.7) < 1e-12);
  }
});

test('valueAt e speedAt: extremos e pico do ease simetrico', () => {
  const b = [0.5, 0, 0.5, 1];
  assert.strictEqual(curve.valueAt(b, 0), 0);
  assert.strictEqual(curve.valueAt(b, 1), 1);
  assert.ok(Math.abs(curve.valueAt(b, 0.5) - 0.5) < 1e-6);
  assert.ok(Math.abs(curve.speedAt(b, 0.5) - 2) < 1e-6);
  assert.ok(Math.abs(curve.speedAt(b, 0)) < 1e-6);
});

test('varios keyframes: cada keyframe usa a entrada do segmento anterior e a saida do seguinte', () => {
  const keys = [{ ticks: 1000 * S, value: 0 }, { ticks: 1001 * S, value: 100 }, { ticks: 1003 * S, value: 50 }];
  const rows = parse(keyframes(keys, [[0.5, 0, 0.5, 1], [0.2, 0, 0.6, 1]]));
  assert.strictEqual(rows.length, 3);
  assert.deepStrictEqual(rows.map(r => r[0]), keys.map(k => String(k.ticks)));
  assert.deepStrictEqual(rows.map(r => r[1]), ['0.', '100.', '50.']);
  assert.ok(rows.every(r => r[2] === '5' && r[3] === '0'));
  assert.strictEqual(Number(rows[1][5]), 0.5);
  assert.strictEqual(Number(rows[1][7]), 0.2);
  assert.ok(Math.abs(Number(rows[2][5]) - 0.4) < 1e-12);
});

test('keyframes fora de ordem e curva faltando sao recusados', () => {
  assert.throws(() => keyframes([{ ticks: 10, value: 0 }, { ticks: 5, value: 1 }], [0.5, 0, 0.5, 1]), /ordem/);
  assert.throws(() => keyframes([{ ticks: 1, value: 0 }], [0.5, 0, 0.5, 1]), /2 keyframes/);
  assert.throws(() => keyframes([{ ticks: 1, value: 0 }, { ticks: 2, value: 1 }, { ticks: 3, value: 0 }], [[0.5, 0, 0.5, 1]]), /segmento 2/);
});

const motionValues = { 1: [0.5, 0.5], 2: 100, 3: 100, 4: true, 5: 0, 6: [0.5, 0.5], 7: 0, 8: 0, 9: 0, 10: 0, 11: 0 };

test('Motion: preset sob medida com escala animada e os demais valores do clipe', () => {
  const values = { ...motionValues, 1: [0.25, 0.75] };
  delete values[2];
  const { xml, uids } = buildPresetFile({ binName: 'Fluss', presets: [{
    name: 'FC 1', effect: 'motion', type: 0, anchorInTicks: 914457600000000, anchorOutTicks: 914457600000000 + 5 * S, values,
    animated: { 2: { keys: [{ ticks: 914457600000000 + S, value: 100 }, { ticks: 914457600000000 + 2 * S, value: 135.5 }], curves: curve.fromPercent(60, 60) } }
  }] });
  assert.strictEqual(uids.length, 1);
  assert.match(xml, /<FilterMatchName>AE\.ADBE Motion<\/FilterMatchName>/);
  assert.match(xml, /<StartKeyframe>-91445760000000000,0\.25:0\.75,/);
  assert.match(xml, /<Keyframes>914711616000000,100\.,5,0,0\.,0\.16666666666666666,0\.,0\.6;914965632000000,135\.5,5,0,0\.,0\.6,0\.,0\.16666666666666666;<\/Keyframes>/);
  assert.doesNotMatch(xml, /\{\{/);
  const ids = [...xml.matchAll(/ObjectID="(\d+)"/g)].map(m => m[1]);
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const [, ref] of xml.matchAll(/ObjectRef="(\d+)"/g)) assert.ok(ids.includes(ref), 'referencia solta ' + ref);
});

test('valor atual ausente e recusado (nunca usa o valor do modelo em silencio)', () => {
  const values = { ...motionValues };
  delete values[1];
  delete values[2];
  assert.throws(() => buildPresetFile({ binName: 'x', presets: [{ name: 'a', effect: 'motion', anchorInTicks: 0, anchorOutTicks: S, values,
    animated: { 2: { keys: [{ ticks: 0, value: 1 }, { ticks: S, value: 2 }], curves: [0.5, 0, 0.5, 1] } } }] }), /Position/);
});

test('Position: formato de ponto com tangentes Auto Bezier iguais as dos presets reais', () => {
  // Preset real: (0.5, 1.7259259223937988) -> (0.5, 0.5) em 0.75 s; tangente de saida do 1o = (0, -0.20432098706563315).
  const rows = parse(keyframes([{ ticks: 0, value: [0.5, 1.7259259223937988] }, { ticks: 0.75 * S, value: [0.5, 0.5] }], [0.38, 0, 0, 1], 'point'));
  assert.strictEqual(rows[0].length, 14);
  assert.deepStrictEqual(rows[0].slice(8, 10), ['5', '4']);
  assert.deepStrictEqual(rows[0].slice(10, 12), ['0', '0']);
  assert.ok(Math.abs(Number(rows[0][13]) + 0.20432098706563315) < 1e-12);
  assert.ok(Math.abs(Number(rows[1][11]) - 0.20432098706563315) < 1e-12);
  assert.strictEqual(rows[1][1], '0.5:0.5');
  // Linear: velocidade = distancia / tempo (como no preset real 0.7713:0.5 -> 0.5:0.5 em 0.18351666 s = 1.47832).
  const t = 0.18351666666666666;
  const lin = parse(keyframes([{ ticks: 0, value: [0.77129632234573364, 0.5] }, { ticks: Math.round(t * S), value: [0.5, 0.5] }], [1 / 6, 1 / 6, 5 / 6, 5 / 6], 'point'));
  assert.ok(Math.abs(Number(lin[0][6]) - 1.4783198020837363) < 1e-4, lin[0][6]);
  // Meio de 3 pontos: +-(proximo - anterior)/6, como no preset real.
  const mid = parse(keyframes([{ ticks: 0, value: [0.47447916865348816, 0.51712960004806519] }, { ticks: S, value: [0.51210939884185791, 0.46944445371627808] },
    { ticks: 2 * S, value: [0.5115625262260437, 0.52576392889022827] }], [0.5, 0, 0.5, 1], 'point'))[1];
  assert.ok(Math.abs(Number(mid[12]) - 0.0061805595954259242) < 1e-9 && Math.abs(Number(mid[13]) - 0.0014390548070271811) < 1e-9);
  assert.ok(Math.abs(Number(mid[10]) + 0.0061805595954259242) < 1e-9);
});

test('Position recusa curva com velocidade negativa', () => {
  assert.throws(() => keyframes([{ ticks: 0, value: [0, 0] }, { ticks: S, value: [1, 0] }], [0.36, -0.5, 0.66, 1], 'point'), /negativa/);
});

test('Opacity: tres parametros conhecidos', () => {
  assert.deepStrictEqual(params('opacity').map(p => p.id), [1, 2, 3]);
  const { xml } = buildPresetFile({ binName: 'x', presets: [{ name: 'a', effect: 'opacity', anchorInTicks: 0, anchorOutTicks: S, values: { 2: 18, 3: 0 },
    animated: { 1: { keys: [{ ticks: 0, value: 0 }, { ticks: S, value: 100 }], curves: curve.fromPercent(33.3, 33.3) } } }] });
  assert.match(xml, /<FilterMatchName>AE\.ADBE Opacity<\/FilterMatchName>/);
});
