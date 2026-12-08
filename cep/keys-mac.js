// Fluss: comandos do Premiere (macOS) pelo menu nativo, via Acessibilidade (AXPress nos itens do menu), sem atalhos
// de teclado: funciona com qualquer mapa de atalhos do usuario e qualquer painel com o foco.
// Ajudante de menus do Fluss. Roda com: osascript -l JavaScript keys-mac.js
// O mesmo papel do cep/keys.ps1 no Windows, com o mesmo protocolo. Contribuição de um usuário de Mac da comunidade (veja
// NOTICE), feita sobre o Fluss 0.5.0; integrada no 0.5.4 com os códigos de erro do registro (FLUSS_...).
// Fica aberto enquanto o painel existe. Entrada (uma linha JSON por pedido); saida: {"ok":true,"ms":123} ou
// {"ok":false,"error":"..."}
// Erro: {"ok":false,"code":"FLUSS_...","action":"...","error":"..."} (catálogo em src/error-codes.cjs).
//   ping       acha o Premiere e confere a permissao de Acessibilidade (pede, se faltar)
//   copy       Edit > Copy e confirma na area de transferencia que um clipe da timeline foi copiado
//   paste      Edit > Paste Attributes..., espera o dialogo, confirma (botao padrao), espera fechar
//   pasteclip  Edit > Paste (por cima, na agulha, nas trilhas com alvo)
//   undo       Edit > Undo
//   focus      Window > Timelines > <sequencia>: foco na timeline com essa sequencia ({"sequence":"..."})
//   menu       comandos em ordem ({"action":"menu","ids":[57634,"ax:[...]"]}); 57634/57637/57643 = Copy/Paste/Undo
//   menufind   id de um item pelo texto ({"action":"menufind","names":["Effect Controls"]}); o id e "ax:<caminho>"
//   types      diagnostico: tipos presentes na area de transferencia
//   idle       tempo sem teclado e mouse no computador ({"ok":true,"idleMs":1234})
ObjC.import('Foundation');
ObjC.import('AppKit');
ObjC.import('ApplicationServices');
ObjC.import('CoreGraphics');

var TIMEOUT_MS = 4000;
var BUNDLE_PREFIX = 'com.adobe.PremierePro';

// Nomes dos menus e itens nos idiomas do Premiere (o texto e comparado sem "...", "…" e sem maiusculas).
var EDIT_NAMES = ['Edit', 'Editar', 'Edición', 'Édition', 'Bearbeiten', 'Modifica', '編集', '편집', '编辑', '編輯', 'Правка',
  'Düzen', 'Edycja', 'Bewerken'];
var WINDOW_NAMES = ['Window', 'Janela', 'Ventana', 'Fenêtre', 'Fenster', 'Finestra', 'ウィンドウ', '창', '窗口', '視窗', 'Окно',
  'Pencere', 'Okno', 'Venster'];
var STD = {
  copy: { ch: 'C', names: ['Copy', 'Copiar', 'Copier', 'Kopieren', 'Copia', 'コピー', '복사', '拷贝', '复制', '複製', 'Копировать',
    'Kopyala', 'Kopiuj', 'Kopiëren'] },
  paste: { ch: 'V', names: ['Paste', 'Colar', 'Pegar', 'Coller', 'Einfügen', 'Incolla', 'ペースト', '붙여넣기', '粘贴', '貼上',
    'Вставить', 'Yapıştır', 'Wklej', 'Plakken'] },
  undo: { ch: 'Z', prefix: true, names: ['Undo', 'Desfazer', 'Deshacer', 'Annuler', 'Rückgängig', 'Annulla', '取り消し', '실행 취소',
    '撤销', '還原', 'Отменить', 'Geri Al', 'Cofnij', 'Ongedaan maken'] }
};
var MENU_IDS = { 57634: 'copy', 57637: 'paste', 57643: 'undo', 90001: 'deselect' };
STD.deselect = { ch: 'A', mods: 1, names: ['Deselect All', 'Desmarcar tudo', 'Desmarcar todo', 'Anular selección', 'Tout désélectionner',
  'Auswahl aufheben', 'Deseleziona tutto', 'すべてを選択解除', '모두 선택 해제', '取消全选', '取消全選', 'Снять выделение', 'Tüm Seçimi Kaldır',
  'Odznacz wszystko', 'Alles deselecteren'] };
