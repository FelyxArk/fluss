'use strict';
// Clipe-modelo: copia do projeto-modelo (template/FlussModelo.prproj) com as curvas gravadas
// no clipe da sequencia "Fluss Modelo". O painel importa essa sequencia e usa Copiar / Colar atributos.
//
// O projeto-modelo e feito uma vez no Premiere: uma sequencia "Fluss Modelo" com um unico Color Matte e
// keyframes em Motion e Opacity (sem keyframes o Premiere nem grava esses efeitos no clipe).
const fs = require('fs');
const zlib = require('zlib');
const { keyframes, staticValue, params } = require('./preset-builder.cjs');
const { isAudio, audioParams, byMatchName } = require('./audio-effects.cjs');

const TEMPLATE_SEQUENCE = 'Fluss Modelo';
const MATCH = { motion: 'AE.ADBE Motion', opacity: 'AE.ADBE Opacity' };

function load(file) {
  const bytes = fs.readFileSync(file);
  return (bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes) : bytes).toString('utf8');
}
// overwrite: troca o arquivo de forma atomica (temporario + rename). O painel grava sempre no mesmo caminho:
// o Premiere guarda o projeto-fonte de cada caminho ja importado e reimporta em ~40 ms (um caminho novo custa ~3,4 s).
function save(file, xml, { overwrite = false } = {}) {
  const bytes = zlib.gzipSync(Buffer.from(xml, 'utf8'));
  if (!overwrite) return fs.writeFileSync(file, bytes, { flag: 'wx' });
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, bytes);
  try { fs.renameSync(temp, file); } catch (err) { try { fs.unlinkSync(temp); } catch (_) {} throw err; }
}

// Recusa com código (catálogo em src/error-codes.cjs).
function fail(code, message) { throw Object.assign(new Error(message), { refused: true, code }); }

// Objetos de primeiro nivel do .prproj, por ObjectID ou ObjectUID.
function objects(xml) {
  const map = new Map();
  const re = /\n\t<(\w+) (Object(?:ID|UID))="([^"]+)"[^>]*>[\s\S]*?\n\t<\/\1>/g;
  let m;
  while ((m = re.exec(xml))) map.set(m[3], { tag: m[1], text: m[0], start: m.index, end: m.index + m[0].length });
  return map;
}
// Só referências em tags de verdade: configurações de exportação guardam XML escapado (&lt;... ObjectRef="1"...)
// como texto, e aquilo não aponta para objetos deste arquivo.
const refs = text => [...text.matchAll(/<[^<>&]*?\bObject(?:Ref|URef)="([^"]+)"/g)].map(m => m[1]);
const field = (text, tag) => { const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text); return m ? m[1] : null; };

function reachable(map, from, stopTags = []) {
  const seen = new Set(), out = [];
  const walk = id => {
    if (seen.has(id) || !map.has(id)) return;
    seen.add(id);
    const o = map.get(id);
    out.push(id);
    if (stopTags.includes(o.tag) && id !== from) return;
    refs(o.text).forEach(walk);
  };
  walk(from);
  return out;
}

