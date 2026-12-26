'use strict';
// Clipe-modelo (helper-project), conferencias (target-plan) e o fluxo do painel (cep/host.js) com o Premiere simulado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { plan, verify, verifyHelper } = require('../src/target-plan.cjs');
const { buildPresetFile } = require('../src/preset-builder.cjs');
const helper = require('../src/helper-project.cjs');

const S = 254016000000;
const ROOT = path.join(__dirname, '..');
const B = [0.4, 0, 0.6, 1];

const motionParams = [
  ['Posição', [0.5, 0.5]], ['Escala', 100], ['Largura', 100], ['Uniforme', true], ['Rotação', 0], ['Ancoragem', [0.5, 0.5]],
  ['Anti-cintilação', 0], ['Corte esq.', 0], ['Corte sup.', 0], ['Corte dir.', 0], ['Corte inf.', 0]];
function targetRead({ scaleKeys = [[10, 100], [11, 140]], opacity = 80 } = {}) {
  return {
    sequence: 'Edição', sequenceId: 'seq-edit', clip: 'A001', nodeId: 'n1', trackIndex: 0, clipIndex: 0,
    inTicks: String(9 * S), outTicks: String(20 * S), startTicks: String(100 * S), endTicks: String(111 * S),
    components: [
      { effect: 'motion', matchName: 'AE.ADBE Motion', name: 'Movimento', params: motionParams.map(([name, value], index) => index === 1
        ? { index, name, value, timeVarying: true, keys: scaleKeys.map(([t, v]) => ({ ticks: String(t * S), value: v })) }
        : { index, name, value, timeVarying: false }) },
      { effect: 'opacity', matchName: 'AE.ADBE Opacity', name: 'Opacidade', params: [
        { index: 0, name: 'Opacidade', value: opacity, timeVarying: false }, { index: 1, name: 'Modo de mesclagem', value: 18, timeVarying: false }, { index: 2, name: 'Modo de mesclagem', value: 0, timeVarying: false }] }
    ]
  };
}

// Projeto-modelo sintetico: a estrutura de objetos do .prproj, com os efeitos reais (XML dos modelos de preset).
function templateProject() {
  const effects = ['motion', 'opacity'].map(effect => {
    const { xml } = buildPresetFile({ binName: 'x', presets: [{ name: 'm', effect, anchorInTicks: 0, anchorOutTicks: S,
      values: effect === 'motion' ? { 1: [0.5, 0.5], 3: 100, 4: true, 5: 0, 6: [0.5, 0.5], 7: 0, 8: 0, 9: 0, 10: 0, 11: 0 } : { 2: 18, 3: 0 },
      animated: { [effect === 'motion' ? 2 : 1]: { keys: [{ ticks: 0, value: 1 }, { ticks: S, value: 50 }], curves: B } } }] });
    return xml.split('\n').filter(l => l).join('\n');
  });
  const body = effects.map(x => {
    const m = /(\t<VideoFilterComponent[\s\S]*)\n<\/PremiereData>/.exec(x)[1];
    return m.replace(/ObjectID="(\d+)"/g, (a, n) => `ObjectID="${effects.indexOf(x) * 100 + Number(n) + 500}"`)
      .replace(/ObjectRef="(\d+)"/g, (a, n) => `ObjectRef="${effects.indexOf(x) * 100 + Number(n) + 500}"`);
  });
  const ids = body.map(b => /VideoFilterComponent ObjectID="(\d+)"/.exec(b)[1]);
  return `<?xml version="1.0" encoding="UTF-8"?>
<PremiereData Version="3">
\t<Project ObjectID="1" ClassID="62ad66dd-0dcd-42da-a660-6d8fbde94876" Version="45">
\t</Project>
\t<Sequence ObjectUID="11111111-2222-3333-4444-555555555555" ClassID="x" Version="1">
\t\t<Name>Fluss Modelo</Name>
\t\t<TrackGroups><TrackGroup ObjectRef="20"/></TrackGroups>
\t</Sequence>
\t<VideoTrackGroup ObjectID="20" ClassID="x" Version="1">
\t\t<Track ObjectURef="aaaa"/>
\t</VideoTrackGroup>
\t<VideoClipTrack ObjectUID="aaaa" ClassID="x" Version="1">
\t\t<TrackItems><TrackItem ObjectRef="30"/></TrackItems>
\t</VideoClipTrack>
\t<VideoClipTrackItem ObjectID="30" ClassID="x" Version="8">
\t\t<ClipTrackItem Version="8">
\t\t\t<ComponentOwner Version="1">
\t\t\t\t<Components ObjectRef="40"/>
\t\t\t</ComponentOwner>
\t\t\t<SubClip ObjectRef="50"/>
\t\t</ClipTrackItem>
\t</VideoClipTrackItem>
\t<VideoComponentChain ObjectID="40" ClassID="x" Version="3">
\t\t<ComponentChain Version="3">
\t\t\t<Components Version="1">
${ids.map((id, i) => `\t\t\t\t<Component Index="${i}" ObjectRef="${id}"/>`).join('\n')}
\t\t\t</Components>
\t\t</ComponentChain>
\t</VideoComponentChain>
\t<SubClip ObjectID="50" ClassID="x" Version="1">
\t\t<Clip ObjectRef="60"/>
\t\t<Name>Color Matte</Name>
\t</SubClip>
\t<VideoClip ObjectID="60" ClassID="x" Version="1">
\t\t<InPoint>5000</InPoint>
\t</VideoClip>
${body.join('\n')}
</PremiereData>
`;
}

test('projeto-modelo: acha a sequencia, o clipe, Motion, Opacity e o ponto de entrada', () => {
  const info = helper.inspect(templateProject());
  assert.strictEqual(info.sequenceId, '11111111-2222-3333-4444-555555555555');
  assert.strictEqual(info.inTicks, '5000');
  assert.strictEqual(info.components.motion.params.length, 11);
  assert.strictEqual(info.components.opacity.params.length, 3);
});

test('projeto-modelo sem a sequencia ou sem efeitos gravados e recusado', () => {
  assert.throws(() => helper.inspect(templateProject().replace('<Name>Fluss Modelo</Name>', '<Name>Outra</Name>')), /Fluss Modelo/);
  assert.throws(() => helper.inspect(templateProject().replace(/<Components ObjectRef="40"\/>/, '')), /não tem efeitos gravados/);
});

test('clipe-modelo recebe a curva com os keyframes deslocados para a midia dele e os valores do destino', () => {
  const p = plan(targetRead(), B, { includeStatic: true });
  const out = helper.prepare(templateProject(), p, 'Fluss Modelo 1129-1200');
  assert.match(out.xml, /<Name>Fluss Modelo 1129-1200<\/Name>/);
  assert.doesNotMatch(out.xml, /<Name>Fluss Modelo<\/Name>/);
  // Escala: 10 s e 11 s no destino (entrada em 9 s) -> 1 s e 2 s depois da entrada 5000 do modelo.
  assert.match(out.xml, new RegExp(`<Keyframes>${5000 + S},100\\.,5,0,0\\.,0\\.16666666666666666,0\\.,0\\.4;${5000 + 2 * S},140\\.`));
  // Opacidade sem animacao: o modelo perde os keyframes dele e fica com 80, o valor do destino.
  const opacity = /<VideoComponentParam[^>]*>\s*<Name>Opacity<\/Name>[\s\S]*?<\/VideoComponentParam>/.exec(out.xml)[0];
  // Como o Premiere grava um parametro estatico: sem Keyframes, IsTimeVarying nem CurrentValue.
  assert.doesNotMatch(opacity, /<Keyframes>|<IsTimeVarying>|<CurrentValue>/);
  assert.match(opacity, /<StartKeyframe>-91445760000000000,80\.,/);
});

