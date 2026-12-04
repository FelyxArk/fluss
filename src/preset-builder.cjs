'use strict';
// Monta um .prfpset com um ou mais presets sob medida a partir dos keyframes lidos do clipe.
//
// Formato do keyframe escalar observado no Premiere 26:
//   ticks,valor,5,0,velEntrada,influenciaEntrada,velSaida,influenciaSaida
// "5,0" = Bezier com alcas independentes (mesmo par do preset KP Zoom Out 2 e dos presets de teste validados).
// Os tempos dos keyframes estao no tempo da midia do clipe, a mesma base de <AnchorInPoint>.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const curve = require('./curve.js');
// Erro com código (catálogo em src/error-codes.cjs).
function fail(code, message) { throw Object.assign(new Error(message), { code }); }

const TICKS_PER_SECOND = 254016000000;
const DEFAULT_INFLUENCE = 1 / 6;
// Os modelos de efeito vao no pacote (template/ e copiada pelo instalador e pelo Frey Hub).
const TEMPLATE_DIR = path.join(__dirname, '..', 'template', 'efeitos');
const EFFECTS = { motion: 'motion', opacity: 'opacity', transform: 'transform' };
const cache = new Map();

function template(effect) {
  const name = EFFECTS[effect];
  if (!name) fail('FLUSS_PRESET_UNKNOWN_EFFECT', 'Efeito sem modelo: ' + effect);
  if (!cache.has(name)) cache.set(name, {
    xml: fs.readFileSync(path.join(TEMPLATE_DIR, name + '.xml'), 'utf8'),
    meta: JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, name + '.json'), 'utf8'))
  });
  return cache.get(name);
}

// Numero como o Premiere grava: inteiro termina em ".", demais com 17 digitos significativos.
function num(v) {
  if (!Number.isFinite(v)) fail('FLUSS_PRESET_NOT_FINITE', 'Valor nao finito: ' + v);
  if (Object.is(v, -0)) v = 0;
  return Number.isInteger(v) ? v + '.' : String(Number(v.toPrecision(17)));
}
// crypto.randomUUID nao existe no Node de versoes antigas do CEP.
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ticks = v => {
  const s = String(v);
  if (!/^-?\d{1,20}$/.test(s)) fail('FLUSS_PRESET_BAD_TICKS', 'Ticks invalidos: ' + v);
  return s;
};