// Localiza a sequencia do modelo, o unico clipe de video dela e os componentes Motion e Opacity.
function inspect(xml) {
  const map = objects(xml);
  const seqs = [...map.entries()].filter(([, o]) => o.tag === 'Sequence' && field(o.text, 'Name') === TEMPLATE_SEQUENCE);
  if (seqs.length !== 1) fail('FLUSS_TEMPLATE_SEQUENCE_COUNT', `O projeto-modelo precisa ter uma sequência chamada "${TEMPLATE_SEQUENCE}" (achei ${seqs.length}).`);
  const [sequenceId, seq] = seqs[0];
  const items = reachable(map, sequenceId, ['SubClip']).filter(id => map.get(id).tag === 'VideoClipTrackItem');
  if (items.length !== 1) fail('FLUSS_TEMPLATE_CLIP_COUNT', `A sequência "${TEMPLATE_SEQUENCE}" precisa ter exatamente um clipe de vídeo (achei ${items.length}).`);
  const item = map.get(items[0]);
  const chainId = /<Components ObjectRef="([^"]+)"\/>/.exec(item.text);
  if (!chainId) fail('FLUSS_TEMPLATE_NO_EFFECTS', 'O clipe do modelo não tem efeitos gravados. Crie keyframes em Motion e Opacity no modelo.');
  const components = {};
  for (const id of reachable(map, chainId[1], ['VideoFilterComponent'])) {
    const o = map.get(id);
    if (o.tag !== 'VideoFilterComponent') continue;
    const match = field(o.text, 'MatchName');
    const paramIds = [...o.text.matchAll(/<Param Index="\d+" ObjectRef="([^"]+)"\/>/g)].map(m => m[1]);
    for (const [effect, name] of Object.entries(MATCH)) if (match === name) components[effect] = { id, params: paramIds };
  }
  for (const effect of Object.keys(MATCH))
    if (!components[effect]) fail('FLUSS_TEMPLATE_EFFECT_MISSING', `O clipe do modelo não tem ${MATCH[effect].replace('AE.ADBE ', '')} gravado. Crie keyframes nele no modelo.`);
  // Ponto de entrada da midia do clipe-modelo: os keyframes ficam na mesma base.
  const sub = /<SubClip ObjectRef="([^"]+)"\/>/.exec(item.text);
  let inTicks = '0';
  if (sub && map.has(sub[1])) {
    const clip = /<Clip ObjectRef="([^"]+)"\/>/.exec(map.get(sub[1]).text);
    const inPoint = clip && map.has(clip[1]) && field(map.get(clip[1]).text, 'InPoint');
    if (inPoint && /^-?\d+$/.test(inPoint)) inTicks = inPoint;
  }
  return { map, sequenceId, sequenceText: seq.text, components, inTicks, subClipId: sub && map.has(sub[1]) ? sub[1] : null,
    audio: inspectAudio(map, sequenceId) };
}

// Clipe de audio do modelo (trilha A1, com o silencio estereo): Volume e Channel Volume. Opcional: sem ele, o
// painel so aplica em video. Ponto de entrada da midia: base dos tempos dos keyframes de audio.
function inspectAudio(map, sequenceId) {
  const items = reachable(map, sequenceId, ['SubClip']).filter(id => map.get(id).tag === 'AudioClipTrackItem');
  if (items.length !== 1) return null;
  const item = map.get(items[0]);
  const chainId = /<Components ObjectRef="([^"]+)"\/>/.exec(item.text);
  const components = {};
  if (chainId)
    for (const id of reachable(map, chainId[1], ['AudioFilterComponent'])) {
      const o = map.get(id);
      if (o.tag !== 'AudioFilterComponent') continue;
      const effect = byMatchName(field(o.text, 'FilterMatchName'));
      if (effect) components[effect] = { id, params: [...o.text.matchAll(/<Param Index="\d+" ObjectRef="([^"]+)"\/>/g)].map(m => m[1]) };
    }
  const sub = /<SubClip ObjectRef="([^"]+)"\/>/.exec(item.text);
  let inTicks = '0';
  if (sub && map.has(sub[1])) {
    const clip = /<Clip ObjectRef="([^"]+)"\/>/.exec(map.get(sub[1]).text);
    const inPoint = clip && map.has(clip[1]) && field(map.get(clip[1]).text, 'InPoint');
    if (inPoint && /^-?\d+$/.test(inPoint)) inTicks = inPoint;
  }
  return { components, inTicks, subClipId: sub && map.has(sub[1]) ? sub[1] : null };
}