test('gzip: grava e le de volta', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-'));
  const file = path.join(dir, 'a.prproj');
  helper.save(file, '<x>é</x>');
  assert.strictEqual(fs.readFileSync(file)[0], 0x1f);
  assert.strictEqual(helper.load(file), '<x>é</x>');
  fs.rmSync(dir, { recursive: true, force: true });
});

// Leitura do clipe-modelo como o ExtendScript devolveria depois da importacao.
function helperRead(target, changes = {}) {
  const r = JSON.parse(JSON.stringify(target));
  const shift = BigInt(5000) - BigInt(target.inTicks);
  r.sequenceId = 'seq-helper'; r.nodeId = 'h1'; r.clip = 'Matte'; r.inTicks = '5000';
  r.startTicks = '0'; r.endTicks = String(BigInt(target.endTicks) - BigInt(target.startTicks));
  for (const c of r.components) for (const p of c.params) if (p.keys) p.keys.forEach(k => { k.ticks = String(BigInt(k.ticks) + shift); });
  if (changes.blend !== undefined) r.components[1].params[1].value = changes.blend;
  if (changes.length) r.endTicks = String(changes.length);
  return r;
}

test('verifyHelper: igual passa; Blend Mode, duracao e tempo diferentes barram a colagem', () => {
  const t = targetRead(), p = plan(t, B, { includeStatic: true });
  assert.deepStrictEqual(verifyHelper(p, helperRead(t)), { ok: true, problems: [] });
  assert.match(verifyHelper(p, helperRead(t, { blend: 5 })).problems.join(), /Modo de mesclagem é 5 em vez de 18/);
  assert.match(verifyHelper(p, helperRead(t, { length: 3 })).problems[0], /duração/);
  const late = helperRead(t); late.components[0].params[1].keys[1].ticks = String(BigInt(late.components[0].params[1].keys[1].ticks) + 1n);
  assert.match(verifyHelper(p, late).problems[0], /fora do tempo/);
});

test('verify: igual passa; valor, tempo e clipe diferentes sao apontados', () => {
  const before = targetRead(), p = plan(before, B, { includeStatic: true });
  assert.deepStrictEqual(verify(p, JSON.parse(JSON.stringify(before))), { ok: true, problems: [] });
  const moved = JSON.parse(JSON.stringify(before)); moved.components[0].params[1].keys[1].ticks = String(12 * S);
  assert.match(verify(p, moved).problems[0], /fora do tempo/);
  const opacity = JSON.parse(JSON.stringify(before)); opacity.components[1].params[0].value = 100;
  assert.match(verify(p, opacity).problems[0], /Opacidade é 100 em vez de 80/);
  const other = JSON.parse(JSON.stringify(before)); other.nodeId = 'n2';
  assert.match(verify(p, other).problems[0], /outro/);
});