var PASTE_ATTRIBUTES_NAMES = ['Paste Attributes', 'Colar atributos', 'Pegar atributos', 'Coller les attributs',
  'Attribute einfügen', 'Incolla attributi'];

var SHIFT = 1 << 17, CTRL = 1 << 18, OPT = 1 << 19, CMD = 1 << 20;

function now() { return Date.now(); }
function sleep(ms) { delay(ms / 1000); }
function waitFor(cond, ms) {
  var t = now(), limit = ms || TIMEOUT_MS;
  while (now() - t < limit) { if (cond()) return true; sleep(15); }
  return false;
}
function fail(msg, code) { var e = new Error(msg); e.code = code || ""; throw e; }
function str(x) {
  if (x === null || x === undefined) return '';
  var v = ObjC.unwrap(x);
  return v === null || v === undefined ? '' : String(v);
}
function norm(s) {
  return String(s || '').replace(/…/g, '').replace(/\.+\s*$/, '').replace(/&/g, '').trim().toLowerCase();
}
function attr(el, name) {
  var r = Ref();
  var e = $.AXUIElementCopyAttributeValue(el, $(name), r);
  return e === 0 ? ObjC.castRefToObject(r[0]) : null;
}
function kids(el) {
  var a = attr(el, 'AXChildren'), out = [];
  if (!a) return out;
  for (var i = 0; i < a.count; i++) out.push(a.objectAtIndex(i));
  return out;
}
function title(el) { return str(attr(el, 'AXTitle')); }
// O Premiere pode deixar o comando de menu na fila ate chegar outro evento (a pessoa mexer o mouse). Um
// "mouse moved" no mesmo lugar do cursor, so para o Premiere, acorda o laco de eventos sem mexer em nada.
var wakePid = 0;
function wake() {
  if (!wakePid) return;
  try {
    var here = $.CGEventGetLocation($.CGEventCreate(null));
    var ev = $.CGEventCreateMouseEvent(null, 5, here, 0); // kCGEventMouseMoved
    $.CGEventPostToPid(wakePid, ev);
  } catch (_) {}
}
// AXPress e sincrono (espera o Premiere tratar o comando), como o SendMessage do Windows. Com async, volta logo:
// um item que abre dialogo modal so responderia quando o dialogo fechasse.
function press(el, async) {
  if (async) $.AXUIElementSetMessagingTimeout(el, 0.3);
  var e = $.AXUIElementPerformAction(el, $('AXPress'));
  wake();
  if (e === -25211) fail(PERMISSION, "FLUSS_MAC_ACCESSIBILITY");
  // -25204 (cannot complete) = acabou o tempo do async: o comando segue no Premiere.
  if (e !== 0 && !(async && e === -25204)) fail('o item do menu não respondeu (erro ' + e + ').', 'FLUSS_MAC_MENU_NOT_PRESSED');
}

var PERMISSION = 'falta permissão de Acessibilidade. Abra Ajustes do Sistema > Privacidade e Segurança > Acessibilidade, ' +
  'ligue o Adobe Premiere Pro (ou osascript) e reabra o Premiere.';

