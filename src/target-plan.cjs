'use strict';
// Transforma a leitura do alvo (jsx/fluss.jsx) no pedido do clipe-modelo, recusando antes de qualquer
// alteracao o que a colagem nao consegue reproduzir com fidelidade, e confere o clipe-modelo e o resultado.
//
// O alvo tem ate duas partes, cada uma com seus tempos:
//   video  Motion e Opacity do clipe de video
//   audio  Volume e Channel Volume do clipe de audio (vinculado ao video, ou sozinho)
// Na leitura, o nivel de cima e o video (ou o audio, se nao houver video) e `audio` traz o audio vinculado.
const { params } = require('./preset-builder.cjs');
const { isAudio, audioParams, MAX_AUDIO_SECONDS } = require('./audio-effects.cjs');

const TICKS_PER_SECOND = 254016000000n;
const LABELS = { motion: 'Motion', opacity: 'Opacity', volume: 'Volume', channelVolume: 'Channel Volume' };
// O Premiere 26 expoe os tres parametros de Opacity (Opacity, Blend Mode=18 para Normal, Blend Mode oculto=0)
// com os mesmos valores do arquivo: todos sao copiados do clipe. Um parametro que o ExtendScript nao exponha
// fica com o valor do modelo (keepTemplate) e e conferido depois.
const KEEP_TEMPLATE = {};

// Recusa com código (catálogo em src/error-codes.cjs).
function fail(code, message) { throw Object.assign(new Error(message), { refused: true, code }); }
const isPoint = v => Array.isArray(v) && v.length === 2;
const metaOf = effect => isAudio(effect) ? audioParams(effect) : params(effect);

// Partes de uma leitura (do alvo, do clipe-modelo ou da releitura final).
function partsOf(read) {
  if (!read) return {};
  if (read.kind === 'audio') return { audio: read };
  return { video: read, audio: read.audio || null };
}
const itemOf = (kind, d) => {
  const item = { kind, nodeId: d.nodeId };
  if (Number.isInteger(d.trackIndex)) Object.assign(item, { trackIndex: d.trackIndex, clipIndex: d.clipIndex });
  return item;
};