// Premiere simulado para cep/host.js.
function simulate({ blend, tamperAfterPaste = false, wrongActive = false, projectOpen = true, settingsJson = null, copyFails = [], targetOverride = null, realTemplate = false, helperFor = null, selectAll = true, version = '26.1.0', warmFileResult = null, projectFile = null, undoCounter = 'ok', selectEffect = null, markInHistory = false, platform = 'win32', idleMs = 0, playing = false } = {}) {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-'));
  // Pasta de dados do painel: %APPDATA%\Fluss no Windows, $HOME/Library/Application Support/Fluss no Mac.
  const dataDir = platform === 'darwin' ? path.join(appData, 'Library', 'Application Support', 'Fluss') : path.join(appData, 'Fluss');
  const spawns = [];
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-root-'));
  // Só o que vai no pacote (sem tools/): um arquivo lido de fora do pacote falha aqui também.
  for (const d of ['src', 'cep', 'jsx', 'CSXS']) fs.cpSync(path.join(ROOT, d), path.join(fakeRoot, d), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template', 'efeitos'), path.join(fakeRoot, 'template', 'efeitos'), { recursive: true });
  if (realTemplate) fs.copyFileSync(path.join(ROOT, 'template', 'FlussModelo.prproj'), path.join(fakeRoot, 'template', 'FlussModelo.prproj'));
  else fs.writeFileSync(path.join(fakeRoot, 'template', 'FlussModelo.prproj'), zlib.gzipSync(templateProject()));
  let target = targetOverride || targetRead();
  const log = [], files = [], statuses = [];
  let lastName = null, probePasted = false, probeUndo = 3, qeUndos = 0;
  // Cabeçalho de efeito selecionado (selectEffect = matchName): colar volta o efeito ao estado copiado, sem marcador.
  // marks: propriedades ("efeito|propriedade") com o keyframe marcador; hist: o que o Desfazer volta.
  let marks = new Set(), markTick = null;
  const hist = [];
  const undoOne = () => {
    if (probePasted) { probePasted = false; probeUndo--; return; }
    const h = hist.pop();
    if (!h) return;
    if (h.type === 'effect') h.removed.forEach(k => marks.add(k));
    if (h.type === 'mark') h.added.forEach(k => marks.delete(k));
    probeUndo--;
  };
  // Número de versão do projeto em cada arquivo que o Premiere simulado importou (aquecimento e Aplicar).
  const projectVersions = [];
  const copyQueue = copyFails.slice();
  if (settingsJson) { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(settingsJson)); }
  const api = {
    read: () => target,
    // Substituir (Premiere anterior ao 26): a exportação simulada para aqui, o teste só confere o caminho escolhido.
    exportSequence: () => { log.push('export'); return { error: 'exportação simulada' }; },
    // Effect Controls simulado: com selectAll, todos os keyframes do alvo estão selecionados (colar acrescenta um
    // keyframe em cada propriedade animada; Undo volta).
    probeState: r => {
      if (r.undo) { qeUndos++; undoOne(); }
      const parts = r.items.map(() => ({ kind: target.kind || 'video', nodeId: target.nodeId, inTicks: target.inTicks, startTicks: target.startTicks, endTicks: target.endTicks,
        components: target.components.map((c, ci) => ({ matchName: c.matchName, params: c.params.map((p, pi) => p.timeVarying
          ? p.keys.map(k => k.ticks).concat(probePasted ? ['999'] : [], marks.has(ci + '|' + pi) ? [markTick] : []) : null) })) }));
      // undoCounter: 'ok' (conta), 'stuck' (número que nunca muda) ou 'none' (a versão não tem o contador).
      return { parts, undo: undoCounter === 'ok' ? probeUndo : undoCounter === 'stuck' ? 3 : null, cti: '0', activeSequenceId: 'seq-edit' };
    },
    // Marcadores da leitura do cabeçalho de efeito.
    probeMark: r => {
      log.push('mark' + (r.remove ? ' remove' : ''));
      const added = [];
      target.components.forEach((c, ci) => c.params.forEach((p, pi) => {
        if (!p.timeVarying) return;
        const k = ci + '|' + pi;
        if (r.remove) marks.delete(k); else if (!marks.has(k)) { marks.add(k); added.push(k); }
      }));
      markTick = r.remove ? markTick : r.ticks;
      if (!r.remove && markInHistory && added.length) { hist.push({ type: 'mark', added }); probeUndo++; }
      return Object.assign(api.probeState({ items: r.items }), { changed: added.length });
    },
    // Pre-aquecimento como o ExtendScript responde: espera projeto, importa o arquivo e desfaz (o projeto fica igual).
    warmFile: r => {
      if (!projectOpen) return { waiting: true };
      assert.ok(fs.statSync(r.file).size < 200 * 1024, 'aquece so arquivo pequeno');
      assert.ok(helper.load(r.file).includes(`<Sequence ObjectUID="${r.sequenceId}"`));
      log.push('warmFile ' + path.basename(r.file));
      projectVersions.push(helper.projectVersion(helper.load(r.file)));
      return warmFileResult || { ms: 3400, imported: true };
    },
    // Consulta do agendador do pré-aquecimento: projeto aberto e a agulha (andando = reproduzindo).
    poll: () => ({ path: projectOpen ? (projectFile || 'C:/Projetos/edicao.prproj') : '', sequence: 'seq-edit', position: playing ? String(++pollTick) : '0' }),
    removeHelpers: () => ({ removed: 0 }),
    importHelper: r => {
      files.push(r.file);
      log.push('import');
      assert.ok(fs.existsSync(r.file));
      const saved = helper.load(r.file); // o arquivo gravado e o modelo renomeado, com a curva
      projectVersions.push(helper.projectVersion(saved));
      assert.ok(saved.includes(`<Sequence ObjectUID="${r.sequenceId}"`) && saved.includes(`<Name>${r.name}</Name>`));
      lastName = r.name;
      if (helperFor) { activeSeq = 'seq-helper'; log.push('select helper'); return helperFor(target, r, saved); }
      assert.match(saved, /<Keyframes>\d+,100\.,5,0,/);
      assert.ok(/<SubClip ObjectID="50"[^>]*>\s*<Clip ObjectRef="60"\/>\s*<Name>([^<]*)<\/Name>/.exec(saved)[1] === r.name, 'o clipe-modelo leva o nome unico');
      assert.strictEqual(r.video.durationTicks, String(11 * S));
      assert.strictEqual(r.audio, null);
      activeSeq = 'seq-helper'; log.push('select helper');
      return helperRead(target, { blend });
    },
    toTarget: r => {
      if (r.closeHelper) log.push('close ' + r.helperSequenceId); log.push('select ' + r.items.map(i => i.nodeId).join('+'));
      if (r.sequenceId === 'seq-helper') { activeSeq = 'seq-helper'; return { sequenceId: activeSeq }; }
      activeSeq = wrongActive ? 'outra' : r.sequenceId;
      return { sequenceId: activeSeq };
    },
    select: r => { log.push('select ' + ((r.items || []).map(i => i.nodeId).join('+') || 'helper')); activeSeq = r.sequenceId; return { selected: 'x' }; },
    closeSequence: id => { log.push('close ' + id); return { closed: true }; },
    active: () => ({ sequenceId: wrongActive ? 'outra' : activeSeq, selected: activeSeq === target.sequenceId ? [target.nodeId] : ['h1'] }),
    readClip: r => { assert.strictEqual(r.sequenceId, target.sequenceId); assert.strictEqual(r.items[0].nodeId, target.nodeId); log.push('reread ' + r.items.map(i => i.kind).join('+')); return Object.assign({}, target, { activeSequenceId: activeSeq }); }
  };
  let activeSeq = 'seq-edit', pollTick = 0;
  const window = {
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    dispatchEvent: ev => { statuses.push(ev.detail && ev.detail.text); },
    __adobe_cep__: {
    getSystemPath: () => fakeRoot,
    evalScript: (code, cb) => {
      const m = /^(?:Fluss\.)(\w+)\(([\s\S]*)\)$/.exec(code);
      // Consulta do caminho do projeto aberto (o painel acompanha para o pré-aquecimento).
      if (code.includes('app.version')) return setImmediate(() => cb('v' + version));
      if (!m) return setImmediate(() => cb(projectOpen ? (projectFile || 'C:/Projetos/edicao.prproj') : ''));
      const args = m[2] ? JSON.parse('[' + m[2] + ']') : [];
      setImmediate(() => cb(JSON.stringify(api[m[1]](...args))));
    }
  } };
  const proc = Object.create(process, {
    env: { value: Object.assign({}, process.env, platform === 'darwin' ? { APPDATA: '', HOME: appData } : { APPDATA: appData }) },
    platform: { value: platform }
  });
  const fakeRequire = id => id === 'child_process' ? { spawn: (cmd, args) => {
    spawns.push({ cmd, args });
    const EventEmitter = require('node:events');
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.stdout.setEncoding = () => {};
    child.stdin = { write(line) {
      const request = JSON.parse(line), action = request.action, focus = !!request.timelineKey;
      // Tempo sem teclado e mouse (pré-aquecimento): fora do registro, o agendador pergunta o tempo todo.
      if (action === 'idle') { setImmediate(() => child.stdout.emit('data', JSON.stringify(idleMs === null ? { ok: false, error: 'sem medição' } : { ok: true, idleMs }) + String.fromCharCode(10))); return; }
      if (action === 'menufind') { setImmediate(() => child.stdout.emit('data', '{"ok":true,"id":32599}\n')); return; }
      if (action === 'menu') {
        if (request.ids.includes(57637) && selectAll && !selectEffect) { probePasted = true; probeUndo++; }
        if (request.ids.includes(57637) && selectEffect) {
          const ci = target.components.findIndex(c => c.matchName === selectEffect);
          const removed = [...marks].filter(k => k.startsWith(ci + '|'));
          removed.forEach(k => marks.delete(k));
          hist.push({ type: 'effect', removed }); probeUndo++;
        }
        if (request.ids.includes(57643)) undoOne();
        if (request.ids.includes(90001)) log.push('keys deselect');
        setImmediate(() => child.stdout.emit('data', '{"ok":true}\n')); return;
      }
      log.push('keys ' + action + (focus ? ' +timeline' : ''));
      if (action === 'copy') {
        if (request.expect) assert.strictEqual(request.expect, lastName); // confere o nome do clipe-modelo (vazio num alvo so de audio)
        const reason = copyQueue.shift();
        if (reason) { setImmediate(() => child.stdout.emit('data', JSON.stringify({ ok: false, reason }) + '\n')); return; }
      }
      if (action === 'paste' && focus) activeSeq = 'seq-helper';
      if (action === 'paste' && tamperAfterPaste) { target = JSON.parse(JSON.stringify(target)); target.components[1].params[0].value = 100; }
      setImmediate(() => child.stdout.emit('data', '{"ok":true}\n'));
    }, end() {} };
    child.kill = () => child.emit('exit');
    return child;
  } } : require(id);
  vm.runInNewContext(fs.readFileSync(path.join(fakeRoot, 'cep', 'host.js'), 'utf8'), { window, require: fakeRequire, process: proc, setImmediate, setTimeout, clearTimeout, setInterval, clearInterval, location: {} });
  const cleanup = () => { fs.rmSync(appData, { recursive: true, force: true }); fs.rmSync(fakeRoot, { recursive: true, force: true }); };
  const errorsFile = path.join(dataDir, 'erros.jsonl');
  const errors = () => (fs.existsSync(errorsFile) ? fs.readFileSync(errorsFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  return { host: window.FlussHost, log, files, statuses, cleanup, errors, projectVersions, qeUndos: () => qeUndos, probe: () => ({ marks: marks.size, undo: probeUndo, hist: hist.length }), open: () => { projectOpen = true; }, helpers: path.join(dataDir, 'helpers'), spawns, setIdle: v => { idleMs = v; }, setPlaying: v => { playing = v; } };
}

test('painel: aplica com Copiar do clipe-modelo e Colar atributos no destino, nessa ordem', async () => {
  const s = simulate();
  // Responde logo depois da colagem; a conferencia final chega por `check`.
  const first = await s.host.apply({ bezier: B });
  assert.ok(first.ok && first.pending, first.message);
  assert.match(first.message, /Conferindo/);
  assert.strictEqual(typeof first.check.then, 'function');
  const r = await first.check;
  assert.ok(r.ok, r.message);
  assert.ok(r.measurement.ok && r.measurement.saved);
  assert.deepStrictEqual(Array.from(r.measurement.stages, s => s.id), ['read_target','detect','plan','template_read','model_build','model_write','import_helper','verify_helper','copy','to_target','paste','read_result','verify_result','describe_target']);
  assert.ok(!JSON.stringify(r.measurement).includes('A001'), 'O histórico de tempos não inclui o nome do clipe.');
  assert.ok(r.target && r.target.ok, 'A resposta deve reaproveitar a leitura final do alvo.');
  assert.match(r.target.label, /A001/);
  // Nenhum atalho de painel (Shift+3 pulava de sequencia); a aba do clipe-modelo fecha antes de colar.
  assert.deepStrictEqual(s.log, ['keys ping', 'import', 'select helper', 'keys copy', 'select n1', 'keys paste', 'reread video']);
  assert.deepStrictEqual(s.errors(), [], 'uma aplicação certa não grava erro');
  s.cleanup();
});

test('painel: Premiere anterior ao 26 sem a versão do projeto (projeto ilegível) vai pelo Substituir e não importa o modelo', async () => {
  const s = simulate({ version: '25.4.1', settingsJson: { warmupStableMs: 0, warmupRetryMs: 0 } });
  const w = await s.host.warmup();
  assert.ok(!s.log.some(l => l.startsWith('warmFile')), 'sem pré-aquecimento: ' + JSON.stringify(w));
  const r = await s.host.apply({ bezier: B });
  assert.doesNotMatch(r.message, /precisa do Premiere/);
  assert.ok(s.log.includes('export'), s.log.join(' | '));
  assert.ok(!s.log.some(l => /^import/.test(l)), s.log.join(' | '));
  assert.strictEqual(r.measurement.metadata.mode, 'replace');
  assert.strictEqual(r.measurement.metadata.templateWhy, 'versão do projeto desconhecida');
  s.cleanup();
});

// Projeto do usuário gravado numa versão anterior do Premiere (só o cabeçalho importa aqui).
function oldProject(version) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-proj-')), 'edicao.prproj');
  fs.writeFileSync(file, zlib.gzipSync('<?xml version="1.0" encoding="UTF-8" ?>\n<PremiereData Version="3">\n\t<Project ObjectRef="1"/>\n' +
    '\t<Project ObjectID="1" ClassID="62ad66dd-0dcd-42da-a660-6d8fbde94876" Version="' + version + '">\n\t</Project>\n</PremiereData>\n'));
  return file;
}

test('painel: Premiere 25 funciona como o 26: aquece e aplica por Colar atributos com o modelo na versão do projeto aberto', async () => {
  const projectFile = oldProject(43);
  const s = simulate({ version: '25.4.1', projectFile, settingsJson: { warmupStableMs: 0, warmupRetryMs: 0 } });
  const w = await s.host.warmup();
  assert.strictEqual(w.state, 'done', JSON.stringify(w));
  const first = await s.host.apply({ bezier: B });
  assert.ok(first.ok, first.message);
  const r = await first.check;
  assert.ok(r.ok, r.message);
  assert.ok(!s.log.includes('export'), s.log.join(' | '));
  assert.ok(s.log.includes('keys paste'), s.log.join(' | '));
  assert.strictEqual(r.measurement.metadata.mode, undefined);
  assert.strictEqual(r.measurement.metadata.templateVersion, 43);
  // Tudo o que o Premiere 25 importou (aquecimento e Aplicar) estava com a versão 43, nunca com a 45 do modelo.
  assert.deepStrictEqual(s.projectVersions, [43, 43]);
  assert.deepStrictEqual(s.errors(), []);
  s.cleanup();
  fs.rmSync(path.dirname(projectFile), { recursive: true, force: true });
});

test('painel: Premiere 25 que recusa o modelo regravado segue pelo Substituir na hora, registra e não tenta de novo', async () => {
  const projectFile = oldProject(43);
  const s = simulate({ version: '25.4.1', projectFile, helperFor: () => ({ error: 'nada importado', code: 'FLUSS_IMPORT_EMPTY', fn: 'importHelper', line: 300 }) });
  const r = await s.host.apply({ bezier: B });
  // A importação do modelo falhou antes de qualquer colagem: o Substituir começou (a exportação simulada para aí).
  assert.deepStrictEqual(s.log.filter(l => l === 'import' || l === 'export'), ['import', 'export']);
  assert.ok(!s.log.includes('keys paste'), s.log.join(' | '));
  assert.strictEqual(r.measurement.metadata.templateFallback, 'FLUSS_IMPORT_EMPTY');
  const rejected = s.errors().find(e => e.code === 'FLUSS_TEMPLATE_VERSION_REJECTED');
  assert.ok(rejected, JSON.stringify(s.errors()));
  assert.match(rejected.detail, /causa: FLUSS_IMPORT_EMPTY/);
  assert.match(rejected.detail, /Premiere 25\.4\.1/);
  // Na mesma sessão, o modelo não é mais usado.
  await s.host.apply({ bezier: B });
  assert.deepStrictEqual(s.log.filter(l => l === 'import' || l === 'export'), ['import', 'export', 'export']);
  s.cleanup();
  fs.rmSync(path.dirname(projectFile), { recursive: true, force: true });
});

test('painel: no Premiere 26 o modelo não muda de versão, mesmo com um projeto antigo aberto', async () => {
  const projectFile = oldProject(43);
  const s = simulate({ version: '26.1.0', projectFile });
  const first = await s.host.apply({ bezier: B });
  assert.ok((await first.check).ok);
  assert.deepStrictEqual(s.projectVersions, [45]);
  s.cleanup();
  fs.rmSync(path.dirname(projectFile), { recursive: true, force: true });
});

test('detecção: sem o contador do histórico (ou com ele parado), a seleção é vista pelo próprio clipe e desfeita uma vez só', async () => {
  for (const undoCounter of ['none', 'stuck']) {
    const s = simulate({ undoCounter });
    const first = await s.host.apply({ bezier: B });
    assert.ok(first.ok, undoCounter + ': ' + first.message);
    const r = await first.check;
    assert.strictEqual(r.measurement.metadata.detected, 'keyframes');
    assert.strictEqual(r.measurement.metadata.detectCounter, undoCounter === 'none' ? 'ausente' : 'parado');
    assert.strictEqual(s.qeUndos(), 1, undoCounter + ': desfaz só a colagem');
    s.cleanup();
  }
  const s = simulate({ undoCounter: 'none', selectAll: false });
  const r = await s.host.apply({ bezier: B });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(s.qeUndos(), 0, 'nada colado, nada desfeito');
  assert.match(s.errors()[0].detail, /contador=ausente/);
  s.cleanup();
});

function withAnimatedOpacity() {
  const t = targetRead();
  t.components[1].params[0] = { index: 0, name: 'Opacidade', value: 80, timeVarying: true, keys: [{ ticks: String(10 * S), value: 0 }, { ticks: String(12 * S), value: 100 }] };
  return t;
}

test('detecção: cabeçalho do Motion selecionado -> só as propriedades animadas do Motion, com os marcadores desfeitos', async () => {
  for (const markInHistory of [false, true]) {
    const s = simulate({ selectEffect: 'AE.ADBE Motion', markInHistory, targetOverride: withAnimatedOpacity() });
    const r = await s.host.apply({ bezier: B });
    const m = r.measurement.metadata;
    assert.strictEqual(m.detected, 'keyframes', JSON.stringify(m));
    assert.strictEqual(m.detectHeader, 'efeito');
    assert.deepStrictEqual(m.detectedProperties, ['Motion › Escala'], 'só o Motion, não a Opacity');
    // Nada sobrou: sem marcadores, histórico de volta ao começo (3) e nada a mais na pilha.
    assert.deepStrictEqual(s.probe(), { marks: 0, undo: 3, hist: 0 }, 'marcadores no histórico: ' + markInHistory);
    assert.ok(s.log.includes('mark'), s.log.join(' | '));
    assert.strictEqual(s.log.includes('mark remove'), !markInHistory, 'tira pelo script só quando o Premiere não registrou');
    s.cleanup();
  }
});

test('detecção: cabeçalho de efeito sem animação (Opacity) recusa com código próprio e não deixa marcador', async () => {
  const s = simulate({ selectEffect: 'AE.ADBE Opacity' });
  const r = await s.host.apply({ bezier: B });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /não tem keyframes/);
  const [e] = s.errors();
  assert.strictEqual(e.code, 'FLUSS_SELECTION_EFFECT_NOT_ANIMATED');
  assert.match(e.detail, /cabeçalho=efeito sem animação/);
  assert.deepStrictEqual(s.probe(), { marks: 0, undo: 3, hist: 0 });
  s.cleanup();
});

