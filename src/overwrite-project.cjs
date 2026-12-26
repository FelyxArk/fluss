'use strict';
// Sobrescrever: a fonte é a própria sequência do usuário, exportada com `exportAsProject`, contendo só o clipe
// de destino (e o áudio vinculado a ele) com as curvas gravadas. O painel a importa, abre no Source Monitor e
// sobrescreve o mesmo trecho da timeline: o clipe volta com os efeitos nativos trocados, sem duplicar nada.
//
// Na fonte, cada clipe fica na mesma trilha e no mesmo tempo do original. Os demais clipes saem da cópia para
// o Sobrescrever não regravar (nem cortar) o que está em outras trilhas no mesmo intervalo.
const { objects, refs, field } = require('./helper-project.cjs');
const { keyframes } = require('./preset-builder.cjs');

// Recusa com código (catálogo em src/error-codes.cjs).
function fail(code, message) { throw Object.assign(new Error(message), { refused: true, code }); }

const KIND_GROUP = { video: 'VideoTrackGroup', audio: 'AudioTrackGroup' };
const KIND_ITEM = { video: 'VideoClipTrackItem', audio: 'AudioClipTrackItem' };
// Tipos de controle de vídeo que interpolam: deslizante (2), ângulo (3) e ponto (6).
const CURVED_CONTROLS = new Set(['2', '3', '6']);

// Numa trilha, os clipes ficam em <ClipItems> e as transições em <TransitionItems>, cada lista com o seu Index.
const CLIP_ITEMS = /<ClipItems Version="\d+">[\s\S]*?<\/ClipItems>/;
const TRANSITIONS = /(<TransitionItems Version="\d+">)\s*<TrackItems Version="\d+">[\s\S]*?<\/TrackItems>/;

// Trilhas de um tipo, na ordem, cada uma com a lista de clipes (ids, na ordem do Index).
function tracks(map, sequenceId, kind) {
  const seq = map.get(sequenceId);
  if (!seq || seq.tag !== 'Sequence') fail('FLUSS_EXPORT_NO_SEQUENCE', 'A sequência exportada não foi encontrada no arquivo.');
  const group = refs(seq.text).map(id => map.get(id)).find(o => o && o.tag === KIND_GROUP[kind]);
  if (!group) return [];
  return [...group.text.matchAll(/<Track Index="(\d+)" ObjectU?Ref="([^"]+)"\/>/g)]
    .sort((a, b) => a[1] - b[1])
    .map(m => {
      const track = map.get(m[2]);
      const clips = track ? (CLIP_ITEMS.exec(track.text) || [''])[0] : '';
      const items = [...clips.matchAll(/<TrackItem Index="(\d+)" ObjectU?Ref="([^"]+)"\/>/g)].sort((a, b) => a[1] - b[1]).map(t => t[2]);
      return { id: m[2], track, items };
    });
}

// Clipe da exportação na mesma trilha/posição do clipe lido pelo ExtendScript, conferido pelos tempos.
function findItem(map, sequenceId, part) {
  const list = tracks(map, sequenceId, part.kind);
  // O Premiere não grava valores padrão: um clipe no início da sequência não tem <Start>.
  const same = it => it && it.tag === KIND_ITEM[part.kind] && (field(it.text, 'Start') || '0') === String(part.startTicks) && field(it.text, 'End') === String(part.endTicks);
  let t = list[part.trackIndex];
  let id = t && t.items[part.clipIndex];
  let item = id && map.get(id);
  if (!same(item)) {
    // Navy 07/12 (Premiere 27.0): o índice não bateu. Procura pelos tempos, primeiro na mesma trilha, depois em todas;
    // só aceita se houver exatamente um clipe com esses tempos.
    const hits = (track) => track.items.filter(i => same(map.get(i))).map(i => ({ t: track, id: i }));
    let found = t ? hits(t) : [];
    if (found.length !== 1) found = list.flatMap(hits);
    if (found.length === 1) { t = found[0].t; id = found[0].id; item = map.get(id); }
  }
  if (!same(item))
    fail('FLUSS_EXPORT_CLIP_NOT_FOUND', 'Não achei o clipe de ' + (part.kind === 'audio' ? 'áudio' : 'vídeo') + ' na cópia exportada da sequência.');
  return { id, item, trackId: t.id };
}