// includeStatic: inclui tambem os efeitos sem animacao, com os valores atuais do clipe
// (Colar atributos cola os efeitos inteiros do clipe-modelo).
function plan(read, bezier, { name, now = new Date(), includeStatic = false } = {}) {
  if (!read || read.error) fail(read && read.code || 'FLUSS_PLAN_NO_READ', read && read.error ? read.error : 'Não foi possível ler o clipe.');
  const parts = partsOf(read), animatedNames = [], pathNotes = [], out = { video: [], audio: [] };
  let keyCount = 0;
  for (const kind of ['video', 'audio']) {
    const part = parts[kind];
    if (!part) continue;
    if (kind === 'audio' && BigInt(part.endTicks) - BigInt(part.startTicks) > BigInt(MAX_AUDIO_SECONDS) * TICKS_PER_SECOND)
      fail('FLUSS_AUDIO_TOO_LONG', `O clipe de áudio tem mais de ${MAX_AUDIO_SECONDS / 60} minutos, o limite do clipe-modelo.`);
    for (const comp of part.components || []) {
      if (!comp.effect) continue;
      const meta = metaOf(comp.effect);
      const animatedRows = comp.params.filter(p => p.timeVarying);
      if (!animatedRows.length && !includeStatic) continue;
      if (comp.params.length > meta.length) fail('FLUSS_EFFECT_PARAMS_UNKNOWN', `${comp.name}: o Premiere mostra ${comp.params.length} propriedades e o modelo conhece ${meta.length}. Versão sem suporte.`);
      const fx = { effect: comp.effect, values: {}, animated: {}, keepTemplate: (KEEP_TEMPLATE[comp.effect] || []).slice() };
      meta.forEach((m, i) => {
        const row = comp.params[i];
        if (fx.keepTemplate.includes(m.id)) return;
        if (!row) { fx.keepTemplate.push(m.id); return; }
        if (row.error) fail('FLUSS_PARAM_READ_ERROR', `${comp.name} › ${row.name}: ${row.error}`);
        if (m.templateOnly) {
          // O arquivo nao guarda valor deles: o clipe precisa estar como o modelo (ex.: Mute e Bypass desligados).
          if (row.timeVarying || row.value !== m.expect) fail('FLUSS_PARAM_TOGGLE_ANIMATED', `${comp.name} › ${m.name} ligado ou animado ainda não é suportado.`);
          fx.keepTemplate.push(m.id);
          return;
        }
        if ((m.kind === 'point') !== isPoint(row.value)) fail('FLUSS_PARAM_SHAPE_MISMATCH', `${comp.name} › ${row.name}: a estrutura do efeito não bate com o modelo.`);
        if (!row.timeVarying) { fx.values[m.id] = row.value; return; }
        const keys = row.keys || [];
        if (keys.length < 2) fail('FLUSS_TOO_FEW_KEYFRAMES', `${comp.name} › ${row.name || m.name} precisa de pelo menos 2 keyframes.`);
        const valid = m.kind === 'point' ? (v => isPoint(v) && v.every(n => typeof n === 'number' && isFinite(n))) : (v => typeof v === 'number' && isFinite(v));
        if (!keys.every(k => valid(k.value))) fail('FLUSS_KEYFRAME_VALUE_INVALID', `${comp.name} › ${row.name || m.name}: valor de keyframe inválido.`);
        if (m.kind === 'point' && keys.length > 2) pathNotes.push(row.name);
        fx.animated[m.id] = { keys: keys.map(k => ({ ticks: k.ticks, value: k.value })), curves: bezier };
        animatedNames.push(`${LABELS[comp.effect] || comp.name} › ${row.name || m.name}`);
        keyCount += keys.length;
      });
      out[kind].push(fx);
    }
  }
  if (![...out.video, ...out.audio].some(fx => Object.keys(fx.animated).length))
    fail('FLUSS_NOTHING_ANIMATED', 'O clipe não tem keyframes em Motion, Opacity ou Volume. Crie pelo menos 2 keyframes na propriedade que vai receber a curva.');
  const stamp = [now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('') + '-' +
    [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join('');
  const primary = parts.video || parts.audio;
  return {
    // Com 3+ keyframes de ponto o caminho vira Auto Bezier (padrao do Premiere): um caminho editado a mao seria refeito.
    label: `${read.clip} · ${animatedNames.join(', ')} · ${keyCount} keyframes` +
      (pathNotes.length ? ` · caminho de ${pathNotes.join(', ')} volta ao Auto Bézier` : ''),
    clip: { nodeId: primary.nodeId, sequenceId: read.sequenceId, name: read.clip },
    // Itens do alvo: o que fica selecionado para a colagem (video e/ou audio).
    items: ['video', 'audio'].filter(k => parts[k]).map(k => itemOf(k, parts[k])),
    parts: { video: !!parts.video, audio: !!parts.audio },
    preset: { name: name || 'FC ' + stamp, type: 0, anchorInTicks: primary.inTicks, anchorOutTicks: primary.outTicks,
      effects: out.video, audioEffects: out.audio,
      description: `Fluss: cubic-bezier(${bezier.map(v => +Number(v).toFixed(4)).join(', ')})` },
    before: read
  };
}

// Descreve o alvo para a interface sem exigir curva.
// properties: as propriedades animadas, para o painel deixar escolher quais recebem a curva.
// only: a escolha atual do painel (null = todas).
function describe(read, only) {
  try {
    const label = (needsReplace(read, only) ? planReplace : plan)(read, [0.5, 0, 0.5, 1], { only }).label;
    return { ok: true, label, properties: animatedProperties(read) };
  } catch (e) {
    let properties = [];
    try { properties = animatedProperties(read); } catch (_) {}
    return { ok: false, label: e.message, properties };
  }
}

const close = (a, b) => (typeof a === 'number' && typeof b === 'number') ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)) : JSON.stringify(a) === JSON.stringify(b);

const close2 = (a, b) => Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => close(v, b[i])) : close(a, b);