test('detecção: sem o contador e com o cabeçalho do Motion selecionado, os marcadores acham o efeito', async () => {
  const s = simulate({ selectEffect: 'AE.ADBE Motion', undoCounter: 'none' });
  const first = await s.host.apply({ bezier: B });
  assert.ok(first.ok, first.message);
  const r = await first.check;
  assert.strictEqual(r.measurement.metadata.detectHeader, 'efeito');
  assert.deepStrictEqual(r.measurement.metadata.detectedProperties, ['Motion › Escala']);
  assert.strictEqual(s.probe().marks, 0);
  s.cleanup();
});

test('painel: no Premiere 26 o mesmo clipe vai por Colar atributos', async () => {
  const s = simulate({ version: '26.1.0' });
  await (await s.host.apply({ bezier: B })).check;
  assert.ok(!s.log.includes('export') && s.log.includes('import'), s.log.join(' | '));
  s.cleanup();
});

test('painel: sem a sua sequencia ativa e o clipe selecionado, nao cola', async () => {
  const s = simulate({ wrongActive: true });
  const r = await s.host.apply({ bezier: B });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /nada foi colado/);
  assert.ok(!s.log.includes('keys paste'));
  assert.deepStrictEqual(s.errors().map(e => [e.code, e.where]), [['FLUSS_TARGET_NOT_ACTIVE', 'to_target']]);
  // O detalhe explica o código e diz a causa técnica (qual chamada, o que ficou ativo).
  assert.match(s.errors()[0].detail, /^Depois do Copiar, a sequência da pessoa não ficou ativa.* · causa: função=toTarget ativa=outra · Fluss /);
  s.cleanup();
});

