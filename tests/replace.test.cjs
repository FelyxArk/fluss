'use strict';
// Substituir (efeitos nativos): montagem da fonte a partir da sequência exportada, plano, conferências e o fluxo
// do painel (cep/host.js) com o Premiere simulado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const vm = require('vm');
const zlib = require('zlib');
const path = require('path');
const helper = require('../src/helper-project.cjs');
const ow = require('../src/overwrite-project.cjs');
const { needsReplace, planReplace, verifyReplaceSource, verifyReplace, describe } = require('../src/target-plan.cjs');

// Sequence 02 do projeto de teste, exportada pelo Premiere 26: 7 clipes em V1; o clipe 4 tem Transform com
// Position, Scale e Opacity animados (2 keyframes lineares cada).
const FIXTURE = path.join(__dirname, 'fixtures', 'sequencia-exportada.prproj');
const SEQ = '29d4de9d-6f6f-40ed-8c8d-6427b40e35b3';
const CLIP4 = { trackIndex: 0, clipIndex: 4, startTicks: '35538472569600', endTicks: '35970731596800' };
const NEW_ID = 'aaaaaaaa-1111-4222-8333-444444444444';
const CURVE = [0.9, 0, 0.1, 1];

test('build: grava a curva nas propriedades animadas do Transform e deixa só o clipe na cópia', () => {
  const xml = helper.load(FIXTURE);
  const r = ow.build(xml, { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo 1201-160000' });
  assert.deepStrictEqual(r.curved.map(c => c.name), ['Position', 'Scale', 'Opacity']);
  assert.ok(r.curved.every(c => c.effect === 'AE.ADBE Geometry2' && c.keys === 2));
  assert.ok(!r.xml.includes(SEQ), 'o id antigo some');
  const map = helper.objects(r.xml);
  // Cada trilha mantém a posição; só a do clipe tem algo, e só ele.
  assert.deepStrictEqual(ow.tracks(map, NEW_ID, 'video').map(t => t.items.length), [1, 0, 0]);
  assert.deepStrictEqual(ow.tracks(map, NEW_ID, 'audio').map(t => t.items.length), [0, 0, 0, 0]);
  const item = ow.findItem(map, NEW_ID, Object.assign({ kind: 'video' }, CLIP4, { clipIndex: 0 }));
  assert.ok(item);
  // Nome novo na sequência, no MasterClip e no item do projeto.
  const named = [...map.values()].filter(o => o.text.includes('<Name>Fluss Modelo 1201-160000</Name>')).map(o => o.tag).sort();
  assert.deepStrictEqual(named, ['ClipProjectItem', 'MasterClip', 'Sequence']);
  // Keyframes: mesmos tempos e valores, agora Bézier (5) com a influência da curva.
  // (Busca pelo tempo do clipe 4.)
  const opacity = [...map.values()].find(o => o.tag === 'VideoComponentParam' && /<Name>Opacity<\/Name>/.test(o.text) && o.text.includes('914579582716800,100.'));
  const keys = helper.field(opacity.text, 'Keyframes').split(';').filter(Boolean).map(k => k.split(','));
  assert.deepStrictEqual(keys.map(k => [k[0], Number(k[1]), k[2]]), [['914456685542400', 0, '5'], ['914579582716800', 100, '5']]);
  assert.strictEqual(Number(keys[0][7]), 0.9);
});

test('build: cópia enxuta (vínculos de clipes removidos, pastas com itens não usados, refs em texto e numeração local)', () => {
  let xml = helper.load(FIXTURE);
  const map0 = helper.objects(xml);
  const v1 = ow.tracks(map0, SEQ, 'video')[0].items;
  const kept = v1[4], gone = v1[0];
  const big = 'x'.repeat(200000);
  const obj = (tag, id, body) => `\n\t<${tag} ObjectUID="${id}" ClassID="00000000-0000-0000-0000-000000000000" Version="1">\n${body}\n\t</${tag}>\n`;
  const PESO = '11111111-0000-4000-8000-00000000aaaa', CPI = '11111111-0000-4000-8000-00000000bbbb', BIN = '11111111-0000-4000-8000-00000000cccc';
  const LINK_OK = '11111111-0000-4000-8000-00000000dddd', LINK_GONE = '11111111-0000-4000-8000-00000000eeee';
  const linkBody = ids => `\t\t<TrackItemGroup Version="1">\n\t\t\t<TrackItems Version="1">\n${ids.map((id, i) => `\t\t\t\t<TrackItem Index="${i}" ObjectRef="${id}"/>`).join('\n')}\n\t\t\t</TrackItems>\n\t\t</TrackItemGroup>`;
  xml = xml.replace(/\n<\/PremiereData>/, obj('MasterClip', PESO, `\t\t<Name>Peso</Name>\n\t\t<Data>${big}</Data>`)
    + obj('ClipProjectItem', CPI, `\t\t<ProjectItem Version="1">\n\t\t\t<Name>Peso</Name>\n\t\t</ProjectItem>\n\t\t<MasterClip ObjectURef="${PESO}"/>`)
    + obj('BinProjectItem', BIN, `\t\t<ProjectItem Version="1">\n\t\t\t<Name>Outra pasta</Name>\n\t\t</ProjectItem>\n\t\t<ProjectItemContainer Version="1">\n\t\t\t<Items Version="1">\n\t\t\t\t<Item Index="0" ObjectURef="${CPI}"/>\n\t\t\t</Items>\n\t\t</ProjectItemContainer>`)
    + obj('Link', LINK_OK, linkBody([kept])) + obj('Link', LINK_GONE, linkBody([kept, gone])) + '\n</PremiereData>');
  // Pasta raiz com a pasta nova; sequência com os dois vínculos e um texto com XML escapado que cita o MasterClip.
  xml = xml.replace(/(<Item Index="1" ObjectURef="de5e92ac-23b6-4c1e-aa55-e329dc47d24f"\/>)/, `$1\n\t\t\t\t<Item Index="2" ObjectURef="${BIN}"/>`);
  xml = xml.replace(/(<LinkContainer Version="1">)/, `$1\n\t\t\t\t<Links Version="1">\n\t\t\t\t\t<Link Index="0" ObjectURef="${LINK_GONE}"/>\n\t\t\t\t\t<Link Index="1" ObjectURef="${LINK_OK}"/>\n\t\t\t\t</Links>`);
  xml = xml.replace(/(<Name>Sequence 02<\/Name>)/, `$1\n\t\t<Preset>&lt;Clip ObjectURef="${PESO}"/&gt;</Preset>`);
  const r = ow.build(xml, { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo x' });
  const map = helper.objects(r.xml);
  assert.ok(!map.has(PESO) && !map.has(CPI) && !map.has(BIN), 'pasta e item não usados saem');
  assert.ok(!map.has(LINK_GONE) && map.has(LINK_OK), 'só o vínculo de clipes mantidos fica');
  assert.match(map.get(NEW_ID).text, /<Link Index="0" ObjectURef="11111111-0000-4000-8000-00000000dddd"\/>/);
  assert.ok(!map.has(gone), 'o clipe tirado da trilha sai do arquivo');
  const root = [...map.values()].find(o => o.tag === 'RootProjectItem');
  assert.deepStrictEqual([...root.text.matchAll(/<Item Index="(\d+)"/g)].map(m => m[1]), ['0', '1']);
  assert.ok(r.xml.length < 1000000 && r.xml.length < xml.length - 200000);
  // Numeração local: um ObjectRef dentro de bloco com ObjectID próprio não é um objeto do arquivo.
  assert.deepStrictEqual(helper.refs('<A><B ObjectRef="7"/><C>&lt;D ObjectRef="8"/&gt;</C></A>'), ['7']);
});

test('planReplace: clipe sem arquivo (camada de ajuste) é recusado antes de exportar', () => {
  const read = videoRead({ mediaPath: '', mediaName: 'Adjustment Layer', linked: [] });
  assert.throws(() => planReplace(read, CURVE, { name: 'x' }), e => e.code === 'FLUSS_REPLACE_SYNTHETIC' && /Adjustment Layer/.test(e.message));
  assert.doesNotThrow(() => planReplace(videoRead({ mediaPath: 'E:\\a.mp4', linked: [] }), CURVE, { name: 'x' }));
});

test('planReplace: sequência aninhada é recusada antes de exportar (a importação duplicaria as aninhadas)', () => {
  const read = videoRead({ mediaPath: '', mediaName: 'Sequência aninhada 18', mediaIsSequence: true, linked: [] });
  assert.throws(() => planReplace(read, CURVE, { name: 'x' }), e => e.code === 'FLUSS_REPLACE_NESTED' && /Sequência aninhada 18/.test(e.message));
});

test('build: a cópia sai sem transições (das outras trilhas, dos vizinhos e do próprio clipe)', () => {
  let xml = helper.load(FIXTURE);
  const v1 = ow.tracks(helper.objects(xml), SEQ, 'video')[0].items;
  const transition = id => `\n\t<VideoTransitionTrackItem ObjectID="${id}" ClassID="00000000-0000-0000-0000-000000000000" Version="6">\n\t\t<Alignment>0</Alignment>\n\t</VideoTransitionTrackItem>`;
  xml = xml.replace(/\n<\/PremiereData>/, transition('9001') + transition('9002') + '\n</PremiereData>');
  // O clipe 4 tem uma transição na saída, listada na trilha V1; a trilha V2 (sem clipes a manter) tem outra.
  xml = xml.replace(new RegExp(`(\\n\\t<VideoClipTrackItem ObjectID="${v1[4]}"[\\s\\S]*?)(\\n\\t*<SubClip ObjectRef="\\d+"/>)`), '$1$2\n\t\t\t<TailTransition ObjectRef="9001"/>');
  let n = 0;
  xml = xml.replace(/(<TransitionItems Version="\d+">)/g, (m) => {
    const id = ['9001', '9002'][n++];
    return id ? `${m}\n\t\t\t\t<TrackItems Version="1">\n\t\t\t\t\t<TrackItem Index="0" ObjectRef="${id}"/>\n\t\t\t\t</TrackItems>` : m;
  });
  assert.strictEqual(n >= 2, true, 'o projeto de teste tem listas de transições');
  // A lista de transições não conta como clipe.
  assert.deepStrictEqual(ow.tracks(helper.objects(xml), SEQ, 'video')[0].items, v1);
  const r = ow.build(xml, { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo x' });
  assert.strictEqual(r.transitions, 2);
  assert.ok(!/TransitionTrackItem|Transition ObjectRef/.test(r.xml), 'nenhuma transição nem apontamento para uma');
  assert.ok(!/<TransitionItems Version="\d+">\s*<TrackItems/.test(r.xml));
  assert.deepStrictEqual(ow.tracks(helper.objects(r.xml), NEW_ID, 'video').map(t => t.items.length), [1, 0, 0]);
});

test('build: compactar põe a trilha do clipe como a primeira e tira as outras', () => {
  const r = ow.build(helper.load(FIXTURE), { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo x', compact: true });
  const map = helper.objects(r.xml);
  assert.deepStrictEqual(ow.tracks(map, NEW_ID, 'video').map(t => t.items.length), [1]);
  assert.deepStrictEqual(ow.tracks(map, NEW_ID, 'audio'), []);
});

test('build: recusa clipe que não bate com a exportação ou sem keyframes', () => {
  const xml = helper.load(FIXTURE);
  assert.throws(() => ow.build(xml, { sequenceId: SEQ, video: Object.assign({}, CLIP4, { startTicks: '1' }) }, CURVE, { newId: NEW_ID, name: 'x' }), /Não achei o clipe/);
  assert.throws(() => ow.build(xml, { sequenceId: SEQ, video: { trackIndex: 0, clipIndex: 0, startTicks: '23647111488000', endTicks: '29012208825600' } }, CURVE, { newId: NEW_ID, name: 'x' }), /não tem keyframes/);
});

test('build com only: só a propriedade escolhida muda; as outras ficam exatamente como foram exportadas', () => {
  const xml = helper.load(FIXTURE);
  const SCALE = 'video|AE.ADBE Geometry2#1|3';
  const r = ow.build(xml, { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo x', only: [SCALE] });
  assert.deepStrictEqual(r.curved.map(c => [c.id, c.name]), [[SCALE, 'Scale']]);
  // Keyframes do próprio clipe 4 (o arquivo ainda guarda objetos dos outros clipes, que saem das trilhas).
  const before = ow.itemKeyframes(helper.objects(xml), ow.findItem(helper.objects(xml), SEQ, Object.assign({ kind: 'video' }, CLIP4)).item);
  const m2 = helper.objects(r.xml);
  const after = ow.itemKeyframes(m2, ow.findItem(m2, NEW_ID, Object.assign({ kind: 'video' }, CLIP4, { clipIndex: 0 })).item);
  assert.deepStrictEqual(Object.keys(after).sort(), Object.keys(before).sort());
  // Position (1) e Opacity (8): texto idêntico ao original, com as alças que tinham.
  assert.strictEqual(after['video|AE.ADBE Geometry2#1|1'], before['video|AE.ADBE Geometry2#1|1']);
  assert.strictEqual(after['video|AE.ADBE Geometry2#1|8'], before['video|AE.ADBE Geometry2#1|8']);
  // Scale (3): Bézier com a curva, mesmos tempos e valores.
  assert.match(before[SCALE], /^914456685542400,70\.,0,/);
  assert.match(after[SCALE], /^914456685542400,70\.,5,0,/);
  // Propriedade que não existe (ou sem keyframes) na cópia: recusa, nada muda.
  assert.throws(() => ow.build(xml, { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'x', only: ['video|AE.ADBE Geometry2#1|5'] }), /não tem a propriedade escolhida/);
});

test('animatedProperties, chosenProperties e planReplace com parte das propriedades', () => {
  const r = videoRead({ linked: [] });
  r.components[1].params.push({ index: 2, name: 'Rotation', timeVarying: true, keys: [{ ticks: String(10 * S), value: 0 }, { ticks: String(11 * S), value: 90 }] });
  assert.deepStrictEqual(require('../src/target-plan.cjs').animatedProperties(r).map(p => [p.id, p.label]),
    [['video|AE.ADBE Geometry2#1|1', 'Transform › Opacity'], ['video|AE.ADBE Geometry2#1|2', 'Transform › Rotation']]);
  const { chosenProperties } = require('../src/target-plan.cjs');
  assert.strictEqual(chosenProperties(r, null), null);
  assert.strictEqual(chosenProperties(r, ['video|AE.ADBE Geometry2#1|1', 'video|AE.ADBE Geometry2#1|2']), null, 'todas = sem restrição');
  assert.deepStrictEqual(chosenProperties(r, ['video|AE.ADBE Geometry2#1|2']).map(p => p.label), ['Transform › Rotation']);
  assert.throws(() => chosenProperties(r, ['video|outro#1|0']), /não existem neste clipe/);
  const p = planReplace(r, CURVE, { only: ['video|AE.ADBE Geometry2#1|2'] });
  assert.deepStrictEqual(p.only, ['video|AE.ADBE Geometry2#1|2']);
  assert.match(p.label, /Transform › Rotation · as outras 1 ficam como estão/);
  assert.strictEqual(planReplace(r, CURVE).only, null);
  // Só Motion animado (sem efeito nativo): com todas, Colar atributos; com parte, Substituir.
  const intrinsic = videoRead({ linked: [], components: [{ effect: 'motion', matchName: 'AE.ADBE Motion', name: 'Motion', params: [
    { index: 0, name: 'Position', timeVarying: true, keys: [{ ticks: '0', value: [0.5, 0.5] }, { ticks: String(S), value: [0.6, 0.5] }] },
    { index: 1, name: 'Scale', timeVarying: true, keys: [{ ticks: '0', value: 100 }, { ticks: String(S), value: 120 }] }] }] });
  assert.strictEqual(needsReplace(intrinsic), false);
  assert.strictEqual(needsReplace(intrinsic, ['video|AE.ADBE Motion#1|1']), true);
  // Clipe só de áudio com parte das propriedades: Substituir no áudio.
  const audio = audioRead({ trackIndex: 2, linked: [], components: [{ effect: 'volume', matchName: 'Internal Volume Stereo', name: 'Volume', params: [
    { index: 0, name: 'Bypass', timeVarying: false, value: false },
    { index: 1, name: 'Level', timeVarying: true, keys: [{ ticks: '0', value: 0.1 }, { ticks: String(S), value: 0.5 }] }] },
    { effect: 'channelVolume', matchName: 'Internal Channel Volume Stereo', name: 'Channel Volume', params: [
    { index: 0, name: 'Left', timeVarying: true, keys: [{ ticks: '0', value: 0.1 }, { ticks: String(S), value: 0.5 }] }] }] });
  assert.strictEqual(needsReplace(audio, ['audio|Internal Volume Stereo#1|1']), true);
  const pa = planReplace(audio, CURVE, { only: ['audio|Internal Volume Stereo#1|1'] });
  assert.deepStrictEqual(pa.items.map(i => i.kind), ['audio']);
  assert.strictEqual(pa.target.video, null);
});

test('findItem: clipe no início da sequência (o Premiere não grava <Start>0</Start>)', () => {
  const xml = helper.load(FIXTURE).replace('<Start>35538472569600</Start>', '');
  const item = ow.findItem(helper.objects(xml), SEQ, Object.assign({ kind: 'video' }, CLIP4, { startTicks: '0' }));
  assert.ok(item && item.item.tag === 'VideoClipTrackItem');
});

test('parseKeys: só keyframes lineares ou Bézier, numéricos ou ponto', () => {
  assert.deepStrictEqual(ow.parseKeys('1,0.,0,0,0,0.1,0,0.1;2,5.,0,0,0,0.1,0,0.1;'), { kind: 'scalar', keys: [{ ticks: '1', value: 0 }, { ticks: '2', value: 5 }] });
  assert.strictEqual(ow.parseKeys('1,0.5:0.5,5,0;2,0.1:0.2,5,0;').kind, 'point');
  assert.strictEqual(ow.parseKeys('1,0.,4,0;2,1.,4,0;'), null, 'manter (menus, caixas)');
  assert.strictEqual(ow.parseKeys('1,true,0,0;2,false,0,0;'), null);
  assert.strictEqual(ow.parseKeys('1,0.,0,0;'), null, 'um keyframe só');
});

// Leituras no formato do ExtendScript (describeClip).
const S = 254016000000;
const transform = (opacityKeys = [[10, 0], [11, 100]]) => ({
  native: true, matchName: 'AE.ADBE Geometry2', name: 'Transform',
  params: [
    { index: 0, name: 'Anchor Point', timeVarying: false },
    { index: 1, name: 'Opacity', timeVarying: true, keys: opacityKeys.map(([s, v]) => ({ ticks: String(s * S), value: v })) }
  ]
});
const opacityFx = { effect: 'opacity', matchName: 'AE.ADBE Opacity', name: 'Opacity', params: [{ index: 0, name: 'Opacity', timeVarying: false, value: 100 }] };
const videoRead = (extra = {}) => Object.assign({
  kind: 'video', sequence: 'Seq', sequenceId: 'seq-1', clip: 'a.mp4', nodeId: 'v1', trackIndex: 1, clipIndex: 3,
  inTicks: String(10 * S), outTicks: String(12 * S), startTicks: String(100 * S), endTicks: String(102 * S),
  mediaId: 'm1', mediaIsSequence: false, components: [opacityFx, transform()],
  linked: [{ kind: 'audio', nodeId: 'a1', trackIndex: 2, clipIndex: 0, startTicks: String(99 * S), endTicks: String(102 * S) }]
}, extra);
const audioRead = (extra = {}) => Object.assign({
  kind: 'audio', clip: 'a.mp4', nodeId: 'a1', trackIndex: 2, clipIndex: 0, inTicks: '0', outTicks: String(3 * S),
  startTicks: String(99 * S), endTicks: String(102 * S), mediaId: 'm1', mediaIsSequence: false,
  components: [{ effect: 'volume', matchName: 'Internal Volume Stereo', name: 'Volume', params: [{ index: 0, name: 'Level', timeVarying: false, value: 1 }] }],
  linked: [{ kind: 'video', nodeId: 'v1' }]
}, extra);

test('needsReplace e planReplace: efeito nativo animado, com o áudio vinculado junto', () => {
  assert.strictEqual(needsReplace(videoRead()), true);
  assert.strictEqual(needsReplace(videoRead({ components: [opacityFx] })), false);
  assert.strictEqual(needsReplace(Object.assign(audioRead(), { components: [transform()] })), false, 'só vídeo');
  const p = planReplace(videoRead(), [0.5, 0, 0.5, 1], { name: 'Fluss Modelo 1' });
  assert.deepStrictEqual(p.items.map(i => [i.kind, i.trackIndex, i.nodeId]), [['video', 1, 'v1'], ['audio', 2, 'a1']]);
  assert.strictEqual(p.startTicks, String(99 * S), 'a agulha vai para o começo do par');
  assert.match(p.label, /Transform › Opacity/);
  assert.match(describe(videoRead()).label, /substitui o clipe/);
  const two = videoRead({ linked: videoRead().linked.concat([{ kind: 'audio', nodeId: 'a2', trackIndex: 3, clipIndex: 0 }]) });
  assert.throws(() => planReplace(two, [0.5, 0, 0.5, 1]), /mais de um clipe de áudio/);
});

test('verifyReplaceSource e verifyReplace: mesma mídia, trecho, efeitos, keyframes e vínculo', () => {
  const before = Object.assign(videoRead(), { audio: audioRead() });
  // A cópia importada fica em outra sequência, no mesmo tempo, com ids novos.
  const source = Object.assign(videoRead({ nodeId: 'sv' }), { audio: audioRead({ nodeId: 'sa' }) });
  assert.deepStrictEqual(verifyReplaceSource(before, source), { ok: true, problems: [] });
  const after = Object.assign(videoRead({ nodeId: 'v9', linked: [{ kind: 'audio', nodeId: 'a9' }] }), { audio: audioRead({ nodeId: 'a9' }) });
  assert.deepStrictEqual(verifyReplace(before, after), { ok: true, problems: [] });

  const bad = (v, a) => verifyReplace(before, Object.assign(videoRead(Object.assign({ nodeId: 'v9', linked: [{ kind: 'audio', nodeId: 'a9' }] }, v)), { audio: audioRead(Object.assign({ nodeId: 'a9' }, a)) })).problems.join(' ');
  assert.match(bad({ mediaIsSequence: true }), /aninhada/);
  assert.match(bad({ mediaId: 'm2' }), /mídia/);
  // O mesmo arquivo em outro item do projeto (importado duas vezes) é a mesma mídia; outro arquivo, ou sem arquivo, não.
  const withPath = (id, file) => ({ mediaId: id, mediaPath: file });
  const A = 'E:\\Fotos\\a.png', B = 'E:\\Fotos\\b.png';
  const beforeP = Object.assign(videoRead(withPath('m1', A)), { audio: audioRead(withPath('m1', A)) });
  const srcP = (v, a) => verifyReplaceSource(beforeP, Object.assign(videoRead(Object.assign({ nodeId: 'sv' }, v)), { audio: audioRead(Object.assign({ nodeId: 'sa' }, a)) }));
  assert.deepStrictEqual(srcP(withPath('m2', 'e:/fotos/A.PNG'), withPath('m2', A)), { ok: true, problems: [] });
  assert.match(srcP(withPath('m2', B), withPath('m1', A)).problems.join(' '), /mídia não é a mesma \(b\.png em vez de a\.png\)/);
  assert.match(srcP(withPath('m2', ''), withPath('m1', A)).problems.join(' '), /sem arquivo em vez de a\.png/);
  // Camada de ajuste / cor sólida (sem arquivo): o item novo da importação é outro, mesmo com o mesmo nome.
  const adj = (id, name) => ({ mediaId: id, mediaPath: '', mediaName: name });
  const beforeA = Object.assign(videoRead(adj('m1', 'Adjustment Layer')), { audio: audioRead(adj('m1', 'Adjustment Layer')) });
  const srcA = (v, a) => verifyReplaceSource(beforeA, Object.assign(videoRead(Object.assign({ nodeId: 'sv' }, v)), { audio: audioRead(Object.assign({ nodeId: 'sa' }, a)) }));
  assert.match(srcA(adj('m7', 'Adjustment Layer'), adj('m1', 'Adjustment Layer')).problems.join(' '), /mídia não é a mesma/);
  assert.match(bad({ startTicks: '0' }), /lugar/);
  assert.match(bad({ components: [opacityFx, transform(), transform()] }), /efeitos não ficaram/);
  assert.match(bad({ components: [opacityFx, transform([[10, 0], [11, 50]])] }), /vale 50/);
  assert.match(bad({ linked: [] }), /vinculados/);
  assert.match(bad({}, { inTicks: '5' }), /trecho/);
});

// ---------- Fluxo do painel com o Premiere simulado ----------
// Alvo: o clipe 4 da exportação de teste, como o ExtendScript o leria (Transform animado, sem áudio).
const ROOT = path.join(__dirname, '..');
function clip4Read(nodeId = 'n4') {
  return {
    kind: 'video', sequence: 'Sequence 02', sequenceId: SEQ, clip: 'photo-pic2.png', nodeId, trackIndex: 0, clipIndex: 4,
    inTicks: '914456685542400', outTicks: '914888944569600', startTicks: CLIP4.startTicks, endTicks: CLIP4.endTicks,
    mediaId: 'm-photo', mediaIsSequence: false, linked: [],
    components: [opacityFx, transform([[914456685542400 / S, 0], [914579582716800 / S, 100]])]
  };
}
function simulateReplace({ copyFails = [], pasteGoesToProject = false, pasteIgnored = false, tamper = false, expectOnly = null, makeRead = clip4Read, selection = 'all', undoFails = false, settings = null, qeUndo = true, importEmpty = 0, ctiCheck = true } = {}) {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-'));
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-root-'));
  for (const d of ['src', 'cep', 'jsx']) fs.cpSync(path.join(ROOT, d), path.join(fakeRoot, d), { recursive: true });
  fs.mkdirSync(path.join(fakeRoot, 'template'));
  fs.writeFileSync(path.join(fakeRoot, 'template', 'FlussModelo.prproj'), zlib.gzipSync('<x/>'));
  const log = [], copyQueue = copyFails.slice(), imports = [];
  let emptyLeft = importEmpty;
  if (settings) { fs.mkdirSync(path.join(appData, 'Fluss'), { recursive: true }); fs.writeFileSync(path.join(appData, 'Fluss', 'settings.json'), JSON.stringify(settings)); }
  let current = makeRead(), sequences = 10, pasted = false, targeting = null, cti = '0';
  // Effect Controls simulado: `selection` é a posição (no Transform) da propriedade selecionada; colar a seleção
  // acrescenta keyframes nela, e Undo volta.
  let undo = 5, probePasted = false;
  const probeParts = () => [{ kind: 'video', nodeId: current.nodeId, inTicks: current.inTicks, startTicks: current.startTicks, endTicks: current.endTicks,
    components: current.components.map((c, ci) => ({ matchName: c.matchName, params: c.params.map((p, pi) => {
      if (!p.timeVarying) return null;
      const t = p.keys.map(k => k.ticks);
      return probePasted && (selection === 'all' || (ci === 1 && pi === selection)) ? t.concat(['999']) : t;
    }) })) }];
  const api = {
    read: () => current,
    readClip: r => { log.push('read ' + r.items.map(i => i.nodeId).join('+')); return Object.assign({}, current, { activeSequenceId: SEQ }); },
    exportSequence: r => { log.push('export'); assert.strictEqual(r.sequenceId, SEQ); fs.copyFileSync(FIXTURE, r.file); return { ms: 60 }; },
    importSource: r => {
      log.push('import');
      imports.push({ file: path.basename(r.file), id: r.sequenceId });
      const saved = helper.load(r.file);
      if (emptyLeft > 0) { emptyLeft--; return { error: 'A sequência auxiliar não foi importada (0 novas).', code: 'FLUSS_IMPORT_EMPTY', fn: 'importSource', line: 312 }; }
      assert.ok(saved.includes(`<Sequence ObjectUID="${r.sequenceId}"`) && !saved.includes(SEQ));
      assert.deepStrictEqual(r.items, [{ kind: 'video', trackIndex: 0 }]);
      // A cópia exportada só tem o clipe 4, e com a curva (Bézier).
      const map = helper.objects(saved);
      assert.deepStrictEqual(ow.tracks(map, r.sequenceId, 'video').map(t => t.items.length), [1, 0, 0]);
      const kf = ow.itemKeyframes(map, ow.findItem(map, r.sequenceId, Object.assign({ kind: 'video' }, CLIP4, { clipIndex: 0 })).item);
      if (expectOnly === 'position') {
        assert.match(kf['video|AE.ADBE Geometry2#1|8'], /^914456685542400,0\.,0,/, 'Opacity fica como estava');
        assert.match(kf['video|AE.ADBE Geometry2#1|1'], /^914456685542400,0\.5:1\.09259259700775\d*,5,0,/, 'Position recebe a curva');
      } else assert.match(kf['video|AE.ADBE Geometry2#1|8'], /^914456685542400,0\.,5,0,/);
      return Object.assign(makeRead('s1'), { sequenceId: 'seq-source', clipIndex: 0, sourceItems: [{ kind: 'video', nodeId: 's1' }] });
    },
    toTarget: r => { log.push('select ' + r.items.map(i => i.nodeId).join('+')); return { sequenceId: r.sequenceId }; },
    preparePaste: r => {
      log.push('prepare ' + r.items.map(i => i.kind + i.trackIndex).join('+') + ' @' + r.startTicks);
      // A detecção já devolveu a agulha: o que fica guardado é a agulha original.
      if (ctiCheck) assert.strictEqual(cti, '0', 'a agulha voltou antes do Colar');
      targeting = 'so V1'; cti = r.startTicks;
      return { sequenceId: SEQ, saved: { video: [true, true, false], audio: [true], cti: '123' }, sequences };
    },
    pasteState: () => pasted
      ? { replaced: 1, sequences, items: [{ kind: 'video', nodeId: 'n9', trackIndex: 0, clipIndex: 4 }] }
      : { replaced: 0, sequences, items: [{ kind: 'video', nodeId: 'n4', trackIndex: 0, clipIndex: 4 }] },
    restorePaste: r => { log.push('restore ' + (r.items || []).map(i => i.nodeId).join('+')); targeting = r.saved.video.join(','); cti = r.saved.cti; return { restored: true }; },
    select: r => { log.push('select ' + (r.items || []).map(i => i.nodeId).join('+')); return { selected: 1 }; },
    probeState: r => {
      if (r.undo && !qeUndo) return { parts: probeParts(), undo, cti, activeSequenceId: SEQ, undoUnsupported: true };
      if (r.undo && probePasted && !undoFails) { probePasted = false; undo -= 2; }
      const ctiBefore = cti;
      if (r.setCti) cti = r.setCti; return { parts: r.skipParts ? [] : probeParts(), undo, cti, ctiBefore, activeSequenceId: SEQ }; },
    warmup: () => ({ waiting: true }),
    // Agendador do pré-aquecimento: projeto aberto, agulha parada.
    poll: () => ({ path: 'C:/Projetos/edicao.prproj', sequence: SEQ, position: '0' })
  };
  const window = { CustomEvent: class {}, dispatchEvent() {}, __adobe_cep__: {
    getSystemPath: () => fakeRoot,
    evalScript: (code, cb) => {
      const m = /^Fluss\.(\w+)\(([\s\S]*)\)$/.exec(code);
      if (!m) return setImmediate(() => cb('C:/Projetos/edicao.prproj'));
      const args = m[2] ? JSON.parse('[' + m[2] + ']') : [];
      setImmediate(() => cb(JSON.stringify(api[m[1]](...args))));
    } } };
  const proc = Object.create(process, { env: { value: Object.assign({}, process.env, { APPDATA: appData }) }, platform: { value: 'win32' } });
  const fakeRequire = id => id === 'child_process' ? { spawn: () => {
    const EventEmitter = require('node:events');
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdout.setEncoding = () => {};
    child.stdin = { write(line) {
      const q = JSON.parse(line);
      // Tempo sem uso (agendador do pré-aquecimento): fora do registro.
      if (q.action === 'idle') { setImmediate(() => child.stdout.emit('data', '{"ok":true,"idleMs":0}\n')); return; }
      log.push('keys ' + q.action);
      let reply = '{"ok":true}';
      if (q.action === 'copy') {
        assert.strictEqual(q.expect, 'photo-pic2.png');
        const reason = copyQueue.shift();
        if (reason) reply = JSON.stringify({ ok: false, reason });
      }
      if (q.action === 'pasteclip') {
        if (pasteGoesToProject) sequences++;
        else if (!pasteIgnored) { pasted = true; current = makeRead('n9'); if (tamper) current.components[1].params[1].keys[1].value = 50; }
      }
      if (q.action === 'undo' && pasteGoesToProject) sequences--;
      if (q.action === 'menufind') reply = '{"ok":true,"id":32599}';
      if (q.action === 'menu') {
        log.push('menu ' + q.ids.join(','));
        if (q.ids.includes(57637) && selection !== null) { probePasted = true; undo += 2; }
        if (q.ids.includes(57643) && probePasted && !undoFails) { probePasted = false; undo -= 2; }
      }
      setImmediate(() => child.stdout.emit('data', reply + '\n'));
    }, end() {} };
    child.kill = () => child.emit('exit');
    return child;
  } } : require(id);
  vm.runInNewContext(fs.readFileSync(path.join(fakeRoot, 'cep', 'host.js'), 'utf8'), { window, require: fakeRequire, process: proc, setImmediate, setTimeout, clearTimeout, setInterval, clearInterval, location: {} });
  const cleanup = () => { fs.rmSync(appData, { recursive: true, force: true }); fs.rmSync(fakeRoot, { recursive: true, force: true }); };
  return { host: window.FlussHost, log, imports, cleanup, state: () => ({ targeting, cti }), helperDir: path.join(appData, 'Fluss', 'helpers') };
}

test('relatórios 05/12: importação vazia do Substituir tenta de novo com arquivo e id novos, e a sessão segue nesse arquivo', async () => {
  const s = simulateReplace({ importEmpty: 1, ctiCheck: false });
  const r = await (await s.host.apply({ bezier: CURVE })).check;
  assert.ok(r.ok, r.message);
  assert.strictEqual(s.imports.length, 2);
  assert.strictEqual(s.imports[0].file, 'Fluss_Substituir_atual.prproj');
  assert.match(s.imports[1].file, /^Fluss_Substituir_\d{4}-\d{6}-\d+\.prproj$/);
  assert.notStrictEqual(s.imports[1].id, s.imports[0].id);
  assert.match(s.imports[1].id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  // Próxima aplicação: direto nesse arquivo (uma importação só), com um id novo. Reimportar o mesmo caminho leva
  // ~150 ms; um arquivo novo a cada aplicação pagava ~3,4 s em todas (até a 0.5.4).
  // (o simulador não serve para duas colagens seguidas: daqui só interessa o que foi importado)
  const r2 = await s.host.apply({ bezier: CURVE });
  if (r2.check) await r2.check;
  assert.strictEqual(s.imports.length, 3);
  assert.strictEqual(s.imports[2].file, s.imports[1].file);
  assert.notStrictEqual(s.imports[2].id, s.imports[1].id);
  assert.ok(fs.existsSync(path.join(s.helperDir, s.imports[2].file)));
  s.cleanup();
});

test('relatórios 05/12: duas importações vazias seguidas ainda falham com o código de sempre', async () => {
  const s = simulateReplace({ importEmpty: 2 });
  const r = await s.host.apply({ bezier: CURVE });
  const fin = r.check ? await r.check : r;
  assert.ok(!fin.ok);
  assert.strictEqual(s.imports.length, 2);
  assert.match(fin.message, /não foi importada/);
  s.cleanup();
});

test('deteccao: sem desfazer pelo QE, desfaz pelo menu Edit › Undo e segue', async () => {
  const s = simulateReplace({ qeUndo: false });
  const r = await (await s.host.apply({ bezier: CURVE })).check;
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(s.log.slice(0, 6), ['keys ping', 'keys menufind', 'keys menu', 'menu 32599,57634,57637', 'keys menu', 'menu 57643']);
  s.cleanup();
});

test('painel: clipe com efeito nativo animado é substituído (Copiar da cópia, Ctrl+V por cima) e o alvo volta', async () => {
  const s = simulateReplace();
  const first = await s.host.apply({ bezier: CURVE });
  assert.ok(first.ok && first.pending, first.message);
  const r = await first.check;
  assert.ok(r.ok, r.message);
  assert.match(r.message, /substituído[\s\S]*Ctrl\+Z/);
  assert.deepStrictEqual(s.log, ['keys ping', 'keys menufind', 'keys menu', 'menu 32599,57634,57637', 'read n4', 'export', 'import', 'keys copy', 'prepare video0 @' + CLIP4.startTicks, 'keys pasteclip', 'restore n9', 'read n9']);
  assert.deepStrictEqual(s.state(), { targeting: 'true,true,false', cti: '123' }, 'alvo de trilha e agulha voltam ao que eram');
  assert.deepStrictEqual(Array.from(r.measurement.stages, x => x.id), ['read_target', 'detect', 'plan', 'read_full', 'export', 'model_build', 'model_write', 'import_helper', 'verify_helper', 'copy', 'to_target', 'paste', 'read_result', 'verify_result']);
  assert.strictEqual(r.measurement.metadata.mode, 'replace');
  // A exportação da sua sequência não fica no disco; a fonte vai para o arquivo fixo do Substituir.
  assert.deepStrictEqual(fs.readdirSync(s.helperDir).sort(), ['Fluss_Substituir_atual.prproj']);
  s.cleanup();
});

// Leitura como a do Premiere real: Transform com 12 propriedades, Position (1) e Opacity (8) animadas.
function realRead(nodeId = 'n4') {
  const r = clip4Read(nodeId);
  const params = Array.from({ length: 12 }, (_, i) => ({ index: i, name: 'p' + i, timeVarying: false }));
  params[1] = { index: 1, name: 'Position', timeVarying: true, keys: [{ ticks: '914456685542400', value: [0.5, 1.09259259700775] }, { ticks: '914579582716800', value: [0.5, 0.5] }] };
  params[8] = { index: 8, name: 'Opacity', timeVarying: true, keys: [{ ticks: '914456685542400', value: 0 }, { ticks: '914579582716800', value: 100 }] };
  r.components[1] = { 'native': true, matchName: 'AE.ADBE Geometry2', name: 'Transform', params };
  return r;
}

test('painel: só a propriedade escolhida recebe a curva (getTarget lista as propriedades; apply leva only)', async () => {
  // Com a detecção desligada (settings.json), vale a escolha mandada pelo painel.
  const s = simulateReplace({ expectOnly: 'position', makeRead: realRead, settings: { detectSelection: false } });
  const all = await s.host.getTarget();
  assert.deepStrictEqual(all.properties.map(p => [p.id, p.label]), [['video|AE.ADBE Geometry2#1|1', 'Transform › Position'], ['video|AE.ADBE Geometry2#1|8', 'Transform › Opacity']]);
  const d = await s.host.getTarget({ only: ['video|AE.ADBE Geometry2#1|1'] });
  assert.match(d.label, /Position · as outras 1 ficam como estão/);
  const first = await s.host.apply({ bezier: CURVE, only: ['video|AE.ADBE Geometry2#1|1'] });
  assert.ok(first.check, first.message);
  const r = await first.check;
  assert.ok(r.ok, r.message);
  assert.match(r.message, /Curva aplicada em Transform › Position · /);
  assert.strictEqual(r.measurement.metadata.chosenProperties, 1);
  s.cleanup();
});

test('painel (Substituir): Copiar sem foco na timeline -> foco pelo menu e troca de sequência, reativa a cópia e copia de novo', async () => {
  const s = simulateReplace({ copyFails: ['nochange'] });
  const r = await (await s.host.apply({ bezier: CURVE })).check;
  assert.ok(r.ok, r.message);
  const i = s.log.indexOf('keys copy');
  assert.deepStrictEqual(s.log.slice(i, i + 5), ['keys copy', 'keys focus', 'select ', 'select s1', 'keys copy']);
  s.cleanup();
});

test('painel (Substituir): Colar fora da timeline é desfeito; Colar que não chega não muda nada', async () => {
  const s = simulateReplace({ pasteGoesToProject: true });
  const r = await s.host.apply({ bezier: CURVE });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /outro painel e foi desfeito/);
  assert.ok(s.log.includes('keys undo'));
  assert.deepStrictEqual(s.state(), { targeting: 'true,true,false', cti: '123' });
  s.cleanup();
  const t = simulateReplace({ pasteIgnored: true });
  const q = await t.host.apply({ bezier: CURVE });
  assert.strictEqual(q.ok, false);
  assert.match(q.message, /não chegou à timeline/);
  assert.ok(!t.log.includes('keys undo'));
  assert.deepStrictEqual(t.state(), { targeting: 'true,true,false', cti: '123' });
  t.cleanup();
});

test('painel (Substituir): se um keyframe mudar, a conferência avisa para usar Ctrl+Z', async () => {
  const s = simulateReplace({ tamper: true });
  const r = await (await s.host.apply({ bezier: CURVE })).check;
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /Ctrl\+Z[\s\S]*vale 50/);
  s.cleanup();
});

test('painel: a propriedade selecionada no Effect Controls recebe a curva, sem escolher nada no painel', async () => {
  // Position (posição 1 do Transform) selecionada; o painel não manda escolha (only = null).
  const s = simulateReplace({ expectOnly: 'position', makeRead: realRead, selection: 1 });
  const first = await s.host.apply({ bezier: CURVE });
  assert.ok(first.check, first.message);
  const r = await first.check;
  assert.ok(r.ok, r.message);
  assert.match(r.message, /Curva aplicada em Transform › Position \(seleção do Effect Controls\)/);
  assert.strictEqual(r.measurement.metadata.detected, 'keyframes');
  assert.strictEqual(r.measurement.metadata.detectedCount, 1);
  // Copiar e colar a seleção, desfazer, e só então o fluxo normal.
  assert.deepStrictEqual(s.log.slice(0, 4), ['keys ping', 'keys menufind', 'keys menu', 'menu 32599,57634,57637']);
  assert.deepStrictEqual(s.state(), { targeting: 'true,true,false', cti: '123' });
  s.cleanup();
});

test('painel: se a colagem da seleção não puder ser desfeita, para sem mexer em mais nada', async () => {
  const s = simulateReplace({ makeRead: realRead, selection: 1, undoFails: true });
  const r = await s.host.apply({ bezier: CURVE });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /não consegui desfazer[\s\S]*Ctrl\+Z/);
  assert.ok(!s.log.includes('export') && !s.log.includes('keys pasteclip'));
  s.cleanup();
});

test('painel: sem nada selecionado no Effect Controls, não aplica e avisa (nada muda)', async () => {
  const s = simulateReplace({ makeRead: realRead, selection: null });
  const r = await s.host.apply({ bezier: CURVE });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /Selecione no Effect Controls os keyframes/);
  assert.ok(!s.log.includes('export') && !s.log.includes('keys pasteclip') && !s.log.includes('keys copy'));
  assert.deepStrictEqual(s.state(), { targeting: null, cti: s.state().cti });
  s.cleanup();
});

test('build: Navy 07/12 (Premiere 27) — índice do clipe errado, acha pelos tempos; tempos inexistentes continuam recusados', () => {
  const xml = helper.load(FIXTURE);
  const r = ow.build(xml, { sequenceId: SEQ, video: { ...CLIP4, clipIndex: 2 } }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo 1201-160000' });
  assert.ok(r);
  assert.throws(() => ow.build(helper.load(FIXTURE), { sequenceId: SEQ, video: { ...CLIP4, clipIndex: 2, endTicks: '1' } }, CURVE, { newId: NEW_ID, name: 'x' }),
    e => e.code === 'FLUSS_EXPORT_CLIP_NOT_FOUND');
});

test('build: Felix 19/12 (projeto "1") — dado binário compartilhado (BinaryHash) volta à cópia quando o dono sai', () => {
  // O Premiere grava o conteúdo de cada BinaryHash uma vez só; os outros elementos vêm vazios. Na Sequence 02, o
  // conteúdo de vários está em clipes que saem da cópia. Sem ele, o Premiere não abre o arquivo (importSequences
  // responde true sem trazer nada: FLUSS_IMPORT_EMPTY).
  const RE = /<([\w.]+)((?:\s[^<>]*?)?\sBinaryHash="([^"]+)"[^<>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  const content = x => { const m = new Map(); for (const r of x.matchAll(RE)) if (r[4] !== '/>' && r[5].trim() && !m.has(r[3])) m.set(r[3], r[5]); return m; };
  const used = x => new Set([...x.matchAll(RE)].map(r => r[3]));
  const xml = helper.load(FIXTURE);
  const r = ow.build(xml, { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo 1219-120000' });
  assert.strictEqual(r.binaries, 5);
  const source = content(xml), copy = content(r.xml);
  for (const hash of used(r.xml)) {
    assert.ok(copy.has(hash), `hash ${hash} sem conteúdo na cópia`);
    assert.strictEqual(copy.get(hash), source.get(hash));
  }
  // Uma segunda passada não muda nada.
  const again = ow.build(xml, { sequenceId: SEQ, video: CLIP4 }, CURVE, { newId: NEW_ID, name: 'Fluss Modelo 1219-120000' });
  assert.strictEqual(again.xml, r.xml);
});