// Compara os efeitos de dois clipes: mesmos valores estaticos e mesmos keyframes, com os tempos
// medidos a partir do ponto de entrada de cada clipe (o clipe-modelo tem outra midia).
function compare(want, got, label) {
  const problems = [];
  const offset = (clip, k) => BigInt(k.ticks) - BigInt(clip.inTicks);
  for (const comp of want.components || []) {
    if (!comp.effect) continue;
    const now = (got.components || []).find(c => c.matchName === comp.matchName);
    if (!now) { problems.push(`${label}: ${comp.name} não existe.`); continue; }
    comp.params.forEach((p, i) => {
      const q = now.params[i], pname = p.name || `parâmetro ${i + 1}`;
      if (!q) return problems.push(`${label}: ${comp.name} › ${pname} não existe.`);
      if (p.timeVarying !== q.timeVarying) return problems.push(`${label}: ${comp.name} › ${pname} ${q.timeVarying ? 'tem' : 'não tem'} animação.`);
      if (!p.timeVarying) { if (!close2(p.value, q.value)) problems.push(`${label}: ${comp.name} › ${pname} é ${JSON.stringify(q.value)} em vez de ${JSON.stringify(p.value)}.`); return; }
      const a = p.keys || [], b = q.keys || [];
      if (a.length !== b.length) return problems.push(`${label}: ${comp.name} › ${pname} tem ${b.length} keyframes em vez de ${a.length}.`);
      a.forEach((k, j) => {
        if (offset(want, k) !== offset(got, b[j])) problems.push(`${label}: ${comp.name} › ${pname}, keyframe ${j + 1} fora do tempo.`);
        else if (!close2(k.value, b[j].value)) problems.push(`${label}: ${comp.name} › ${pname}, keyframe ${j + 1} vale ${JSON.stringify(b[j].value)} em vez de ${JSON.stringify(k.value)}.`);
      });
    });
  }
  return problems;
}

const NAMES = { video: 'vídeo', audio: 'áudio' };
function compareParts(planned, got, label, { durations = false } = {}) {
  const want = partsOf(planned.before), have = partsOf(got), problems = [];
  const length = r => BigInt(r.endTicks) - BigInt(r.startTicks);
  for (const kind of ['video', 'audio']) {
    if (!want[kind]) continue;
    if (!have[kind]) { problems.push(`${label}: falta o clipe de ${NAMES[kind]}.`); continue; }
    if (durations && length(have[kind]) !== length(want[kind])) problems.push(`${label}: a duração do ${NAMES[kind]} não ficou igual à do clipe de destino.`);
    problems.push(...compare(want[kind], have[kind], label + (want.video && want.audio ? ` (${NAMES[kind]})` : '')));
  }
  return problems;
}

// Antes de colar: o clipe-modelo importado precisa reproduzir o alvo (valores, keyframes e duracao).
function verifyHelper(planned, helper) {
  if (!helper || helper.error) return { ok: false, problems: [helper && helper.error ? helper.error : 'Não foi possível ler o clipe-modelo.'] };
  const problems = compareParts(planned, helper, 'Clipe-modelo', { durations: true });
  return { ok: problems.length === 0, problems };
}

// Depois da aplicacao: mesmo clipe, mesmos tempos e valores de keyframe, mesmos valores estaticos.
function verify(planned, after) {
  if (!after || after.error) return { ok: false, problems: [after && after.error ? after.error : 'Não foi possível reler o clipe.'] };
  if (after.nodeId !== planned.clip.nodeId) return { ok: false, problems: ['O clipe selecionado agora é outro. Selecione o clipe que recebeu a curva.'] };
  const problems = compareParts(planned, after, 'Clipe');
  return { ok: problems.length === 0, problems };
}

// ---------- Substituir (efeitos nativos) ----------
// Colar atributos duplica efeitos nativos (Transform...). Quando o clipe de vídeo tem um deles animado, o painel
// substitui o clipe inteiro por uma cópia com as curvas (Copiar / Colar por cima, no mesmo lugar).
const animatedNative = part => (part && part.components || []).filter(c => c.native && c.params.some(p => p.timeVarying));