test('painel: clipe-modelo diferente do destino nao cola nada', async () => {
  const s = simulate({ blend: 7 });
  const r = await s.host.apply({ bezier: B });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /nada foi colado[\s\S]*Modo de mesclagem/);
  assert.ok(!s.log.includes('keys copy') && !s.log.includes('keys paste'));
  assert.strictEqual(s.log[s.log.length - 1], 'select n1'); // volta para o clipe do usuario
  s.cleanup();
});

test('painel: se a colagem mudar outra coisa, avisa para usar Ctrl+Z', async () => {
  const s = simulate({ tamperAfterPaste: true });
  const first = await s.host.apply({ bezier: B });
  assert.ok(first.pending); // colou; o problema so aparece na conferencia em segundo plano
  const r = await first.check;
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /Ctrl\+Z[\s\S]*Opacidade é 100 em vez de 80/);
  s.cleanup();
});

test('projeto-modelo real (template/): a curva entra so nos parametros animados', { skip: !fs.existsSync(path.join(ROOT, 'template', 'FlussModelo.prproj')) }, () => {
  const xml = helper.load(path.join(ROOT, 'template', 'FlussModelo.prproj'));
  const info = helper.inspect(xml);
  const out = helper.prepare(xml, plan(targetRead(), B, { includeStatic: true }), 'Fluss Modelo real');
  const back = helper.inspect(out.xml.split('<Name>Fluss Modelo real</Name>').join('<Name>Fluss Modelo</Name>'));
  const param = (e, i) => back.map.get(back.components[e].params[i]).text;
  const k0 = BigInt(info.inTicks) + BigInt(S), k1 = k0 + BigInt(S);
  assert.match(param('motion', 1), new RegExp(`<IsTimeVarying>true</IsTimeVarying>[\\s\\S]*<Keyframes>${k0},100\\.,5,0,[^;]*;${k1},140\\.,5,0,`));
  assert.doesNotMatch(param('opacity', 0), /<Keyframes>|<IsTimeVarying>/);
  assert.match(param('opacity', 0), /<StartKeyframe>-91445760000000000,80\.,/);
  assert.match(param('opacity', 1), /<StartKeyframe>-91445760000000000,18,/);
  assert.strictEqual((out.xml.match(/<Name>Fluss Modelo real<\/Name>/g) || []).length >= 1, true);
});