// No .prproj o Premiere so grava os campos fora do padrao: um parametro estatico nao tem Keyframes,
// IsTimeVarying nem CurrentValue. O tipo (ponto, booleano, inteiro...) vem do modelo do efeito.
// Ordem observada: Name, ParameterControlType, ParameterID, IsTimeVarying, StartKeyframe, Keyframes, CurrentValue, limites.
function editParam(text, meta, change, audio = false) {
  const tag = text.trimStart().startsWith('<PointComponentParam') ? 'point' : 'scalar';
  if (tag !== meta.kind) fail('FLUSS_TEMPLATE_PARAM_KIND', `${meta.name}: o modelo e o clipe não têm o mesmo tipo de propriedade.`);
  if (!/<StartKeyframe>/.test(text)) fail('FLUSS_TEMPLATE_NO_START_VALUE', `${meta.name}: o modelo não tem valor inicial gravado.`);
  const p = { kind: meta.kind, controlType: meta.controlType, name: meta.name };
  const indent = (/\n(\t+)<StartKeyframe>/.exec(text) || [null, '\t\t'])[1];
  const first = change.animated ? change.animated.keys[0].value : change.value;
  let out = text
    .replace(/\n\t*<IsTimeVarying>\w+<\/IsTimeVarying>/, '')
    .replace(/\n\t*<Keyframes>[\s\S]*?<\/Keyframes>/, '')
    .replace(/\n\t*<CurrentValue>[^<]*<\/CurrentValue>/, '')
    .replace(/(<StartKeyframe>-?\d+,)[^,]*,/, `$1${staticValue(p, first)},`);
  if (change.animated) {
    const kf = keyframes(change.animated.keys, change.animated.curves, meta.kind);
    out = out.replace(/(\n\t*)(<StartKeyframe>[^<]*<\/StartKeyframe>)/,
      `\n${indent}<IsTimeVarying>true</IsTimeVarying>$1$2\n${indent}<Keyframes>${kf}</Keyframes>`);
  } else if (audio) {
    // Em audio o padrao e "animado": um parametro estatico precisa dizer IsTimeVarying=false (como o Premiere grava),
    // com o valor tambem em CurrentValue.
    out = out.replace(/(\n\t*)(<StartKeyframe>[^<]*<\/StartKeyframe>)/,
      `$1$2\n${indent}<CurrentValue>${staticValue(p, first)}</CurrentValue>\n${indent}<IsTimeVarying>false</IsTimeVarying>`);
  }
  return out;
}

