/* Fluss no CEP: liga a janela (ui/curves.js) ao Premiere.
 * Aplicar: le o clipe, grava a curva num clipe-modelo (copia do projeto-modelo), importa a sequencia
 * auxiliar, confere o clipe-modelo e faz Copiar / Colar atributos no clipe de destino. Um Ctrl+Z desfaz. */
(function () {
  'use strict';
  const cep = window.__adobe_cep__;
  if (!cep || typeof require !== 'function') return; // fora do Premiere: a janela fica so como previa

  const path = require('path'), fs = require('fs'), os = require('os'), childProcess = require('child_process');
  const root = path.resolve(decodeURI(cep.getSystemPath('extension')).replace(/^file:\/*/, ''));
  // A instalacao e um atalho (junction): o Node guarda os modulos pelo caminho real.
  const roots = [root];
  try { roots.push(fs.realpathSync(root)); } catch (_) {}
  const ours = k => roots.some(r => path.resolve(k).toLowerCase().startsWith(r.toLowerCase()));
  const forget = () => Object.keys(require.cache || {}).forEach(k => { if (ours(k)) delete require.cache[k]; });
  forget();

  let planner, helper, profiler, replacer, probe;
  try {
    probe = require(path.join(root, 'src', 'selection-probe.cjs'));
    planner = require(path.join(root, 'src', 'target-plan.cjs'));
    helper = require(path.join(root, 'src', 'helper-project.cjs'));
    profiler = require(path.join(root, 'src', 'apply-timing.cjs'));
    replacer = require(path.join(root, 'src', 'overwrite-project.cjs'));
  } catch (err) {
    window.FlussHostError = 'Falha ao iniciar o painel: ' + (err && err.message || err);
    return;
  }

  const BIN = 'Fluss', PREFIX = 'Fluss Modelo ';
  const TEMPLATE = path.join(root, 'template', 'FlussModelo.prproj');
  const dataDir = path.join(process.env.APPDATA || path.join(os.homedir(), 'Library', 'Application Support'), 'Fluss');
  let busy = false, sampleInSession = 0;
  const usedNames = new Set();
  const HELPER_FILE = path.join(dataDir, 'helpers', 'Fluss_Modelo_atual.prproj');
  // Substituir: arquivo e id de sequência próprios. Alternar no mesmo arquivo o modelo e a sua sequência fazia o
  // Premiere recarregar o arquivo inteiro (~4 s) em metade das aplicações; um id fixo também falha menos.
  const REPLACE_FILE = path.join(dataDir, 'helpers', 'Fluss_Substituir_atual.prproj');
  const REPLACE_ID = '5f1c0de2-8a4b-4c3e-9d21-fc0a5e1b7c33';
  // Substituir: a sua sequência exportada pelo Premiere (lida e apagada em seguida).
  const EXPORT_FILE = path.join(dataDir, 'helpers', 'Fluss_Exportado.prproj');
  const REPLACE_MAX_BYTES = 40 * 1000 * 1000;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Logo depois de uma importação o Premiere segura o arquivo por um instante (EPERM ao trocar): tenta de novo.
  async function saveHelper(file, xml) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (let i = 0; ; i++) {
      try { return helper.save(file, xml, { overwrite: true }); }
      catch (err) {
        if (i >= 20 || !/^(EPERM|EBUSY|EACCES)$/.test(err && err.code)) throw err;
        await sleep(100);
      }
    }
  }
  const xmlText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Arquivos de versoes anteriores (um por aplicacao) nao servem mais: limpeza silenciosa.
  try {
    for (const f of fs.readdirSync(path.dirname(HELPER_FILE)))
      if (/^Fluss_Modelo_\d{4}-\d{6}(-\d+)?\.prproj$/.test(f)) { try { fs.unlinkSync(path.join(path.dirname(HELPER_FILE), f)); } catch (_) {} }
  } catch (_) {}
  const panelStarted = profiler.clock();

  function settings() {
    try { return JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')); } catch (_) { return {}; }
  }

  function evalJSX(code) {
    return new Promise((resolve, reject) => {
      cep.evalScript(code, result => {
        if (result === 'EvalScript error.') return reject(new Error('O ExtendScript do Fluss não respondeu. Use ↻ ou reabra o painel.'));
        let r;
        try { r = JSON.parse(result); } catch (_) { return reject(new Error('Resposta inesperada do Premiere: ' + String(result).slice(0, 200))); }
        resolve(r);
      });
    });
  }
  const call = (fn, arg) => evalJSX(`Fluss.${fn}(${arg === undefined ? '' : JSON.stringify(arg)})`);
  async function must(fn, arg) {
    const r = await call(fn, arg);
    if (r && r.error) throw new Error(r.error);
    return r;
  }

  // Ajudante do Premiere (cep/keys.ps1): manda comandos do menu nativo (Copiar, Colar, Colar atributos, Desfazer,
  // Window > Timelines), sem depender dos atalhos de cada usuario. Fica aberto enquanto o painel existe, para nao
  // pagar a abertura do PowerShell a cada Aplicar. settings.json { "timelineKey": "..." } so se precisar.
  let agent = null;
  function startAgent() {
    if (process.platform !== 'win32') return null;
    const args = ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'cep', 'keys.ps1')];
    const p = childProcess.spawn('powershell.exe', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const a = { p, waiters: [], buf: '' };
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      a.buf += d;
      let i;
      while ((i = a.buf.indexOf('\n')) >= 0) {
        const line = a.buf.slice(0, i).trim();
        a.buf = a.buf.slice(i + 1);
        const w = line && a.waiters.shift();
        if (w) w(line);
      }
    });
    const gone = () => {
      if (agent === a) agent = null;
      a.waiters.splice(0).forEach(w => w('{"ok":false,"error":"O ajudante do Premiere fechou. Aplique de novo."}'));
    };
    p.on('exit', gone);
    p.on('error', gone);
    agent = a;
    return a;
  }
  // extra: campos do pedido (ex.: expect, waitMs). soft: devolve a resposta com ok:false em vez de falhar.
  function keys(action, extra, soft) {
    if (process.platform !== 'win32') return Promise.reject(new Error('Por enquanto o Colar atributos automático só existe no Windows.'));
    const a = agent || startAgent();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        // Sem resposta: o ajudante pode estar travado; o proximo Aplicar abre outro.
        try { a.p.kill(); } catch (_) {}
        reject(new Error('O ajudante do Premiere não respondeu.'));
      }, 15000);
      a.waiters.push(line => {
        clearTimeout(timer);
        let r = null;
        try { r = JSON.parse(line); } catch (_) {}
        if (r && (r.ok || (soft && r.reason))) resolve(r);
        else reject(new Error((r && r.error) || 'O comando do Premiere falhou.'));
      });
      const key = settings().timelineKey;
      a.p.stdin.write(JSON.stringify(Object.assign({ action, timelineKey: action === 'focus' && key ? String(key) : '' }, extra || {})) + '\n');
    });
  }
  // Abre ja ao carregar o painel: o primeiro Aplicar nao espera a compilacao.
  // e ja acha o processo do Premiere (o ping guarda a referencia para os comandos).
  try { if (startAgent()) keys('ping').catch(() => {}); } catch (_) {}
  if (typeof window.addEventListener === 'function') window.addEventListener('unload', () => { try { agent && agent.p.stdin.end(); } catch (_) {} });

  // Projeto-modelo lido uma vez (e de novo so se o arquivo mudar).
  let templateCache = null;
  // O silêncio do modelo (áudio do clipe-modelo) fica ao lado dos arquivos auxiliares, e o modelo passa a apontar
  // para lá: o caminho gravado no modelo é o do PC onde ele foi feito.
  const SILENCE_SRC = path.join(root, 'template', 'silencio-estereo.wav');
  const SILENCE = path.join(dataDir, 'helpers', 'silencio-estereo.wav');
  // Limpeza das cópias do silêncio que sobram no projeto (só arquivos nestas pastas do plugin).
  const slash = p => String(p).replace(/\\/g, '/').toLowerCase().replace(/\/?$/, '/');
  const CLEANUP = { names: ['silencio-estereo.wav'],
    dirs: [...new Set([path.dirname(SILENCE), path.dirname(SILENCE_SRC)].concat((() => { try { return [path.join(fs.realpathSync(root), 'template')]; } catch (_) { return []; } })()).map(slash))] };
  function ensureSilence() {
    fs.mkdirSync(path.dirname(SILENCE), { recursive: true });
    let same = false;
    try { same = fs.statSync(SILENCE).size === fs.statSync(SILENCE_SRC).size; } catch (_) {}
    if (!same && fs.existsSync(SILENCE_SRC)) fs.copyFileSync(SILENCE_SRC, SILENCE);
  }
  function templateXml() {
    const mtime = fs.statSync(TEMPLATE).mtimeMs;
    if (!templateCache || templateCache.mtime !== mtime) {
      ensureSilence();
      templateCache = { mtime, xml: helper.relinkMedia(helper.load(TEMPLATE), 'silencio-estereo.wav', SILENCE).xml };
    }
    return templateCache.xml;
  }

  // ---------- Pre-aquecimento ----------
  // A primeira importação de cada arquivo auxiliar na sessão custa 3-5 s; as seguintes, ~100 ms (mesmo com conteúdo
  // novo). Quando o mouse entra no painel, o painel vê qual caminho o clipe selecionado vai usar (Colar atributos ou
  // Substituir) e o ExtendScript importa esse arquivo no próprio projeto e desfaz na mesma chamada (QE), conferindo
  // que tudo voltou. Não troca de projeto nem de sequência. Desliga com { "warmup": false } no settings.json.
  // Segurança (incidente de 02/12/2026: um aquecimento que importava ~55 MB rodou enquanto um projeto grande abria e o
  // projeto não abriu; e o aquecimento antigo, num projeto temporário, trocava de projeto na frente de quem usava):
  // - nunca roda ao carregar o painel, só quando o mouse entra nele;
  // - só com o projeto aberto há pelo menos PROJECT_STABLE_MS (o painel acompanha o caminho do projeto aberto);
  // - só importa o modelo (pequeno): o arquivo é regravado a partir dele antes, e nada acima de WARM_MAX_BYTES entra;
  // - se algo não sair como esperado, não tenta de novo na sessão.
  const OLD_WARM_PROJECT = path.join(path.dirname(HELPER_FILE), 'Fluss_Aquecimento.prproj');
  let warm = { state: 'idle', files: {} }, warming = null, lastWarmCheck = 0;
  const PROJECT_STABLE_MS = 15000, WARM_MAX_BYTES = 2 * 1024 * 1024;
  let project = { path: null, since: 0 };
  // O projeto-modelo foi gravado no Premiere 26, e uma versão mais antiga não importa projeto de versão mais nova.
  // Abaixo do 26 (23 a 25, sem testes feitos), a aplicação vai sempre pelo Substituir, que parte da exportação da
  // própria sequência do usuário (na versão dele), e o pré-aquecimento (que importa o modelo) não roda.
  const TEMPLATE_PREMIERE = 26;
  const olderThanTemplate = v => !!v && v.major < TEMPLATE_PREMIERE;
  let versionCache = null;
  function premiereVersion() {
    if (versionCache) return Promise.resolve(versionCache);
    return new Promise(done => {
      try {
        cep.evalScript('"v" + String(app.version)', v => {
          const m = /^v(\d+)\.\d+/.exec(typeof v === 'string' ? v : '');
          if (m) versionCache = { major: Number(m[1]), text: v.slice(1) };
          done(versionCache);
        });
      } catch (_) { done(null); }
    });
  }

  function watchProject() {
    return new Promise(done => {
      try {
        cep.evalScript('app.project && app.project.path ? String(app.project.path) : ""', p => {
          if (typeof p === 'string' && p !== 'EvalScript error.' && p !== project.path) project = { path: p, since: Date.now() };
          done();
        });
      } catch (_) { done(); }
    });
  }
  watchProject();
  const watcher = setInterval(watchProject, 3000);
  if (watcher && watcher.unref) watcher.unref();
  const settled = () => {
    const ms = Number.isFinite(settings().warmupStableMs) ? settings().warmupStableMs : PROJECT_STABLE_MS;
    return !!project.path && Date.now() - project.since >= ms;
  };
  function warmup() {
    if (warming) return warming;
    warming = warmupOnce().finally(() => { warming = null; });
    return warming;
  }
  async function warmupOnce() {
    if (settings().warmup === false || busy || warm.state === 'failed') return warm;
    if (warm.files.paste && warm.files.replace) return warm;
    if (!fs.existsSync(TEMPLATE)) return warm;
    if (olderThanTemplate(await premiereVersion())) return Object.assign({}, warm, { waiting: 'Premiere anterior ao 26' });
    // O mouse entra e sai do painel o tempo todo: no máximo uma consulta a cada 3 s.
    const retryMs = Number.isFinite(settings().warmupRetryMs) ? settings().warmupRetryMs : 3000;
    if (Date.now() - lastWarmCheck < retryMs) return warm;
    lastWarmCheck = Date.now();
    await watchProject();
    if (!settled()) return Object.assign({}, warm, { waiting: project.path ? 'projeto aberto há pouco tempo' : 'nenhum projeto aberto' });
    // Qual arquivo a próxima aplicação vai importar, pelo clipe selecionado agora.
    const before = await call('read').catch(() => null);
    if (!before || before.error) return Object.assign({}, warm, { waiting: 'nenhum clipe selecionado' });
    let which = 'paste';
    try { which = planner.needsReplace(before) ? 'replace' : 'paste'; } catch (_) {}
    // Com o palpite já aquecido, aquece o outro: uma seleção parcial no Effect Controls também vai pelo Substituir.
    if (warm.files[which]) which = which === 'replace' ? 'paste' : 'replace';
    if (warm.files[which] || busy) return warm;
    warm = Object.assign({}, warm, { state: 'running', which });
    try {
      const xml = templateXml(), info = helper.inspect(xml);
      const file = which === 'replace' ? REPLACE_FILE : HELPER_FILE;
      const sequenceId = which === 'replace' ? REPLACE_ID : info.sequenceId;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // O arquivo volta a ser o modelo (pequeno): o do Substituir pode ter ficado com a cópia da última aplicação.
      helper.save(file, which === 'replace' ? xml.split(info.sequenceId).join(REPLACE_ID) : xml, { overwrite: true });
      if (fs.statSync(file).size > WARM_MAX_BYTES) throw new Error('Arquivo auxiliar grande demais para o aquecimento: ' + path.basename(file));
      try { fs.unlinkSync(OLD_WARM_PROJECT); } catch (_) {}
      const r = await call('warmFile', { file, sequenceId });
      if (r && r.error) throw new Error(r.error);
      if (r && r.unsupported) { warm = Object.assign({}, warm, { state: 'failed', error: 'Premiere sem desfazer por script' }); return warm; }
      if (r && (r.waiting || r.imported === false)) { warm = Object.assign({}, warm, { state: 'idle' }); return warm; }
      warm = { state: 'done', which, files: Object.assign({}, warm.files, { [which]: true }), ms: r && r.ms, retried: r && r.retried, skipped: r && r.skipped };
    } catch (err) {
      // Sem aquecimento, a primeira aplicação só fica mais lenta: não tenta de novo nesta sessão.
      warm = Object.assign({}, warm, { state: 'failed', error: String(err && err.message || err) });
    }
    return warm;
  }

  const stamp = d => [d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('') + '-' +
    [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join('');

  // ---------- Substituir (efeitos nativos) ----------
  // Exporta a sua sequência (mesma mídia, mesmos ids), deixa nela só o clipe (e o áudio vinculado) com as curvas,
  // importa essa cópia, copia o clipe dela e cola (Ctrl+V) por cima do original: alvo só nas trilhas do clipe e
  // agulha no início dele. Alvo, agulha e seleção voltam ao que eram. Um Ctrl+Z desfaz.
  // ---------- Seleção do Effect Controls ----------
  // Copia e cola a seleção do Effect Controls no próprio clipe (comandos de menu, agulha num tempo sem keyframe),
  // vê o que mudou e desfaz, conferindo que o clipe voltou igual. Veja src/selection-probe.cjs.
  // Devolve { kind: 'keyframes'|'effect'|'none'|'other'|'skip', ids? }. Se não conseguir desfazer, para tudo.
  const PASTE_ATTRIBUTES_NAMES = ['Paste Attributes...', 'Colar atributos...', 'Pegar atributos...', 'Coller les attributs...',
    'Attribute einfügen...', 'Incolla attributi...'];
  async function detectSelection(before) {
    const steps = {};
    let last = Date.now();
    const lap = name => { const now = Date.now(); steps[name] = (steps[name] || 0) + now - last; last = now; };
    const result = await detectSelectionSteps(before, lap);
    return Object.assign({}, result, { steps });
  }
  async function detectSelectionSteps(before, lap) {
    const parts = planner.partsOf(before);
    const items = ['video', 'audio'].filter(k => parts[k] && parts[k].trackIndex >= 0)
      .map(k => ({ kind: k, nodeId: parts[k].nodeId, trackIndex: parts[k].trackIndex, clipIndex: parts[k].clipIndex }));
    if (!items.length) return { kind: 'skip' };
    const req = extra => Object.assign({ sequenceId: before.sequenceId, items }, extra);
    // Os ids dos itens de painel mudam entre sessões: procura pelo texto a cada aplicação. Roda no ajudante ao mesmo
    // tempo que a leitura do clipe no Premiere (são processos diferentes).
    // Tempo da agulha pela leitura que o Aplicar já fez: ler o clipe e mover a agulha vão numa chamada só.
    const t = probe.probeTime(probe.fromRead(before));
    if (!t) return { kind: 'skip' };
    const finding = keys('menufind', { names: probe.EFFECT_CONTROLS_NAMES }).catch(() => ({}));
    const s1 = await must('probeState', req({ setCti: t }));
    const restoreCti = () => { call('probeState', req({ setCti: s1.ctiBefore, skipParts: true })).catch(() => {}); };
    const f = await finding;
    lap('ler');
    if (s1.activeSequenceId !== before.sequenceId) return { kind: 'skip' };
    const effectControlsId = f && f.id ? f.id : 0;
    if (!effectControlsId) { restoreCti(); return { kind: 'nomenu' }; }
    let result = { kind: 'none' };
    try {
      await keys('menu', { ids: [effectControlsId, probe.MENU.copy, probe.MENU.paste] });
      lap('copiarColar');
      let s2 = await must('probeState', req());
      for (let i = 0; i < 5 && s2.undo === s1.undo; i++) { await sleep(40); s2 = await must('probeState', req()); }
      if (s2.undo === s1.undo) return result; // nada foi colado: nada selecionado
      result = probe.diff(s1, s2);
      lap('conferir');
      // Desfaz até o histórico e o clipe voltarem ao que eram (o Premiere às vezes conta a colagem como 2 passos).
      let s3 = s2;
      for (let i = 0; i < 3 && !(s3.undo <= s1.undo && probe.restored(s1, s3)); i++) {
        // Desfaz pelo QE na mesma chamada da leitura; sem ele, pelo menu Edit › Undo.
        s3 = await must('probeState', req({ undo: true }));
        if (s3.undoUnsupported) {
          await keys('menu', { ids: [probe.MENU.undo] });
          s3 = await must('probeState', req());
        }
      }
      lap('desfazer');
      if (!probe.restored(s1, s3))
        throw Object.assign(new Error('A leitura da seleção do Effect Controls mudou o clipe e não consegui desfazer. Confira o clipe e use Ctrl+Z no Premiere; nada mais foi feito.'), { fatal: true });
    } finally {
      // Agulha de volta sem esperar a resposta: as chamadas ao ExtendScript rodam em ordem, a próxima vem depois.
      restoreCti();
    }
    return result;
  }

  // Chamada com a etapa 'plan' do Aplicar ainda aberta.
  async function applyReplace(before, bezier, name, timing, finish, setTarget, only, fromSelection) {
    const rp = planner.planReplace(before, bezier, { name, only });
    const names = (planner.chosenProperties(before, only) || planner.animatedProperties(before)).map(p => p.label).join(', ');
    const items = rp.items.map(i => ({ kind: i.kind, nodeId: i.nodeId, trackIndex: i.trackIndex, clipIndex: i.clipIndex, startTicks: i.startTicks }));
    const target = { sequenceId: before.sequenceId, items };
    setTarget(target);
    timing.end();

    // Leitura completa (vídeo + áudio vinculado, mesmo sem animação): é o que precisa voltar igual.
    timing.begin('read_full');
    const full = await must('readClip', target);
    timing.end();

    timing.begin('export');
    fs.mkdirSync(path.dirname(EXPORT_FILE), { recursive: true });
    await must('exportSequence', { sequenceId: before.sequenceId, file: EXPORT_FILE });
    timing.end();
    timing.begin('model_build');
    const exported = helper.load(EXPORT_FILE);
    try { fs.unlinkSync(EXPORT_FILE); } catch (_) {}
    const built = replacer.build(exported, rp.target, bezier, { newId: REPLACE_ID, name, only: rp.only });
    timing.setMetadata({ chosenProperties: rp.only ? rp.only.length : 'todas', exportedMB: +(exported.length / 1e6).toFixed(1), sourceMB: +(built.xml.length / 1e6).toFixed(2) });
    // A cópia leva só o clipe e o que ele usa; passa disso só com efeitos que guardam muitos dados (ex.: Warp
    // Stabilizer já analisado). Importar um arquivo enorme trava o Premiere: melhor recusar.
    if (built.xml.length > REPLACE_MAX_BYTES)
      throw Object.assign(new Error('Este clipe tem efeitos com dados demais para a curva ser aplicada com segurança.'), { refused: true });
    timing.end();
    timing.begin('model_write');
    await saveHelper(REPLACE_FILE, built.xml);
    timing.end();

    timing.begin('import_helper');
    const dropHelper = settings().dropHelper !== false;
    const source = await must('importSource', { file: REPLACE_FILE, sequenceId: built.sequenceId, name, binName: BIN, removePrefix: PREFIX, cleanup: CLEANUP, dropHelper,
      items: rp.items.map(i => ({ kind: i.kind, trackIndex: i.trackIndex })) });
    timing.end();
    if (source.steps) timing.setMetadata({ importSteps: source.steps });

    timing.begin('verify_helper');
    const check = planner.verifyReplaceSource(full, source);
    if (!check.ok) throw new Error('A cópia do clipe não ficou igual ao original; nada foi trocado.\n' + check.problems.slice(0, 4).join('\n'));
    timing.end();

    // Copiar: confere na área de transferência que saiu um clipe da timeline com o nome do seu clipe (a fonte
    // está ativa e só ele está selecionado). Se o foco estava em outro painel, traz a Timeline e reativa a fonte.
    timing.begin('copy');
    // A área de transferência só traz o lado do vídeo: num clipe só de áudio confere-se apenas que algo foi copiado.
    const expect = rp.target.video ? xmlText(before.clip) : '';
    let copied = await keys('copy', { expect, waitMs: 500 }, true);
    if (!copied.ok) {
      timing.setMetadata({ copyRetry: copied.reason });
      // Foco na timeline: troca de sequência por script (vai à sua e volta à cópia), que leva o foco para a Timeline.
      await keys('focus', { sequence: name });
      await must('toTarget', { sequenceId: before.sequenceId, items: [], open: true });
      await must('toTarget', { sequenceId: source.sequenceId, items: source.sourceItems, open: true });
      copied = await keys('copy', { expect, waitMs: 3000 }, true);
      if (!copied.ok) throw new Error('O Copiar não pegou o clipe da cópia; nada foi trocado. Clique na timeline e aplique de novo.');
    }
    timing.end({ workerMs: copied.ms });

    timing.begin('to_target');
    const prep = await must('preparePaste', { sequenceId: before.sequenceId, items, startTicks: rp.startTicks, helperSequenceId: source.sequenceId, dropHelper });
    if (prep.sequenceId !== before.sequenceId) throw new Error('A sua sequência não ficou ativa; nada foi trocado.');
    timing.end();
    if (prep.steps) timing.setMetadata({ prepareSteps: prep.steps });

    let state = null;
    try {
      timing.begin('paste');
      const pasted = await keys('pasteclip');
      // O Premiere aplica o Colar logo depois do comando: espera os clipes novos aparecerem.
      const t0 = Date.now();
      do {
        state = await must('pasteState', { sequenceId: before.sequenceId, items });
        if (state.replaced === items.length || state.sequences !== prep.sequences) break;
        await sleep(40);
      } while (Date.now() - t0 < 2500);
      if (state.sequences !== prep.sequences) {
        // Foi para o painel Project (duplicou algo): desfaz.
        await keys('undo');
        throw new Error('O Colar foi para outro painel e foi desfeito; seu clipe não mudou. Clique na timeline e aplique de novo.');
      }
      if (state.replaced === 0) throw new Error('O Colar não chegou à timeline; seu clipe não mudou. Clique na timeline e aplique de novo.');
      if (state.replaced !== items.length) throw new Error('Só parte do clipe foi trocada. Use Ctrl+Z no Premiere.');
      timing.end({ workerMs: pasted.ms });
    } finally {
      const fresh = state && state.replaced === items.length ? state.items : null;
      const r0 = Date.now();
      await call('restorePaste', { sequenceId: before.sequenceId, saved: prep.saved, items: fresh || items }).catch(() => {});
      timing.setMetadata({ restoreMs: Date.now() - r0 });
    }

    // Conferência em segundo plano: os clipes novos precisam ter a mesma mídia, trecho, efeitos e keyframes.
    const after = { sequenceId: before.sequenceId, items: state.items };
    setTarget(after);
    const finalCheck = (async () => {
      try {
        timing.begin('read_result');
        const read = await call('readClip', after);
        timing.end();
        timing.begin('verify_result');
        const v = planner.verifyReplace(full, read);
        timing.end({ ok: v.ok });
        if (!v.ok) return finish({ ok: false, message: 'O clipe foi trocado, mas algo além da curva mudou. Use Ctrl+Z no Premiere.\n' + v.problems.slice(0, 4).join('\n') }, 'verify_result');
        return finish({ ok: true, message: 'Curva aplicada em ' + names + (fromSelection ? ' (seleção do Effect Controls)' : '') + ' · ' + before.clip + ', clipe substituído; keyframes e valores conferidos. Ctrl+Z desfaz.', target: planner.describe(read, only) });
      } catch (err) {
        timing.end({ ok: false });
        return finish({ ok: false, message: 'O clipe foi trocado, mas a conferência falhou: ' + String(err && err.message || err) + '\nConfira o clipe; Ctrl+Z desfaz.' });
      } finally {
        busy = false;
      }
    })();
    return { ok: true, pending: true, message: 'Clipe ' + before.clip + ' substituído. Conferindo…', check: finalCheck };
  }

  window.FlussHost = {
    // only: propriedades escolhidas no painel (null = todas).
    async getTarget({ only } = {}) {
      return planner.describe(await call('read'), only);
    },

    async apply({ bezier, only = null }) {
      if (busy) return { ok: false, message: 'Já estou aplicando uma curva.' };
      // Aquecimento em andamento: a aplicação espera ele terminar (usa o mesmo arquivo).
      if (warming) await warming.catch(() => {});
      if (busy) return { ok: false, message: 'Já estou aplicando uma curva.' };
      if (!fs.existsSync(TEMPLATE)) return { ok: false, message: 'Falta o projeto-modelo: template\\FlussModelo.prproj (veja o README).' };
      busy = true;
      let target = null, inBackground = false;
      const timing = profiler.createMeasurement({ metadata: {
        sampleInSession: ++sampleInSession, panelAgeMs: Math.round(profiler.clock() - panelStarted)
      } });
      const finish = (response, failedStage) => {
        const measurement = timing.finish(response.ok, failedStage);
        const storage = profiler.saveMeasurement(path.join(dataDir, 'measurements', 'apply-timings.json'), measurement);
        return { ...response, measurement: { ...measurement, ...storage },
          message: response.message + '\n' + profiler.formatMeasurement(measurement) +
            '\nRegistro da medição: ' + storage.recordingMs.toFixed(1) + ' ms' + (storage.saved ? '' : ' (não foi salvo)') };
      };
      try {
        const version = await premiereVersion(), older = olderThanTemplate(version);
        if (version) timing.setMetadata({ premiere: version.text });
        timing.begin('read_target');
        const before = await call('read');
        timing.end();
        // Propriedade(s) selecionada(s) no Effect Controls: recebem a curva no lugar da escolha do painel.
        let chosen = only, fromSelection = false;
        if (before && !before.error && settings().detectSelection !== false) {
          timing.begin('detect');
          const found = await detectSelection(before);
          timing.end();
          timing.setMetadata({ detected: found.kind, detectSteps: found.steps });
          const animated = new Set(planner.animatedProperties(before).map(p => p.id));
          const ids = (found.ids || []).filter(id => animated.has(id));
          // Só as propriedades selecionadas recebem a curva: sem seleção reconhecida, nada muda.
          if (!ids.length) {
            const message = found.kind === 'nomenu' ? 'Não achei Window › Effect Controls no menu do Premiere (idioma sem suporte?). Nada foi mudado.'
              : found.kind === 'skip' ? 'Selecione o clipe na timeline da sua sequência.'
              : (found.ids && found.ids.length ? 'Os keyframes selecionados não podem receber curva.'
                : 'Selecione no Effect Controls os keyframes que vão receber a curva.');
            throw Object.assign(new Error(message), { refused: true });
          }
          chosen = ids; fromSelection = true;
          // Nomes das propriedades (ex.: "Basic 3D › Swivel"), sem nome de clipe: para entender uma aplicação depois.
          const labels = planner.animatedProperties(before).filter(p => ids.includes(p.id)).map(p => p.label);
          timing.setMetadata({ detectedCount: ids.length, detectedProperties: labels });
        }
        timing.begin('plan');
        // Nome de sequencia unico: duas aplicacoes no mesmo segundo ganham -2, -3...
        const base = PREFIX + stamp(new Date());
        let name = base;
        for (let n = 2; usedNames.has(name); n++) name = base + '-' + n;
        usedNames.add(name);
        // Efeito nativo animado (Transform...) ou só parte das propriedades: Colar atributos duplicaria o efeito
        // (ou colaria o efeito inteiro), então o clipe é substituído. Premiere anterior ao 26: sempre (veja acima).
        if (older || planner.needsReplace(before, chosen)) {
          timing.setMetadata({ mode: 'replace' });
          const r = await applyReplace(before, bezier, name, timing, finish, t => { target = t; }, chosen, fromSelection);
          if (r.check) inBackground = true;
          return r;
        }
        const plan = planner.plan(before, bezier, { includeStatic: true, name });
        // Itens do alvo (video e/ou audio), com a posicao de cada um para o ExtendScript ir direto a eles.
        target = { sequenceId: before.sequenceId, items: plan.items };
        timing.end();

        timing.begin('template_read');
        const previousCache = templateCache, xml = templateXml();
        timing.setMetadata({ templateCacheHit: previousCache !== null && templateCache === previousCache });
        timing.end();
        timing.begin('model_build');
        const prepared = helper.prepare(xml, plan, name);
        timing.end();
        timing.begin('model_write');
        // Sempre o mesmo arquivo: so a primeira importacao da sessao paga a abertura do projeto pelo Premiere.
        const file = HELPER_FILE;
        await saveHelper(file, prepared.xml);
        timing.end();

        // Mesma chamada e mesma ordem do motor de referência.
        timing.begin('import_helper');
        const parts = planner.partsOf(before), dur = d => ({ durationTicks: String(BigInt(d.endTicks) - BigInt(d.startTicks)) });
        const dropHelper = settings().dropHelper !== false;
        const imported = await must('importHelper', { file, sequenceId: prepared.sequenceId, name, binName: BIN, removePrefix: PREFIX, cleanup: CLEANUP, dropHelper,
          video: parts.video ? dur(parts.video) : null, audio: parts.audio ? dur(parts.audio) : null });
        const helperParts = planner.partsOf(imported);
        const helperItems = ['video', 'audio'].filter(k => parts[k]).map(k => ({ kind: k, nodeId: helperParts[k] && helperParts[k].nodeId }));
        timing.end();
        if (imported.steps) timing.setMetadata({ importSteps: imported.steps });

        timing.begin('verify_helper');
        const check = planner.verifyHelper(plan, imported);
        if (!check.ok) throw new Error('O clipe-modelo não ficou igual ao seu clipe; nada foi colado.\n' + check.problems.slice(0, 4).join('\n'));
        timing.end();

        timing.begin('copy');
        // Confere que copiou exatamente o clipe-modelo (nome unico). Se o foco estava em outro painel, traz a
        // Timeline para o foco pelo menu Window > Timelines > <auxiliar> e reativa a auxiliar por script.
        // O XML da area de transferencia so traz o lado do video: num alvo so de audio confere-se apenas que algo foi copiado.
        const expect = parts.video ? name : '';
        let copied = await keys('copy', { expect, waitMs: 500 }, true);
        if (!copied.ok) {
          timing.setMetadata({ copyRetry: copied.reason });
          await keys('focus', { sequence: name });
          await must('toTarget', { sequenceId: target.sequenceId, items: [], open: true });
          await must('toTarget', { sequenceId: imported.sequenceId, items: helperItems, open: true });
          copied = await keys('copy', { expect, waitMs: 3000 }, true);
          if (!copied.ok) throw new Error(copied.reason === 'wrong'
            ? 'O Copiar pegou outra coisa, não o clipe-modelo; nada foi colado. Clique na timeline e aplique de novo.'
            : 'O Copiar não chegou à timeline do Premiere; nada foi colado. Clique na timeline e aplique de novo.');
        }
        timing.end({ workerMs: copied.ms });

        timing.begin('to_target');
        // A auxiliar sai aqui, depois do Copiar conferido: o Premiere volta sozinho para a sua sequência.
        const now = await must('toTarget', Object.assign({ helperSequenceId: imported.sequenceId, dropHelper }, target));
        if (now.sequenceId !== target.sequenceId) throw new Error('A sua sequência não ficou ativa; nada foi colado.');
        timing.end();

        timing.begin('paste');
        // Edit > Paste Attributes...: id procurado pelo texto do menu (varia entre versões); 11301 no Premiere 26.
        const pa = await keys('menufind', { names: PASTE_ATTRIBUTES_NAMES }).catch(() => ({}));
        const pasted = await keys('paste', { id: pa && pa.id ? pa.id : 11301 });
        timing.end({ workerMs: pasted.ms });

        // A colagem terminou: responde ja e confere em segundo plano (economiza ~0,5 s de espera).
        // A janela recebe `check` e troca a mensagem quando a conferencia acabar; se algo estiver errado,
        // o aviso aparece em seguida. Outro Aplicar fica bloqueado ate a conferencia terminar.
        inBackground = true;
        const finalCheck = (async () => {
          try {
            timing.begin('read_result');
            const read = await call('readClip', target);
            timing.end();
            if (read && read.activeSequenceId && read.activeSequenceId !== target.sequenceId)
              return finish({ ok: false, message: 'A colagem pode ter ido para outra sequência aberta. Confira antes de usar Ctrl+Z: ele desfaz a última ação do Premiere.' }, 'read_result');
            timing.begin('verify_result');
            const after = planner.verify(plan, read);
            timing.end({ ok: after.ok });
            if (!after.ok) return finish({ ok: false, message: 'A colagem mudou mais do que a curva. Use Ctrl+Z no Premiere.\n' + after.problems.slice(0, 4).join('\n') }, 'verify_result');
            timing.begin('describe_target');
            const description = planner.describe(read);
            timing.end();
            return finish({ ok: true, message: 'Atributos colados em ' + before.clip + '; keyframes e valores conferidos. Ctrl+Z desfaz.', target: description });
          } catch (err) {
            timing.end({ ok: false });
            return finish({ ok: false, message: 'A curva foi colada, mas a conferência falhou: ' + String(err && err.message || err) + '\nConfira o clipe; Ctrl+Z desfaz.' });
          } finally {
            busy = false;
          }
        })();
        return { ok: true, pending: true, message: 'Atributos colados em ' + before.clip + '. Conferindo…', check: finalCheck };
      } catch (err) {
        timing.end({ ok: false });
        if (target) {
          timing.begin('recover_target');
          await call('select', target).catch(() => {});
          timing.end();
        }
        return finish({ ok: false, message: String(err && err.message || err) });
      } finally {
        if (!inBackground) busy = false;
      }
    },

    // Diagnóstico: só a detecção da seleção do Effect Controls (copia, cola, vê o que mudou e desfaz).
    async detectSelection() {
      const before = await call('read');
      if (!before || before.error) return { kind: 'skip', error: before && before.error };
      return Object.assign({ properties: planner.animatedProperties(before) }, await detectSelection(before));
    },

    warmupState() { return Object.assign({}, warm); },
    warmup,

    // Recarrega o ExtendScript e a pagina, para valer a versao atual dos arquivos sem reiniciar o Premiere.
    reload() {
      forget();
      const jsx = path.join(root, 'jsx', 'fluss.jsx').replace(/\\/g, '/');
      cep.evalScript(`$.evalFile(${JSON.stringify(jsx)})`, () => location.reload());
    }
  };
}());