test('projeto-modelo rebaixado para o Premiere 25 (v43): propriedade parada leva IsTimeVarying=false', { skip: !fs.existsSync(path.join(ROOT, 'template', 'FlussModelo.prproj')) }, () => {
  // Felix 26/12: no Premiere 25.1 o clipe-modelo veio com todas as propriedades do Motion animadas (FLUSS_HELPER_MISMATCH).
  const xml = helper.withProjectVersion(helper.load(path.join(ROOT, 'template', 'FlussModelo.prproj')), 43);
  const out = helper.prepare(xml, plan(targetRead(), B, { includeStatic: true }), 'Fluss Modelo v43');
  const back = helper.inspect(out.xml.split('<Name>Fluss Modelo v43</Name>').join('<Name>Fluss Modelo</Name>'));
  const param = (e, i) => back.map.get(back.components[e].params[i]).text;
  assert.match(param('motion', 1), /<IsTimeVarying>true<\/IsTimeVarying>[\s\S]*<Keyframes>/);
  for (const i of [0, 2, 4, 5]) {
    assert.match(param('motion', i), /<IsTimeVarying>false<\/IsTimeVarying>\s*<StartKeyframe>/, 'Motion ' + i);
    assert.doesNotMatch(param('motion', i), /<Keyframes>/);
  }
  assert.match(param('opacity', 0), /<IsTimeVarying>false<\/IsTimeVarying>/);
  // Nenhuma propriedade de vídeo fica sem a marca, e nenhuma ganha duas.
  for (const m of out.xml.matchAll(/<(VideoComponentParam|PointComponentParam)\b[^>]*[^/]>[\s\S]*?<\/\1>/g)) {
    if (!/<StartKeyframe>/.test(m[0])) continue;
    assert.strictEqual((m[0].match(/<IsTimeVarying>/g) || []).length, 1, m[0].slice(0, 200));
  }
  // No 26 (sem rebaixar) o modelo continua como o Premiere 26 grava.
  const modern = helper.prepare(helper.load(path.join(ROOT, 'template', 'FlussModelo.prproj')), plan(targetRead(), B, { includeStatic: true }), 'Fluss Modelo 26');
  assert.strictEqual(modern.xml.includes('<IsTimeVarying>false</IsTimeVarying>\n\t\t<StartKeyframe>-91445760000000000,80.'), false);
});

test('painel: durante a conferencia em segundo plano, outro Aplicar espera', async () => {
  const s = simulate();
  const first = await s.host.apply({ bezier: B });
  const second = await s.host.apply({ bezier: B });
  assert.strictEqual(second.ok, false);
  assert.match(second.message, /Já estou aplicando/);
  assert.ok((await first.check).ok);
  const third = await s.host.apply({ bezier: B });
  assert.ok(third.pending, third.message);
  await third.check;
  s.cleanup();
});

test('painel: todas as aplicacoes gravam o clipe-modelo no mesmo arquivo (o Premiere reimporta em ms)', async () => {
  const s = simulate();
  await (await s.host.apply({ bezier: B })).check;
  await (await s.host.apply({ bezier: [0.6, 0, 0.4, 1] })).check;
  assert.strictEqual(s.files.length, 2);
  assert.strictEqual(s.files[0], s.files[1]);
  assert.match(s.files[0], /Fluss_Modelo_atual\.prproj$/);
  s.cleanup();
});

test('save com overwrite troca o arquivo e nao deixa temporario', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-'));
  const file = path.join(dir, 'a.prproj');
  helper.save(file, '<x>1</x>', { overwrite: true });
  helper.save(file, '<x>2</x>', { overwrite: true });
  assert.strictEqual(helper.load(file), '<x>2</x>');
  assert.deepStrictEqual(fs.readdirSync(dir), ['a.prproj']);
  assert.throws(() => helper.save(file, '<x>3</x>'), /EEXIST/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pre-aquecimento: ligado por padrão, importa no próprio projeto só o arquivo que a próxima aplicação usa, uma vez', async () => {
  const s = simulate({ settingsJson: { warmupStableMs: 0, warmupRetryMs: 0 } });
  // Incidente de 02/12/2026: o auxiliar do Substituir tinha ficado com a cópia de uma sequência grande (55 MB) e o
  // aquecimento a importava enquanto o projeto abria. Antes de aquecer, o arquivo volta a ser o modelo.
  fs.mkdirSync(s.helpers, { recursive: true });
  fs.writeFileSync(path.join(s.helpers, 'Fluss_Aquecimento.prproj'), 'antigo');
  const w = await s.host.warmup();
  assert.strictEqual(w.state, 'done', JSON.stringify(w));
  assert.deepStrictEqual(s.log.filter(l => l.startsWith('warmFile')), ['warmFile Fluss_Modelo_atual.prproj']);
  assert.ok(!fs.existsSync(path.join(s.helpers, 'Fluss_Aquecimento.prproj')), 'o projeto temporário antigo some');
  assert.deepStrictEqual(s.statuses, [], 'sem mensagens no painel');
  // no hover seguinte, o outro arquivo (Substituir); depois, nada mais
  const again = await s.host.warmup();
  assert.strictEqual(again.state, 'done');
  await s.host.warmup();
  assert.deepStrictEqual(s.log.filter(l => l.startsWith('warmFile')), ['warmFile Fluss_Modelo_atual.prproj', 'warmFile Fluss_Substituir_atual.prproj']);
  assert.strictEqual(JSON.stringify(again.files), JSON.stringify({ paste: true, replace: true }));
  // a aplicação seguinte usa o mesmo arquivo que foi aquecido
  await (await s.host.apply({ bezier: B })).check;
  assert.match(s.files[0], /Fluss_Modelo_atual\.prproj$/);
  s.cleanup();
});

test('pre-aquecimento: projeto recém-aberto ou nenhum projeto não aquece; {"warmup": false} desliga; falha não repete', async () => {
  const fresh = simulate({ settingsJson: { warmupRetryMs: 0 } });
  const w = await fresh.host.warmup();
  assert.strictEqual(w.state, 'idle');
  assert.match(w.waiting, /há pouco tempo/);
  assert.ok(!fresh.log.some(l => l.startsWith('warmFile')));
  fresh.cleanup();
  const none = simulate({ projectOpen: false, settingsJson: { warmupStableMs: 0, warmupRetryMs: 0 } });
  assert.match((await none.host.warmup()).waiting, /nenhum projeto/);
  none.open();
  assert.strictEqual((await none.host.warmup()).state, 'done');
  none.cleanup();
  const off = simulate({ settingsJson: { warmup: false, warmupStableMs: 0, warmupRetryMs: 0 } });
  assert.strictEqual((await off.host.warmup()).state, 'idle');
  assert.ok(!off.log.some(l => l.startsWith('warmFile')));
  off.cleanup();
  const bad = simulate({ settingsJson: { warmupStableMs: 0, warmupRetryMs: 0 }, warmFileResult: { error: 'nao limpou' } });
  assert.strictEqual((await bad.host.warmup()).state, 'failed');
  assert.strictEqual((await bad.host.warmup()).state, 'failed');
  assert.strictEqual(bad.log.filter(l => l.startsWith('warmFile')).length, 1, 'não tenta de novo na sessão');
  bad.cleanup();
});

test('painel: Copiar sem foco na timeline -> foco pelo menu e troca de sequência, reativa a auxiliar e copia de novo', async () => {
  const s = simulate({ copyFails: ['nochange'] });
  const r = await (await s.host.apply({ bezier: B })).check;
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(s.log, ['keys ping', 'import', 'select helper', 'keys copy', 'keys focus', 'select ', 'select h1', 'keys copy', 'select n1', 'keys paste', 'reread video']);
  assert.strictEqual(r.measurement.metadata.copyRetry, 'nochange');
  s.cleanup();
});

test('painel: se o Copiar continuar pegando outra coisa, para sem colar', async () => {
  const s = simulate({ copyFails: ['wrong', 'wrong'] });
  const r = await s.host.apply({ bezier: B });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /pegou outra coisa[\s\S]*nada foi colado/);
  assert.ok(!s.log.includes('keys paste'));
  s.cleanup();
});