// plan: saida de target-plan.plan(); name: nome unico da sequencia auxiliar.
// Os keyframes do clipe-modelo ficam na mesma distancia do inicio do clipe que os do clipe de destino.
function prepare(xml, plan, name) {
  const info = inspect(xml);
  const before = plan.before.kind === 'audio' ? { audio: plan.before } : { video: plan.before, audio: plan.before.audio || null };
  const edits = [];
  // Grava cada efeito do pedido no componente correspondente do modelo.
  // Video: parametros conferidos pelo ParameterID. Audio: o .prproj nao tem ParameterID, vale a posicao.
  const apply = (list, components, shift, label) => {
    for (const fx of list) {
      const comp = components[fx.effect];
      if (!comp) fail('FLUSS_TEMPLATE_EFFECT_MISSING', `O projeto-modelo não tem ${fx.effect} gravado no clipe de ${label}.`);
      const metas = isAudio(fx.effect) ? audioParams(fx.effect) : params(fx.effect);
      if (comp.params.length !== metas.length) fail('FLUSS_TEMPLATE_PARAM_COUNT', `${fx.effect}: o modelo tem ${comp.params.length} propriedades e o Fluss conhece ${metas.length}.`);
      metas.forEach((meta, i) => {
        const id = comp.params[i];
        const text = info.map.get(id).text;
        if (!isAudio(fx.effect) && Number(field(text, 'ParameterID')) !== meta.id) fail('FLUSS_TEMPLATE_PARAM_ORDER', `${fx.effect}: propriedade ${i + 1} do modelo fora da ordem esperada.`);
        let change;
        if (fx.animated[meta.id]) {
          const a = fx.animated[meta.id];
          change = { animated: { curves: a.curves, keys: a.keys.map(k => ({ ticks: String(BigInt(k.ticks) + shift), value: k.value })) } };
        } else if (Object.prototype.hasOwnProperty.call(fx.values, meta.id)) change = { value: fx.values[meta.id] };
        else return; // keepTemplate: fica como no modelo
        edits.push({ obj: info.map.get(id), text: editParam(text, meta, change, isAudio(fx.effect)) });
      });
    }
  };
  if (before.video) apply(plan.preset.effects || [], info.components, BigInt(info.inTicks) - BigInt(before.video.inTicks), 'vídeo');
  if (before.audio && (plan.preset.audioEffects || []).length) {
    if (!info.audio) fail('FLUSS_TEMPLATE_NO_AUDIO', 'O projeto-modelo não tem o clipe de áudio (trilha A1). Veja o README.');
    apply(plan.preset.audioEffects, info.audio.components, BigInt(info.audio.inTicks) - BigInt(before.audio.inTicks), 'áudio');
  }
  // Efeitos sem animacao no destino tambem sao colados: o modelo recebe os valores atuais do clipe.
  // (target-plan so inclui os efeitos animados; os demais ficam como no modelo e sao conferidos antes de colar.)
  // O clipe-modelo leva o mesmo nome unico da sequencia: depois do Ctrl+C, o painel confere na area de
  // transferencia que copiou exatamente ele (e nao um clipe do usuario, se o foco estiver em outro lugar).
  for (const subId of [info.subClipId, info.audio && info.audio.subClipId]) {
    if (!subId) continue;
    const sub = info.map.get(subId);
    if (!/<Name>[^<]*<\/Name>/.test(sub.text)) fail('FLUSS_TEMPLATE_CLIP_NO_NAME', 'O clipe do modelo não tem nome gravado.');
    edits.push({ obj: sub, text: sub.text.replace(/<Name>[^<]*<\/Name>/, `<Name>${name}</Name>`) });
  }
  edits.sort((a, b) => b.obj.start - a.obj.start);
  let out = xml;
  for (const e of edits) out = out.slice(0, e.obj.start) + e.text + out.slice(e.obj.end);
  const renamed = out.split(`<Name>${TEMPLATE_SEQUENCE}</Name>`).join(`<Name>${name}</Name>`);
  if (!renamed.includes(`<Name>${name}</Name>`)) fail('FLUSS_TEMPLATE_SEQUENCE_NAME', 'Não achei o nome da sequência do modelo para renomear.');
  const version = projectVersion(renamed);
  const out2 = version !== null && version < STATIC_IMPLICIT_SINCE ? explicitStatic(renamed) : renamed;
  return { xml: out2, sequenceId: info.sequenceId, inTicks: info.inTicks, name };
}

// Aponta a mídia de título `title` (ex.: o silêncio do modelo) para `file`. O projeto-modelo guarda o caminho do PC
// onde foi feito; em outro PC a mídia ficaria offline e o Premiere poderia pedir para localizá-la no meio da aplicação.
// O caminho relativo (.\arquivo) também confere quando o arquivo fica na mesma pasta do .prproj auxiliar.
function relinkMedia(xml, title, file) {
  const esc = String(file).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const map = objects(xml), edits = [];
  for (const o of map.values()) {
    if (o.tag !== 'Media' || field(o.text, 'Title') !== title) continue;
    edits.push({ o, text: o.text
      .replace(/<FilePath>[^<]*<\/FilePath>/g, `<FilePath>${esc}</FilePath>`)
      .replace(/<ActualMediaFilePath>[^<]*<\/ActualMediaFilePath>/g, `<ActualMediaFilePath>${esc}</ActualMediaFilePath>`) });
  }
  edits.sort((a, b) => b.o.start - a.o.start);
  let out = xml;
  for (const e of edits) out = out.slice(0, e.o.start) + e.text + out.slice(e.o.end);
  // Onde o projeto-modelo estava salvo (o Premiere usa isso para procurar mídia que mudou de lugar): em outro PC só
  // atrapalharia. O cache de forma de onda (PeakFilePath) pode ficar: sem ele, o Premiere gera de novo.
  out = out.replace(/\s*<project\.settings\.lastknowngoodprojectpath>[^<]*<\/project\.settings\.lastknowngoodprojectpath>/g, '')
    .replace(/\s*<project\.settings\.lastknownparentdirectorypathaboveprojectpath>[^<]*<\/project\.settings\.lastknownparentdirectorypathaboveprojectpath>/g, '');
  return { xml: out, count: edits.length };
}

