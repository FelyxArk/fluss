'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { plan, describe, verify } = require('../src/target-plan.cjs');
const { buildPresetFile } = require('../src/preset-builder.cjs');

const S = 254016000000;
const motion = (overrides = {}) => ({
  effect: 'motion', matchName: 'AE.ADBE Motion', name: 'Movimento',
  params: [
    { name: 'Posição', value: [0.5, 0.5], timeVarying: false },
    { name: 'Escala', value: 100, timeVarying: true, keys: [{ ticks: String(10 * S), value: 100 }, { ticks: String(11 * S), value: 140 }] },
    { name: 'Largura', value: 100, timeVarying: false },
    { name: 'Uniforme', value: true, timeVarying: false },
    { name: 'Rotação', value: 0, timeVarying: false },
    { name: 'Ponto de ancoragem', value: [0.5, 0.5], timeVarying: false },
    { name: 'Anti-cintilação', value: 0, timeVarying: false },
    { name: 'Corte esq.', value: 0, timeVarying: false }, { name: 'Corte sup.', value: 0, timeVarying: false },
    { name: 'Corte dir.', value: 0, timeVarying: false }, { name: 'Corte inf.', value: 0, timeVarying: false }
  ].map((p, i) => Object.assign({ index: i }, p, overrides[i] || {}))
});
const opacity = (animated) => ({
  effect: 'opacity', matchName: 'AE.ADBE Opacity', name: 'Opacidade',
  params: [
    animated ? { index: 0, name: 'Opacidade', value: 0, timeVarying: true, keys: [{ ticks: String(10 * S), value: 0 }, { ticks: String(10.5 * S), value: 100 }] }
      : { index: 0, name: 'Opacidade', value: 100, timeVarying: false },
    { index: 1, name: 'Modo de mesclagem', value: 22, timeVarying: false },
    { index: 2, name: 'Modo de mesclagem', value: 0, timeVarying: false }
  ]
});
const read = comps => ({ sequence: 'Seq', sequenceId: 'seq-1', clip: 'A001', nodeId: 'n1', inTicks: String(9 * S), outTicks: String(20 * S), components: comps });
const B = [0.4, 0, 0.6, 1];

test('Motion com Escala animada: valores do clipe e keyframes exatos', () => {
  const p = plan(read([motion(), opacity(false)]), B, { name: 'FC t' });
  assert.match(p.label, /A001 · Motion › Escala · 2 keyframes/);
  assert.strictEqual(p.preset.effects.length, 1);
  const fx = p.preset.effects[0];
  assert.deepStrictEqual(Object.keys(fx.animated), ['2']);
  assert.deepStrictEqual(fx.values[1], [0.5, 0.5]);
  assert.strictEqual(fx.values[4], true);
  assert.strictEqual(p.preset.anchorInTicks, String(9 * S));
  const { xml } = buildPresetFile({ binName: 'Fluss', presets: [p.preset] });
  assert.match(xml, new RegExp(`<Keyframes>${10 * S},100\\.,5,0,0\\.,0\\.16666666666666666,0\\.,0\\.4;${11 * S},140\\.,5,0,0\\.,0\\.4`));
});

test('Motion e Opacity animados viram um preset com os dois efeitos; Blend Mode vem do clipe', () => {
  const p = plan(read([motion(), opacity(true)]), B);
  assert.deepStrictEqual(p.preset.effects.map(f => f.effect), ['motion', 'opacity']);
  assert.deepStrictEqual(p.preset.effects[1].keepTemplate, []);
  assert.strictEqual(p.preset.effects[1].values[2], 22);
  assert.strictEqual(p.preset.effects[1].values[3], 0);
  const { xml } = buildPresetFile({ binName: 'Fluss', presets: [p.preset] });
  assert.match(xml, /<FilterPreset Index="1" ObjectRef="\d+"\/>/);
  assert.match(xml, /AE\.ADBE Opacity/);
  assert.match(xml, /<StartKeyframe>-91445760000000000,22,/);
});

test('recusas antes de qualquer alteracao', () => {
  assert.throws(() => plan(read([motion({ 1: { timeVarying: false, keys: undefined } }), opacity(false)]), B), /não tem keyframes/);
  assert.throws(() => plan(read([motion({ 0: { timeVarying: true, keys: [{ ticks: '1', value: [0, 0] }, { ticks: '2', value: 5 }] } })]), B), /inválido/);
  assert.throws(() => plan(read([motion({ 1: { keys: [{ ticks: '1', value: 100 }] } })]), B), /pelo menos 2 keyframes/);
  assert.throws(() => plan({ error: 'Selecione só um clipe de vídeo (há 2).' }, B), /só um clipe/);
  const extra = motion(); extra.params.push({ index: 11, name: 'Nova', value: 0, timeVarying: false });
  assert.throws(() => plan(read([extra]), B), /Versão sem suporte/);
});