// App da frente, sempre atual. O NSWorkspace.frontmostApplication so se atualiza com um laco de eventos, que este
// processo (preso lendo a entrada) nao tem: o valor ficaria congelado no da abertura. A Acessibilidade responde na hora.
function frontPid() {
  var app = attr($.AXUIElementCreateSystemWide(), 'AXFocusedApplication');
  if (app) { var r = Ref(); if ($.AXUIElementGetPid(app, r) === 0) return Number(r[0]); }
  var f = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  return f ? Number(f.processIdentifier) : -1;
}
// ---------- Premiere ----------
var ppro = null;
function findPremiere() {
  if (ppro && !ppro.app.terminated) return ppro;
  ppro = null;
  var apps = $.NSWorkspace.sharedWorkspace.runningApplications;
  var frontNow = frontPid();
  for (var i = 0; i < apps.count; i++) {
    var a = apps.objectAtIndex(i);
    if (str(a.bundleIdentifier).indexOf(BUNDLE_PREFIX) !== 0) continue;
    var found = { app: a, pid: a.processIdentifier, ax: $.AXUIElementCreateApplication(a.processIdentifier) };
    if (!ppro || Number(found.pid) === frontNow) ppro = found;
    wakePid = (ppro || found).pid;
  }
  return ppro;
}
function trusted(prompt) {
  if (!prompt) return !!$.AXIsProcessTrusted();
  return !!$.AXIsProcessTrustedWithOptions($({ AXTrustedCheckOptionPrompt: true }));
}
function premiere() {
  var p = findPremiere();
  if (!p) fail('Premiere não encontrado.', 'FLUSS_AGENT_PREMIERE_NOT_FOUND');
  if (!trusted(false)) fail(PERMISSION, 'FLUSS_MAC_ACCESSIBILITY');
  // Nao disputa o teclado com a pessoa: espera Shift, Control, Option e Command soltos.
  if (!waitFor(function () { return ($.NSEvent.modifierFlags & (SHIFT | CTRL | OPT | CMD)) === 0; }))
    fail('Solte as teclas Shift, Control, Option e Command e aplique de novo.', 'FLUSS_AGENT_KEYS_HELD');
  var front = function () { return frontPid() === Number(p.pid); };
  if (!front()) {
    p.app.activateWithOptions(2); // NSApplicationActivateIgnoringOtherApps
    // No macOS 14+ o pedido acima pode ser ignorado; pela Acessibilidade (AXFrontmost) ele vale.
    if (!waitFor(front, 500)) $.AXUIElementSetAttributeValue(p.ax, $('AXFrontmost'), $.kCFBooleanTrue);
    if (!waitFor(front, 1500)) fail('O Premiere não ficou em primeiro plano.', 'FLUSS_AGENT_NOT_FOREGROUND');
  }
  return p;
}

// ---------- Menus ----------
function topMenus(p) {
  var bar = attr(p.ax, 'AXMenuBar');
  if (!bar) {
    if (!trusted(false)) fail(PERMISSION, 'FLUSS_MAC_ACCESSIBILITY');
    fail('não achei a barra de menus do Premiere.', 'FLUSS_MAC_MENU_NOT_FOUND');
  }
  return kids(bar).map(function (el) { return { el: el, title: title(el), menu: kids(el)[0] }; });
}
function topMenu(p, names, fallback) {
  var list = topMenus(p), want = names.map(norm);
  for (var i = 0; i < list.length; i++) if (want.indexOf(norm(list[i].title)) >= 0) return list[i];
  var f = fallback(list);
  if (!f) fail('menu não encontrado: ' + names[0] + '.', 'FLUSS_MAC_MENU_NOT_FOUND');
  return f;
}
// Mac: Apple, Premiere Pro, File, Edit... (Edit e o 4o); Window e o penultimo (antes de Help).
function editMenu(p) { return topMenu(p, EDIT_NAMES, function (l) { return l[3]; }); }
function windowMenu(p) { return topMenu(p, WINDOW_NAMES, function (l) { return l[l.length - 2]; }); }