// ---------- Versão do projeto ----------
// O Premiere recusa importar um projeto gravado numa versão mais nova que a dele, e o que ele confere é o número do
// <Project ObjectID="1" ... Version="N">. O modelo foi gravado no 26 (N=45); no 23 a 25 o painel regrava esse número
// com o da versão de quem usa (o mesmo que as ferramentas de "rebaixar projeto" do Premiere fazem). O resto do modelo
// fica igual, e o clipe-modelo importado é conferido antes de qualquer colagem.
const PROJECT_VERSION = /(<Project ObjectID="1" ClassID="[^"]+" Version=")(\d+)(")/;
function projectVersion(xml) {
  const m = PROJECT_VERSION.exec(String(xml || '').slice(0, 20000));
  return m ? Number(m[2]) : null;
}
function withProjectVersion(xml, version) {
  if (!Number.isInteger(version) || version <= 0) return xml;
  if (!PROJECT_VERSION.test(xml.slice(0, 20000))) fail('FLUSS_TEMPLATE_NO_VERSION', 'O projeto-modelo não tem o número de versão do Premiere.');
  return xml.replace(PROJECT_VERSION, (m, a, v, b) => a + version + b);
}
// Versão de um .prproj lendo só o começo (projetos de usuário passam de centenas de MB): o cabeçalho vem nos
// primeiros KB descompactados. null se não der para ler.
// Felix 26/12 (tester no Premiere 25.1, FLUSS_TEMPLATE_VERSION_REJECTED: no clipe-modelo importado todas as
// propriedades do Motion vieram animadas). Nos projetos do Premiere 25 (v43) toda propriedade de vídeo parada leva
// <IsTimeVarying>false</IsTimeVarying>, e a que não leva conta como animada (o mesmo que o áudio faz até hoje). O modelo
// foi gravado no 26 (v45), que só escreve IsTimeVarying quando é true. Com o número de versão rebaixado, cada
// propriedade de vídeo sem a marca e sem keyframes ganha o false explícito, que o 26 também aceita.
const STATIC_IMPLICIT_SINCE = 45;
function explicitStatic(xml) {
  return xml.replace(/<(VideoComponentParam|PointComponentParam)\b[^>]*[^/]>[\s\S]*?<\/\1>/g, block => {
    if (/<IsTimeVarying>/.test(block) || /<Keyframes>/.test(block)) return block;
    return block.replace(/(\n(\t*))<StartKeyframe>/, '$1<IsTimeVarying>false</IsTimeVarying>$1<StartKeyframe>');
  });
}
function fileProjectVersion(file, maxBytes = 256 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(maxBytes), n = fs.readSync(fd, buf, 0, maxBytes, 0), head = buf.subarray(0, n);
    const text = head[0] === 0x1f && head[1] === 0x8b
      ? zlib.gunzipSync(head, { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('utf8') : head.toString('utf8');
    return projectVersion(text);
  } catch (_) {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) {}
  }
}

module.exports = { load, save, inspect, prepare, objects, refs, field, relinkMedia, projectVersion, withProjectVersion, explicitStatic, fileProjectVersion, TEMPLATE_SEQUENCE };