test('Position animada junto com Escala entra no mesmo preset; 3+ pontos avisam do caminho', () => {
  const two = plan(read([motion({ 0: { timeVarying: true, keys: [{ ticks: String(10 * S), value: [0.2, 0.5] }, { ticks: String(11 * S), value: [0.8, 0.5] }] } })]), B);
  assert.match(two.label, /Motion › Posição, Motion › Escala · 4 keyframes$/);
  const { xml } = buildPresetFile({ binName: 'x', presets: [two.preset] });
  assert.match(xml, /<Keyframes>\d+,0\.2:0\.5,5,0,0\.,0\.16666666666666666,0\.,0\.4,5,4,0,0,0\.10*\d?,0;/);
  const three = plan(read([motion({ 0: { timeVarying: true, keys: [{ ticks: String(10 * S), value: [0.2, 0.5] }, { ticks: String(11 * S), value: [0.5, 0.2] }, { ticks: String(12 * S), value: [0.8, 0.5] }] } })]), B);
  assert.match(three.label, /caminho de Posição volta ao Auto Bézier/);
});

test('Motion com menos propriedades (Premiere sem Corte) usa o valor do modelo nas que faltam', () => {
  const m = motion(); m.params = m.params.slice(0, 7);
  const p = plan(read([m]), B);
  assert.deepStrictEqual(p.preset.effects[0].keepTemplate, [8, 9, 10, 11]);
  buildPresetFile({ binName: 'x', presets: [p.preset] });
});

test('describe nao lanca', () => {
  assert.deepStrictEqual(describe({ error: 'Nenhuma sequência ativa.' }), { ok: false, label: 'Nenhuma sequência ativa.', properties: [] });
  const d = describe(read([motion()]));
  assert.strictEqual(d.ok, true);
  // As propriedades animadas vão para o painel escolher quais recebem a curva.
  assert.deepStrictEqual(d.properties.map(p => p.id), ['video|AE.ADBE Motion#1|1']);
});


// ---------- audio (Volume) ----------
const audioRead = ({ level = true, mute = false, seconds = 11, withChannel = true } = {}) => {
  const comps = [{ effect: 'volume', matchName: 'Internal Volume Stereo', name: 'Volume', params: [
    { index: 0, name: '', value: mute, timeVarying: false },
    level ? { index: 1, name: 'Level', value: 0.1778, timeVarying: true, keys: [{ ticks: String(10 * S), value: 0.0178 }, { ticks: String(11 * S), value: 0.1778 }] }
      : { index: 1, name: 'Level', value: 0.1778, timeVarying: false }] }];
  if (withChannel) comps.push({ effect: 'channelVolume', matchName: 'Internal Channel Volume Stereo', name: 'Channel Volume',
    params: [{ index: 0, name: '', value: false, timeVarying: false }].concat(Array.from({ length: 32 }, (_, i) => ({ index: i + 1, name: '', value: 0.1778, timeVarying: false }))) });
  return { kind: 'audio', sequence: 'Seq', sequenceId: 'seq-1', clip: 'musica.wav', nodeId: 'a1', trackIndex: 0, clipIndex: 2,
    inTicks: String(9 * S), outTicks: String((9 + seconds) * S), startTicks: '0', endTicks: String(seconds * S), components: comps };
};

test('audio sozinho: Volume animado vira pedido de audio, com o item de audio selecionado', () => {
  const p = plan(audioRead(), B, { includeStatic: true });
  assert.match(p.label, /musica\.wav · Volume › Level · 2 keyframes/);
  assert.deepStrictEqual(p.items, [{ kind: 'audio', nodeId: 'a1', trackIndex: 0, clipIndex: 2 }]);
  assert.deepStrictEqual(p.preset.effects, []);
  assert.deepStrictEqual(p.preset.audioEffects.map(f => f.effect), ['volume', 'channelVolume']);
  assert.deepStrictEqual(p.preset.audioEffects[0].keepTemplate, [0]); // Mute fica como no modelo
  assert.strictEqual(p.preset.audioEffects[1].values[1], 0.1778);
});

test('video com audio vinculado: os dois entram, cada um com seus itens', () => {
  const v = read([motion(), opacity(false)]); v.nodeId = 'n1'; v.trackIndex = 0; v.clipIndex = 1;
  v.audio = audioRead();
  const p = plan(v, B, { includeStatic: true });
  assert.deepStrictEqual(p.items.map(i => i.kind + ':' + i.nodeId), ['video:n1', 'audio:a1']);
  assert.match(p.label, /Motion › Escala, Volume › Level/);
});

test('audio: Mute ligado, mais de 20 minutos e sem keyframes sao recusados', () => {
  assert.throws(() => plan(audioRead({ mute: true }), B), /Mute ligado/);
  assert.throws(() => plan(audioRead({ seconds: 21 * 60 }), B), /20 minutos/);
  assert.throws(() => plan(audioRead({ level: false }), B), /Volume/);
});