// Propriedades animadas que a curva pode mudar, com uma chave estável: "tipo|efeito#ocorrência|posição".
// A posição é a ordem das propriedades no efeito (a mesma no ExtendScript e no .prproj); a ocorrência separa dois
// efeitos iguais no mesmo clipe. Ex.: "video|AE.ADBE Geometry2#1|3" = Scale do primeiro Transform.
function animatedProperties(read) {
  const parts = partsOf(read), out = [];
  for (const kind of ['video', 'audio']) {
    const part = parts[kind];
    if (!part) continue;
    const seen = {};
    for (const comp of part.components || []) {
      const occ = seen[comp.matchName] = (seen[comp.matchName] || 0) + 1;
      comp.params.forEach((p, i) => {
        if (!p.timeVarying || p.error) return;
        const keys = p.keys || [];
        if (keys.length < 2 || !keys.every(k => typeof k.value === 'number' || isPoint(k.value))) return;
        out.push({ id: `${kind}|${comp.matchName}#${occ}|${i}`, kind, label: `${LABELS[comp.effect] || comp.name} › ${p.name || 'parâmetro ' + (i + 1)}` });
      });
    }
  }
  return out;
}
// Escolha do painel: null = todas as propriedades animadas; senão, só as escolhidas que existem neste clipe.
function chosenProperties(read, only) {
  if (!Array.isArray(only) || !only.length) return null;
  const all = animatedProperties(read), want = new Set(only.map(String));
  const chosen = all.filter(p => want.has(p.id));
  if (!chosen.length) fail('FLUSS_CHOSEN_NOT_FOUND', 'As propriedades escolhidas não existem neste clipe. Clique em Ler alvo e escolha de novo.');
  return chosen.length === all.length ? null : chosen;
}
// Substituir: efeito nativo animado (Colar atributos duplicaria o efeito) ou só parte das propriedades escolhida
// (Colar atributos cola o efeito inteiro, e as alças das outras propriedades não podem ser lidas por script).
function needsReplace(read, only) {
  if (!read || read.error) return false;
  if (read.kind !== 'audio' && animatedNative(read).length > 0) return true;
  return !!chosenProperties(read, only);
}