function items(menu) { return menu ? kids(menu) : []; }
function matchIn(menu, names, prefix) {
  var want = names.map(norm), list = items(menu);
  for (var i = 0; i < list.length; i++) {
    var t = norm(title(list[i]));
    if (!t) continue;
    for (var j = 0; j < want.length; j++) {
      if (t === want[j] || (prefix && t.indexOf(want[j] + ' ') === 0)) return { el: list[i], title: title(list[i]) };
    }
  }
  return null;
}
// Copy/Paste/Undo: pelo texto no menu Edit; se o idioma nao estiver na lista, pela tecla de atalho padrao (Cmd+letra).
function stdItem(p, kind) {
  var s = STD[kind], edit = editMenu(p);
  var hit = matchIn(edit.menu, s.names, s.prefix);
  if (hit) return hit.el;
  var list = items(edit.menu);
  for (var i = 0; i < list.length; i++) {
    if (str(attr(list[i], 'AXMenuItemCmdChar')).toUpperCase() === s.ch && Number(str(attr(list[i], 'AXMenuItemCmdModifiers'))) === (s.mods || 0))
      return list[i];
  }
  fail('não achei ' + s.names[0] + ' no menu ' + edit.title + '.', 'FLUSS_MAC_MENU_NOT_FOUND');
}
// Procura um item pelo texto: primeiro nivel de todos os menus (sem o da Apple), depois submenus do Window.
// Devolve o caminho de titulos (o id muda a cada sessao; o caminho, nao).
function findPath(p, names, onlyWindow) {
  var want = names.map(norm), tops = topMenus(p);
  var hits = function (t) { return want.indexOf(norm(t)) >= 0; };
  if (!onlyWindow) {
    for (var i = 1; i < tops.length; i++) {
      var list = items(tops[i].menu);
      for (var j = 0; j < list.length; j++) { var t = title(list[j]); if (t && hits(t)) return [tops[i].title, t]; }
    }
  }
  var win = windowMenu(p);
  var search = function (menu, trail, depth) {
    if (!menu || depth > 3) return null;
    var list = items(menu);
    for (var j = 0; j < list.length; j++) {
      var t = title(list[j]);
      var sub = kids(list[j])[0];
      if (sub) { var r = search(sub, trail.concat([t]), depth + 1); if (r) return r; continue; }
      if (t && hits(t)) return trail.concat([t]);
    }
    return null;
  };
  return search(win.menu, [win.title], 1);
}
function resolvePath(p, path) {
  var tops = topMenus(p), menu = null, el = null;
  for (var i = 0; i < tops.length; i++) if (tops[i].title === path[0]) { menu = tops[i].menu; break; }
  for (var k = 1; k < path.length; k++) {
    el = null;
    var list = items(menu);
    for (var j = 0; j < list.length; j++) if (title(list[j]) === path[k]) { el = list[j]; break; }
    if (!el) fail('item do menu sumiu: ' + path.join(' > ') + '.', 'FLUSS_MAC_MENU_NOT_FOUND');
    menu = kids(el)[0];
  }
  if (!el) fail('item do menu inválido.', 'FLUSS_MAC_MENU_NOT_FOUND');
  return el;
}
function resolveId(p, id) {
  if (typeof id === 'number' || /^\d+$/.test(String(id))) {
    var kind = MENU_IDS[Number(id)];
    if (!kind) fail('comando de menu desconhecido no Mac: ' + id + '.', 'FLUSS_AGENT_UNKNOWN_ACTION');
    return stdItem(p, kind);
  }
  var s = String(id);
  if (s.indexOf('ax:') !== 0) fail('id de menu inválido: ' + s + '.', 'FLUSS_AGENT_UNKNOWN_ACTION');
  return resolvePath(p, JSON.parse(s.slice(3)));
}

// ---------- Area de transferencia ----------
function pasteboard() { return $.NSPasteboard.generalPasteboard; }
function decode(data, enc) {
  if (!data || !Number(data.length)) return '';
  return str($.NSString.alloc.initWithDataEncoding(data, enc));
}
// O texto pode vir em UTF-8, UTF-16 ou no meio de dados binarios: procura nas tres leituras.
function dataHas(data, text) {
  if (!data || !Number(data.length)) return false;
  if (decode(data, $.NSUTF8StringEncoding).indexOf(text) >= 0) return true;
  var latin = decode($(text).dataUsingEncoding($.NSUTF8StringEncoding), $.NSISOLatin1StringEncoding);
  if (latin && decode(data, $.NSISOLatin1StringEncoding).indexOf(latin) >= 0) return true;
  return decode(data, $.NSUTF16LittleEndianStringEncoding).indexOf(text) >= 0;
}
function clipHas(text) {
  var pb = pasteboard(), types = pb.types, list = [];
  if (!types) return false;
  for (var i = 0; i < types.count; i++) list.push(str(types.objectAtIndex(i)));
  // Primeiro os tipos do Premiere (PProAE/Exchange/TrackItem no Windows); depois qualquer um, menos imagens.
  list.sort(function (a, b) { return (/pproae|trackitem|exchange/i.test(b) ? 1 : 0) - (/pproae|trackitem|exchange/i.test(a) ? 1 : 0); });
  for (var j = 0; j < list.length; j++) {
    if (/tiff|png|pdf|image/i.test(list[j])) continue;
    if (dataHas(pb.dataForType(list[j]), text)) return true;
  }
  return false;
}
// Edit > Copy e conferencia: o contador da area de transferencia precisa mudar e, com expect, o clipe copiado
// precisa ter esse nome. Devolve o motivo em vez de falhar: nochange (nada foi copiado) ou wrong (outra coisa).
function copyClip(expect, waitMs) {
  var p = premiere(), pb = pasteboard(), c0 = pb.changeCount;
  press(stdItem(p, 'copy'));
  if (!waitFor(function () { return pb.changeCount !== c0; }, waitMs)) return 'nochange';
  if (!expect) { sleep(60); return 'ok'; }
  var t = now();
  while (now() - t < 1000) {
    if (clipHas('<Name>' + expect + '</Name>')) return 'ok';
    sleep(30);
  }
  return 'wrong';
}