// Parâmetros de todos os componentes de um clipe da exportação, na ordem.
function componentParams(map, item) {
  const chain = /<Components ObjectRef="([^"]+)"\/>/.exec(item.text);
  if (!chain || !map.has(chain[1])) return [];
  const comps = refs(map.get(chain[1]).text).map(id => map.get(id)).filter(o => o && /Component$/.test(o.tag));
  return comps.map(c => ({
    component: c,
    matchName: field(c.text, 'MatchName') || field(c.text, 'FilterMatchName') || '',
    params: [...c.text.matchAll(/<Param Index="\d+" ObjectRef="([^"]+)"\/>/g)].map(m => ({ id: m[1], obj: map.get(m[1]) })).filter(p => p.obj)
  }));
}

// Keyframes gravados: [{ ticks, value }] com valor numérico ou ponto [x, y]; null se não der para curvar.
function parseKeys(text) {
  const list = text.split(';').filter(Boolean).map(k => k.split(','));
  if (list.length < 2) return null;
  const point = list[0][1].includes(':');
  const keys = [];
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (!/^-?\d+$/.test(f[0])) return null;
    // Interpolação de saída: 0 linear, 5 Bézier. Outras (4 = manter, de menus e caixas) não recebem curva.
    if (i < list.length - 1 && f[2] !== '0' && f[2] !== '5') return null;
    let value;
    if (point) {
      value = f[1].split(':').map(Number);
      if (value.length !== 2 || !value.every(Number.isFinite)) return null;
    } else {
      if (!/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(f[1])) return null;
      value = Number(f[1]);
    }
    keys.push({ ticks: f[0], value });
  }
  return { kind: point ? 'point' : 'scalar', keys };
}

// Troca os keyframes de cada parâmetro animado e interpolável do clipe pela curva; devolve as edições e os nomes.
// only (Set de chaves "tipo|efeito#ocorrência|posição", como em target-plan.animatedProperties): só esses mudam;
// os demais ficam exatamente como foram exportados, com as alças que já tinham.
function curveItem(map, item, bezier, { kind = 'video', only = null } = {}) {
  const edits = [], curved = [], seen = {};
  for (const comp of componentParams(map, item)) {
    const occ = seen[comp.matchName] = (seen[comp.matchName] || 0) + 1;
    for (const [i, p] of comp.params.entries()) {
      if (only && !only.has(`${kind}|${comp.matchName}#${occ}|${i}`)) continue;
      const kf = field(p.obj.text, 'Keyframes');
      if (!kf) continue;
      // O tipo de controle só é gravado quando foge do padrão do efeito; quando existe, precisa interpolar.
      const control = field(p.obj.text, 'ParameterControlType');
      if (control !== null && !CURVED_CONTROLS.has(control)) continue;
      const parsed = parseKeys(kf);
      if (!parsed) continue;
      let text;
      try { text = p.obj.text.replace(/<Keyframes>[\s\S]*?<\/Keyframes>/, '<Keyframes>' + keyframes(parsed.keys, bezier, parsed.kind) + '</Keyframes>'); }
      catch (err) { fail(err.code || 'FLUSS_EXPORT_PARAM_ERROR', `${field(p.obj.text, 'Name') || comp.matchName}: ${err.message}`); }
      edits.push({ obj: p.obj, text });
      curved.push({ id: `${kind}|${comp.matchName}#${occ}|${i}`, effect: comp.matchName, name: field(p.obj.text, 'Name') || '', keys: parsed.keys.length });
    }
  }
  return { edits, curved };
}

// Deixa na trilha só o clipe pedido (keepId) ou nenhum, e nenhuma transição: sem os clipes vizinhos elas ficam
// soltas na cópia (o Colar leva só o clipe, então as transições dele também não fazem falta).
function keepOnly(t, keepId) {
  if (!t.track) return null;
  const kept = keepId ? [keepId] : [];
  const body = kept.map((id, i) => `<TrackItem Index="${i}" ObjectRef="${id}"/>`);
  const text = t.track.text.replace(CLIP_ITEMS, clips => clips.replace(/(<TrackItems Version="\d+">)[\s\S]*?(\n\t*<\/TrackItems>)/, (m, open, close) => {
    const indent = (/\n(\t*)<TrackItem /.exec(m) || [null, '\t\t\t\t\t'])[1];
    return open + body.map(b => '\n' + indent + b).join('') + close;
  })).replace(TRANSITIONS, '$1');
  return text === t.track.text ? null : { obj: t.track, text };
}

