/* Fluss no CEP: liga a janela (ui/curves.js) ao Premiere.
 * Aplicar: le o clipe, grava a curva num clipe-modelo (copia do projeto-modelo), importa a sequencia
 * auxiliar, confere o clipe-modelo e faz Copiar / Colar atributos no clipe de destino. Um Ctrl+Z (Cmd+Z no Mac) desfaz.
 * Windows e macOS: o que muda é o ajudante de menus (cep/keys.ps1 ou cep/keys-mac.js) e alguns cuidados de foco no Mac. */
(function () {
  'use strict';
  const cep = window.__adobe_cep__;
  if (!cep || typeof require !== 'function') return; // fora do Premiere: a janela fica so como previa

  const path = require('path'), fs = require('fs'), os = require('os'), childProcess = require('child_process');
  // macOS (contribuição da comunidade, veja cep/keys-mac.js): mesmo fluxo, outro ajudante e mais cuidado com o foco.
  const MAC = process.platform === 'darwin';
  // Desfazer com o atalho de cada sistema, nas mensagens.
  const UNDO = MAC ? 'Cmd+Z' : 'Ctrl+Z';
  // file:///C:/... -> C:/... no Windows; file:///Users/... -> /Users/... no Mac (a barra inicial fica).
  const extension = decodeURI(cep.getSystemPath('extension'));
  const root = path.resolve(MAC ? extension.replace(/^file:\/\//, '') : extension.replace(/^file:\/*/, ''));
  // A instalacao e um atalho (junction): o Node guarda os modulos pelo caminho real.
  const roots = [root];
  try { roots.push(fs.realpathSync(root)); } catch (_) {}
  const ours = k => roots.some(r => path.resolve(k).toLowerCase().startsWith(r.toLowerCase()));
  const forget = () => Object.keys(require.cache || {}).forEach(k => { if (ours(k)) delete require.cache[k]; });
  forget();

  // %APPDATA%\Fluss no Windows, ~/Library/Application Support/Fluss no Mac (o Frey Hub lê o registro de erros dos dois).
  const dataDir = MAC ? path.join(process.env.HOME || os.homedir(), 'Library', 'Application Support', 'Fluss')
    : path.join(process.env.APPDATA || path.join(os.homedir(), 'Library', 'Application Support'), 'Fluss');
  // Erros com código e o que foi feito, para o relatório do Frey Hub (src/error-log.cjs).
  const ERRORS_FILE = path.join(dataDir, 'erros.jsonl');
  let version = '';
  try { version = (/ExtensionBundleVersion="([^"]+)"/.exec(fs.readFileSync(path.join(root, 'CSXS', 'manifest.xml'), 'utf8')) || [])[1] || ''; } catch (_) {}

  let planner, helper, profiler, replacer, probe, errorLog, codes, schedule;
  try {
    errorLog = require(path.join(root, 'src', 'error-log.cjs'));
    codes = require(path.join(root, 'src', 'error-codes.cjs'));
    probe = require(path.join(root, 'src', 'selection-probe.cjs'));
    planner = require(path.join(root, 'src', 'target-plan.cjs'));
    helper = require(path.join(root, 'src', 'helper-project.cjs'));
    profiler = require(path.join(root, 'src', 'apply-timing.cjs'));
    replacer = require(path.join(root, 'src', 'overwrite-project.cjs'));
    schedule = require(path.join(root, 'src', 'warm-schedule.cjs'));
  } catch (err) {
    window.FlussHostError = 'Falha ao iniciar o painel: ' + (err && err.message || err);
    // Sem o módulo de registro: a linha vai direto, no mesmo formato.
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.appendFileSync(ERRORS_FILE, JSON.stringify({ id: 'F-START' + Date.now().toString(16).slice(-3).toUpperCase(), at: new Date().toISOString(), tool: 'Fluss',
        code: 'FLUSS_PANEL_START_FAILED', message: window.FlussHostError.slice(0, 300), where: 'start', detail: ('Fluss ' + version + ' · ' + (err && err.stack || err)).slice(0, 1000), related: '' }) + '\n');
    } catch (_) {}
    return;
  }

  const BIN = 'Fluss', PREFIX = 'Fluss Modelo ';
  const TEMPLATE = path.join(root, 'template', 'FlussModelo.prproj');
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
  // O que o ajudante viu na área de transferência quando o Copiar não bateu (formatos, tamanho, sem nomes).
  const copyInfo = (last, first) => (first ? ' copia1=[' + first + ']' : '') + (last && last.info ? ' copia2=[' + last.info + ']' : '');
  const xmlText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Arquivos de versoes anteriores (um por aplicacao) nao servem mais: limpeza silenciosa.
  try {
    for (const f of fs.readdirSync(path.dirname(HELPER_FILE)))
      if (/^Fluss_Modelo_\d{4}-\d{6}(-\d+)?\.prproj$/.test(f)) { try { fs.unlinkSync(path.join(path.dirname(HELPER_FILE), f)); } catch (_) {} }
  } catch (_) {}
  // Substituir num arquivo próprio da sessão (liga sozinho depois de uma importação vazia; veja applyReplace).
  // replaceFresh: o caminho desse arquivo, ou null.
  let replaceFresh = null, replaceFreshCount = 0;
  const FRESH_REPLACE = /^Fluss_Substituir_\d{4}-\d{6}-\d+\.prproj$/;
  function removeFreshReplaceFiles(keep) {
    try {
      for (const f of fs.readdirSync(path.dirname(REPLACE_FILE)))
        if (FRESH_REPLACE.test(f) && (!keep || path.join(path.dirname(REPLACE_FILE), f) !== keep)) { try { fs.unlinkSync(path.join(path.dirname(REPLACE_FILE), f)); } catch (_) {} }
    } catch (_) {}
  }
  removeFreshReplaceFiles();
  // randomBytes existe em todo Node do CEP (randomUUID não, no Premiere 23).
  const freshUuid = () => { const h = require('crypto').randomBytes(16).toString('hex');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-8' + h.slice(17, 20) + '-' + h.slice(20, 32); };
  const panelStarted = profiler.clock();

  function settings() {
    try { return JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')); } catch (_) { return {}; }
  }

  // Erro com código (catálogo em src/error-codes.cjs) e a causa técnica, para o registro de erros.
  const coded = (code, message, cause, extra) => Object.assign(new Error(message), { code, cause: cause || '' }, extra);
  // Resposta de erro do ExtendScript: código, função e (numa exceção do próprio Premiere) a linha.
  const scriptCause = (fn, r) => 'função=' + (r.fn || fn) + (r.premiere && r.line ? ' linha=' + r.line : '') + (r.premiere ? ' exceção do Premiere' : '') + ' erro=' + r.error;
  const scriptError = (fn, r) => coded(codes.valid(r.code) ? r.code : codes.scriptCode(fn), r.error, scriptCause(fn, r));

  function evalJSX(code, fn) {
    return new Promise((resolve, reject) => {
      cep.evalScript(code, result => {
        if (result === 'EvalScript error.')
          return reject(coded('FLUSS_SCRIPT_NOT_LOADED', 'O ExtendScript do Fluss não respondeu. Use ↻ ou reabra o painel.', 'função=' + fn + ' resposta=EvalScript error.'));
        let r;
        try { r = JSON.parse(result); }
        catch (_) { return reject(coded('FLUSS_SCRIPT_BAD_REPLY', 'Resposta inesperada do Premiere: ' + String(result).slice(0, 200), 'função=' + fn + ' resposta=' + String(result).slice(0, 160))); }
        resolve(r);
      });
    });
  }
  const call = (fn, arg) => evalJSX(`Fluss.${fn}(${arg === undefined ? '' : JSON.stringify(arg)})`, fn);
  async function must(fn, arg) {
    const r = await call(fn, arg);
    if (r && r.error) throw scriptError(fn, r);
    return r;
  }

  // Ajudante do Premiere: manda comandos do menu nativo (Copiar, Colar, Colar atributos, Desfazer, Window > Timelines),
  // sem depender dos atalhos de cada usuario. Windows: cep/keys.ps1 pelo PowerShell. macOS: cep/keys-mac.js pelo
  // osascript, clicando nos menus pela Acessibilidade (o Premiere precisa estar liberado em Privacidade e Segurança ›
  // Acessibilidade). Os dois falam o mesmo protocolo: uma linha JSON por pedido. Fica aberto enquanto o painel existe,
  // para nao pagar a abertura a cada Aplicar. settings.json { "timelineKey": "..." } so se precisar (Windows).
  const AGENT = MAC ? { cmd: '/usr/bin/osascript', args: ['-l', 'JavaScript', path.join(root, 'cep', 'keys-mac.js')], options: {} }
    : process.platform === 'win32' ? { cmd: 'powershell.exe', args: ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'cep', 'keys.ps1')], options: { windowsHide: true } }
    : null;
  let agent = null;
  function startAgent() {
    if (!AGENT) return null;
    const p = childProcess.spawn(AGENT.cmd, AGENT.args, Object.assign({ stdio: ['pipe', 'pipe', 'pipe'] }, AGENT.options));
    const a = { p, waiters: [], buf: '', stderr: '' };
    p.stdout.setEncoding('utf8');
    // O fim do stderr vai na causa se o ajudante fechar.
    if (p.stderr && typeof p.stderr.on === 'function') p.stderr.on('data', d => { a.stderr = (a.stderr + String(d)).slice(-300); });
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
    const gone = (code, cause) => {
      if (agent === a) agent = null;
      const reply = JSON.stringify({ ok: false, code, error: 'O ajudante do Premiere fechou. Aplique de novo.', cause });
      a.waiters.splice(0).forEach(w => w(reply));
    };
    p.on('exit', (exit, signal) => gone('FLUSS_AGENT_CLOSED', 'saída=' + exit + (signal ? ' sinal=' + signal : '') + (a.stderr ? ' stderr=' + a.stderr.trim() : '')));
    p.on('error', err => gone('FLUSS_AGENT_START_FAILED', String(err && err.message || err)));
    agent = a;
    return a;
  }
  // extra: campos do pedido (ex.: expect, waitMs). soft: devolve a resposta com ok:false em vez de falhar.
  function keys(action, extra, soft) {
    if (!AGENT)
      return Promise.reject(coded('FLUSS_NOT_WINDOWS', 'O Fluss funciona no Windows e no macOS.', 'plataforma=' + process.platform + ' ação=' + action));
    const a = agent || startAgent();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        // Sem resposta: o ajudante pode estar travado; o proximo Aplicar abre outro.
        try { a.p.kill(); } catch (_) {}
        reject(coded('FLUSS_AGENT_TIMEOUT', 'O ajudante do Premiere não respondeu.', 'ação=' + action + ' espera=15000ms'));
      }, 15000);
      a.waiters.push(line => {
        clearTimeout(timer);
        let r = null;
        try { r = JSON.parse(line); } catch (_) {}
        if (r && (r.ok || (soft && r.reason))) return resolve(r);
        if (!r) return reject(coded('FLUSS_AGENT_BAD_REPLY', 'O ajudante do Premiere respondeu algo inesperado.', 'ação=' + action + ' resposta=' + String(line).slice(0, 160)));
        // Código do ajudante (keys.ps1 ou keys-mac.js); a linha e o tipo só numa exceção do PowerShell sem código próprio.
        const code = codes.valid(r.code) ? r.code : codes.agentCode(action);
        const own = !/^FLUSS_AGENT_ERROR_IN_/.test(code);
        reject(coded(code, r.error || 'O comando do Premiere ' + action + ' falhou.', 'ação=' + (r.action || action) +
          (!own && r.line ? ' linha=' + r.line : '') + (!own && r.type ? ' tipo=' + r.type : '') + (r.reason ? ' motivo=' + r.reason : '') +
          (r.cause ? ' ' + r.cause : '') + (r.ms !== undefined ? ' ms=' + r.ms : '') + ' erro=' + (r.error || '')));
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
  // stamp: número de versão do projeto a gravar no modelo (Premiere 23 a 25; veja "Versão do projeto" abaixo).
  function templateXml(stamp = null) {
    const mtime = fs.statSync(TEMPLATE).mtimeMs;
    if (!templateCache || templateCache.mtime !== mtime || templateCache.stamp !== stamp) {
      ensureSilence();
      const xml = helper.relinkMedia(helper.load(TEMPLATE), 'silencio-estereo.wav', SILENCE).xml;
      templateCache = { mtime, stamp, xml: stamp ? helper.withProjectVersion(xml, stamp) : xml };
    }
    return templateCache.xml;
  }

  // ---------- Pre-aquecimento ----------
  // A primeira importação de cada arquivo auxiliar na sessão trava o Premiere por ~3,4 s (5 s na primeira da sessão),
  // qualquer que seja o tamanho do arquivo; as seguintes, ~150 ms (mesmo com conteúdo novo). O ExtendScript importa o
  // arquivo no próprio projeto e desfaz na mesma chamada (QE), conferindo que tudo voltou. Não troca de projeto nem
  // de sequência. Desliga com { "warmup": false } no settings.json.
  // Quando (src/warm-schedule.cjs): numa pausa de quem usa, sem teclado e mouse no computador há 3 s (o ajudante de
  // menus mede), com o Premiere parado (a agulha não anda) e respondendo rápido. Um arquivo por pausa: primeiro o do
  // Colar atributos, na pausa seguinte o do Substituir. Não depende de clipe selecionado. Até a 0.5.4 rodava quando o
  // mouse entrava no painel, e a trava caía justo quando a pessoa ia usar o painel; o hover só vale agora se o tempo
  // sem uso não puder ser medido.
  // Segurança (incidente de 02/12/2026: um aquecimento que importava ~55 MB rodou enquanto um projeto grande abria e o
  // projeto não abriu; e o aquecimento antigo, num projeto temporário, trocava de projeto na frente de quem usava):
  // - nunca roda ao carregar o painel: só com o projeto aberto há pelo menos PROJECT_STABLE_MS, depois de alguém
  //   usar o Premiere com ele aberto e com o Premiere respondendo rápido há alguns segundos;
  // - só importa o modelo (pequeno): o arquivo é regravado a partir dele antes, e nada acima de WARM_MAX_BYTES entra;
  // - se algo não sair como esperado, não tenta de novo na sessão.
  const OLD_WARM_PROJECT = path.join(path.dirname(HELPER_FILE), 'Fluss_Aquecimento.prproj');
  let warm = { state: 'idle', files: {} }, warming = null, lastWarmCheck = 0;
  const PROJECT_STABLE_MS = 15000, WARM_MAX_BYTES = 2 * 1024 * 1024, WARM_TICK_MS = 1500;
  let project = { path: null, since: 0 };
  // O que o agendador acompanha (veja src/warm-schedule.cjs). idleSource: 'unknown' até a primeira medição,
  // 'ok' ou 'none' (ajudante sem a medição: o hover volta a valer).
  const pause = { slowAt: Date.now(), input: null, lastWarmEnd: 0, playing: false, last: null, movedAt: 0, idleSource: 'unknown', why: '' };
  // Reproduzindo: a agulha andou há menos que isso (em loop, ela para um instante no fim antes de voltar ao início).
  const PLAYING_HOLD_MS = 5000;
  // ---------- Versão do projeto (Premiere 23 a 25) ----------
  // O projeto-modelo foi gravado no Premiere 26, e uma versão mais antiga recusa importar projeto de versão mais nova
  // pelo número do cabeçalho. Abaixo do 26 o modelo é gravado com o número da versão de quem usa, e o Fluss funciona
  // igual ao 26 (Colar atributos, Substituir e pré-aquecimento). O número vem, em ordem:
  //   1. da exportação da sequência (modo Substituir): é exatamente o desta versão do Premiere;
  //   2. do cabeçalho do projeto aberto: gravado por esta versão ou por uma anterior, então ela importa esse número.
  // Sem nenhum dos dois (projeto que não dá para ler), a aplicação vai pelo Substituir e aprende o número com ela.
  // Se esta versão recusar o modelo regravado (importação ou conferência do clipe-modelo falham, antes de tocar no
  // seu clipe), a aplicação segue pelo Substituir na mesma hora e o modelo não é mais usado na sessão.
  const TEMPLATE_PREMIERE = 26;
  const olderThanTemplate = v => !!v && v.major < TEMPLATE_PREMIERE;
  let versions = { template: null, exported: null, project: null, projectKey: '', rejected: null };
  function templateVersion() {
    if (versions.template === null) versions.template = helper.fileProjectVersion(TEMPLATE);
    return versions.template;
  }
  function openProjectVersion() {
    if (!project.path) return null;
    let key = project.path;
    try { key += '|' + fs.statSync(project.path).mtimeMs; } catch (_) { return null; }
    if (versions.projectKey !== key) versions = Object.assign({}, versions, { projectKey: key, project: helper.fileProjectVersion(project.path) });
    return versions.project;
  }
  // { use: usar o modelo, stamp: número a gravar nele (null = como está), why: para o relatório }
  function templatePlan(premiere) {
    if (!olderThanTemplate(premiere)) return { use: true, stamp: null, why: '' };
    if (versions.rejected) return { use: false, stamp: null, why: 'modelo recusado nesta sessão (' + versions.rejected + ')' };
    const own = templateVersion(), host = versions.exported || openProjectVersion();
    if (!own) return { use: false, stamp: null, why: 'versão do modelo ilegível' };
    if (!host) return { use: false, stamp: null, why: 'versão do projeto desconhecida' };
    return { use: true, stamp: host < own ? host : null, why: 'projeto v' + host + (versions.exported ? ' (exportação)' : ' (projeto aberto)') };
  }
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

  function seeProject(p) {
    if (typeof p === 'string' && p !== 'EvalScript error.' && p !== project.path) project = { path: p, since: Date.now() };
  }
  function watchProject() {
    return new Promise(done => {
      try {
        cep.evalScript('app.project && app.project.path ? String(app.project.path) : ""', p => { seeProject(p); done(); });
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
  const warmTargets = () => ['paste', 'replace'].filter(w => !warm.files[w]);
  function warmup() {
    if (warming) return warming;
    warming = warmupOnce().finally(() => { warming = null; });
    return warming;
  }
  async function warmupOnce() {
    if (settings().warmup === false || busy || warm.state === 'failed') return warm;
    if (!warmTargets().length) return warm;
    if (!fs.existsSync(TEMPLATE)) return warm;
    // Pedidos seguidos (hover, diagnóstico): no máximo uma consulta a cada 3 s.
    const retryMs = Number.isFinite(settings().warmupRetryMs) ? settings().warmupRetryMs : 3000;
    if (Date.now() - lastWarmCheck < retryMs) return warm;
    lastWarmCheck = Date.now();
    await watchProject();
    if (!settled()) return Object.assign({}, warm, { waiting: project.path ? 'projeto aberto há pouco tempo' : 'nenhum projeto aberto' });
    // Premiere 23 a 25: o modelo vai com o número de versão do projeto de quem usa (veja "Versão do projeto").
    const tp = templatePlan(await premiereVersion());
    if (!tp.use) return Object.assign({}, warm, { waiting: tp.why });
    // Primeiro o Colar atributos (o caminho da maioria das aplicações), depois o Substituir.
    const which = warmTargets()[0];
    if (busy) return warm;
    warm = Object.assign({}, warm, { state: 'running', which });
    let tried = false;
    try {
      const xml = templateXml(tp.stamp), info = helper.inspect(xml);
      const file = which === 'replace' ? REPLACE_FILE : HELPER_FILE;
      const sequenceId = which === 'replace' ? REPLACE_ID : info.sequenceId;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // O arquivo volta a ser o modelo (pequeno): o do Substituir pode ter ficado com a cópia da última aplicação.
      helper.save(file, which === 'replace' ? xml.split(info.sequenceId).join(REPLACE_ID) : xml, { overwrite: true });
      if (fs.statSync(file).size > WARM_MAX_BYTES)
        throw coded('FLUSS_WARMUP_FILE_TOO_BIG', 'Arquivo auxiliar grande demais para o aquecimento: ' + path.basename(file), 'bytes=' + fs.statSync(file).size + ' limite=' + WARM_MAX_BYTES);
      try { fs.unlinkSync(OLD_WARM_PROJECT); } catch (_) {}
      tried = true;
      const r = await call('warmFile', { file, sequenceId });
      if (r && r.waiting) tried = false;
      if (r && r.error) throw scriptError('warmFile', r);
      if (r && r.unsupported) { warm = Object.assign({}, warm, { state: 'failed', error: 'Premiere sem desfazer por script' }); return warm; }
      // Com o número de versão regravado, uma importação vazia pode ser esta versão recusando o modelo: não insiste.
      if (r && r.imported === false && tp.stamp) { warm = Object.assign({}, warm, { state: 'failed', error: 'modelo v' + tp.stamp + ' não importou' }); return warm; }
      if (r && (r.waiting || r.imported === false)) { warm = Object.assign({}, warm, { state: 'idle' }); return warm; }
      warm = { state: 'done', which, files: Object.assign({}, warm.files, { [which]: true }), ms: r && r.ms, retried: r && r.retried, skipped: r && r.skipped };
    } catch (err) {
      // Sem aquecimento, a primeira aplicação só fica mais lenta: não tenta de novo nesta sessão. Fica no registro de
      // erros: um aquecimento que não desfez pode ter deixado uma sequência "Fluss Modelo" no projeto.
      warm = Object.assign({}, warm, { state: 'failed', error: String(err && err.message || err) });
      const premiere = versionCache ? 'Premiere ' + versionCache.text + ' · ' : '';
      const e = errorLog.fromError(err);
      errorLog.record(ERRORS_FILE, errorLog.line({ code: e.code, cause: e.cause + ' · ' + premiere + 'arquivo=' + which, message: warm.error, measurement: null, extra: { fluss: version, where: 'warmup' } }));
    } finally {
      // A próxima importação só numa próxima pausa (o Premiere acabou de travar por alguns segundos).
      if (tried) pause.lastWarmEnd = Date.now();
    }
    return warm;
  }

  // Uma volta do agendador: lê o projeto e a agulha; se o resto deixa, mede o tempo sem uso; e aquece se for a hora.
  async function warmTick() {
    const cfg = schedule.config(settings());
    const state = () => ({ enabled: settings().warmup !== false, failed: warm.state === 'failed', pending: warmTargets().length > 0,
      busy: !!(warming || busy), project, slowAt: pause.slowAt, input: pause.input, lastWarmEnd: pause.lastWarmEnd, playing: pause.playing });
    let d = schedule.wanted(state());
    if (!d.go || warming || busy) return done(d.go ? { go: false, why: 'ocupado' } : d); // nem consulta o Premiere
    const t0 = Date.now();
    let r = null;
    try { r = await call('poll'); } catch (_) {}
    const now = Date.now();
    if (!r || r.error || now - t0 > schedule.DEFAULTS.slowMs) pause.slowAt = now;
    if (r && !r.error) {
      seeProject(r.path);
      const last = pause.last;
      if (last && r.sequence && last.sequence === r.sequence && last.position !== r.position) pause.movedAt = now;
      pause.playing = now - pause.movedAt < PLAYING_HOLD_MS;
      pause.last = { sequence: r.sequence, position: r.position, at: now };
    }
    d = schedule.ready(state(), now, cfg);
    if (!d.go) return done(d);
    if (pause.idleSource === 'none') return done({ go: false, why: 'sem tempo de inatividade' });
    try {
      const a = await keys('idle');
      if (!Number.isFinite(a.idleMs)) throw new Error('sem idleMs');
      pause.input = { idleMs: a.idleMs, at: Date.now() };
      pause.idleSource = 'ok';
    } catch (_) {
      // Ajudante sem a medição: o aquecimento volta a ser pelo hover (veja hover()).
      pause.input = null;
      pause.idleSource = 'none';
    }
    d = schedule.decide(state(), Date.now(), cfg);
    if (d.go) await warmup();
    return done(d);
  }
  function done(d) { pause.why = d.why; return d; }
  let ticking = false;
  const scheduler = setInterval(() => {
    if (warm.state === 'failed' || !warmTargets().length) { clearInterval(scheduler); return; }
    if (ticking) return; // o Premiere demorando a responder: uma volta de cada vez
    ticking = true;
    warmTick().catch(() => {}).finally(() => { ticking = false; });
  }, WARM_TICK_MS);
  if (scheduler && scheduler.unref) scheduler.unref();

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
    if (!items.length) return { kind: 'skip', why: 'noitems', code: 'FLUSS_CLIP_TRACK_UNKNOWN' };
    const req = extra => Object.assign({ sequenceId: before.sequenceId, items }, extra);
    // Os ids dos itens de painel mudam entre sessões: procura pelo texto a cada aplicação. Roda no ajudante ao mesmo
    // tempo que a leitura do clipe no Premiere (são processos diferentes).
    // Tempo da agulha pela leitura que o Aplicar já fez: ler o clipe e mover a agulha vão numa chamada só.
    const t = probe.probeTime(probe.fromRead(before));
    if (!t) return { kind: 'skip', why: 'notime', code: 'FLUSS_NO_PROBE_TIME' };
    // Erro do ajudante (Premiere não achado, tecla presa...) fica guardado e sobe com o próprio código.
    const finding = keys('menufind', { names: probe.EFFECT_CONTROLS_NAMES }).catch(error => ({ error }));
    const s1 = await must('probeState', req({ setCti: t }));
    const restoreCti = () => { call('probeState', req({ setCti: s1.ctiBefore, skipParts: true })).catch(() => {}); };
    const f = await finding;
    lap('ler');
    if (s1.activeSequenceId !== before.sequenceId) return { kind: 'skip', why: 'othersequence', code: 'FLUSS_NOT_IN_TIMELINE' };
    if (f && f.error) { restoreCti(); throw f.error; }
    const effectControlsId = f && f.id ? f.id : 0;
    if (!effectControlsId) { restoreCti(); return { kind: 'nomenu' }; }
    // Para o relatório de erros: o item de menu achado, o histórico antes/depois e quantas partes foram lidas.
    const seen = { menu: effectControlsId, parts: (s1.parts || []).filter(Boolean).length };
    let result = Object.assign({ kind: 'none', why: 'nopaste' }, seen);
    // A colagem é vista de dois jeitos: o contador do histórico (QE, sem documentação: pode não existir ou não contar
    // em alguma versão) e o próprio clipe, lido antes e depois. Basta um dos dois mudar.
    const counted = (a, b) => typeof a.undo === 'number' && typeof b.undo === 'number';
    const moved = (a, b) => counted(a, b) && b.undo !== a.undo;
    // Desfaz até o clipe voltar ao estado `base` e, com o contador funcionando, até o histórico voltar também (o
    // Premiere às vezes conta a colagem como 2 passos). Sem o contador, só pelo clipe: um passo por vez, para não
    // desfazer nada além do que o Fluss fez. Pelo QE, na mesma chamada da leitura; sem ele, pelo menu Edit › Undo.
    async function undoTo(base, now, max) {
      const back = s => probe.restored(base, s) && (!counted(base, s) || s.undo <= base.undo);
      for (let i = 0; i < max && !back(now); i++) {
        now = await must('probeState', req({ undo: true }));
        if (now.undoUnsupported) { await keys('menu', { ids: [probe.MENU.undo] }); now = await must('probeState', req()); }
      }
      return now;
    }
    // Manda os comandos e lê o clipe até ver a colagem (pelo contador ou por `see`). No Mac, logo depois do clique no
    // painel, o primeiro Copiar/Colar no Effect Controls quase sempre se perde e o segundo chega na hora: espera pouco
    // pelo primeiro e repete; um Colar só atrasado ainda pode chegar, então lê de novo antes de comparar (o desfazer
    // volta quantos passos forem). No Windows, uma tentativa, como sempre.
    async function pasteAndRead(ids, base, see) {
      // Windows: um envio só, mas espera até 800 ms pela colagem (relatório de 05/12: no Premiere 23.6 a seleção
      // existia e a colagem não apareceu nos ~200 ms de antes).
      const waits = MAC ? [600, 3000] : [800];
      let now = base, got = { kind: 'none' }, tries = 0;
      for (const w of waits) {
        tries++;
        await keys('menu', { ids });
        now = await must('probeState', req()); got = see(now);
        const end = Date.now() + w;
        for (let i = 0; !moved(base, now) && got.kind === 'none' && (Date.now() < end || i < 5); i++) { await sleep(40); now = await must('probeState', req()); got = see(now); }
        if (moved(base, now) || got.kind !== 'none') break;
      }
      if (tries > 1) { await sleep(300); now = await must('probeState', req()); got = see(now); }
      return { now, got, tries };
    }
    const undoFailed = (cause) => Object.assign(new Error('A leitura da seleção do Effect Controls mudou o clipe e não consegui desfazer. Confira o clipe e use ' + UNDO + ' no Premiere; nada mais foi feito.'),
      { fatal: true, code: 'FLUSS_SELECTION_UNDO_FAILED', cause });
    let header = false;
    try {
      const first = await pasteAndRead([effectControlsId, probe.MENU.copy, probe.MENU.paste], s1, s => probe.diff(s1, s));
      let s2 = first.now, found = first.got;
      if (first.tries > 1) seen.retry = first.tries;
      lap('copiarColar');
      seen.counter = moved(s1, s2) ? 'mudou' : counted(s1, s2) ? 'parado' : 'ausente';
      result = Object.assign(result, seen, { undo: [s1.undo, s2.undo] });
      if (!moved(s1, s2) && found.kind === 'none') {
        // Nada mudou no clipe. Com o contador parado, nada foi colado: nada selecionado. Sem o contador não dá para
        // saber se um cabeçalho de efeito foi colado sobre ele mesmo: confere com os marcadores.
        header = seen.counter === 'ausente';
      } else {
        result = Object.assign(found, seen, { undo: [s1.undo, s2.undo] }, found.kind === 'none' ? { why: 'unchanged' } : {});
        lap('conferir');
        const s3 = await undoTo(s1, s2, MAC ? 5 : 3);
        lap('desfazer');
        if (!probe.restored(s1, s3)) throw undoFailed('histórico ' + s1.undo + '→' + s2.undo + '→' + s3.undo + (s3.undoUnsupported ? ' desfazer pelo menu' : ' desfazer pelo QE'));
        // Colou e nada mudou: um cabeçalho de efeito fixo (Motion, Opacity, Volume) colado sobre ele mesmo.
        header = result.kind === 'none';
      }
      if (header) result = Object.assign(await headerPass(s1, t, result), seen);
    } finally {
      // Agulha de volta sem esperar a resposta: as chamadas ao ExtendScript rodam em ordem, a próxima vem depois.
      restoreCti();
    }
    return result;

    // Cabeçalho de efeito: marcadores nas propriedades animadas, Colar de novo (a área de transferência ainda tem o
    // efeito copiado), e as propriedades que perderam o marcador são as do efeito selecionado. Veja selection-probe.
    async function headerPass(s1, probeTicks, first) {
      const at = probe.markTime(s1, probeTicks);
      if (!at) return Object.assign({}, first, { header: 'semtempo' });
      const sM = await must('probeMark', req({ ticks: at }));
      const marks = probe.marked(sM, at);
      let out = Object.assign({}, first, { header: 'sem marcador' });
      let now = sM;
      try {
        if (!marks.length) return out;
        lap('marcar');
        const again = await pasteAndRead([effectControlsId, probe.MENU.paste], sM, s => probe.unmarked(sM, s, at));
        const sP = again.now, gone = again.got;
        now = sP;
        out = gone.kind === 'keyframes' ? Object.assign({}, first, gone, { why: undefined, header: 'efeito' })
          : gone.kind === 'other' ? Object.assign({}, first, { kind: 'other', header: 'outra mudança' })
          : Object.assign({}, first, { header: moved(sM, sP) ? 'efeito sem animação' : 'nada colado' });
        lap('colarDeNovo');
        // Desfaz a colagem (volta ao estado com marcadores).
        if (moved(sM, sP) || gone.kind !== 'none') now = await undoTo(sM, sP, MAC ? 5 : 3);
      } finally {
        // Tira os marcadores: pelo histórico, se o Premiere registrou (o contador andou ao pôr), senão pelo script.
        if (probe.restored(sM, now) && counted(s1, sM) && sM.undo > s1.undo) now = await undoTo(s1, now, sM.undo - s1.undo + 1);
        if (!probe.restored(s1, now)) now = await must('probeMark', req({ ticks: at, remove: true }));
        lap('desfazer');
      }
      if (!probe.restored(s1, now)) throw undoFailed('marcadores: histórico ' + s1.undo + '→' + sM.undo + '→' + now.undo + ' marcados=' + marks.length);
      return out;
    }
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
    // O número de versão da exportação é exatamente o deste Premiere: vale para o modelo nas próximas aplicações.
    const exportedVersion = helper.projectVersion(exported);
    if (exportedVersion) versions = Object.assign({}, versions, { exported: exportedVersion });
    try { fs.unlinkSync(EXPORT_FILE); } catch (_) {}
    const built = replacer.build(exported, rp.target, bezier, { newId: REPLACE_ID, name, only: rp.only });
    timing.setMetadata({ chosenProperties: rp.only ? rp.only.length : 'todas', exportedMB: +(exported.length / 1e6).toFixed(1), sourceMB: +(built.xml.length / 1e6).toFixed(2), transitions: built.transitions, binaries: built.binaries });
    // A cópia leva só o clipe e o que ele usa; passa disso só com efeitos que guardam muitos dados (ex.: Warp
    // Stabilizer já analisado). Importar um arquivo enorme trava o Premiere: melhor recusar.
    if (built.xml.length > REPLACE_MAX_BYTES)
      throw Object.assign(new Error('Este clipe tem efeitos com dados demais para a curva ser aplicada com segurança.'), { refused: true, code: 'FLUSS_REPLACE_TOO_BIG',
        cause: 'cópia=' + (built.xml.length / 1e6).toFixed(1) + 'MB limite=' + REPLACE_MAX_BYTES / 1e6 + 'MB exportado=' + (exported.length / 1e6).toFixed(1) + 'MB' });
    timing.end();
    // Relatórios de 05/12 (Premiere 26.5.2 e 23.6): importar o arquivo de sempre voltou vazio nas duas tentativas;
    // o Premiere devolve a cópia que guardou desse caminho (o aquecimento já importou e desfez a mesma sequência).
    // Então: vazio → a mesma cópia num arquivo e com id novos, importada de novo; e daí em diante na sessão, sempre
    // esse arquivo novo, com um id novo a cada aplicação (os outros são apagados). Até a 0.5.4 era um arquivo novo a
    // cada aplicação, e cada uma pagava a primeira importação do Premiere (~3,4 s); reimportar o mesmo caminho com
    // conteúdo e id novos leva ~150 ms (medido em 08/12/2026). Se voltar vazio de novo, outro arquivo novo.
    const fresh = () => {
      const tag = stamp(new Date()) + '-' + (++replaceFreshCount);
      return { file: path.join(path.dirname(REPLACE_FILE), 'Fluss_Substituir_' + tag + '.prproj'), id: freshUuid() };
    };
    let src = replaceFresh ? { file: replaceFresh, id: freshUuid() } : { file: REPLACE_FILE, id: REPLACE_ID };
    if (src.id !== REPLACE_ID) built.xml = built.xml.split(REPLACE_ID).join(src.id);
    timing.begin('model_write');
    removeFreshReplaceFiles(src.file);
    await saveHelper(src.file, built.xml);
    timing.end();

    timing.begin('import_helper');
    const dropHelper = settings().dropHelper !== false;
    const importReq = s => ({ file: s.file, sequenceId: s.id, name, binName: BIN, removePrefix: PREFIX, cleanup: CLEANUP, dropHelper,
      items: rp.items.map(i => ({ kind: i.kind, trackIndex: i.trackIndex })) });
    let source;
    try {
      source = await must('importSource', importReq(src));
    } catch (err) {
      // Nome errado (Felix 08/12, Premiere 26.5.3): o Premiere devolveu a cópia antiga em cache deste caminho e id.
      if (!err || (err.code !== 'FLUSS_IMPORT_EMPTY' && err.code !== 'FLUSS_IMPORT_WRONG_NAME') || err.fatal) throw err;
      const old = src;
      src = fresh();
      replaceFresh = src.file;
      built.xml = built.xml.split(old.id).join(src.id);
      await saveHelper(src.file, built.xml);
      timing.setMetadata({ importFresh: 'arquivo novo depois de ' + (err.code === 'FLUSS_IMPORT_WRONG_NAME' ? 'nome errado' : 'importação vazia') });
      source = await must('importSource', importReq(src));
    }
    timing.end();
    if (source.steps) timing.setMetadata({ importSteps: source.steps });

    timing.begin('verify_helper');
    const check = planner.verifyReplaceSource(full, source);
    if (!check.ok) throw coded('FLUSS_SOURCE_MISMATCH', 'A cópia do clipe não ficou igual ao original; nada foi trocado.\n' + check.problems.slice(0, 4).join('\n'), check.problems.slice(0, 8).join(' | '));
    timing.end();

    // Copiar: confere na área de transferência que saiu um clipe da timeline com o nome do seu clipe (a fonte
    // está ativa e só ele está selecionado). Se o foco estava em outro painel, traz a Timeline e reativa a fonte.
    timing.begin('copy');
    // A área de transferência só traz o lado do vídeo: num clipe só de áudio confere-se apenas que algo foi copiado.
    const expect = rp.target.video ? xmlText(before.clip) : '';
    let copied = await keys('copy', { expect, waitMs: 500 }, true);
    if (!copied.ok) {
      const first = copied.reason, firstInfo = copied.info;
      timing.setMetadata({ copyRetry: copied.reason });
      // Foco na timeline: troca de sequência por script (vai à sua e volta à cópia), que leva o foco para a Timeline.
      await keys('focus', { sequence: name });
      await must('toTarget', { sequenceId: before.sequenceId, items: [], open: true });
      await must('toTarget', { sequenceId: source.sequenceId, items: source.sourceItems, open: true });
      copied = await keys('copy', { expect, waitMs: 3000 }, true);
      if (!copied.ok) throw copied.reason === 'wrong'
        ? coded('FLUSS_COPY_SOURCE_WRONG', 'O Copiar pegou outra coisa, não o clipe da cópia; nada foi trocado. Clique na timeline e aplique de novo.', 'tentativa1=' + first + ' tentativa2=wrong ms=' + copied.ms + copyInfo(copied, firstInfo))
        : coded('FLUSS_COPY_SOURCE_NOTHING', 'O Copiar não pegou o clipe da cópia; nada foi trocado. Clique na timeline e aplique de novo.', 'tentativa1=' + first + ' tentativa2=' + copied.reason + ' ms=' + copied.ms + copyInfo(copied, firstInfo));
    }
    timing.end({ workerMs: copied.ms });

    timing.begin('to_target');
    // Mac: Window > Timelines > <sequência> só leva o foco para a Timeline quando troca de sequência de verdade. Aqui a
    // ativa ainda é a cópia: trocar para a sua pelo menu deixa a Timeline em foco para o Colar.
    if (MAC && before.sequence) await keys('focus', { sequence: before.sequence });
    const prep = await must('preparePaste', { sequenceId: before.sequenceId, items, startTicks: rp.startTicks, helperSequenceId: source.sequenceId, dropHelper });
    if (prep.sequenceId !== before.sequenceId) throw coded('FLUSS_TARGET_NOT_ACTIVE', 'A sua sequência não ficou ativa; nada foi trocado.', 'função=preparePaste ativa=' + (prep.sequenceId ? 'outra' : 'nenhuma'));
    timing.end();
    if (prep.steps) timing.setMetadata({ prepareSteps: prep.steps });

    let state = null;
    try {
      timing.begin('paste');
      // Mac: o Copiar e a troca de sequência não deixam o foco na Timeline; sem ele o Colar não chega lá.
      if (MAC && before.sequence) { await keys('focus', { sequence: before.sequence }); await sleep(250); }
      const pasted = await keys('pasteclip');
      // O Premiere aplica o Colar logo depois do comando: espera os clipes novos aparecerem.
      const t0 = Date.now();
      do {
        state = await must('pasteState', { sequenceId: before.sequenceId, items });
        if (state.replaced === items.length || state.sequences !== prep.sequences) break;
        await sleep(40);
      } while (Date.now() - t0 < (MAC ? 5000 : 2500));
      if (state.sequences !== prep.sequences) {
        // Foi para o painel Project (duplicou algo): desfaz.
        await keys('undo');
        throw coded('FLUSS_PASTE_WENT_ELSEWHERE', 'O Colar foi para outro painel e foi desfeito; seu clipe não mudou. Clique na timeline e aplique de novo.',
          'sequências ' + prep.sequences + '→' + state.sequences + ' trocados=' + state.replaced + '/' + items.length);
      }
      if (state.replaced === 0) throw coded('FLUSS_PASTE_MISSED_TIMELINE', 'O Colar não chegou à timeline; seu clipe não mudou. Clique na timeline e aplique de novo.',
        'trocados=0/' + items.length + ' espera=' + (Date.now() - t0) + 'ms');
      if (state.replaced !== items.length) throw coded('FLUSS_PASTE_PARTIAL', 'Só parte do clipe foi trocada. Use ' + UNDO + ' no Premiere.',
        'trocados=' + state.replaced + '/' + items.length + ' partes=' + items.map(i => i.kind).join('+'));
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
        const read = await must('readClip', after);
        timing.end();
        timing.begin('verify_result');
        const v = planner.verifyReplace(full, read);
        timing.end({ ok: v.ok });
        if (!v.ok) return finish({ ok: false, message: 'O clipe foi trocado, mas algo além da curva mudou. Use ' + UNDO + ' no Premiere.\n' + v.problems.slice(0, 4).join('\n'),
          code: 'FLUSS_REPLACE_RESULT_MISMATCH', cause: v.problems.slice(0, 8).join(' | ') }, 'verify_result');
        return finish({ ok: true, message: 'Curva aplicada em ' + names + (fromSelection ? ' (seleção do Effect Controls)' : '') + ' · ' + before.clip + ', clipe substituído; keyframes e valores conferidos. ' + UNDO + ' desfaz.', target: planner.describe(read, only) });
      } catch (err) {
        timing.end({ ok: false });
        return finish({ ok: false, message: 'O clipe foi trocado, mas a conferência falhou: ' + String(err && err.message || err) + '\nConfira o clipe; ' + UNDO + ' desfaz.', ...errorLog.fromError(err) });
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
      if (!fs.existsSync(TEMPLATE)) {
        const message = 'Falta o projeto-modelo: template\\FlussModelo.prproj (veja o README).';
        errorLog.record(ERRORS_FILE, errorLog.line({ code: 'FLUSS_TEMPLATE_MISSING', message, measurement: null, extra: { fluss: version } }));
        return { ok: false, message };
      }
      busy = true;
      let target = null, inBackground = false;
      const timing = profiler.createMeasurement({ metadata: {
        sampleInSession: ++sampleInSession, panelAgeMs: Math.round(profiler.clock() - panelStarted)
      } });
      const finish = (response, failedStage) => {
        const measurement = timing.finish(response.ok, failedStage);
        if (!response.ok) errorLog.record(ERRORS_FILE, errorLog.line({ code: response.code, cause: response.cause, message: response.message, measurement, extra: { fluss: version } }));
        const storage = profiler.saveMeasurement(path.join(dataDir, 'measurements', 'apply-timings.json'), measurement);
        return { ...response, measurement: { ...measurement, ...storage },
          message: response.message + '\n' + profiler.formatMeasurement(measurement) +
            '\nRegistro da medição: ' + storage.recordingMs.toFixed(1) + ' ms' + (storage.saved ? '' : ' (não foi salvo)') };
      };
      try {
        const premiere = await premiereVersion(), older = olderThanTemplate(premiere);
        if (premiere) timing.setMetadata({ premiere: premiere.text });
        timing.begin('read_target');
        const before = await call('read');
        timing.end();
        if (!before) throw coded('FLUSS_READ_EMPTY', 'Não foi possível ler o clipe.', 'função=read resposta=' + JSON.stringify(before), { stage: 'read_target' });
        if (before.error) throw Object.assign(scriptError('read', before), { stage: 'read_target' });
        // Propriedade(s) selecionada(s) no Effect Controls: recebem a curva no lugar da escolha do painel.
        let chosen = only, fromSelection = false;
        if (before && !before.error && settings().detectSelection !== false) {
          timing.begin('detect');
          const found = await detectSelection(before);
          timing.end();
          timing.setMetadata({ detected: found.kind, detectSteps: found.steps, detectWhy: found.why, detectUndo: found.undo, detectMenu: found.menu, detectParts: found.parts, detectCounter: found.counter, detectHeader: found.header, detectRetry: found.retry, platform: MAC ? 'mac' : 'windows' });
          const animated = new Set(planner.animatedProperties(before).map(p => p.id));
          const ids = (found.ids || []).filter(id => animated.has(id));
          // Só as propriedades selecionadas recebem a curva: sem seleção reconhecida, nada muda.
          if (!ids.length) {
            const message = found.kind === 'nomenu' ? 'Não achei Window › Effect Controls no menu do Premiere (idioma sem suporte?). Nada foi mudado.'
              : found.why === 'notime' ? 'Não achei um tempo sem keyframe dentro do clipe para ler a seleção do Effect Controls.'
              : found.why === 'noitems' ? 'Não achei a trilha do clipe na sequência.'
              : found.kind === 'skip' ? 'Selecione o clipe na timeline da sua sequência.'
              : found.header === 'efeito sem animação' ? 'O efeito selecionado no Effect Controls não tem keyframes.'
              : (found.ids && found.ids.length ? 'Os keyframes selecionados não podem receber curva.'
                : 'Selecione no Effect Controls os keyframes que vão receber a curva.' + (MAC ? ' Depois de cada aplicação (ou tentativa) a seleção some: selecione de novo.' : ''));
            const code = found.code ? found.code : found.kind === 'nomenu' ? 'FLUSS_NO_EFFECT_CONTROLS_MENU'
              : found.header === 'efeito sem animação' ? 'FLUSS_SELECTION_EFFECT_NOT_ANIMATED'
              : found.ids && found.ids.length ? 'FLUSS_SELECTION_NOT_ANIMATED' : found.kind === 'other' ? 'FLUSS_SELECTION_OTHER'
              : found.why === 'unchanged' ? 'FLUSS_SELECTION_UNCHANGED' : 'FLUSS_SELECTION_NOT_PASTED';
            // O que a leitura viu (ids são efeito|propriedade, sem nomes de clipe).
            const cause = 'resultado=' + found.kind + (found.why ? ' motivo=' + found.why : '') + (found.ids && found.ids.length ? ' selecionados=' + found.ids.join(',') : '') +
              ' animadas=' + animated.size + (found.undo ? ' histórico=' + found.undo.join('→') : '') + (found.counter ? ' contador=' + found.counter : '') + (found.header ? ' cabeçalho=' + found.header : '');
            throw coded(code, message, cause, { refused: true, stage: 'detect' });
          }
          chosen = ids; fromSelection = true;
          // Mac: com keyframes selecionados no Effect Controls o Premiere não abre Edit › Paste Attributes. Limpa a
          // seleção (Edit › Deselect All com o Effect Controls em foco); o clipe é selecionado de novo por script.
          if (MAC) {
            const ec = await keys('menufind', { names: probe.EFFECT_CONTROLS_NAMES }).catch(() => ({}));
            if (ec && ec.id) await keys('menu', { ids: [ec.id, probe.MENU.deselect] }).catch(() => {});
          }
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
        // Premiere 23 a 25: o modelo vai com o número de versão do projeto de quem usa (veja "Versão do projeto").
        if (older) await watchProject();
        const tp = templatePlan(premiere);
        if (older) timing.setMetadata({ templateVersion: tp.use ? (tp.stamp || templateVersion()) : 'nenhum', templateWhy: tp.why });
        // Efeito nativo animado (Transform...) ou só parte das propriedades: Colar atributos duplicaria o efeito
        // (ou colaria o efeito inteiro), então o clipe é substituído. Também sem o modelo (versão do projeto
        // desconhecida, ou modelo recusado nesta sessão).
        // Mac: settings.json { "macReplace": true } manda tudo pelo Substituir (Colar simples), se o diálogo Colar
        // atributos não abrir por automação naquele Mac.
        if (!tp.use || planner.needsReplace(before, chosen) || (MAC && settings().macReplace === true)) {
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
        const previousCache = templateCache, xml = templateXml(tp.stamp);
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
        const parts = planner.partsOf(before), dur = d => ({ durationTicks: String(BigInt(d.endTicks) - BigInt(d.startTicks)) });
        const dropHelper = settings().dropHelper !== false;
        let imported, helperItems;
        try {
          timing.begin('import_helper');
          const helperReq = id => ({ file, sequenceId: id, name, binName: BIN, removePrefix: PREFIX, cleanup: CLEANUP, dropHelper,
            video: parts.video ? dur(parts.video) : null, audio: parts.audio ? dur(parts.audio) : null });
          try {
            imported = await must('importHelper', helperReq(prepared.sequenceId));
          } catch (err) {
            // Felix 08/12 (Premiere 26.5.3): o mesmo caminho e id voltaram com o nome da aplicação anterior (a cópia em
            // cache do Premiere). Uma vez: o mesmo arquivo com um id novo, que o Premiere lê de novo.
            if (!err || err.code !== 'FLUSS_IMPORT_WRONG_NAME' || err.fatal) throw err;
            const id = freshUuid();
            await saveHelper(file, prepared.xml.split(prepared.sequenceId).join(id));
            timing.setMetadata({ importFresh: 'id novo depois de nome errado' });
            imported = await must('importHelper', helperReq(id));
          }
          const helperParts = planner.partsOf(imported);
          helperItems = ['video', 'audio'].filter(k => parts[k]).map(k => ({ kind: k, nodeId: helperParts[k] && helperParts[k].nodeId }));
          timing.end();
          if (imported.steps) timing.setMetadata({ importSteps: imported.steps });

          timing.begin('verify_helper');
          const check = planner.verifyHelper(plan, imported);
          if (!check.ok) throw coded('FLUSS_HELPER_MISMATCH', 'O clipe-modelo não ficou igual ao seu clipe; nada foi colado.\n' + check.problems.slice(0, 4).join('\n'), check.problems.slice(0, 8).join(' | '));
          timing.end();
        } catch (err) {
          // Modelo com o número de versão regravado (Premiere 23 a 25) que esta versão não aceitou. Nada foi colado
          // ainda: segue pelo Substituir na mesma aplicação, e o modelo não é mais usado nesta sessão. A falha fica
          // no registro de erros, para saber o que o Premiere recusou.
          if (!tp.stamp || (err && err.fatal)) throw err;
          timing.end({ ok: false });
          const e = errorLog.fromError(err);
          versions = Object.assign({}, versions, { rejected: e.code || 'sem código' });
          errorLog.record(ERRORS_FILE, errorLog.line({ code: 'FLUSS_TEMPLATE_VERSION_REJECTED',
            message: 'O modelo com a versão de projeto v' + tp.stamp + ' não serviu; a aplicação seguiu pelo Substituir.',
            cause: (e.code ? e.code + ' ' : '') + e.cause + ' · ' + String(err && err.message || err).split('\n')[0] + ' · Premiere ' + (premiere ? premiere.text : '?') + ' · ' + tp.why,
            measurement: null, extra: { fluss: version, where: 'import_helper' } }));
          timing.setMetadata({ mode: 'replace', templateFallback: e.code || 'sem código' });
          const again = name + '-s';
          usedNames.add(again);
          timing.begin('plan');
          const r = await applyReplace(before, bezier, again, timing, finish, t => { target = t; }, chosen, fromSelection);
          if (r.check) inBackground = true;
          return r;
        }

        timing.begin('copy');
        // Confere que copiou exatamente o clipe-modelo (nome unico). Se o foco estava em outro painel, traz a
        // Timeline para o foco pelo menu Window > Timelines > <auxiliar> e reativa a auxiliar por script.
        // O XML da area de transferencia so traz o lado do video: num alvo so de audio confere-se apenas que algo foi copiado.
        const expect = parts.video ? name : '';
        let copied = await keys('copy', { expect, waitMs: 500 }, true);
        if (!copied.ok) {
          const first = copied.reason, firstInfo = copied.info;
          timing.setMetadata({ copyRetry: copied.reason });
          await keys('focus', { sequence: name });
          await must('toTarget', { sequenceId: target.sequenceId, items: [], open: true });
          await must('toTarget', { sequenceId: imported.sequenceId, items: helperItems, open: true });
          copied = await keys('copy', { expect, waitMs: 3000 }, true);
          if (!copied.ok) throw copied.reason === 'wrong'
            ? coded('FLUSS_COPY_HELPER_WRONG', 'O Copiar pegou outra coisa, não o clipe-modelo; nada foi colado. Clique na timeline e aplique de novo.', 'tentativa1=' + first + ' tentativa2=wrong ms=' + copied.ms + copyInfo(copied, firstInfo))
            : coded('FLUSS_COPY_HELPER_NOTHING', 'O Copiar não chegou à timeline do Premiere; nada foi colado. Clique na timeline e aplique de novo.', 'tentativa1=' + first + ' tentativa2=' + copied.reason + ' ms=' + copied.ms + copyInfo(copied, firstInfo));
        }
        timing.end({ workerMs: copied.ms });

        timing.begin('to_target');
        // Mac: aqui a ativa ainda é a auxiliar; trocar para a sua pelo menu deixa a Timeline em foco para o Colar atributos.
        if (MAC && before.sequence) await keys('focus', { sequence: before.sequence });
        // A auxiliar sai aqui, depois do Copiar conferido: o Premiere volta sozinho para a sua sequência.
        const now = await must('toTarget', Object.assign({ helperSequenceId: imported.sequenceId, dropHelper }, target));
        if (now.sequenceId !== target.sequenceId) throw coded('FLUSS_TARGET_NOT_ACTIVE', 'A sua sequência não ficou ativa; nada foi colado.', 'função=toTarget ativa=' + (now.sequenceId ? 'outra' : 'nenhuma'));
        timing.end();

        timing.begin('paste');
        // Edit > Paste Attributes...: id procurado pelo texto do menu (varia entre versões); 11301 no Premiere 26.
        // Mac: o clique no painel deixa o foco na janela do Fluss; Colar atributos só age com a Timeline em foco.
        if (MAC && before.sequence) await keys('focus', { sequence: before.sequence });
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
            const read = await must('readClip', target);
            timing.end();
            if (read && read.activeSequenceId && read.activeSequenceId !== target.sequenceId)
              return finish({ ok: false, message: 'A colagem pode ter ido para outra sequência aberta. Confira antes de usar ' + UNDO + ': ele desfaz a última ação do Premiere.',
                code: 'FLUSS_RESULT_OTHER_SEQUENCE', cause: 'função=readClip ativa=outra' }, 'read_result');
            timing.begin('verify_result');
            const after = planner.verify(plan, read);
            timing.end({ ok: after.ok });
            if (!after.ok) return finish({ ok: false, message: 'A colagem mudou mais do que a curva. Use ' + UNDO + ' no Premiere.\n' + after.problems.slice(0, 4).join('\n'),
              code: 'FLUSS_RESULT_MISMATCH', cause: after.problems.slice(0, 8).join(' | ') }, 'verify_result');
            timing.begin('describe_target');
            const description = planner.describe(read);
            timing.end();
            return finish({ ok: true, message: 'Atributos colados em ' + before.clip + '; keyframes e valores conferidos. ' + UNDO + ' desfaz.', target: description });
          } catch (err) {
            timing.end({ ok: false });
            return finish({ ok: false, message: 'A curva foi colada, mas a conferência falhou: ' + String(err && err.message || err) + '\nConfira o clipe; ' + UNDO + ' desfaz.', ...errorLog.fromError(err) });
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
        return finish({ ok: false, message: String(err && err.message || err), ...errorLog.fromError(err) }, err && err.stage);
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

    warmupState() { return Object.assign({}, warm, { pause: pause.why, idle: pause.idleSource }); },
    warmup,
    warmTick,
    // Mouse no painel: só aquece por aqui se o tempo sem uso não puder ser medido (ajudante sem a medição).
    hover() { return pause.idleSource === 'none' ? warmup() : Promise.resolve(warm); },

    // Recarrega o ExtendScript e a pagina, para valer a versao atual dos arquivos sem reiniciar o Premiere.
    reload() {
      forget();
      const jsx = path.join(root, 'jsx', 'fluss.jsx').replace(/\\/g, '/');
      cep.evalScript(`$.evalFile(${JSON.stringify(jsx)})`, () => location.reload());
    }
  };
}());