// ---------- Comandos ----------
// Window > Timelines > <sequencia>. A sequencia tambem aparece em Window > Program Monitor (antes): procura primeiro
// no submenu Timelines e, se o idioma nao estiver na lista, no ultimo submenu do Window que tiver a sequencia.
var TIMELINES_NAMES = ['Timelines', 'Linhas do tempo', 'Líneas de tiempo', 'Montages', 'Schnittfenster', 'Timeline',
  'タイムライン', '타임라인', '时间轴', '時間軸', 'Таймлайны', 'Zaman Çizelgeleri', 'Osie czasu', 'Tijdlijnen'];
function focusTimeline(sequence) {
  var p = premiere();
  if (sequence) {
    var win = windowMenu(p), want = norm(sequence), timelines = TIMELINES_NAMES.map(norm), best = null;
    items(win.menu).forEach(function (m) {
      var sub = kids(m)[0];
      if (!sub) return;
      var parent = title(m);
      if (best && timelines.indexOf(norm(best.parent)) >= 0) return;
      items(sub).forEach(function (it) { if (norm(title(it)) === want) best = { el: it, parent: parent }; });
    });
    if (best) press(best.el);
  }
  // O Premiere responde ao AXPress antes de trocar o foco: espera o painel assentar.
  sleep(300);
}

// Janelas do Premiere na lista do sistema (CGWindowList). No Mac o Premiere desenha a propria interface: a janela
// principal aparece como AXDialog e os dialogos nem sempre entram em AXWindows; a lista do sistema sempre ve.
function cgWindows(pid) {
  var raw = $.CGWindowListCopyWindowInfo(1 | 16, 0); // so na tela, sem a area de trabalho
  var list = raw ? ObjC.deepUnwrap(ObjC.castRefToObject(raw)) || [] : [];
  return list.filter(function (d) { return Number(d.kCGWindowOwnerPID) === Number(pid); })
    .map(function (d) { return { id: d.kCGWindowNumber, layer: d.kCGWindowLayer, name: d.kCGWindowName || '',
      w: d.kCGWindowBounds ? d.kCGWindowBounds.Width : 0, h: d.kCGWindowBounds ? d.kCGWindowBounds.Height : 0 }; });
}
function describeWindows(list) { return list.map(function (w) { return w.id + ':' + w.layer + ':' + w.w + 'x' + w.h; }).join(' '); }
var CANCEL_NAMES = ['Cancel', 'Cancelar', 'Annuler', 'Abbrechen', 'Annulla', 'Отмена', 'İptal', 'Anuluj', '취소', '取消', 'キャンセル'];
var OK_NAMES = ['OK', 'Aceptar', 'Aceitar', 'Valider', 'Accetta', 'Окей', 'Tamam', 'Akceptuj', '확인', '确定', '確定'];
function label(el) { return str(attr(el, 'AXTitle')) || str(attr(el, 'AXDescription')); }
// Botao com um destes rotulos dentro de um dialogo modal do Premiere.
function dialogButton(p, names) {
  var want = names.map(norm), list = windows(p);
  var find = function (el, depth) {
    var ch = kids(el);
    for (var i = 0; i < ch.length; i++) {
      if (str(attr(ch[i], 'AXRole')) === 'AXButton' && want.indexOf(norm(label(ch[i]))) >= 0) return ch[i];
      if (depth < 6) { var r = find(ch[i], depth + 1); if (r) return r; }
    }
    return null;
  };
  for (var i = 0; i < list.length; i++) {
    var m = attr(list[i], 'AXModal');
    if (!(m === true || str(m) === 'true' || Number(str(m)) === 1)) continue;
    var b = find(list[i], 1);
    if (b) return b;
  }
  return null;
}
function windows(p) {
  var w = attr(p.ax, 'AXWindows'), out = [];
  if (w) for (var i = 0; i < w.count; i++) out.push(w.objectAtIndex(i));
  return out;
}
// Enter no aplicativo da frente (o Premiere, com o dialogo modal com o foco): confirma o botao padrao.
function postReturn() {
  [true, false].forEach(function (down) {
    var ev = $.CGEventCreateKeyboardEvent(null, 36, down);
    $.CGEventPost(0, ev); // kCGHIDEventTap
  });
}
// Edit > Paste Attributes... abre um dialogo modal: o AXPress vai sem esperar (ficaria preso no dialogo).
// O Enter confirma o dialogo (botao padrao), nao e atalho.
function pasteAttributes(id) {
  var p = premiere();
  var el;
  if (id && String(id).indexOf('ax:') === 0) el = resolveId(p, id);
  else {
    var hit = matchIn(editMenu(p).menu, PASTE_ATTRIBUTES_NAMES);
    if (!hit) fail('não achei Colar atributos no menu Editar.', 'FLUSS_MAC_MENU_NOT_FOUND');
    el = hit.el;
  }
  // Sem conferir AXEnabled: no Mac o Premiere so atualiza o estado dos itens quando o menu abre (o valor lido
  // pode estar velho). Quem confirma e o dialogo abrir.
  var before = cgWindows(p.pid), known = before.map(function (w) { return w.id; }), dialog = null;
  press(el, true);
  var opened = waitFor(function () {
    var now = cgWindows(p.pid);
    for (var i = 0; i < now.length; i++) if (known.indexOf(now[i].id) < 0 && now[i].w > 50 && now[i].h > 50) { dialog = now[i]; return true; }
    return false;
  }, 8000);
  if (!opened) fail('O diálogo Colar atributos não abriu. Janelas antes: ' + describeWindows(before) + '; depois: ' + describeWindows(cgWindows(p.pid)) + '.', 'FLUSS_PASTE_DIALOG_NOT_OPENED');
  sleep(120);
  // Confirma pelo botao OK do dialogo (Acessibilidade): nao depende de qual aplicativo esta na frente.
  // O rotulo dos botoes fica em AXDescription; sem OK reconhecido, Enter so se o Premiere estiver na frente.
  var ok = null;
  waitFor(function () { ok = dialogButton(p, OK_NAMES); return !!ok; }, 1500);
  if (ok) press(ok, true);
  else {
      if (frontPid() !== Number(p.pid)) fail('O diálogo Colar atributos abriu, mas não achei o botão OK; confirme o diálogo à mão.', 'FLUSS_PASTE_DIALOG_NOT_CLOSED');
    postReturn();
  }
  var gone = function () { return !cgWindows(p.pid).some(function (w) { return w.id === dialog.id; }); };
  if (!waitFor(gone)) {
    // Nao deixa o Premiere preso num dialogo modal: cancela (nada e colado).
    var cancel = dialogButton(p, CANCEL_NAMES);
    if (cancel) press(cancel, true);
    fail('O diálogo Colar atributos não fechou' + (cancel ? ' e foi cancelado; nada foi colado.' : '.'), 'FLUSS_PASTE_DIALOG_NOT_CLOSED');
  }
}