test('painel: alvo so de audio (Volume) com o projeto-modelo real', { skip: !fs.existsSync(path.join(ROOT, 'template', 'FlussModelo.prproj')) }, async () => {
  const ch = [{ index: 0, name: '', value: false, timeVarying: false }].concat(Array.from({ length: 32 }, (_, i) => ({ index: i + 1, name: '', value: 0.1778, timeVarying: false })));
  const audio = { kind: 'audio', sequence: 'Edição', sequenceId: 'seq-edit', clip: 'musica.wav', nodeId: 'a1', trackIndex: 1, clipIndex: 0,
    inTicks: String(30 * S), outTicks: String(42 * S), startTicks: String(60 * S), endTicks: String(72 * S),
    components: [
      { effect: 'volume', matchName: 'Internal Volume Stereo', name: 'Volume', params: [{ index: 0, name: '', value: false, timeVarying: false },
        { index: 1, name: 'Level', value: 0.1778, timeVarying: true, keys: [{ ticks: String(31 * S), value: 0.0178 }, { ticks: String(33 * S), value: 0.1778 }] }] },
      { effect: 'channelVolume', matchName: 'Internal Channel Volume Stereo', name: 'Channel Volume', params: ch }] };
  // O Premiere devolveria o clipe-modelo de audio igual ao alvo, com os tempos na midia dele (entrada 0).
  const helperFor = (t, r, saved) => {
    assert.strictEqual(r.video, null);
    assert.strictEqual(r.audio.durationTicks, String(12 * S));
    const info = helper.inspect(saved.split(`<Name>${r.name}</Name>`).join('<Name>Fluss Modelo</Name>'));
    const level = info.map.get(info.audio.components.volume.params[1]).text;
    assert.match(level, new RegExp(`<Keyframes>${S},0\.0178,5,0,0\.,0\.16666666666666666,0\.,0\.4;${3 * S},0\.1778,5,0,0\.,0\.4,`));
    // Em audio o padrao e "animado": parametro estatico precisa de IsTimeVarying=false explicito.
    const left = info.map.get(info.audio.components.channelVolume.params[1]).text;
    assert.match(left, /<IsTimeVarying>false<\/IsTimeVarying>/);
    assert.match(left, /<CurrentValue>0\.1778<\/CurrentValue>/);
    const h = JSON.parse(JSON.stringify(t));
    Object.assign(h, { sequenceId: 'seq-helper', nodeId: 'ha', inTicks: '0', startTicks: '0', endTicks: String(12 * S) });
    h.components[0].params[1].keys.forEach(k => { k.ticks = String(BigInt(k.ticks) - BigInt(30 * S)); });
    return h;
  };
  const s = simulate({ targetOverride: audio, realTemplate: true, helperFor });
  const first = await s.host.apply({ bezier: B });
  assert.ok(first.ok, first.message);
  const r = await first.check;
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(s.log, ['keys ping', 'import', 'select helper', 'keys copy', 'select a1', 'keys paste', 'reread audio']);
  s.cleanup();
});

test('painel (Colar atributos): sem keyframes selecionados no Effect Controls, não aplica', async () => {
  const s = simulate({ selectAll: false });
  const r = await s.host.apply({ bezier: B });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /Selecione no Effect Controls os keyframes/);
  assert.ok(!s.log.includes('import') && !s.log.includes('keys paste'));
  // O relatório de erros (Frey Hub): o código diz que nada foi colado, e o detalhe diz o que a leitura viu.
  const [e] = s.errors();
  assert.strictEqual(e.tool, 'Fluss');
  assert.strictEqual(e.code, 'FLUSS_SELECTION_NOT_PASTED');
  assert.strictEqual(e.where, 'detect');
  assert.match(e.message, /^Selecione no Effect Controls/);
  const version = /ExtensionBundleVersion="([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'CSXS', 'manifest.xml'), 'utf8'))[1];
  for (const part of ['Copiar + Colar no Effect Controls não mudou o clipe nem o histórico', 'causa: resultado=none motivo=nopaste animadas=', 'Fluss ' + version, 'Premiere 26', 'detected=none', 'detectWhy=nopaste', 'detectUndo=3/3', 'detectMenu=32599', 'detectParts=1', 'etapas: read_target'])
    assert.ok(e.detail.includes(part), part + ' em ' + e.detail);
  assert.ok(!JSON.stringify(e).includes('A001'), 'o relatório não leva o nome do clipe');
  s.cleanup();
});

test('Windows: ajudante pelo PowerShell (keys.ps1), sem foco nem Deselect All extras', async () => {
  const s = simulate();
  const r = await (await s.host.apply({ bezier: B })).check;
  assert.ok(r.ok, r.message);
  assert.match(r.message, /Ctrl\+Z desfaz/);
  assert.deepStrictEqual(s.spawns.map(x => [x.cmd, path.basename(x.args[x.args.length - 1])]), [['powershell.exe', 'keys.ps1']]);
  assert.ok(!s.log.includes('keys focus') && !s.log.includes('keys deselect'));
  s.cleanup();
});

test('Mac: ajudante pelo osascript (keys-mac.js), Deselect All depois da leitura e foco na Timeline antes de cada colagem', async () => {
  const s = simulate({ platform: 'darwin' });
  const r = await (await s.host.apply({ bezier: B })).check;
  assert.ok(r.ok, r.message);
  assert.match(r.message, /Cmd\+Z desfaz/);
  assert.strictEqual(JSON.stringify(s.spawns.map(x => [x.cmd, x.args.slice(0, 2), path.basename(x.args[x.args.length - 1])])), JSON.stringify([['/usr/bin/osascript', ['-l', 'JavaScript'], 'keys-mac.js']]));
  assert.deepStrictEqual(s.log, ['keys ping', 'keys deselect', 'import', 'select helper', 'keys copy', 'keys focus', 'select n1', 'keys focus', 'keys paste', 'reread video']);
  s.cleanup();
});

test('Mac: sem seleção, repete o Copiar/Colar uma vez, recusa pedindo nova seleção e grava o erro em ~/Library/Application Support/Fluss', async () => {
  const s = simulate({ platform: 'darwin', selectAll: false });
  const r = await s.host.apply({ bezier: B });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /selecione de novo/);
  assert.ok(!s.log.includes('import') && !s.log.includes('keys paste'));
  const [e] = s.errors();
  assert.strictEqual(e.code, 'FLUSS_SELECTION_NOT_PASTED');
  for (const part of ['platform=mac', 'detectRetry=2']) assert.ok(e.detail.includes(part), part + ' em ' + e.detail);
  s.cleanup();
});

