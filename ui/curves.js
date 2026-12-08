/* Fluss: editor de curva.
 * Conexao com o host: a janela procura window.FlussHost com
 *   getTarget(): Promise<{ label: string, ok: boolean }>
 *   apply({ bezier, outPercent, inPercent }): Promise<{ ok: boolean, message: string }>
 * Sem essa ponte, a janela funciona como previa e mostra o pedido que seria enviado. */
(function () {
  'use strict';
  const C = window.FlussCurve;
  const $ = id => document.getElementById(id);
  const canvas = $('graph'), ctx = canvas.getContext('2d');
  const fields = [...$('fields').querySelectorAll('input')];
  const STORE = 'fluss.v1';
  const SNAP_EASE = 0.03;

  const saved = load();
  const state = {
    b: validCurve(saved.last) ? saved.last : C.fromPercent(50, 50),
    favorites: Array.isArray(saved.favorites) ? saved.favorites.filter(f => f && typeof f.name === 'string' && validCurve(f.b)) : [],
    graphSizes: { stacked: savedSplit('stacked', 0.69), side: savedSplit('side', 0.623) },
    drag: -1, hover: -1, start: performance.now()
  };

  function savedSplit(key, fallback) {
    const value = saved.graphSizes && saved.graphSizes[key];
    return Number.isFinite(value) && value >= 0.05 && value <= 0.95 ? value : fallback;
  }
  function validCurve(b) {
    return Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) &&
      b[0] >= 0 && b[0] <= 1 && b[2] >= 0 && b[2] <= 1 && b[1] >= -2 && b[1] <= 3 && b[3] >= -2 && b[3] <= 3;
  }
  function load() { try { const data = JSON.parse(localStorage.getItem(STORE)); return data && typeof data === 'object' ? data : {}; } catch (_) { return {}; } }
  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify({ last: state.b, favorites: state.favorites, graphSizes: state.graphSizes, snap: $('snap').checked, animate: $('animate').checked, seconds: +$('seconds').value })); return true; } catch (_) { return false; }
  }
  if (typeof saved.snap === 'boolean') $('snap').checked = saved.snap;
  if (typeof saved.animate === 'boolean') $('animate').checked = saved.animate;
  if (Number.isFinite(saved.seconds) && saved.seconds >= 0.1 && saved.seconds <= 10) $('seconds').value = saved.seconds;


  // ---------- tamanho do gráfico ----------
  const panel = document.querySelector('.fc'), graphBody = document.querySelector('.fc-body'), resizer = $('graphResizer');
  let resizingGraph = null;
  function splitLimits() {
    const rect = graphBody.getBoundingClientRect(), wide = window.matchMedia('(min-width:700px)').matches;
    const available = Math.max(1, (wide ? rect.width : rect.height) - 12);
    const first = Math.min(wide ? 220 : 170, available * 0.65);
    const second = Math.min(wide ? 210 : 72, available * 0.35);
    return { rect, wide, key: wide ? 'side' : 'stacked', available,
      min: Math.max(0.05, first / available), max: Math.min(0.95, 1 - second / available) };
  }
  function syncGraphSplit() {
    const limits = splitLimits();
    const ratio = Math.max(limits.min, Math.min(limits.max, state.graphSizes[limits.key]));
    graphBody.style.setProperty('--fc-graph-size', (ratio * limits.available).toFixed(2) + 'px');
    resizer.setAttribute('aria-orientation', limits.wide ? 'vertical' : 'horizontal');
    resizer.setAttribute('aria-valuemin', Math.round(limits.min * 100));
    resizer.setAttribute('aria-valuemax', Math.round(limits.max * 100));
    resizer.setAttribute('aria-valuenow', Math.round(ratio * 100));
    resizer.setAttribute('aria-valuetext', 'Gráfico: ' + Math.round(ratio * 100) + '% da área');
    return { ...limits, ratio };
  }
  function setGraphSplit(ratio, save) {
    const limits = splitLimits();
    state.graphSizes[limits.key] = Math.max(limits.min, Math.min(limits.max, ratio));
    syncGraphSplit();
    if (save) persist();
  }
  // Eventos de mouse, nao de ponteiro: no Mac o Chromium do CEP nao envia pointerdown/pointerup (o clique chega como
  // pointermove com buttons errado). mousedown/mouseup chegam certos; o arrasto segue pela janela inteira.
  resizer.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const limits = syncGraphSplit();
    resizingGraph = { key: limits.key, initial: state.graphSizes[limits.key] };
    resizer.focus(); panel.classList.add('is-resizing-graph');
  });
  window.addEventListener('mousemove', e => {
    if (!resizingGraph) return;
    const limits = splitLimits();
    if (limits.key !== resizingGraph.key) return finishGraphResize(true);
    const position = limits.wide ? e.clientX - limits.rect.left : e.clientY - limits.rect.top;
    setGraphSplit((position - 6) / limits.available, false);
  });
  function finishGraphResize(cancel) {
    if (!resizingGraph) return;
    const drag = resizingGraph; resizingGraph = null;
    if (cancel) state.graphSizes[drag.key] = drag.initial;
    panel.classList.remove('is-resizing-graph');
    syncGraphSplit();
    if (!cancel) persist();
  }
  window.addEventListener('mouseup', e => { if (resizingGraph && e.button === 0) finishGraphResize(false); });
  window.addEventListener('blur', () => finishGraphResize(true));
  resizer.addEventListener('dblclick', () => {
    const limits = splitLimits(); setGraphSplit(limits.wide ? 0.623 : 0.69, true);
  });
  resizer.addEventListener('keydown', e => {
    if (e.key === 'Escape' && resizingGraph) { e.preventDefault(); finishGraphResize(true); return; }
    const limits = syncGraphSplit(), step = e.shiftKey ? 0.1 : 0.04;
    const decrease = limits.wide ? 'ArrowLeft' : 'ArrowUp', increase = limits.wide ? 'ArrowRight' : 'ArrowDown';
    let next;
    if (e.key === decrease) next = limits.ratio - step;
    else if (e.key === increase) next = limits.ratio + step;
    else if (e.key === 'Home') next = limits.min;
    else if (e.key === 'End') next = limits.max;
    else return;
    e.preventDefault(); setGraphSplit(next, true);
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(syncGraphSplit).observe(graphBody);
  window.addEventListener('resize', syncGraphSplit);
  syncGraphSplit();

  // ---------- geometria do grafico ----------
  let box = { x: 0, y: 0, w: 1, h: 1, yMin: 0, yMax: 1 };
  function layout() {
    const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [, y1, , y2] = state.b;
    const yMin = Math.min(0, y1, y2) - 0.12, yMax = Math.max(1, y1, y2) + 0.12;
    const pad = 14;
    box = { x: pad, y: pad, w: r.width - pad * 2, h: r.height - pad * 2, yMin, yMax };
  }
  const px = x => box.x + x * box.w;
  const py = y => box.y + (box.yMax - y) / (box.yMax - box.yMin) * box.h;
  const fromPx = (X, Y) => ({ x: (X - box.x) / box.w, y: box.yMax - (Y - box.y) / box.h * (box.yMax - box.yMin) });

  // Cores do gráfico vêm do CSS (variáveis --g-*): trocar a paleta não exige mexer aqui.
  let palette = null, paletteTheme = null;
  function colors() {
    const theme = document.documentElement.getAttribute('data-theme') || '';
    if (palette && paletteTheme === theme) return palette;
    const css = getComputedStyle(document.documentElement), v = n => css.getPropertyValue(n).trim();
    paletteTheme = theme;
    palette = { grid: v('--g-grid'), diag: v('--g-diag'), speed: v('--g-speed'), speedFill: v('--g-speed-fill'),
      arm: v('--g-arm'), curve: v('--g-curve'), end: v('--g-end'), handle: v('--g-handle'), ring: v('--g-ring'),
      playhead: v('--g-playhead'), dot: v('--g-dot') };
    return palette;
  }

  function draw(progress) {
    layout();
    const r = canvas.getBoundingClientRect(), b = state.b, c = colors();
    ctx.clearRect(0, 0, r.width, r.height);
    // grade
    ctx.strokeStyle = c.grid; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath(); ctx.moveTo(px(i / 4), py(box.yMin)); ctx.lineTo(px(i / 4), py(box.yMax)); ctx.stroke();
    }
    for (const v of [0, 0.5, 1]) { ctx.beginPath(); ctx.moveTo(px(0), py(v)); ctx.lineTo(px(1), py(v)); ctx.stroke(); }
    ctx.setLineDash([4, 4]); ctx.strokeStyle = c.diag;
    ctx.beginPath(); ctx.moveTo(px(0), py(0)); ctx.lineTo(px(1), py(1)); ctx.stroke(); ctx.setLineDash([]);

    // velocidade (escala propria, a partir da linha do 0)
    if ($('speed').checked) {
      const n = 160, s = [];
      let max = 0;
      for (let i = 0; i <= n; i++) { const v = Math.abs(C.speedAt(b, i / n)); s.push(v); if (v > max) max = v; }
      const top = Math.max(max, 1.0001), h = py(0) - py(1);
      ctx.beginPath(); ctx.moveTo(px(0), py(0));
      s.forEach((v, i) => ctx.lineTo(px(i / n), py(0) - (v / top) * h * 0.95));
      ctx.lineTo(px(1), py(0)); ctx.closePath();
      ctx.fillStyle = c.speedFill; ctx.fill();
      ctx.beginPath(); s.forEach((v, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, px(i / n), py(0) - (v / top) * h * 0.95));
      ctx.strokeStyle = c.speed; ctx.lineWidth = 1.25; ctx.stroke();
    }

    // alcas
    const h1 = { x: px(b[0]), y: py(b[1]) }, h2 = { x: px(b[2]), y: py(b[3]) };
    ctx.strokeStyle = c.arm; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px(0), py(0)); ctx.lineTo(h1.x, h1.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px(1), py(1)); ctx.lineTo(h2.x, h2.y); ctx.stroke();

    // curva
    ctx.beginPath(); ctx.moveTo(px(0), py(0));
    ctx.bezierCurveTo(h1.x, h1.y, h2.x, h2.y, px(1), py(1));
    ctx.strokeStyle = c.curve; ctx.lineWidth = 2; ctx.stroke();

    // agulha da previa
    if (progress != null) {
      const v = C.valueAt(b, progress);
      ctx.strokeStyle = c.playhead; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px(progress), py(box.yMin)); ctx.lineTo(px(progress), py(box.yMax)); ctx.stroke();
      dot(px(progress), py(v), 3, c.dot);
    }
    dot(px(0), py(0), 3, c.end); dot(px(1), py(1), 3, c.end);
    [h1, h2].forEach((h, i) => dot(h.x, h.y, state.drag === i || state.hover === i ? 6.5 : 5, c.handle, c.ring));
  }
  function dot(x, y, r, fill, stroke) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  // ---------- edicao ----------
  const round = v => Math.round(v * 1000) / 1000;
  function setCurve(b, { keepFields = false } = {}) {
    state.b = b.map(round);
    if (!keepFields) fields.forEach((f, i) => { f.value = state.b[i]; });
    const p = C.toPercent(state.b);
    for (const [side, value] of [['out', p.out], ['in', p.in]]) {
      $(side + 'Range').value = value; $(side + 'Num').value = Math.round(value * 10) / 10;
    }
    $('controlSummary').textContent = Math.round(p.out) + ' / ' + Math.round(p.in) + '%';
    updateActiveCurve();
    state.start = performance.now();
    persist();
  }
  function snapPercent(v) { return $('snap').checked ? Math.round(v / 5) * 5 : Math.round(v); }

  function setPercent(side, raw) {
    const p = Math.min(100, Math.max(0, snapPercent(Number(raw) || 0)));
    const b = state.b.slice();
    // A porcentagem e a influencia de um ease (velocidade 0 na ponta); 0% deixa aquele lado linear.
    if (side === 'out') { b[0] = p ? p / 100 : 1 / 6; b[1] = p ? 0 : 1 / 6; }
    else { b[2] = p ? 1 - p / 100 : 5 / 6; b[3] = p ? 1 : 5 / 6; }
    setCurve(b);
  }
  ['out', 'in'].forEach(side => {
    $(side + 'Range').addEventListener('input', e => setPercent(side, e.target.value));
    $(side + 'Num').addEventListener('change', e => setPercent(side, e.target.value));
  });
  fields.forEach((f, i) => f.addEventListener('change', () => {
    const b = state.b.slice(), v = Number(f.value);
    if (!Number.isFinite(v)) return setCurve(state.b);
    b[i] = i % 2 === 0 ? Math.min(1, Math.max(0, v)) : Math.min(3, Math.max(-2, v));
    setCurve(b);
  }));

  function handleAt(e) {
    const r = canvas.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
    let best = -1, dist = 14;
    [[state.b[0], state.b[1]], [state.b[2], state.b[3]]].forEach(([x, y], i) => {
      const d = Math.hypot(px(x) - X, py(y) - Y);
      if (d < dist) { dist = d; best = i; }
    });
    return { best, X, Y };
  }
  // Mouse, nao ponteiro (veja o divisor acima): mousedown no grafico, movimento e soltura pela janela inteira.
  canvas.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const { best } = handleAt(e);
    if (best < 0) return;
    e.preventDefault();
    state.drag = best; canvas.classList.add('is-dragging');
  });
  window.addEventListener('mousemove', e => {
    let { best, X, Y } = handleAt(e);
    if (state.drag < 0) {
      if (e.target !== canvas) best = -1;
      if (best !== state.hover) { state.hover = best; canvas.classList.toggle('is-grab', best >= 0); }
      return;
    }
    const p = fromPx(X, Y), b = state.b.slice(), i = state.drag * 2;
    let x = Math.min(1, Math.max(0, p.x));
    if ($('snap').checked && !e.altKey) x = Math.round(x * 20) / 20;
    let y = Math.min(3, Math.max(-2, p.y));
    const easeY = state.drag === 0 ? 0 : 1;
    if (!e.altKey && Math.abs(y - easeY) < SNAP_EASE * (box.yMax - box.yMin)) y = easeY;
    b[i] = x; b[i + 1] = y;
    setCurve(b);
  });
  const end = () => { if (state.drag >= 0) { state.drag = -1; canvas.classList.remove('is-dragging'); } };
  window.addEventListener('mouseup', e => { if (e.button === 0) end(); });
  window.addEventListener('blur', end);
  canvas.addEventListener('dblclick', () => setCurve(C.fromPercent(33.3, 33.3)));

  $('mirror').addEventListener('click', () => { const [x1, y1, x2, y2] = state.b; setCurve([1 - x2, 1 - y2, 1 - x1, 1 - y1]); });
  $('linear').addEventListener('click', () => setCurve(C.PRESETS.Linear));
  // A área de edição permanece no lugar enquanto biblioteca e ajustes rolam.
  $('controlsToggle').addEventListener('click', () => {
    $('controls').open = !$('controls').open;
    $('controls').parentElement.hidden = !$('controls').open;
    if ($('controls').open) document.querySelector('.fc-workspace').scrollTop = 0;
  });
  $('controls').addEventListener('toggle', () => {
    $('controlsToggle').setAttribute('aria-expanded', String($('controls').open));
    $('controls').parentElement.hidden = !$('controls').open;
  });
  // ---------- biblioteca ----------
  function selectLibraryTab(saved, focus) {
    const tabs = [$('tabPresets'), $('tabSaved')];
    tabs.forEach((tab, index) => {
      tab.setAttribute('aria-selected', String(index === (saved ? 1 : 0)));
      tab.tabIndex = index === (saved ? 1 : 0) ? 0 : -1;
    });
    $('chips').hidden = saved;
    $('savedCurves').hidden = !saved;
    $('savedTools').hidden = !saved;
    if (focus) tabs[saved ? 1 : 0].focus();
  }
  [$('tabPresets'), $('tabSaved')].forEach((tab, index) => {
    tab.addEventListener('click', () => selectLibraryTab(index === 1));
    tab.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      selectLibraryTab(e.key === 'End' || (e.key !== 'Home' && index === 0), true);
    });
  });
  $('saveToggle').addEventListener('click', () => {
    const open = $('saveForm').hidden;
    $('saveForm').hidden = !open;
    $('saveToggle').setAttribute('aria-expanded', String(open));
    if (open) { $('curveName').focus(); $('saveForm').scrollIntoView({ block: 'nearest' }); }
  });
  $('curveName').addEventListener('keydown', e => {
    if (e.key === 'Escape') { $('saveForm').hidden = true; $('saveToggle').setAttribute('aria-expanded', 'false'); $('saveToggle').focus(); }
  });
  $('saveForm').addEventListener('submit', e => {
    e.preventDefault();
    if (state.favorites.some(f => f.b.join() === state.b.join())) return;
    const p = C.toPercent(state.b);
    const name = $('curveName').value.trim() || (p.outEase && p.inEase ? 'Curva ' + p.out + '/' + p.in : 'Curva ' + (state.favorites.length + 1));
    const previous = state.favorites.slice();
    state.favorites.push({ name: name.slice(0, 48), b: state.b.slice() });
    if (!persist()) { state.favorites = previous; return toast('Não foi possível salvar a curva. Tente novamente.', 'error'); }
    $('curveName').value = '';
    chips(); selectLibraryTab(true); $('saveForm').hidden = true; $('saveToggle').setAttribute('aria-expanded', 'false'); $('saveToggle').focus();
  });
  function miniCurve(b) {
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 80 48'); svg.setAttribute('aria-hidden', 'true');
    const lo = Math.min(0, b[1], b[3]), hi = Math.max(1, b[1], b[3]);
    const x = value => 6 + value * 68, y = value => 42 - (value - lo) / (hi - lo) * 36;
    const axis = document.createElementNS(ns, 'path');
    axis.setAttribute('d', 'M6 6V42H74'); axis.setAttribute('class', 'fc-mini-axis');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M' + x(0) + ' ' + y(0) + ' C' + x(b[0]) + ' ' + y(b[1]) + ' ' + x(b[2]) + ' ' + y(b[3]) + ' ' + x(1) + ' ' + y(1));
    path.setAttribute('class', 'fc-mini-curve'); svg.append(axis, path); return svg;
  }
  function updateActiveCurve() {
    document.querySelectorAll('.fc-curve').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.curve === state.b.join())));
  }
  function chips() {
    $('chips').textContent = ''; $('savedGrid').textContent = '';
    const add = (name, b, favorite) => {
      const item = document.createElement('div'); item.className = 'fc-curve-item' + (favorite ? ' is-saved' : '');
      const button = document.createElement('button'); button.type = 'button'; button.className = 'fc-curve';
      button.dataset.curve = b.map(round).join(); button.title = name + ' · ' + b.map(v => +v.toFixed(3)).join(', ');
      button.setAttribute('aria-label', 'Usar curva ' + name);
      button.appendChild(miniCurve(b));
      const label = document.createElement('span'); label.className = 'fc-curve-name'; label.textContent = name;
      button.appendChild(label);
      button.addEventListener('click', () => setCurve(b)); item.appendChild(button);
      if (favorite) {
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'fc-delete';
        remove.setAttribute('aria-label', 'Excluir curva ' + name); remove.title = 'Excluir ' + name;
        remove.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8"/></svg>';
        remove.addEventListener('click', () => {
          const previous = state.favorites.slice(), index = state.favorites.indexOf(favorite);
          state.favorites = state.favorites.filter(f => f !== favorite);
          if (!persist()) { state.favorites = previous; return toast('Não foi possível excluir a curva. Tente novamente.', 'error'); }
          chips();
          const next = $('savedGrid').querySelectorAll('.fc-delete');
          if (next.length) next[Math.min(index, next.length - 1)].focus(); else $('tabSaved').focus();
        }); item.appendChild(remove);
      }
      (favorite ? $('savedGrid') : $('chips')).appendChild(item);
    };
    Object.entries(C.PRESETS).forEach(([name, b]) => add(name, b));
    state.favorites.forEach(f => add(f.name, f.b, f));
    $('libraryEmpty').hidden = state.favorites.length > 0;
    $('savedCount').textContent = state.favorites.length;
    $('exportCurves').disabled = state.favorites.length === 0;
    updateActiveCurve();
  }

  // ---------- exportar / importar ----------
  // Um arquivo .json com as curvas salvas, para levar a outro PC ou passar para alguém (src/curve-library.js).
  const L = window.FlussLibrary;
  $('exportCurves').addEventListener('click', () => {
    if (!state.favorites.length) return;
    const text = L.exportCurves(state.favorites), name = 'curvas-fluss.json';
    const fsApi = window.cep && window.cep.fs;
    if (fsApi && typeof fsApi.showSaveDialogEx === 'function') {
      // No Premiere: o diálogo do sistema escolhe onde salvar.
      const picked = fsApi.showSaveDialogEx('Exportar curvas salvas', '', ['json'], name);
      if (!picked || picked.err || !picked.data) return;
      const file = /\.json$/i.test(picked.data) ? picked.data : picked.data + '.json';
      const done = fsApi.writeFile(file, text);
      if (done && done.err) toast('Não foi possível gravar o arquivo de curvas.');
      return;
    }
    // No navegador: baixa o arquivo.
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = name; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  $('importCurves').addEventListener('click', () => { $('importFile').value = ''; $('importFile').click(); });
  $('importFile').addEventListener('change', () => {
    const file = $('importFile').files && $('importFile').files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => toast('Não foi possível ler o arquivo de curvas.');
    reader.onload = () => {
      const r = L.importCurves(String(reader.result || ''), state.favorites);
      if (r.error) return toast(r.error);
      if (!r.added) return;
      const previous = state.favorites;
      state.favorites = r.favorites;
      if (!persist()) { state.favorites = previous; return toast('Não foi possível guardar as curvas importadas.'); }
      chips(); selectLibraryTab(true);
    };
    reader.readAsText(file);
  });

  // ---------- previa ----------
  // "Animar" desligado: sem a bolinha e sem o laço de quadros; o gráfico redesenha só quando algo muda.
  const animating = () => $('animate').checked;
  let looping = false, drawQueued = false;
  function startLoop() { if (!looping) { looping = true; requestAnimationFrame(frame); } }
  function redraw() {
    if (animating() || drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => { drawQueued = false; if (!animating()) draw(null); });
  }
  function applyAnimate() {
    $('graphArea').classList.toggle('is-still', !animating());
    document.querySelector('.fc-preview').hidden = !animating();
    if (animating()) { state.start = performance.now(); startLoop(); } else redraw();
  }
  ['mousemove', 'mousedown', 'mouseup', 'input', 'change', 'click', 'keydown', 'resize'].forEach(type => window.addEventListener(type, redraw, true));
  if (typeof ResizeObserver === 'function') new ResizeObserver(redraw).observe(canvas);
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true });
  $('animate').addEventListener('change', () => { applyAnimate(); persist(); });
  function frame(now) {
    if (!animating()) { looping = false; draw(null); return; }
    const seconds = Math.max(0.1, Number($('seconds').value) || 1), hold = 0.35;
    const cycle = seconds + hold, t = (now - state.start) / 1000;
    let x = $('loop').checked ? Math.min(1, (t % cycle) / seconds) : Math.min(1, t / seconds);
    const v = C.valueAt(state.b, x);
    draw(x);
    // 0% e 100% ficam a 12% das bordas, para caber o overshoot sem sair da faixa.
    const marker = $('dot'), track = Math.max(0, marker.parentElement.clientWidth - marker.offsetWidth - 8);
    const pos = 0.12 + Math.min(1.12, Math.max(-0.12, v)) * 0.76;
    marker.style.transform = `translateX(${Math.round(4 + pos * track)}px)`;
    requestAnimationFrame(frame);
  }
  $('seconds').addEventListener('change', () => { state.start = performance.now(); persist(); });
  $('loop').addEventListener('change', () => { state.start = performance.now(); });
  $('snap').addEventListener('change', persist);

  // ---------- Premiere ----------
  // O painel só mostra erros (curtos, sem tempos). O resto do retorno do Premiere fica no registro de aplicações.
  let toastTimer;
  function toast(text) {
    const el = $('toast'); el.textContent = text; el.className = 'fc-toast is-error';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.textContent = ''; }, 9000);
  }
  // A resposta do host traz, depois da mensagem, os tempos de cada etapa: o painel mostra só a mensagem.
  const short = message => String(message || '').split(/\nTempo do fluxo:|\nRegistro da medição:/)[0].trim();
  const host = () => window.FlussHost;
  // Pré-aquecimento (deixa a primeira aplicação rápida): o host aquece sozinho numa pausa de quem usa. O mouse no
  // painel só conta se o tempo sem uso não puder ser medido (veja hover() em cep/host.js).
  document.addEventListener('mouseenter', () => { if (host() && host().hover) host().hover().catch(() => {}); });
  const apply = $('apply'), applyLabel = apply.textContent;
  apply.addEventListener('click', async () => {
    const p = C.toPercent(state.b);
    const request = { bezier: state.b.slice(), outPercent: p.out, inPercent: p.in };
    if (!host()) return toast(window.FlussHostError || 'Sem conexão com o Premiere.');
    apply.disabled = true; apply.textContent = 'Aplicando…';
    $('toast').textContent = '';
    try {
      const r = await host().apply(request);
      if (!r.ok) toast(short(r.message) || 'Não foi possível aplicar.');
      // Conferência em segundo plano: só um problema aparece.
      if (r.check && typeof r.check.then === 'function')
        r.check.then(done => { if (!done.ok) toast(short(done.message) || 'A conferência encontrou um problema.'); },
          err => toast('A conferência falhou: ' + String(err && err.message || err)));
    } catch (err) { toast(String(err.message || err)); }
    finally { apply.disabled = false; apply.textContent = applyLabel; }
  });

  setCurve(state.b);
  chips();
  applyAnimate();
}());