function handle(req) {
  var copyResult = 'ok', menuId = null, extra = {};
  switch (req.action) {
    case 'ping': {
      var p = findPremiere();
      extra.trusted = trusted(true);
      extra.premiere = !!p;
      break;
    }
    // Tempo sem teclado e mouse (pré-aquecimento: roda numa pausa de quem usa). 0 = estado combinado da sessão,
    // 0xFFFFFFFF = qualquer tipo de evento (kCGAnyInputEventType).
    case 'idle': {
      var secs = Number($.CGEventSourceSecondsSinceLastEventType(0, 0xFFFFFFFF));
      if (!isFinite(secs) || secs < 0) fail('Tempo sem uso indisponível.');
      extra.idleMs = Math.round(secs * 1000);
      break;
    }
    case 'copy': copyResult = copyClip(String(req.expect || ''), req.waitMs ? Number(req.waitMs) : TIMEOUT_MS); break;
    case 'focus': focusTimeline(String(req.sequence || '')); break;
    case 'paste': pasteAttributes(req.id); break;
    case 'pasteclip': { var p1 = premiere(); press(stdItem(p1, 'paste')); break; }
    case 'undo': { var p2 = premiere(); press(stdItem(p2, 'undo')); break; }
    case 'menufind': {
      var p3 = findPremiere();
      if (!p3) fail('Premiere não encontrado.', 'FLUSS_AGENT_PREMIERE_NOT_FOUND');
      var path = findPath(p3, [].concat(req.names || []));
      menuId = path ? 'ax:' + JSON.stringify(path) : 0;
      break;
    }
    case 'menu': {
      var p4 = premiere();
      // No Mac o Premiere responde ao AXPress antes de executar o comando: espera cada um fazer efeito antes do
      // proximo (Copiar: a area de transferencia mudar; painel e Colar: um tempo para assentar).
      [].concat(req.ids || []).forEach(function (id) {
        var kind = MENU_IDS[Number(id)], pb = pasteboard(), c0 = pb.changeCount;
        press(resolveId(p4, id));
        if (kind === 'copy') { waitFor(function () { return pb.changeCount !== c0; }, 1500); sleep(40); }
        else if (kind) sleep(120);
        else {
          // Painel (Window > Effect Controls): vindo da janela flutuante do Fluss, o Premiere demora para passar o
          // foco a janela principal; um Copiar antes disso nao pega a selecao do Effect Controls. Espera o foco sair
          // da janela flutuante e mais um pouco para o painel assentar.
          waitFor(function () {
            var f = attr(p4.ax, 'AXFocusedWindow');
            return !f || str(attr(f, 'AXSubrole')) !== 'AXFloatingWindow';
          }, 1500);
          sleep(450);
        }
      });
      break;
    }
    // Recuperacao: fecha um dialogo modal do Premiere pelo Cancel.
    case 'canceldialog': {
      var p5 = findPremiere();
      if (!p5) fail('Premiere não encontrado.', 'FLUSS_AGENT_PREMIERE_NOT_FOUND');
      var c = dialogButton(p5, CANCEL_NAMES);
      if (!c) fail('nenhum diálogo aberto.');
      press(c, true);
      break;
    }
    case 'types': {
      var t = pasteboard().types, list = [];
      if (t) for (var i = 0; i < t.count; i++) list.push(str(t.objectAtIndex(i)));
      extra.types = list;
      break;
    }
    default: fail('Pedido desconhecido: ' + req.action, 'FLUSS_AGENT_UNKNOWN_ACTION');
  }
  if (copyResult !== 'ok') return { ok: false, reason: copyResult };
  var out = { ok: true };
  if (menuId !== null) out.id = menuId;
  for (var k in extra) out[k] = extra[k];
  return out;
}