// xml: exportação da sequência de destino; target: { sequenceId, video, audio } (partes lidas pelo ExtendScript,
// com trackIndex, clipIndex, startTicks, endTicks); newId/name: id e nome únicos da sequência-fonte.
function build(xml, target, bezier, { newId, name, requireCurves = true, compact = false, only = null }) {
  const map = objects(xml);
  const parts = ['video', 'audio'].filter(k => target[k]);
  if (!parts.length) fail('FLUSS_REPLACE_NOTHING', 'Nada para sobrescrever.');
  const found = {}, edits = [], curved = [], chosen = only ? new Set(only) : null;
  // Transições que a cópia vai deixar para trás (só para o relatório de erros).
  let transitions = 0;
  for (const kind of ['video', 'audio'])
    for (const t of tracks(map, target.sequenceId, kind))
      transitions += ((TRANSITIONS.exec(t.track ? t.track.text : '') || [''])[0].match(/<TrackItem Index=/g) || []).length;
  for (const kind of parts) {
    found[kind] = findItem(map, target.sequenceId, Object.assign({ kind }, target[kind]));
    // O clipe também aponta para as transições dele, que saem da trilha (keepOnly).
    const item = found[kind].item, bare = item.text.replace(/\n\t*<(?:Head|Tail)Transition ObjectRef="[^"]+"\/>/g, '');
    if (bare !== item.text) edits.push({ obj: item, text: bare });
    const c = curveItem(map, item, bezier, { kind, only: chosen });
    edits.push(...c.edits);
    curved.push(...c.curved.map(x => Object.assign({ kind }, x)));
  }
  // Cada propriedade escolhida precisa ter sido achada (e curvada) na cópia exportada; senão, nada muda.
  if (chosen) {
    const done = new Set(curved.map(c => c.id)), missing = [...chosen].filter(id => !done.has(id));
    if (missing.length) fail('FLUSS_EXPORT_PARAM_MISSING', 'A cópia exportada não tem a propriedade escolhida com keyframes que a curva possa mudar (' + missing.join(', ') + ').');
  }
  if (!curved.length && requireCurves) fail('FLUSS_NOTHING_TO_CURVE', 'O clipe não tem keyframes que a curva possa mudar.');
  // Sem compactar: cada clipe fica na trilha original, e as demais trilhas, vazias.
  if (!compact)
    for (const kind of ['video', 'audio'])
      for (const t of tracks(map, target.sequenceId, kind)) {
        const e = keepOnly(t, found[kind] && found[kind].trackId === t.id ? found[kind].id : null);
        if (e) edits.push(e);
      }
  // Compactar: uma trilha vazia na fonte do Source Monitor apaga o trecho no destino, então a fonte fica só com as
  // trilhas dos clipes (mas a primeira trilha da fonte sempre cai em V1/A1).
  for (const kind of compact ? ['video', 'audio'] : []) {
    const seq = map.get(target.sequenceId);
    const group = refs(seq.text).map(id => map.get(id)).find(o => o && o.tag === KIND_GROUP[kind]);
    if (!group) continue;
    const keep = found[kind] ? found[kind].trackId : null;
    for (const t of tracks(map, target.sequenceId, kind)) {
      if (t.id !== keep) continue;
      const e = keepOnly(t, found[kind].id);
      if (e) edits.push(e);
      // A trilha mantida passa a ser a primeira.
      const last = edits[edits.length - 1];
      if (last && last.obj === t.track) last.text = last.text.replace(/(<Track Version="\d+">[\s\S]*?<Index>)\d+(<\/Index>)/, '$10$2');
    }
    const text = group.text.replace(/(<Tracks Version="\d+">)[\s\S]*?(\n\t*<\/Tracks>)/, (m, open, close) => {
      const indent = (/\n(\t*)<Track Index/.exec(m) || [null, '\t\t\t\t'])[1];
      return open + (keep ? `\n${indent}<Track Index="0" ObjectURef="${keep}"/>` : '') + close;
    });
    if (text !== group.text) edits.push({ obj: group, text });
  }
  edits.sort((a, b) => b.obj.start - a.obj.start);
  let out = xml;
  for (const e of edits) out = out.slice(0, e.obj.start) + e.text + out.slice(e.obj.end);
  // Id novo (o original continua no projeto) e nome de sequência auxiliar (apagada na próxima aplicação).
  out = out.split(target.sequenceId).join(newId);
  out = rename(out, newId, name);
  // A exportação traz o projeto inteiro; tirados das trilhas, os outros clipes (com efeitos e keyframes) ficam
  // sem referência e saem do arquivo, assim como as outras sequências e mídias das pastas. Num projeto grande, o
  // arquivo importado cai de centenas de MB para poucos MB.
  out = slimLinks(out, newId);
  out = slimBins(out, newId);
  const pruned = prune(out);
  const binary = restoreBinaryData(pruned.xml, xml);
  return { xml: binary.xml, sequenceId: newId, name, curved, removed: pruned.removed, transitions, binaries: binary.restored };
}