// Valor estatico no formato do StartKeyframe, conforme o tipo de controle do parametro.
function staticValue(param, value) {
  if (param.kind === 'point') {
    if (!Array.isArray(value) || value.length !== 2) fail('FLUSS_PRESET_POINT_SHAPE', `${param.name}: ponto precisa de [x, y].`);
    return value.map(v => String(Number(Number(v).toPrecision(17)))).join(':');
  }
  if (param.controlType === 4) {
    if (typeof value !== 'boolean') fail('FLUSS_PRESET_NOT_BOOLEAN', `${param.name}: precisa ser true ou false.`);
    return String(value);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('FLUSS_PRESET_NOT_NUMBER', `${param.name}: valor numerico invalido.`);
  if (param.controlType === 7 || param.controlType === 10) {
    if (!Number.isInteger(value)) fail('FLUSS_PRESET_NOT_INTEGER', `${param.name}: precisa ser inteiro.`);
    return String(value);
  }
  return num(value);
}

const coord = v => String(Number(Number(v).toPrecision(17)) || 0);

// Tangentes espaciais "Auto Bezier" (padrao do Premiere para Position), como gravadas nos presets reais:
// meio: +-(proximo - anterior) / 6; pontas: (vizinho - ponto) / 6 do lado que tem vizinho.
function autoTangents(points) {
  const n = points.length, sub = (a, b) => [a[0] - b[0], a[1] - b[1]], div = (a, k) => [a[0] / k, a[1] / k];
  return points.map((p, i) => {
    if (i === 0) return { in: [0, 0], out: div(sub(points[1], p), 6) };
    if (i === n - 1) return { in: div(sub(points[n - 2], p), 6), out: [0, 0] };
    const t = div(sub(points[i + 1], points[i - 1]), 6);
    return { in: [-t[0], -t[1]], out: t };
  });
}
// Comprimento do caminho espacial (cubica p0, p0+out, p1+in, p1), em unidades normalizadas.
function pathLength(p0, out, inn, p1) {
  const c1 = [p0[0] + out[0], p0[1] + out[1]], c2 = [p1[0] + inn[0], p1[1] + inn[1]];
  let len = 0, prev = p0;
  for (let s = 1; s <= 64; s++) {
    const t = s / 64, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    const q = [a * p0[0] + b * c1[0] + c * c2[0] + d * p1[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p1[1]];
    len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q;
  }
  return len;
}

// keys: [{ ticks, value }] em ordem; curves: cubic-bezier por segmento (ou uma so para todos).
// Escalar: ticks,valor,5,0,velEntrada,inflEntrada,velSaida,inflSaida
// Ponto:   ticks,x:y,5,0,velEntrada,inflEntrada,velSaida,inflSaida,5,4,tanEntX,tanEntY,tanSaiX,tanSaiY
//          (velocidade ao longo do caminho, em unidades normalizadas por segundo)
function keyframes(keys, curves, kind = 'scalar') {
  if (!Array.isArray(keys) || keys.length < 2) fail('FLUSS_TOO_FEW_KEYFRAMES', 'Sao necessarios pelo menos 2 keyframes.');
  const point = kind === 'point';
  const list = keys.map(k => {
    const value = point ? (Array.isArray(k.value) && k.value.length === 2 ? k.value.map(Number) : null) : Number(k.value);
    if (point ? !value || !value.every(Number.isFinite) : !Number.isFinite(value)) fail('FLUSS_KEYFRAME_VALUE_INVALID', 'Valor de keyframe invalido.');
    return { ticks: BigInt(ticks(k.ticks)), value };
  });
  for (let i = 1; i < list.length; i++) if (list[i].ticks <= list[i - 1].ticks) fail('FLUSS_KEYFRAMES_OUT_OF_ORDER', 'Keyframes fora de ordem ou repetidos.');
  const tangents = point ? autoTangents(list.map(k => k.value)) : null;
  const segments = [];
  for (let i = 0; i < list.length - 1; i++) {
    const b = Array.isArray(curves[0]) ? curves[i] : curves;
    if (!b || b.length !== 4) fail('FLUSS_CURVE_SEGMENT_MISSING', 'Falta a curva do segmento ' + (i + 1));
    const seconds = Number(list[i + 1].ticks - list[i].ticks) / TICKS_PER_SECOND;
    const s = point
      ? curve.toPremiere(b, 0, pathLength(list[i].value, tangents[i].out, tangents[i + 1].in, list[i + 1].value), seconds)
      : curve.toPremiere(b, list[i].value, list[i + 1].value, seconds);
    if (point && (s.outSpeed < 0 || s.inSpeed < 0)) fail('FLUSS_CURVE_BACKWARDS_POSITION', 'Curvas que voltam para tras (velocidade negativa) nao valem para Position.');
    segments.push(s);
  }
  return list.map((k, i) => {
    const before = segments[i - 1], after = segments[i];
    const row = [String(k.ticks), point ? k.value.map(coord).join(':') : num(k.value), '5', '0',
      num(before ? before.inSpeed : 0), num(before ? before.inInfluence : DEFAULT_INFLUENCE),
      num(after ? after.outSpeed : 0), num(after ? after.outInfluence : DEFAULT_INFLUENCE)];
    if (point) row.push('5', '4', ...tangents[i].in.map(coord), ...tangents[i].out.map(coord));
    return row.join(',');
  }).join(';') + ';';
}

// preset: { name, type, anchorInTicks, anchorOutTicks, description?, effects: [efeito, ...] }
// efeito: { effect: 'motion' | 'opacity' | 'transform',
//   values: { [ParameterID]: valor estatico atual do clipe },
//   keepTemplate: [ParameterID, ...]  (parametros que o ExtendScript nao expoe: ficam com o valor do modelo),
//   animated: { [ParameterID]: { keys: [{ ticks, value }], curves } } }
// Um preset com um efeito so pode passar os campos do efeito direto no preset.
// Todo parametro do efeito precisa de valor: aplicar o preset grava o efeito inteiro, e um valor
// ausente sobrescreveria o do clipe com o do modelo.
function effectsOf(preset) { return Array.isArray(preset.effects) ? preset.effects : [preset]; }

function effectBlock(preset, fx, firstId) {
  const { xml, meta } = template(fx.effect);
  const fill = {
    TYPE: String(preset.type == null ? 0 : preset.type),
    ANCHOR_IN: ticks(preset.anchorInTicks),
    ANCHOR_OUT: ticks(preset.anchorOutTicks),
    DESC: esc(preset.description || '')
  };
  for (let i = 0; i < meta.objectCount; i++) fill['ID' + i] = String(firstId + i);
  const animated = fx.animated || {}, keep = (fx.keepTemplate || []).map(String);
  for (const id of Object.keys(animated))
    if (!meta.params.some(p => String(p.id) === id)) fail('FLUSS_PRESET_UNKNOWN_PARAM', `Parametro ${id} nao existe em ${meta.displayName}.`);
  for (const p of meta.params) {
    const a = animated[p.id];
    const has = fx.values && Object.prototype.hasOwnProperty.call(fx.values, p.id);
    const kept = !has && !a && keep.includes(String(p.id));
    if (!has && !a && !kept) fail('FLUSS_PRESET_MISSING_VALUE', `Falta o valor atual de ${p.name || 'parametro ' + p.id}.`);
    fill['KF_' + p.id] = a ? keyframes(a.keys, a.curves, p.kind) : '';
    fill['TV_' + p.id] = a ? 'true' : 'false';
    fill['SV_' + p.id] = has ? staticValue(p, fx.values[p.id]) : kept ? p.startValue : staticValue(p, a.keys[a.keys.length - 1].value);
  }
  return xml.replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (!(k in fill)) fail('FLUSS_PRESET_MISSING_MARKER', 'Marcador sem valor: ' + k);
    return fill[k];
  }).trimEnd();
}