function frontName() {
  var a = $.NSRunningApplication.runningApplicationWithProcessIdentifier(frontPid());
  return a && !a.isNil() ? str(a.localizedName) : '?';
}
var stdout = $.NSFileHandle.fileHandleWithStandardOutput;
function reply(obj) {
  stdout.writeData($(JSON.stringify(obj) + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
}

function run(argv) {
  // Processo de fundo: sem icone no Dock e sem nunca ficar na frente (roubaria o foco do Premiere e a selecao
  // de keyframes do Effect Controls). Tem que vir antes de qualquer uso do AppKit.
  $.NSApplication.sharedApplication.setActivationPolicy(2); // NSApplicationActivationPolicyProhibited
  var env = $.NSProcessInfo.processInfo.environment;
  var b = str(env.objectForKey('PPRO_BUNDLE_PREFIX')); // so para testes com outro aplicativo
  if (b) BUNDLE_PREFIX = b;
  if (argv && argv[0]) TIMEOUT_MS = Number(argv[0]) || TIMEOUT_MS;
  var stdin = $.NSFileHandle.fileHandleWithStandardInput, pending = $.NSMutableData.data, text = '';
  // Laco: um pedido por linha; termina quando o painel fecha a entrada.
  for (;;) {
    var d = stdin.availableData;
    if (!d || Number(d.length) === 0) break;
    pending.appendData(d);
    var chunk = $.NSString.alloc.initWithDataEncoding(pending, $.NSUTF8StringEncoding);
    if (chunk.isNil()) continue; // caractere partido entre dois blocos: espera o resto
    text += str(chunk);
    pending = $.NSMutableData.data;
    var i;
    while ((i = text.indexOf('\n')) >= 0) {
      var line = text.slice(0, i).trim();
      text = text.slice(i + 1);
      if (!line) continue;
      var t0 = now();
      try {
        var fa = frontName(), req = null;
        req = JSON.parse(line);
        var res = handle(req);
        res.ms = now() - t0;
        res.front = fa + ' > ' + frontName();
        reply(res);
      } catch (e) {
        reply({ ok: false, code: e && e.code || '', action: req && req.action || '', error: 'Comando do Premiere: ' + (e && e.message || e) });
      }
    }
  }
}