// Dados binários iguais (por exemplo o PremiereFilterPrivateData do Motion) ficam no arquivo uma vez só: o primeiro
// elemento com aquele BinaryHash leva o conteúdo e os outros vêm vazios, apontando para ele. Se o objeto com o
// conteúdo sai da cópia, os que ficam apontam para nada e o Premiere não abre o arquivo: o importSequences responde
// true sem trazer a sequência (FLUSS_IMPORT_EMPTY; Felix 19/12, projeto "1": sequência aninhada e preset KP). Então
// o primeiro elemento órfão de cada hash recebe de volta o conteúdo que estava no projeto exportado.
const BINARY = /<([\w.]+)((?:\s[^<>]*?)?\sBinaryHash="([^"]+)"[^<>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
function restoreBinaryData(out, source) {
  const filled = new Set(), empty = new Set();
  for (const m of out.matchAll(BINARY)) (m[4] !== '/>' && m[5].trim() ? filled : empty).add(m[3]);
  const missing = new Set([...empty].filter(h => !filled.has(h)));
  if (!missing.size) return { xml: out, restored: 0 };
  const data = new Map();
  for (const m of source.matchAll(BINARY)) if (missing.has(m[3]) && !data.has(m[3]) && m[4] !== '/>' && m[5].trim()) data.set(m[3], m[5]);
  let restored = 0;
  const xml = out.replace(BINARY, (all, tag, attrs, hash, end) => {
    if (end !== '/>' || !data.has(hash) || !missing.has(hash)) return all;
    missing.delete(hash);
    restored++;
    return `<${tag}${attrs}>${data.get(hash)}</${tag}>`;
  });
  return { xml, restored };
}

// Referências de um objeto a outros objetos de primeiro nível. Blocos internos com ObjectID próprio (como a lista de
// visualizações dentro do Project) têm numeração local: um ObjectRef="1" lá dentro não é o objeto 1 do arquivo.
function topRefs(text) {
  const body = text.slice(text.indexOf('>') + 1);
  return refs(body.replace(/<([\w.]+) ObjectID="[^"]*"[^>]*>[\s\S]*?<\/\1>/g, ''));
}

function closure(map, from) {
  const seen = new Set(), stack = [].concat(from);
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id) || !map.has(id)) continue;
    seen.add(id);
    stack.push(...topRefs(map.get(id).text));
  }
  return seen;
}

// Reescreve uma lista <Tag Index="n" Object(U)Ref="id"/> com os ids aceitos por keep, renumerando.
function filterList(text, tag, keep) {
  let i = 0;
  return text.replace(new RegExp(`\\n\\t*<${tag} Index="\\d+" (Object(?:U)?Ref)="([^"]+)"/>`, 'g'), (m, attr, id) =>
    keep(id) ? m.replace(/Index="\d+"/, `Index="${i++}"`) : '');
}

function replaceObjects(xml, edits) {
  edits.sort((a, b) => b.obj.start - a.obj.start);
  let out = xml;
  for (const e of edits) if (e.text !== e.obj.text) out = out.slice(0, e.obj.start) + e.text + out.slice(e.obj.end);
  return out;
}

// Vínculos (vídeo + áudio) da sequência-fonte: só ficam os que ligam clipes que continuam nas trilhas. Os outros
// apontariam para clipes que saíram da cópia (e os manteriam no arquivo).
function slimLinks(xml, sequenceId) {
  const map = objects(xml), seq = map.get(sequenceId);
  if (!seq) return xml;
  const kept = new Set();
  for (const kind of ['video', 'audio']) for (const t of tracks(map, sequenceId, kind)) t.items.forEach(id => kept.add(id));
  const text = filterList(seq.text, 'Link', id => {
    const link = map.get(id);
    const items = link ? [...link.text.matchAll(/<TrackItem Index="\d+" ObjectRef="([^"]+)"\/>/g)].map(m => m[1]) : [];
    return items.length > 0 && items.every(i => kept.has(i));
  });
  return replaceObjects(xml, [{ obj: seq, text }]);
}