test('registro de erros: código próprio, explicação, causa sem caminhos e linhas limitadas', () => {
  const log = require('../src/error-log.cjs');
  // Código do Fluss: o próprio, com a causa anotada.
  const own = Object.assign(new Error('x'), { code: 'FLUSS_PASTE_PARTIAL', cause: 'trocados=1/2' });
  assert.deepStrictEqual(log.fromError(own), { code: 'FLUSS_PASTE_PARTIAL', cause: 'trocados=1/2' });
  // Erro do sistema de arquivos: FLUSS_FILE_<ERRO>, com operação e só o nome do arquivo.
  const home = require('os').homedir();
  const fsErr = Object.assign(new Error(`EPERM: operation not permitted, rename '${home}\\AppData\\Roaming\\Fluss\\helpers\\a.tmp'`), { code: 'EPERM', syscall: 'rename', path: home + '\\AppData\\Roaming\\Fluss\\helpers\\a.tmp' });
  const f = log.fromError(fsErr);
  assert.strictEqual(f.code, 'FLUSS_FILE_EPERM');
  assert.match(f.cause, /^operação=rename arquivo=a\.tmp erro=/);
  // Bug do painel: sem código; a linha vira FLUSS_PANEL_ERROR_IN_<ETAPA>, com tipo, mensagem e arquivo:linha.
  let bug; try { null.x; } catch (e) { bug = e; }
  const b = log.fromError(bug);
  assert.strictEqual(b.code, null);
  assert.match(b.cause, /^TypeError: .* @ apply-flow\.test\.cjs:\d+/);
  const l = log.line({ code: b.code, cause: b.cause, message: 'falhou', measurement: { failedStage: 'model_build', metadata: {}, stages: [] } });
  assert.strictEqual(l.code, 'FLUSS_PANEL_ERROR_IN_MODEL_BUILD');
  assert.match(l.detail, /^Exceção do JavaScript do painel nesta etapa .* · causa: TypeError/);
  // Nenhum caminho com o nome do usuário vai para o registro.
  const p = log.line({ code: f.code, cause: f.cause, message: fsErr.message, measurement: null, extra: { where: 'model_write' } });
  assert.ok(!JSON.stringify(p).includes(home) && !JSON.stringify(p).includes(home.replace(/\\/g, '\\\\')), JSON.stringify(p));
  assert.match(p.message, /'a\.tmp'/);
  assert.strictEqual(p.where, 'model_write');
  assert.match(log.scrub('falhou em C:\\Pasta X\\y\\z.prproj ok'), /z\.prproj ok$/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-')), file = path.join(dir, 'x', 'erros.jsonl');
  for (let i = 0; i < log.MAX_LINES + 5; i++) assert.ok(log.record(file, log.line({ code: 'FLUSS_COPY_HELPER_NOTHING', message: 'm' + i + '\nsegunda linha', measurement: { failedStage: 'copy', metadata: {}, stages: [] } })));
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.strictEqual(lines.length, log.MAX_LINES);
  assert.strictEqual(lines[lines.length - 1].message, 'm' + (log.MAX_LINES + 4), 'só a primeira linha da mensagem');
  assert.ok(lines.every(l => /^F-[0-9A-F]{8}$/.test(l.id) && l.code === 'FLUSS_COPY_HELPER_NOTHING' && !Number.isNaN(Date.parse(l.at))));
  assert.strictEqual(log.record(dir, { a: 1 }), false, 'uma pasta no lugar do arquivo: devolve false');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('modelo real: o silêncio passa a apontar para a pasta dos auxiliares (portável entre PCs)', { skip: !fs.existsSync(path.join(ROOT, 'template', 'FlussModelo.prproj')) }, () => {
  const xml = helper.load(path.join(ROOT, 'template', 'FlussModelo.prproj'));
  const target = 'C:\\Users\\Outra Pessoa\\AppData\\Roaming\\Fluss\\helpers\\silencio-estereo.wav';
  const r = helper.relinkMedia(xml, 'silencio-estereo.wav', target);
  assert.strictEqual(r.count, 1);
  // Nenhum caminho do PC onde o modelo foi salvo (o mesmo que tools/limpar-caminhos.cjs --conferir acha).
  const own = require('../tools/limpar-caminhos.cjs').suspects(r.xml).filter(p => !p.includes('Outra Pessoa'));
  assert.deepStrictEqual(own, [], 'nenhum caminho do PC de desenvolvimento');
  assert.ok(r.xml.includes('<FilePath>' + target + '</FilePath>'));
  assert.ok(r.xml.includes('<ActualMediaFilePath>' + target + '</ActualMediaFilePath>'));
  assert.ok(r.xml.includes('<RelativePath>.\\silencio-estereo.wav</RelativePath>'));
  // O resto do modelo continua utilizável.
  assert.strictEqual(helper.inspect(r.xml).sequenceId, helper.inspect(xml).sequenceId);
});

// 0.5.5: o aquecimento trava o Premiere ~3,4 s por arquivo (custo fixo): roda numa pausa de quem usa, não no hover.
const PAUSE = { warmupStableMs: 0, warmupRetryMs: 0, warmupIdleMs: 0, warmupResponsiveMs: 0 };
const warmed = s => s.log.filter(l => l.startsWith('warmFile'));
const tick = ms => new Promise(r => setTimeout(r, ms));

test('pre-aquecimento: sozinho numa pausa, sem clipe selecionado, um arquivo por vez (Colar atributos e depois Substituir)', async () => {
  const s = simulate({ settingsJson: PAUSE, targetOverride: { error: 'nenhum clipe selecionado' } });
  await tick(5); // o painel acabou de ver o projeto: o uso conta depois disso
  const d = await s.host.warmTick();
  assert.ok(d.go, JSON.stringify(d));
  assert.deepStrictEqual(warmed(s), ['warmFile Fluss_Modelo_atual.prproj']);
  await tick(5);
  await s.host.warmTick();
  assert.deepStrictEqual(warmed(s), ['warmFile Fluss_Modelo_atual.prproj', 'warmFile Fluss_Substituir_atual.prproj']);
  assert.strictEqual((await s.host.warmTick()).why, 'aquecido');
  assert.deepStrictEqual(s.statuses, [], 'sem mensagens no painel');
  s.cleanup();
});

test('pre-aquecimento: não aquece em uso nem com o Premiere reproduzindo; o hover não aquece quando dá para medir a pausa', async () => {
  const s = simulate({ settingsJson: Object.assign({}, PAUSE, { warmupIdleMs: 3000 }) });
  await tick(5); // o painel acabou de ver o projeto: o uso conta depois disso
  assert.strictEqual((await s.host.warmTick()).why, 'em uso');
  await s.host.hover();
  assert.deepStrictEqual(warmed(s), []);
  const p = simulate({ settingsJson: PAUSE, playing: true });
  await tick(5); // o painel acabou de ver o projeto: o uso conta depois disso
  await p.host.warmTick(); // a primeira consulta só guarda onde a agulha está
  await tick(5);
  assert.strictEqual((await p.host.warmTick()).why, 'reproduzindo');
  assert.deepStrictEqual(warmed(p).slice(1), [], 'nada além do primeiro arquivo enquanto reproduz');
  s.cleanup(); p.cleanup();
});

test('pre-aquecimento: sem medição do tempo sem uso, volta a ser pelo hover', async () => {
  const s = simulate({ settingsJson: PAUSE, idleMs: null });
  await tick(5); // o painel acabou de ver o projeto: o uso conta depois disso
  assert.strictEqual((await s.host.warmTick()).why, 'sem tempo de inatividade');
  assert.deepStrictEqual(warmed(s), []);
  await s.host.hover();
  assert.deepStrictEqual(warmed(s), ['warmFile Fluss_Modelo_atual.prproj']);
  s.cleanup();
});

test('pre-aquecimento: desligado no settings.json, o painel nem consulta o Premiere', async () => {
  const s = simulate({ settingsJson: Object.assign({}, PAUSE, { warmup: false }) });
  await tick(5); // o painel acabou de ver o projeto: o uso conta depois disso
  assert.strictEqual((await s.host.warmTick()).why, 'desligado');
  await s.host.hover();
  assert.deepStrictEqual(warmed(s), []);
  s.cleanup();
});