function planReplace(read, bezier, { name, only } = {}) {
  if (!read || read.error) fail(read && read.code || 'FLUSS_PLAN_NO_READ', read && read.error ? read.error : 'Não foi possível ler o clipe.');
  if (typeof read.trackIndex !== 'number' || read.trackIndex < 0) fail('FLUSS_TRACK_NOT_FOUND', 'Não achei a trilha do clipe.');
  const audioOnly = read.kind === 'audio';
  // Felix 14/12 (Transform num Adjustment Layer): camada de ajuste e cor sólida não têm arquivo. Importar a cópia faz o
  // Premiere criar outra camada, de outro tamanho (1920×1920 e 1080×1080 medidos num projeto 1920×1080), e a colagem
  // liga o clipe a ela: âncora e posição mudam. Recusa antes de exportar ou importar qualquer coisa.
  if (!audioOnly && read.mediaId && read.mediaPath === '' && typeof read.mediaName === 'string' && !read.mediaIsSequence)
    fail('FLUSS_REPLACE_SYNTHETIC', `"${read.mediaName || read.clip}" não tem arquivo (camada de ajuste ou cor sólida). Nele o Fluss só aplica curva em Motion e Opacity; para efeitos como o Transform, use um clipe com arquivo.`);
  // Felix 19/12 (projeto "1", "Sequência aninhada 18"): a importação da cópia traz a auxiliar e também cópias das
  // sequências aninhadas, e a colagem ligaria o clipe a essas cópias, não à aninhada do projeto. Recusa antes de
  // exportar. Com todas as propriedades animadas do Motion e da Opacity, o Colar atributos funciona (provado no 26.5.3).
  if (!audioOnly && read.mediaIsSequence)
    fail('FLUSS_REPLACE_NESTED', `"${read.mediaName || read.clip}" é uma sequência aninhada. Nela, o Fluss aplica a curva só em todas as propriedades animadas do Motion e da Opacity juntas: selecione todas no Effect Controls. Uma só, ou efeitos como o Transform, ainda não funciona.`);
  const linked = audioOnly ? [] : (read.linked || []).filter(l => l.kind === 'audio');
  if (linked.length > 1) fail('FLUSS_MANY_LINKED_AUDIO', 'O clipe tem mais de um clipe de áudio vinculado. Por enquanto o Substituir aceita só um.');
  if (linked.length && !(linked[0].trackIndex >= 0)) fail('FLUSS_LINKED_TRACK_NOT_FOUND', 'Não achei a trilha do áudio vinculado.');
  for (const part of [read, read.audio].filter(Boolean))
    for (const comp of part.components || [])
      for (const p of comp.params) if (p.timeVarying && p.error) fail('FLUSS_PARAM_READ_ERROR', `${comp.name} › ${p.name}: ${p.error}`);
  const all = animatedProperties(read), chosen = chosenProperties(read, only) || all;
  if (!chosen.length) fail('FLUSS_NOTHING_TO_CURVE', 'O clipe não tem keyframes que a curva possa mudar.');
  const pos = d => ({ trackIndex: d.trackIndex, clipIndex: d.clipIndex, startTicks: d.startTicks, endTicks: d.endTicks, nodeId: d.nodeId });
  const video = audioOnly ? null : pos(read);
  const audio = audioOnly ? pos(read) : (linked.length ? pos(linked[0]) : null);
  const items = (video ? [Object.assign({ kind: 'video' }, video)] : []).concat(audio ? [Object.assign({ kind: 'audio' }, audio)] : []);
  const start = items.map(i => BigInt(i.startTicks)).reduce((a, b) => (b < a ? b : a));
  const subset = chosen.length < all.length;
  return {
    mode: 'replace',
    label: `${read.clip} · ${chosen.map(p => p.label).join(', ')}` + (subset ? ` · as outras ${all.length - chosen.length} ficam como estão` : '') +
      (animatedNative(read).length ? ' · substitui o clipe (efeito nativo)' : ' · substitui o clipe'),
    clip: { nodeId: read.nodeId, sequenceId: read.sequenceId, name: read.clip },
    target: { sequenceId: read.sequenceId, video, audio },
    // Só quando é parte das propriedades: com todas, as que não interpolam (manter) são puladas sem erro.
    only: subset ? chosen.map(p => p.id) : null,
    items, startTicks: String(start), name,
    description: `Fluss: cubic-bezier(${bezier.map(v => +Number(v).toFixed(4)).join(', ')})`
  };
}