// Pastas da cópia: só ficam os itens que a sequência-fonte usa (mídias, sequências aninhadas) e o item da própria
// sequência. Pastas que ficam vazias saem.
function slimBins(xml, sequenceId) {
  const map = objects(xml);
  if (!map.has(sequenceId)) return xml;
  const used = closure(map, sequenceId);
  const reaches = (id, depth) => id === sequenceId || (depth > 0 && map.has(id) && topRefs(map.get(id).text).some(r => reaches(r, depth - 1)));
  const keepClip = o => {
    const m = /<MasterClip ObjectU?Ref="([^"]+)"\/>/.exec(o.text);
    return !!m && (used.has(m[1]) || reaches(m[1], 3));
  };
  const memo = new Map(), edits = [];
  const keep = id => {
    if (memo.has(id)) return memo.get(id);
    memo.set(id, false); // ciclo: não mantém
    const o = map.get(id);
    let result = false;
    if (o && o.tag === 'ClipProjectItem') result = keepClip(o);
    else if (o && (o.tag === 'BinProjectItem' || o.tag === 'RootProjectItem')) {
      const text = filterList(o.text, 'Item', keep);
      if (text !== o.text) edits.push({ obj: o, text });
      result = o.tag === 'RootProjectItem' || /<Item Index=/.test(text);
    }
    memo.set(id, result);
    return result;
  };
  for (const [id, o] of map) if (o.tag === 'RootProjectItem') keep(id);
  return replaceObjects(xml, edits);
}

// Tira do arquivo os objetos de primeiro nível que nada referencia, a partir das referências do próprio documento
// (as que ficam fora dos objetos, como a do Project). Só sai o que é inalcançável.
function prune(xml) {
  const map = objects(xml);
  const spans = [...map.values()].sort((a, b) => a.start - b.start);
  let outside = '', pos = 0;
  for (const o of spans) { outside += xml.slice(pos, o.start); pos = o.end; }
  outside += xml.slice(pos);
  const seen = closure(map, refs(outside));
  if (!seen.size) return { xml, removed: 0 }; // sem raiz reconhecível: não arrisca
  const drop = [];
  for (const [id, o] of map) if (!seen.has(id)) drop.push(o);
  if (!drop.length) return { xml, removed: 0 };
  drop.sort((a, b) => a.start - b.start);
  const parts = [];
  pos = 0;
  for (const o of drop) { parts.push(xml.slice(pos, o.start)); pos = o.end; }
  parts.push(xml.slice(pos));
  return { xml: parts.join(''), removed: drop.length };
}

// O nome da sequência aparece na própria Sequence, no MasterClip dela e no item do projeto (ClipProjectItem).
function rename(xml, sequenceId, name) {
  const map = objects(xml), seq = map.get(sequenceId);
  const old = field(seq.text, 'Name');
  const reaches = (id, depth) => {
    if (id === sequenceId) return true;
    const o = map.get(id);
    return depth > 0 && !!o && refs(o.text).some(r => reaches(r, depth - 1));
  };
  const masters = [...map.entries()].filter(([id, o]) => o.tag === 'MasterClip' && field(o.text, 'Name') === old && reaches(id, 3)).map(([id]) => id);
  const targets = [seq];
  for (const [id, o] of map) {
    if (masters.includes(id)) targets.push(o);
    else if (o.tag === 'ClipProjectItem' && field(o.text, 'Name') === old && refs(o.text).some(r => masters.includes(r))) targets.push(o);
  }
  const esc = String(name).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  targets.sort((a, b) => b.start - a.start);
  let out = xml;
  for (const o of targets) out = out.slice(0, o.start) + o.text.replace(/<Name>[^<]*<\/Name>/, `<Name>${esc}</Name>`) + out.slice(o.end);
  return out;
}

// Keyframes gravados de cada propriedade de um clipe, pela mesma chave de animatedProperties (para conferências).
function itemKeyframes(map, item, kind = 'video') {
  const out = {}, seen = {};
  for (const comp of componentParams(map, item)) {
    const occ = seen[comp.matchName] = (seen[comp.matchName] || 0) + 1;
    comp.params.forEach((p, i) => { const kf = field(p.obj.text, 'Keyframes'); if (kf) out[`${kind}|${comp.matchName}#${occ}|${i}`] = kf; });
  }
  return out;
}

module.exports = { build, tracks, findItem, curveItem, parseKeys, itemKeyframes };
