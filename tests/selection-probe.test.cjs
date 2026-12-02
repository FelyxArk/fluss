'use strict';
// Detecção da seleção do Effect Controls: tempo da agulha e interpretação do que mudou depois de copiar/colar.
const test = require('node:test');
const assert = require('node:assert');
const { probeTime, diff, restored } = require('../src/selection-probe.cjs');

const S = 254016000000;
// Clipe de 2 s na sequência (100 s a 102 s), mídia a partir de 10 s; Transform com Position (1) e Scale (3) animados.
const state = (over = {}) => ({ parts: [Object.assign({
  kind: 'video', nodeId: 'n1', inTicks: String(10 * S), startTicks: String(100 * S), endTicks: String(102 * S),
  components: [
    { matchName: 'AE.ADBE Opacity', params: [null, null, null] },
    { matchName: 'AE.ADBE Geometry2', params: [null, [String(10 * S), String(11 * S)], null, [String(10 * S), String(11 * S)]] }
  ]
}, over)], undo: 5, cti: '0', activeSequenceId: 's' });

test('probeTime: dentro do clipe e longe de qualquer keyframe', () => {
  const t = BigInt(probeTime(state()));
  assert.ok(t > 100n * BigInt(S) && t < 102n * BigInt(S));
  const media = 10n * BigInt(S) + (t - 100n * BigInt(S));
  for (const k of [10n, 11n].map(x => x * BigInt(S))) assert.ok((media > k ? media - k : k - media) > BigInt(S) / 10n);
});

test('diff: keyframes colados numa propriedade -> essa; efeito a mais -> as animadas dele; nada -> none', () => {
  const before = state();
  const pasted = JSON.parse(JSON.stringify(before));
  pasted.parts[0].components[1].params[3].push(String(10.7 * S));
  assert.deepStrictEqual(diff(before, pasted), { kind: 'keyframes', ids: ['video|AE.ADBE Geometry2#1|3'] });

  const effect = JSON.parse(JSON.stringify(before));
  effect.parts[0].components.push(JSON.parse(JSON.stringify(before.parts[0].components[1])));
  assert.deepStrictEqual(diff(before, effect), { kind: 'effect', effect: 'AE.ADBE Geometry2', ids: ['video|AE.ADBE Geometry2#1|1', 'video|AE.ADBE Geometry2#1|3'] });

  assert.deepStrictEqual(diff(before, JSON.parse(JSON.stringify(before))), { kind: 'none' });
  const other = JSON.parse(JSON.stringify(before)); other.parts[0].nodeId = 'n2';
  assert.deepStrictEqual(diff(before, other), { kind: 'other' });
});

test('restored: só com os mesmos efeitos e os mesmos tempos de keyframe em tudo', () => {
  const before = state();
  assert.strictEqual(restored(before, JSON.parse(JSON.stringify(before))), true);
  const changed = JSON.parse(JSON.stringify(before)); changed.parts[0].components[1].params[1].push('1');
  assert.strictEqual(restored(before, changed), false);
});