function buildPresetFile({ binName, presets }) {
  if (!binName || !Array.isArray(presets) || !presets.length) fail('FLUSS_PRESET_NO_PRESETS', 'Pasta e presets sao obrigatorios.');
  let next = 5;
  const items = [], blocks = [], uids = [];
  for (const p of presets) {
    const treeId = next, itemId = next + 1, fxs = effectsOf(p);
    if (!fxs.length || !fxs.some(fx => fx.animated && Object.keys(fx.animated).length)) fail('FLUSS_PRESET_NOTHING_ANIMATED', 'Nenhum parametro animado.');
    const firsts = [];
    next = itemId + 1;
    for (const fx of fxs) { firsts.push(next); next += template(fx.effect).meta.objectCount; }
    const uid = p.uid || uuid();
    uids.push(uid);
    items.push(treeId);
    blocks.push(`\t<TreeItem ObjectID="${treeId}" ClassID="025f59ac-1f29-42c0-9897-ada1059bd547" Version="3">
\t\t<TreeItemBase Version="4">
\t\t\t<Name>${esc(p.name)}</Name>
\t\t\t<Node Version="1">
\t\t\t\t<Properties Version="1">
\t\t\t\t\t<MZ.EffectPresets.PresetUID>${uid}</MZ.EffectPresets.PresetUID>
\t\t\t\t</Properties>
\t\t\t</Node>
\t\t\t<Data ObjectRef="${itemId}"/>
\t\t\t<Locked>false</Locked>
\t\t</TreeItemBase>
\t</TreeItem>
\t<FilterPresetItem ObjectID="${itemId}" ClassID="e56c9ba0-91cb-4f21-9174-c1b52448c6c9" Version="2">
\t\t<EffectItem Version="1">
\t\t\t<EffectFlavor>5</EffectFlavor>
\t\t\t<EffectIsShorcut>false</EffectIsShorcut>
\t\t</EffectItem>
\t\t<FilterPresets Version="1">
${firsts.map((id, i) => `\t\t\t<FilterPreset Index="${i}" ObjectRef="${id}"/>`).join('\n')}
\t\t</FilterPresets>
\t</FilterPresetItem>
${fxs.map((fx, i) => effectBlock(p, fx, firsts[i])).join('\n')}`);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<PremiereData Version="3">
\t<Tree ObjectRef="1"/>
\t<Tree ObjectID="1" ClassID="177f2841-dd5b-43bd-9d9a-79e231bd47dd" Version="1">
\t\t<Node Version="1">
\t\t</Node>
\t\t<RootBin ObjectRef="2"/>
\t</Tree>
\t<BinTreeItem ObjectID="2" ClassID="5e0f46fa-384f-4c09-bc53-0b8e2b7005b5" Version="4">
\t\t<TreeItemBase Version="4">
\t\t\t<Name>Root</Name>
\t\t\t<Node Version="1">
\t\t\t</Node>
\t\t\t<Locked>false</Locked>
\t\t</TreeItemBase>
\t\t<Items Version="1">
\t\t\t<Item Index="0" ObjectRef="3"/>
\t\t</Items>
\t\t<Expanded>true</Expanded>
\t\t<Sorted>false</Sorted>
\t</BinTreeItem>
\t<BinTreeItem ObjectID="3" ClassID="5e0f46fa-384f-4c09-bc53-0b8e2b7005b5" Version="4">
\t\t<TreeItemBase Version="4">
\t\t\t<Name>${esc(binName)}</Name>
\t\t\t<Node Version="1">
\t\t\t\t<Properties Version="1">
\t\t\t\t\t<HandlerEffects.EffectItemTree.PresetsBin>1</HandlerEffects.EffectItemTree.PresetsBin>
\t\t\t\t</Properties>
\t\t\t</Node>
\t\t\t<Data ObjectRef="4"/>
\t\t\t<Locked>false</Locked>
\t\t</TreeItemBase>
\t\t<Items Version="1">
${items.map((id, i) => `\t\t\t<Item Index="${i}" ObjectRef="${id}"/>`).join('\n')}
\t\t</Items>
\t\t<Expanded>true</Expanded>
\t\t<Sorted>true</Sorted>
\t</BinTreeItem>
\t<EffectBinItem ObjectID="4" ClassID="5f513d71-0018-4405-a10b-bf5597f99960" Version="1">
\t\t<Flavor>1</Flavor>
\t</EffectBinItem>
${blocks.join('\n')}
</PremiereData>
`;
  return { xml, uids };
}

function params(effect) { return template(effect).meta.params; }

module.exports = { buildPresetFile, keyframes, staticValue, params, num, TICKS_PER_SECOND };