// Todos os componentes, na ordem: mesmo efeito, mesmas propriedades animadas com os mesmos keyframes (tempo e
// valor) e mesmos valores estáticos onde eles foram lidos (Motion, Opacity, Volume).
function compareAll(want, got, label) {
  const problems = [], a = want.components || [], b = got.components || [];
  if (a.map(c => c.matchName).join('|') !== b.map(c => c.matchName).join('|'))
    return [`${label}: os efeitos não ficaram os mesmos (${b.map(c => c.name).join(', ')}).`];
  a.forEach((comp, ci) => {
    const now = b[ci];
    comp.params.forEach((p, i) => {
      const q = now.params[i], pname = p.name || `parâmetro ${i + 1}`;
      if (!q) return problems.push(`${label}: ${comp.name} › ${pname} não existe.`);
      if (!!p.timeVarying !== !!q.timeVarying) return problems.push(`${label}: ${comp.name} › ${pname} ${q.timeVarying ? 'tem' : 'não tem'} animação.`);
      if (!p.timeVarying) {
        if ('value' in p && 'value' in q && !close2(p.value, q.value)) problems.push(`${label}: ${comp.name} › ${pname} é ${JSON.stringify(q.value)} em vez de ${JSON.stringify(p.value)}.`);
        return;
      }
      const ka = p.keys || [], kb = q.keys || [];
      if (ka.length !== kb.length) return problems.push(`${label}: ${comp.name} › ${pname} tem ${kb.length} keyframes em vez de ${ka.length}.`);
      ka.forEach((k, j) => {
        if (String(k.ticks) !== String(kb[j].ticks)) problems.push(`${label}: ${comp.name} › ${pname}, keyframe ${j + 1} fora do tempo.`);
        else if (!close2(k.value, kb[j].value)) problems.push(`${label}: ${comp.name} › ${pname}, keyframe ${j + 1} vale ${JSON.stringify(kb[j].value)} em vez de ${JSON.stringify(k.value)}.`);
      });
    });
  });
  return problems;
}
// Felix 09/12 (FLUSS_SOURCE_MISMATCH, G40): o mesmo arquivo importado duas vezes vira dois itens no projeto, e a cópia
// importada pode ficar ligada ao outro. Mesmo arquivo = mesma mídia. Sem arquivo (cor sólida, camada de ajuste) não
// vale: a importação cria um item novo.
function normPath(p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); }
function sameFile(a, b) { return !!a && !!b && normPath(a) === normPath(b); }
function fileName(p) { return String(p || '').split(/[\\/]/).pop(); }
// Mesmo trecho da mesma mídia: posição, duração, ponto de entrada e item de mídia (não uma sequência aninhada).
function sameClip(want, got, label, { position = true } = {}) {
  const problems = [];
  if (got.mediaIsSequence) return [`${label}: virou uma sequência aninhada.`];
  if (want.mediaId && got.mediaId !== want.mediaId && !sameFile(want.mediaPath, got.mediaPath))
    problems.push(`${label}: a mídia não é a mesma` + (got.mediaPath || want.mediaPath ? ` (${fileName(got.mediaPath) || 'sem arquivo'} em vez de ${fileName(want.mediaPath) || 'sem arquivo'}).` : '.'));
  if (String(got.inTicks) !== String(want.inTicks) || String(got.outTicks) !== String(want.outTicks)) problems.push(`${label}: o trecho da mídia mudou.`);
  if (position && (String(got.startTicks) !== String(want.startTicks) || String(got.endTicks) !== String(want.endTicks))) problems.push(`${label}: o clipe mudou de lugar ou de duração.`);
  if (!position && BigInt(got.endTicks) - BigInt(got.startTicks) !== BigInt(want.endTicks) - BigInt(want.startTicks)) problems.push(`${label}: a duração mudou.`);
  return problems;
}
function replaceProblems(before, got, label, opts) {
  const want = partsOf(before), have = partsOf(got), problems = [];
  for (const kind of ['video', 'audio']) {
    if (!want[kind]) continue;
    if (!have[kind]) { problems.push(`${label}: falta o clipe de ${NAMES[kind]}.`); continue; }
    const l = label + (want.video && want.audio ? ` (${NAMES[kind]})` : '');
    problems.push(...sameClip(want[kind], have[kind], l, opts), ...compareAll(want[kind], have[kind], l));
  }
  return problems;
}
// Antes de copiar: a fonte importada tem o mesmo clipe (mídia, trecho, efeitos, keyframes).
function verifyReplaceSource(before, source) {
  if (!source || source.error) return { ok: false, problems: [source && source.error ? source.error : 'Não foi possível ler a cópia da sequência.'] };
  const problems = replaceProblems(before, source, 'Cópia', { position: false });
  return { ok: problems.length === 0, problems };
}
// Depois do Ctrl+V: clipes novos no mesmo lugar, com a mesma mídia, os mesmos efeitos e keyframes, ainda vinculados.
function verifyReplace(before, after) {
  if (!after || after.error) return { ok: false, problems: [after && after.error ? after.error : 'Não foi possível reler o clipe.'] };
  const problems = replaceProblems(before, after, 'Clipe');
  const want = partsOf(before), have = partsOf(after);
  if (want.video && want.audio && have.video && !(have.video.linked || []).some(l => have.audio && l.nodeId === have.audio.nodeId))
    problems.push('O vídeo e o áudio não ficaram vinculados.');
  return { ok: problems.length === 0, problems };
}

module.exports = { plan, describe, verify, verifyHelper, partsOf, needsReplace, planReplace, verifyReplaceSource, verifyReplace,
  animatedProperties, chosenProperties };
