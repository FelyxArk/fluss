/* Fluss: ExtendScript do painel.
 * read()           le o alvo selecionado: clipe de video (com o audio vinculado, se houver) ou so um clipe de audio
 * importHelper()   traz a sequencia auxiliar (clipe-modelo) para a pasta "Fluss" do projeto
 * toTarget()       volta para a sua sequencia com o alvo selecionado (para Colar atributos)
 * readClip()       rele o alvo pelos ids, sem depender da selecao
 * Respostas em JSON (texto).
 * Um "item" e { kind: 'video'|'audio', nodeId, trackIndex, clipIndex }. */
var Fluss = (function () {
  function str(s) {
    return '"' + String(s).replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r')
      .replace(/[\u0000-\u001f\u007f-￿]/g, function (c) { return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4); }) + '"';
  }
  // JSON proprio: o ExtendScript de algumas versoes nao tem JSON.
  function ser(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return isFinite(v) ? String(v) : 'null';
    if (typeof v === 'string') return str(v);
    if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(ser(v[i])); return '[' + a.join(',') + ']'; }
    var o = [];
    for (var k in v) if (v.hasOwnProperty(k)) o.push(str(k) + ':' + ser(v[k]));
    return '{' + o.join(',') + '}';
  }
  // Erro com código (o mesmo código para o mesmo problema; catálogo em src/error-codes.cjs).
  function fail(code, msg) { var e = new Error(msg); e.flussCode = code; throw e; }
  // Desfazer com o atalho de cada sistema, nas mensagens.
  function undoKey() { return String($.os).indexOf("Mac") >= 0 ? "Cmd+Z" : "Ctrl+Z"; }
  // Toda resposta com erro leva o código, a função e a linha. Exceção do próprio Premiere (sem código do Fluss):
  // FLUSS_SCRIPT_ERROR_IN_<FUNÇÃO>, com a mensagem original.
  function run(name, fn) {
    try { return ser(fn()); } catch (e) {
      var own = !!(e && e.flussCode);
      return ser({ error: String(e && e.message || e), code: own ? e.flussCode : 'FLUSS_SCRIPT_ERROR_IN_' + name.toUpperCase(),
        fn: name, line: e && e.line ? Number(e.line) : null, premiere: !own });
    }
  }
  // Qual sequência, sem o nome (as mensagens vão para o registro de erros).
  function which(seq) { return /^(Fluss|FC) Modelo /.test(String(seq.name)) ? 'auxiliar' : 'do clipe'; }
  var EFFECTS = {
    'AE.ADBE Motion': 'motion', 'AE.ADBE Opacity': 'opacity',
    'Internal Volume Stereo': 'volume', 'Internal Channel Volume Stereo': 'channelVolume'
  };

  function value(v) {
    if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(Number(v[i])); return a; }
    return v;
  }
  function component(comp) {
    var params = [];
    for (var i = 0; i < comp.properties.numItems; i++) {
      var p = comp.properties[i], row = { index: i, name: String(p.displayName) }, tv = false;
      try { tv = p.isTimeVarying(); } catch (e) {}
      row.timeVarying = tv;
      try { row.value = value(p.getValue()); } catch (e1) { row.error = String(e1.message || e1); }
      if (tv) {
        var keys = p.getKeys() || [];
        row.keys = [];
        for (var k = 0; k < keys.length; k++) row.keys.push({ ticks: String(keys[k].ticks), value: value(p.getValueAtKey(keys[k])) });
      }
      params.push(row);
    }
    return { effect: EFFECTS[comp.matchName], matchName: String(comp.matchName), name: String(comp.displayName), params: params };
  }
  // Efeito nativo (Transform, Lumetri...): so os keyframes das propriedades animadas (ler todos os valores de um
  // efeito grande custaria segundos). Os parametros estaticos entram so com timeVarying:false.
  function nativeComponent(comp) {
    var params = [];
    for (var i = 0; i < comp.properties.numItems; i++) {
      var p = comp.properties[i], row = { index: i, name: String(p.displayName), timeVarying: false };
      try { row.timeVarying = p.isTimeVarying(); } catch (e) {}
      if (row.timeVarying) {
        try {
          var keys = p.getKeys() || [];
          row.keys = [];
          for (var k = 0; k < keys.length; k++) row.keys.push({ ticks: String(keys[k].ticks), value: value(p.getValueAtKey(keys[k])) });
        } catch (e1) { row.error = String(e1.message || e1); }
      }
      params.push(row);
    }
    // 'native' e palavra reservada no ES3 do ExtendScript: como chave sem aspas, o arquivo inteiro nao carrega.
    return { 'native': true, matchName: String(comp.matchName), name: String(comp.displayName), params: params };
  }
  function tracksOf(seq, kind) { return kind === 'audio' ? seq.audioTracks : seq.videoTracks; }
  function mediaPathOf(media) {
    if (!media || typeof media.getMediaPath !== 'function') return '';
    try { return String(media.getMediaPath() || ''); } catch (e) { return ''; }
  }
  function describeClip(seq, clip, kind) {
    var comps = [];
    for (var i = 0; i < clip.components.numItems; i++) {
      var c = clip.components[i];
      comps.push(EFFECTS[c.matchName] ? component(c) : nativeComponent(c));
    }
    var media = null;
    try { media = clip.projectItem; } catch (e) {}
    var d = {
      kind: kind || 'video',
      sequence: String(seq.name), sequenceId: String(seq.sequenceID),
      clip: String(clip.name), nodeId: String(clip.nodeId || ''),
      inTicks: String(clip.inPoint.ticks), outTicks: String(clip.outPoint.ticks),
      startTicks: String(clip.start.ticks), endTicks: String(clip.end.ticks),
      mediaId: media ? String(media.nodeId) : '',
      // Arquivo da midia: o mesmo arquivo importado duas vezes no projeto vira dois itens, e a importacao da copia
      // liga o clipe a um deles (Felix 09/12, G40: photo-pic2.png e felix_femboy-1.png repetidos).
      mediaPath: mediaPathOf(media),
      // Midia sem arquivo (camada de ajuste, cor solida): a importacao da copia cria um item novo com o mesmo nome.
      mediaName: media ? String(media.name) : '',
      mediaIsSequence: !!(media && typeof media.isSequence === 'function' && media.isSequence()),
      components: comps
    };
    var at = locate(seq, d.nodeId, d.kind);
    if (at) { d.trackIndex = at.track; d.clipIndex = at.index; }
    // Clipes vinculados do outro tipo (o Colar precisa levar o par junto para o vinculo continuar).
    var other = d.kind === 'audio' ? 'Video' : 'Audio';
    d.linked = [];
    try {
      var items = clip.getLinkedItems();
      for (i = 0; items && i < items.numItems; i++) {
        if (items[i].mediaType !== other) continue;
        var lk = other === 'Audio' ? 'audio' : 'video', pos = locate(seq, String(items[i].nodeId), lk);
        d.linked.push({ kind: lk, nodeId: String(items[i].nodeId), trackIndex: pos ? pos.track : -1, clipIndex: pos ? pos.index : -1,
          startTicks: String(items[i].start.ticks), endTicks: String(items[i].end.ticks) });
      }
    } catch (e2) {}
    return d;
  }
  // Posicao do clipe (trilha, indice) no grupo de trilhas do seu tipo.
  function locate(seq, nodeId, kind) {
    var tracks = tracksOf(seq, kind);
    for (var t = 0; t < tracks.numTracks; t++) {
      var clips = tracks[t].clips;
      for (var i = 0; i < clips.numItems; i++) if (String(clips[i].nodeId) === nodeId) return { track: t, index: i };
    }
    return null;
  }
  // Clipe pelo indice informado (rapido); se ele mudou de lugar, procura de novo.
  function clipAt(seq, item) {
    var tracks = tracksOf(seq, item.kind), t = item.trackIndex, i = item.clipIndex, id = String(item.nodeId);
    if (t !== undefined && t >= 0 && t < tracks.numTracks) {
      var clips = tracks[t].clips;
      if (i >= 0 && i < clips.numItems && String(clips[i].nodeId) === id) return clips[i];
    }
    var at = locate(seq, id, item.kind);
    return at ? tracks[at.track].clips[at.index] : null;
  }
  function sequenceById(id) {
    for (var i = 0; i < app.project.sequences.numSequences; i++)
      if (String(app.project.sequences[i].sequenceID) === String(id)) return app.project.sequences[i];
    return null;
  }
  function onlyClip(seq, kind) {
    var tracks = tracksOf(seq, kind), found = [];
    for (var t = 0; t < tracks.numTracks; t++) for (var i = 0; i < tracks[t].clips.numItems; i++) found.push(tracks[t].clips[i]);
    if (found.length !== 1) fail('FLUSS_HELPER_CLIP_COUNT', 'A sequência auxiliar precisa ter exatamente um clipe de ' + (kind === 'audio' ? 'áudio' : 'vídeo') + ' (tem ' + found.length + ').');
    return found[0];
  }
  function bin(name) {
    var root = app.project.rootItem;
    for (var i = 0; i < root.children.numItems; i++)
      if (root.children[i].type === ProjectItemType.BIN && String(root.children[i].name) === name) return root.children[i];
    return root.createBin(name);
  }
  function linked(a, b) {
    try {
      var items = a.getLinkedItems();
      for (var i = 0; i < items.numItems; i++) if (String(items[i].nodeId) === String(b.nodeId)) return true;
    } catch (e) {}
    return false;
  }
  // O clipe de audio tem alguma propriedade de Volume ou Channel Volume animada?
  function animatedAudio(clip) {
    for (var i = 0; i < clip.components.numItems; i++) {
      var c = clip.components[i];
      if (!/^Internal (Channel )?Volume /.test(String(c.matchName))) continue;
      for (var k = 0; k < c.properties.numItems; k++) { try { if (c.properties[k].isTimeVarying()) return true; } catch (e) {} }
    }
    return false;
  }
  function audioChannelCheck(clip) {
    for (var i = 0; i < clip.components.numItems; i++) {
      var m = String(clip.components[i].matchName);
      if (/^Internal Volume /.test(m) && m !== 'Internal Volume Stereo')
        fail('FLUSS_AUDIO_NOT_STEREO', 'Por enquanto o Fluss só aplica em áudio estéreo (este clipe é ' + m.replace('Internal Volume ', '').toLowerCase() + ').');
    }
  }

  // Alvo = clipe de video (+ audio vinculado, se selecionado junto) ou um clipe de audio sozinho.
  // No resultado, o nivel de cima e o video (ou o audio, se nao houver video) e `audio` traz o audio vinculado.
  function read() {
    return run('read', function () {
      var seq = app.project && app.project.activeSequence;
      if (!seq) fail('FLUSS_NO_ACTIVE_SEQUENCE', 'Nenhuma sequência ativa.');
      // A sequencia auxiliar e apagada na proxima aplicacao: nunca pode ser o alvo.
      if (/^(Fluss|FC) Modelo /.test(String(seq.name))) fail('FLUSS_HELPER_SEQUENCE_ACTIVE', 'Esta é a sequência auxiliar do Fluss. Abra a sua sequência e selecione o clipe nela.');
      var sel = seq.getSelection(), videos = [], audios = [], i;
      for (i = 0; i < sel.length; i++) {
        if (sel[i].mediaType === 'Video') videos.push(sel[i]);
        else if (sel[i].mediaType === 'Audio') audios.push(sel[i]);
      }
      if (!videos.length && !audios.length) fail('FLUSS_NO_CLIP_SELECTED', 'Selecione um clipe na timeline.');
      if (videos.length > 1) fail('FLUSS_MANY_VIDEO_CLIPS', 'Selecione só um clipe de vídeo (há ' + videos.length + ').');
      if (audios.length > 1) fail('FLUSS_MANY_AUDIO_CLIPS', 'Selecione só um clipe de áudio (há ' + audios.length + ').');
      if (videos.length && audios.length && !linked(videos[0], audios[0]))
        fail('FLUSS_CLIPS_NOT_LINKED', 'O vídeo e o áudio selecionados não estão vinculados. Selecione um clipe só.');
      // So o video selecionado (com "Linked Selection" desligado): o audio vinculado entra junto se tiver Volume animado,
      // como as demais propriedades animadas do clipe. Sem animacao, ele fica de fora e nao muda.
      if (videos.length && !audios.length) {
        var link = null;
        try {
          var items = videos[0].getLinkedItems();
          for (i = 0; i < items.numItems; i++) if (items[i].mediaType === 'Audio') { if (link) { link = null; break; } link = items[i]; }
        } catch (e) {}
        if (link && animatedAudio(link)) audios.push(link);
      }
      if (audios.length) audioChannelCheck(audios[0]);
      var d = videos.length ? describeClip(seq, videos[0], 'video') : describeClip(seq, audios[0], 'audio');
      if (videos.length && audios.length) d.audio = describeClip(seq, audios[0], 'audio');
      return d;
    });
  }

  // Apaga as sequencias auxiliares anteriores (antes da nova aplicacao, para nao entrar no Ctrl+Z da colagem).
  function removeHelpers(binName, prefix) {
    return run('removeHelpers', function () {
      var removed = 0;
      for (var i = app.project.sequences.numSequences - 1; i >= 0; i--) {
        var s = app.project.sequences[i];
        // "Fluss Modelo <data-hora>" (ou "FC Modelo …", das versões Frey Curves) é exclusivo das sequências auxiliares.
        if (/^Fluss Modelo \d{4}-\d{6}(-\d+)?$/.test(String(s.name)) && String(s.name).indexOf(prefix) === 0) {
          app.project.deleteSequence(s); removed++;
        }
      }
      return { removed: removed };
    });
  }

  // r: { file, sequenceId, name, binName, removePrefix, video: { durationTicks }|null, audio: { durationTicks }|null }
  // Apaga as auxiliares anteriores, importa a nova, guarda na pasta, ajusta as duracoes, abre e seleciona o que sera copiado:
  // tudo numa chamada so (cada ida e volta com o Premiere custa tempo).
  function importHelper(r) {
    return run('importHelper', function () {
      var steps = {}, last = new Date().getTime();
      // Cronometro interno (ms por passo), devolvido junto com o resultado.
      function lap(name) { var now = new Date().getTime(); steps[name] = now - last; last = now; }
      var seq = importSequence(r, lap);
      // Mesma duracao do clipe de destino: Colar atributos nao precisa escalar os tempos.
      function fit(clip, ticks) { var end = new Time(); end.ticks = String(Number(clip.start.ticks) + Number(ticks)); clip.end = end; }
      var hv = r.video ? onlyClip(seq, 'video') : null, ha = r.audio ? onlyClip(seq, 'audio') : null;
      if (hv) fit(hv, r.video.durationTicks);
      if (ha) fit(ha, r.audio.durationTicks);
      lap('duracao');
      var d = hv ? describeClip(seq, hv, 'video') : describeClip(seq, ha, 'audio');
      if (hv && ha) d.audio = describeClip(seq, ha, 'audio');
      lap('ler');
      // Abre a sequencia auxiliar com so o que sera copiado selecionado.
      var items = [];
      if (hv) items.push({ kind: 'video', nodeId: String(hv.nodeId) });
      if (ha) items.push({ kind: 'audio', nodeId: String(ha.nodeId) });
      openAndSelect(seq, items, false);
      lap('abrir');
      d.steps = steps;
      return d;
    });
  }

  // r: { names: [...], dirs: [...] } (pastas em barras normais, minúsculas). Junta numa pasta temporária e apaga.
  function removeLeftovers(binName, r) {
    var root = app.project.rootItem, fc = null, i, j;
    for (i = 0; i < root.children.numItems; i++)
      if (root.children[i].type === ProjectItemType.BIN && String(root.children[i].name) === binName) fc = root.children[i];
    if (!fc) return 0;
    var names = {}, trash = null, moved = 0;
    for (i = 0; i < r.names.length; i++) names[r.names[i]] = true;
    for (i = fc.children.numItems - 1; i >= 0; i--) {
      var it = fc.children[i];
      if (it.type === ProjectItemType.BIN || !names[String(it.name)]) continue;
      var media = '';
      try { media = String(it.getMediaPath()).replace(/\\/g, '/').toLowerCase(); } catch (e) { continue; }
      var ours = false;
      for (j = 0; j < r.dirs.length; j++) if (media.indexOf(r.dirs[j]) === 0) ours = true;
      if (!ours) continue;
      if (!trash) trash = fc.createBin('Fluss - descartar');
      it.moveBin(trash); moved++;
    }
    if (trash) trash.deleteBin();
    return moved;
  }

  // Apaga as auxiliares anteriores, importa a sequencia do arquivo e guarda o que veio na pasta do Fluss.
  // r: { file, sequenceId, name, binName, removePrefix }
  function importSequence(r, lap) {
      if (typeof app.project.importSequences !== 'function') fail('FLUSS_IMPORT_UNSUPPORTED', 'Esta versão do Premiere não importa sequências por script.');
      var i;
      if (r.removePrefix)
        for (i = app.project.sequences.numSequences - 1; i >= 0; i--)
          if (/^(Fluss|FC) Modelo \d{4}-\d{6}(-\d+)?$/.test(String(app.project.sequences[i].name))) app.project.deleteSequence(app.project.sequences[i]);
      // Cópias do silêncio do modelo que sobraram de aplicações anteriores (cada importação traz uma nova): com as
      // auxiliares já apagadas, ficam sem uso. Só itens com esse nome E com o arquivo nas pastas do plugin.
      if (r.cleanup) removeLeftovers(r.binName, r.cleanup);
      lap('apagar');
      var known = {}, rootKnown = {}, root = app.project.rootItem;
      for (i = 0; i < app.project.sequences.numSequences; i++) known[String(app.project.sequences[i].sequenceID)] = true;
      for (i = 0; i < root.children.numItems; i++) rootKnown[String(root.children[i].nodeId)] = true;
      lap('inventario');
      function addedSequences() {
        var list = [];
        for (var k = 0; k < app.project.sequences.numSequences; k++)
          if (!known[String(app.project.sequences[k].sequenceID)]) list.push(app.project.sequences[k]);
        return list;
      }
      var answer = app.project.importSequences(r.file, [r.sequenceId]);
      lap('importSequences');
      var added = addedSequences();
      // Às vezes (medido: 1 em 4 a 1 em 12 importações seguidas) a importação pelo cache volta vazia em ~350 ms.
      // Uma segunda chamada recarrega o arquivo inteiro (~3 s) e traz a sequência.
      if (added.length === 0) {
        answer = app.project.importSequences(r.file, [r.sequenceId]);
        lap('importRetry');
        added = addedSequences();
      }
      if (added.length !== 1) {
        var extra = 0;
        for (i = 0; i < root.children.numItems; i++) if (!rootKnown[String(root.children[i].nodeId)]) extra++;
        // Felix 19/12 (sequência aninhada): a importação trouxe a auxiliar e cópias das aninhadas. Nenhuma está em uso
        // (acabaram de chegar): saem do projeto antes do aviso, para não sobrar "Sequência aninhada 18" duplicada.
        for (i = 0; i < added.length; i++) { try { app.project.deleteSequence(added[i]); } catch (e) {} }
        fail(added.length ? 'FLUSS_IMPORT_MANY' : 'FLUSS_IMPORT_EMPTY', 'A sequência auxiliar não foi importada (' + added.length + ' novas; retorno=' + answer + ', itens novos=' + extra + ').');
      }
      // Este caminho já está no cache do Premiere: o pré-aquecimento não precisa importá-lo.
      $.global.__flussWarmFiles = $.global.__flussWarmFiles || {};
      $.global.__flussWarmFiles[r.file] = true;
      var seq = added[0];
      if (String(seq.name) !== r.name) {
        // Copia antiga em cache: sai do projeto antes de falhar, para o painel tentar de novo com um id novo.
        var got = String(seq.name);
        try { app.project.deleteSequence(seq); } catch (e) {}
        fail('FLUSS_IMPORT_WRONG_NAME', 'A sequência importada não tem o nome esperado (veio "' + got + '").');
      }
      // Tudo o que a importacao trouxe para a raiz vai para a pasta do Fluss. Com r.dropHelper, a sequencia
      // fica na raiz: ela e apagada logo depois do Copiar, e cada moveBin custa centenas de ms.
      var target = bin(r.binName), moved = [], seqItem = '';
      if (r.dropHelper) { try { seqItem = String(seq.projectItem.nodeId); } catch (e) {} }
      for (i = root.children.numItems - 1; i >= 0; i--) {
        var item = root.children[i], nid = String(item.nodeId);
        if (!rootKnown[nid] && nid !== String(target.nodeId) && nid !== seqItem) moved.push(item);
      }
      for (i = 0; i < moved.length; i++) moved[i].moveBin(target);
      lap('pasta');
      return seq;
  }

  // ---------- Substituir (efeitos nativos) ----------
  // Colar atributos duplica efeitos nativos. Para eles, a fonte e a propria sequencia exportada (exportAsProject),
  // so com o clipe de destino (e o audio vinculado) com as curvas; o painel copia esse clipe e cola (Ctrl+V) por
  // cima do original, no mesmo lugar. Um Ctrl+Z desfaz.

  // r: { sequenceId, file }
  function exportSequence(r) {
    return run('exportSequence', function () {
      var seq = sequenceById(r.sequenceId);
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'A sua sequência não existe mais.');
      if (typeof seq.exportAsProject !== 'function') fail('FLUSS_EXPORT_UNSUPPORTED', 'Esta versão do Premiere não exporta sequências por script.');
      var f = new File(r.file);
      if (f.exists) f.remove();
      var t0 = new Date().getTime();
      seq.exportAsProject(r.file);
      if (!new File(r.file).exists) fail('FLUSS_EXPORT_NO_FILE', 'O Premiere não exportou a sequência.');
      return { ms: new Date().getTime() - t0 };
    });
  }

  // r: { file, sequenceId, name, binName, removePrefix, items: [{ kind, trackIndex }] }
  // Na fonte, cada clipe fica sozinho na trilha original. Abre a fonte com eles selecionados (para o Copiar).
  function importSource(r) {
    return run('importSource', function () {
      var steps = {}, last = new Date().getTime();
      function lap(name) { var now = new Date().getTime(); steps[name] = now - last; last = now; }
      var seq = importSequence(r, lap), d = null, audio = null, items = [], i;
      for (i = 0; i < r.items.length; i++) {
        var it = r.items[i], tracks = tracksOf(seq, it.kind);
        var clip = it.trackIndex < tracks.numTracks && tracks[it.trackIndex].clips.numItems === 1 ? tracks[it.trackIndex].clips[0] : null;
        if (!clip) fail('FLUSS_SOURCE_CLIP_MISSING', 'A cópia da sequência não ficou com o clipe na trilha certa.');
        var x = describeClip(seq, clip, it.kind);
        if (!d) d = x; else audio = x;
        items.push({ kind: it.kind, nodeId: String(clip.nodeId) });
      }
      if (audio) d.audio = audio;
      lap('ler');
      openAndSelect(seq, items, false);
      lap('abrir');
      d.sourceItems = items;
      d.steps = steps;
      return d;
    });
  }

  // Antes do Ctrl+V: sua sequencia ativa, nada selecionado, alvo so nas trilhas dos clipes e agulha no inicio deles.
  // Alvo, selecao e agulha nao entram no historico de desfazer; o estado anterior volta em restorePaste.
  // r: { sequenceId, items: [{ kind, trackIndex }], startTicks }
  function preparePaste(r) {
    return run('preparePaste', function () {
      var steps = {}, last = new Date().getTime();
      function lap(name) { var now = new Date().getTime(); steps[name] = now - last; last = now; }
      var seq = sequenceById(r.sequenceId), i;
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'A sua sequência não existe mais.');
      if (r.dropHelper) { dropHelper(r.helperSequenceId); lap('apagar'); }
      openAndSelect(seq, [], true);
      lap('ativar');
      // Só as trilhas cujo alvo muda (cada setTargeted redesenha a timeline).
      var want = { video: {}, audio: {} }, saved = { video: [], audio: [], cti: String(seq.getPlayerPosition().ticks) };
      for (i = 0; i < r.items.length; i++) want[r.items[i].kind][r.items[i].trackIndex] = true;
      function target(tracks, list, wanted) {
        for (var k = 0; k < tracks.numTracks; k++) {
          var was = !!tracks[k].isTargeted();
          list.push(was);
          if (was !== !!wanted[k]) tracks[k].setTargeted(!!wanted[k], true);
        }
      }
      target(seq.videoTracks, saved.video, want.video);
      target(seq.audioTracks, saved.audio, want.audio);
      lap('alvo');
      seq.setPlayerPosition(String(r.startTicks));
      lap('agulha');
      return { sequenceId: String(app.project.activeSequence.sequenceID), saved: saved, sequences: app.project.sequences.numSequences, steps: steps };
    });
  }

  // O Ctrl+V ja trocou os clipes? Compara o que esta em cada trilha/tempo com os ids de antes.
  // r: { sequenceId, items: [{ kind, nodeId, trackIndex, startTicks }] }
  function pasteState(r) {
    return run('pasteState', function () {
      var seq = sequenceById(r.sequenceId), out = { replaced: 0, sequences: app.project.sequences.numSequences, items: [] };
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'A sua sequência não existe mais.');
      for (var i = 0; i < r.items.length; i++) {
        var it = r.items[i], tracks = tracksOf(seq, it.kind), now = null;
        if (it.trackIndex < tracks.numTracks) {
          var clips = tracks[it.trackIndex].clips;
          for (var k = 0; k < clips.numItems; k++) if (String(clips[k].start.ticks) === String(it.startTicks)) { now = clips[k]; break; }
        }
        out.items.push(now ? { kind: it.kind, nodeId: String(now.nodeId), trackIndex: it.trackIndex, clipIndex: k } : null);
        if (now && String(now.nodeId) !== String(it.nodeId)) out.replaced++;
      }
      return out;
    });
  }

  // Devolve alvo de trilha e agulha; seleciona os clipes novos (se houver).
  // r: { sequenceId, saved, items?: [{ kind, nodeId, trackIndex, clipIndex }] }
  function restorePaste(r) {
    return run('restorePaste', function () {
      var seq = sequenceById(r.sequenceId), i;
      if (!seq) return { restored: false };
      var s = r.saved || {};
      function back(tracks, list) {
        for (var k = 0; list && k < tracks.numTracks && k < list.length; k++)
          if (!!tracks[k].isTargeted() !== !!list[k]) tracks[k].setTargeted(!!list[k], true);
      }
      back(seq.videoTracks, s.video);
      back(seq.audioTracks, s.audio);
      if (s.cti) seq.setPlayerPosition(String(s.cti));
      if (r.items && r.items.length) { try { openAndSelect(seq, r.items, true); } catch (e) {} }
      return { restored: true };
    });
  }

  // Deixa a sequencia ativa com exatamente os itens pedidos selecionados.
  // fast: troca pela atribuicao de activeSequence (a aba ja esta aberta); senao openSequence (abre a aba se preciso).
  function openAndSelect(seq, items, fast) {
    if (String(app.project.activeSequence ? app.project.activeSequence.sequenceID : '') !== String(seq.sequenceID)) {
      if (fast) { try { app.project.activeSequence = seq; } catch (e) {} }
      if (String(app.project.activeSequence ? app.project.activeSequence.sequenceID : '') !== String(seq.sequenceID)) app.project.openSequence(seq.sequenceID);
    }
    if (String(app.project.activeSequence.sequenceID) !== String(seq.sequenceID)) fail('FLUSS_SEQUENCE_NOT_OPENED', 'Não consegui abrir a sequência ' + which(seq) + '.');
    var chosen = [], want = {}, i;
    for (i = 0; i < items.length; i++) {
      var c = clipAt(seq, items[i]);
      if (!c) fail('FLUSS_CLIP_GONE', 'O clipe não está mais na sequência ' + which(seq) + '.');
      chosen.push(c); want[String(c.nodeId)] = true;
    }
    function exact(sel) {
      if (sel.length !== chosen.length) return false;
      for (var k = 0; k < sel.length; k++) if (!want[String(sel[k].nodeId)]) return false;
      return true;
    }
    var sel = seq.getSelection();
    if (!exact(sel)) {
      // Desmarca so o que esta selecionado (sem consultar todos os clipes da sequencia).
      for (i = 0; i < sel.length; i++) sel[i].setSelected(false, true);
      for (i = 0; i < chosen.length; i++) chosen[i].setSelected(true, true);
      if (!exact(seq.getSelection())) fail('FLUSS_SELECTION_NOT_SET', 'A seleção não ficou só no clipe certo.');
    }
    return chosen;
  }

  // Depois do Copiar: deixa a sequencia pedida ativa com os itens pedidos selecionados.
  // r: { sequenceId, items, helperSequenceId?, closeHelper? }
  // Apaga a auxiliar depois do Copiar (o Premiere guarda o que foi copiado): com ela ativa, o Premiere volta sozinho
  // para a aba anterior, a sua sequência, e a troca fica quase de graça. Entra no histórico ANTES da colagem, então
  // um Ctrl+Z continua desfazendo só a colagem.
  function dropHelper(id) {
    var h = id ? sequenceById(id) : null;
    if (h && /^Fluss Modelo /.test(String(h.name))) app.project.deleteSequence(h);
  }

  function toTarget(r) {
    return run('toTarget', function () {
      var helper = r.closeHelper && r.helperSequenceId && sequenceById(r.helperSequenceId);
      if (r.dropHelper) dropHelper(r.helperSequenceId);
      else if (helper && typeof helper.close === 'function') helper.close();
      var seq = sequenceById(r.sequenceId);
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'A sua sequência não existe mais.');
      // open: troca pela openSequence (leva o foco para a Timeline); sem ela, pela atribuição (mais rápida).
      openAndSelect(seq, r.items, !r.open);
      return { sequenceId: String(app.project.activeSequence.sequenceID) };
    });
  }

  // Le o alvo pelos ids, sem depender da selecao; diz tambem qual sequencia esta ativa.
  // r: { sequenceId, items }
  function readClip(r) {
    return run('readClip', function () {
      var seq = sequenceById(r.sequenceId);
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'A sequência do clipe não existe mais.');
      var d = null, audio = null;
      for (var i = 0; i < r.items.length; i++) {
        var c = clipAt(seq, r.items[i]);
        if (!c) fail('FLUSS_CLIP_GONE', 'O clipe não está mais na sequência ' + which(seq) + '.');
        var x = describeClip(seq, c, r.items[i].kind);
        if (!d) d = x; else audio = x;
      }
      if (audio) d.audio = audio;
      d.activeSequenceId = app.project.activeSequence ? String(app.project.activeSequence.sequenceID) : '';
      return d;
    });
  }

  // Abre a sequencia e deixa selecionados os itens pedidos (usado para devolver a selecao depois de uma falha).
  function select(r) {
    return run('select', function () {
      var seq = sequenceById(r.sequenceId);
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'Sequência não encontrada.');
      openAndSelect(seq, r.items || [], false);
      return { selected: (r.items || []).length };
    });
  }

  // ---------- Detecção da propriedade selecionada no Effect Controls ----------
  // O ExtendScript não informa a seleção do Effect Controls. O painel copia e cola a seleção ali (comandos de menu),
  // vê o que mudou no clipe e desfaz. Estas funções só leem o estado e movem a agulha (nada disso entra no histórico).
  function probeClip(clip, kind) {
    var comps = [];
    for (var i = 0; i < clip.components.numItems; i++) {
      var c = clip.components[i], params = [];
      for (var j = 0; j < c.properties.numItems; j++) {
        var p = c.properties[j], tv = false, ticks = null;
        try { tv = p.isTimeVarying(); } catch (e) {}
        if (tv) {
          ticks = [];
          try { var ks = p.getKeys() || []; for (var k = 0; k < ks.length; k++) ticks.push(String(ks[k].ticks)); } catch (e1) {}
        }
        params.push(ticks);
      }
      comps.push({ matchName: String(c.matchName), params: params });
    }
    return { kind: kind, nodeId: String(clip.nodeId), inTicks: String(clip.inPoint.ticks),
      startTicks: String(clip.start.ticks), endTicks: String(clip.end.ticks), components: comps };
  }
  // Posicao no historico de desfazer (QE, sem documentacao). null se esta versao nao tiver ou nao der numero:
  // quem usa decide sem ela (a deteccao compara o proprio clipe; o aquecimento nao roda).
  function undoIndex() {
    try {
      if (qe.project && typeof qe.project.undoStackIndex === 'function') {
        var n = qe.project.undoStackIndex();
        if (typeof n === 'number' && !isNaN(n)) return n;
      }
    } catch (e) {}
    return null;
  }
  // r: { sequenceId, items, setCti? }
  function probeState(r) {
    return run('probeState', function () {
      var seq = sequenceById(r.sequenceId), parts = [], undone = false;
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'A sua sequência não existe mais.');
      app.enableQE();
      // Desfazer pelo QE, na mesma chamada da leitura (sem ida e volta ao ajudante do menu).
      if (r.undo && qe.project && typeof qe.project.undo === 'function') { qe.project.undo(); undone = true; }
      var activeId = app.project.activeSequence ? String(app.project.activeSequence.sequenceID) : '';
      var ctiBefore = String(seq.getPlayerPosition().ticks);
      for (var i = 0; !r.skipParts && i < r.items.length; i++) {
        var c = clipAt(seq, r.items[i]);
        parts.push(c ? probeClip(c, r.items[i].kind) : null);
      }
      // A agulha só muda na sua sequência ativa (senão a detecção nem segue). Depois da leitura: mover a agulha
      // faz o Premiere redesenhar, e a leitura feita depois disso fica mais lenta.
      if (r.setCti !== undefined && r.setCti !== null && activeId === String(seq.sequenceID)) seq.setPlayerPosition(String(r.setCti));
      return { parts: parts, undo: undoIndex(), cti: String(seq.getPlayerPosition().ticks), ctiBefore: ctiBefore,
        undoUnsupported: !!r.undo && !undone, activeSequenceId: activeId };
    });
  }

  // Marcador da leitura do cabecalho de efeito (veja src/selection-probe.cjs): poe (ou tira, com r.remove) um keyframe
  // no tempo r.ticks (tempo da midia) em todas as propriedades animadas dos itens. Sem tocar em nada que ja tenha
  // keyframe nesse tempo (o painel escolhe um tempo livre). Devolve a leitura, como probeState.
  // r: { sequenceId, items, ticks, remove? }
  function probeMark(r) {
    return run('probeMark', function () {
      var seq = sequenceById(r.sequenceId), parts = [], changed = 0;
      if (!seq) fail('FLUSS_SEQUENCE_GONE', 'A sua sequência não existe mais.');
      app.enableQE();
      var at = new Time(); at.ticks = String(r.ticks);
      for (var i = 0; i < r.items.length; i++) {
        var clip = clipAt(seq, r.items[i]);
        if (!clip) { parts.push(null); continue; }
        for (var ci = 0; ci < clip.components.numItems; ci++) {
          var comp = clip.components[ci];
          for (var pi = 0; pi < comp.properties.numItems; pi++) {
            var p = comp.properties[pi], tv = false, has = false;
            try { tv = p.isTimeVarying(); } catch (e) {}
            if (!tv) continue;
            try { var ks = p.getKeys() || []; for (var k = 0; k < ks.length; k++) if (String(ks[k].ticks) === String(r.ticks)) has = true; } catch (e1) {}
            if (r.remove && has) { p.removeKey(at); changed++; }
            if (!r.remove && !has) { p.addKey(at); changed++; }
          }
        }
        parts.push(probeClip(clip, r.items[i].kind));
      }
      return { parts: parts, undo: undoIndex(), changed: changed };
    });
  }

  // Fecha a aba da sequencia na timeline (a sequencia continua no projeto).
  function closeSequence(sequenceId) {
    return run('closeSequence', function () {
      var seq = sequenceById(sequenceId);
      if (!seq) return { closed: false };
      if (typeof seq.close !== 'function') return { closed: false, unsupported: true };
      seq.close();
      return { closed: true };
    });
  }

  function active() {
    return run('active', function () {
      var seq = app.project.activeSequence;
      if (!seq) return { sequenceId: '', selected: [] };
      var sel = seq.getSelection(), ids = [];
      for (var i = 0; i < sel.length; i++) ids.push(String(sel[i].nodeId));
      return { sequenceId: String(seq.sequenceID), selected: ids };
    });
  }

  // Pre-aquecimento no proprio projeto: importa o arquivo auxiliar (o Premiere guarda o projeto-fonte de cada caminho;
  // a primeira importacao custa 3-5 s, as seguintes ~100 ms, mesmo com conteudo novo) e desfaz na mesma chamada pelo
  // QE. Sem trocar de projeto nem de sequencia; nada fica no projeto nem no historico (so um Refazer).
  // Testado em 02/12/2026: o desfazer tira a sequencia e o que veio para a raiz, e o cache continua valendo.
  // r: { file, sequenceId }
  function warmFile(r) {
    return run('warmFile', function () {
      $.global.__flussWarmFiles = $.global.__flussWarmFiles || {};
      if ($.global.__flussWarmFiles[r.file]) return { skipped: 'ja aquecido' };
      if (!app.project || !app.project.path || !app.project.activeSequence) return { waiting: true };
      app.enableQE();
      if (!qe.project || typeof qe.project.undo !== 'function' || undoIndex() === null) return { unsupported: true };
      var i, root = app.project.rootItem, active = String(app.project.activeSequence.sequenceID);
      var u0 = undoIndex(), n0 = app.project.sequences.numSequences, r0 = root.children.numItems;
      var known = {};
      for (i = 0; i < n0; i++) known[String(app.project.sequences[i].sequenceID)] = true;
      function added() {
        var list = [];
        for (var k = 0; k < app.project.sequences.numSequences; k++)
          if (!known[String(app.project.sequences[k].sequenceID)]) list.push(app.project.sequences[k]);
        return list;
      }
      var t0 = new Date().getTime();
      app.project.importSequences(r.file, [r.sequenceId]);
      var got = added(), retried = false;
      // Importacao vazia (acontece as vezes pelo cache): a segunda chamada recarrega o arquivo e aquece de verdade.
      if (got.length === 0 && undoIndex() === u0) { app.project.importSequences(r.file, [r.sequenceId]); got = added(); retried = true; }
      var ms = new Date().getTime() - t0;
      if (got.length === 0 && undoIndex() === u0) return { ms: ms, imported: false };
      // So desfaz se o ultimo passo do historico for esta importacao.
      if (got.length !== 1 || undoIndex() === u0) fail('FLUSS_WARMUP_IMPORT_UNEXPECTED', 'Aquecimento: a importação não ficou como esperado; desfaça (' + undoKey() + ') se aparecer uma sequência "Fluss Modelo".');
      qe.project.undo();
      var clean = app.project.sequences.numSequences === n0 && root.children.numItems === r0 && added().length === 0;
      if (!clean) fail('FLUSS_WARMUP_UNDO_INCOMPLETE', 'Aquecimento: o desfazer não tirou a importação; use ' + undoKey() + '.');
      if (String(app.project.activeSequence ? app.project.activeSequence.sequenceID : '') !== active) {
        var back = sequenceById(active); if (back) { try { app.project.activeSequence = back; } catch (e) {} }
      }
      $.global.__flussWarmFiles[r.file] = true;
      return { ms: ms, retried: retried, imported: true };
    });
  }

  // Pre-aquecimento: o painel acompanha o projeto aberto e a agulha (andando entre duas consultas = reproduzindo,
  // e ai nao aquece). So leitura, alguns milissegundos.
  function poll() {
    return run('poll', function () {
      var p = app.project, s = p ? p.activeSequence : null;
      return { path: p && p.path ? String(p.path) : '', sequence: s ? String(s.sequenceID) : '', position: s ? String(s.getPlayerPosition().ticks) : '' };
    });
  }

  // Pre-aquecimento: o Premiere guarda o projeto-fonte de cada caminho ja importado (reimportar leva ~50 ms;
  // a primeira importacao de um caminho, ~3,4 s). Importa o arquivo do clipe-modelo uma vez, dentro de um projeto
  // temporario aberto e fechado sem salvar: o projeto do usuario nao muda e o historico de desfazer fica limpo.
  // r: { tempProject, helperFile, sequenceId, check? }
  function warmup(r) {
    return run('warmup', function () {
      // Marca de aquecido: todos os arquivos (um arquivo novo na lista aquece de novo).
      var key = r.helperFile;
      for (var x = 0; r.extra && x < r.extra.length; x++) key += '|' + r.extra[x].file;
      if ($.global.__flussWarm === key) return { skipped: 'ja aquecido' };
      if (!app.project || !app.project.path) return { waiting: true }; // ainda na tela inicial
      if (r.check) return { ready: true }; // so consulta: o aquecimento vai rodar
      var i, main = String(app.project.path), norm = function (p) { return String(p).replace(/\\/g, '/').toLowerCase(); };
      for (i = 0; i < app.projects.numProjects; i++)
        if (norm(app.projects[i].path) === norm(r.tempProject)) app.projects[i].closeDocument(false, false);
      var t0 = new Date().getTime();
      if (!app.openDocument(r.tempProject, true, true, true, true)) fail('FLUSS_WARMUP_OPEN_FAILED', 'Não consegui abrir o projeto de aquecimento.');
      var temp = null;
      for (i = 0; i < app.projects.numProjects; i++) if (norm(app.projects[i].path) === norm(r.tempProject)) temp = app.projects[i];
      try {
        if (!temp) fail('FLUSS_WARMUP_TEMP_MISSING', 'Projeto de aquecimento não apareceu.');
        temp.importSequences(r.helperFile, [r.sequenceId]);
        // Outros arquivos fixos (ex.: o do Substituir), cada um com o id da sua sequência.
        for (i = 0; r.extra && i < r.extra.length; i++) temp.importSequences(r.extra[i].file, [r.extra[i].sequenceId]);
      } finally {
        if (temp) temp.closeDocument(false, false);
      }
      $.global.__flussWarm = key;
      return { ms: new Date().getTime() - t0, back: norm(app.project.path) === norm(main) };
    });
  }

  return { read: read, removeHelpers: removeHelpers, importHelper: importHelper, select: select, warmup: warmup, warmFile: warmFile, poll: poll,
    closeSequence: closeSequence, readClip: readClip, active: active, toTarget: toTarget,
    exportSequence: exportSequence, importSource: importSource, preparePaste: preparePaste, pasteState: pasteState, restorePaste: restorePaste,
    probeState: probeState, probeMark: probeMark };
}());
