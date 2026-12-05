'use strict';
// Detecção da propriedade selecionada no Effect Controls.
//
// O ExtendScript não informa a seleção do Effect Controls. O painel manda, por comando de menu, Window › Effect
// Controls, Edit › Copy e Edit › Paste com a agulha dentro do clipe, num tempo sem keyframe: o Premiere cola a
// seleção de volta no mesmo clipe. O que mudou diz o que estava selecionado; em seguida o painel desfaz (Edit › Undo)
// e confere que o clipe voltou exatamente ao estado de antes.
//   keyframes  propriedades que ganharam ou mudaram keyframes -> essas recebem a curva
//   efeito     um efeito a mais (o Premiere colou o efeito selecionado) -> todas as propriedades animadas dele
//   nada       nada selecionado (ou um efeito fixo, como Motion, colado por cima de si mesmo) -> escolha do painel
//
// Os estados vêm de Fluss.probeState: por parte (vídeo/áudio), os efeitos na ordem do clipe e, para cada
// propriedade, os tempos dos keyframes (null = sem animação). As chaves das propriedades seguem
// target-plan.animatedProperties: "tipo|efeito#ocorrência|posição".

// Menu do Premiere: Copy, Paste e Undo têm os ids padrão do Windows. Os itens de painel (Window › Effect Controls)
// mudam de id entre sessões (32599 num dia, 32597 no outro): são sempre procurados pelo texto, sem id de reserva.
// deselect (Edit › Deselect All) só existe no ajudante do Mac (cep/keys-mac.js), que acha os itens pelo nome.
const MENU = { copy: 57634, paste: 57637, undo: 57643, deselect: 90001 };
const EFFECT_CONTROLS_NAMES = ['Effect Controls', 'Controles de efeito', 'Controles de efeitos', 'Controles de efectos',
  'Options d\'effet', 'Effekteinstellungen', 'Controlli effetti', 'エフェクトコントロール', '효과 컨트롤', '效果控件',
  '效果控制項', 'Элементы управления эффектами', 'Efekt Denetimleri', 'Ustawienia efektów', 'Effectbesturingselementen'];

const parts = state => (state && state.parts || []).filter(Boolean);

// Tempo da agulha (na sequência) dentro do clipe e longe dos keyframes: colando ali, a seleção sempre muda algo.
function probeTime(state) {
  const p = parts(state)[0];
  if (!p) return null;
  const start = BigInt(p.startTicks), end = BigInt(p.endTicks), inT = BigInt(p.inTicks);
  const keys = new Set();
  for (const part of parts(state)) for (const c of part.components) for (const t of c.params) if (t) t.forEach(k => keys.add(BigInt(k)));
  const len = end - start;
  if (len <= 0n) return null;
  // Distância mínima de qualquer keyframe: um vigésimo do clipe.
  const gap = len / 20n;
  for (const f of [37n, 61n, 23n, 79n, 50n, 13n, 89n]) {
    const t = start + len * f / 100n, media = inT + (t - start);
    if ([...keys].every(k => (k > media ? k - media : media - k) > gap)) return String(t);
  }
  return String(start + len * 37n / 100n);
}

const occKey = (kind, comps) => {
  const seen = {};
  return comps.map(c => { const occ = seen[c.matchName] = (seen[c.matchName] || 0) + 1; return `${kind}|${c.matchName}#${occ}`; });
};
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// O que mudou entre o estado de antes e o de depois do Copiar/Colar.
function diff(before, after) {
  const a = parts(before), b = parts(after);
  if (a.length !== b.length) return { kind: 'other' };
  const ids = [];
  for (let i = 0; i < a.length; i++) {
    const pa = a[i], pb = b[i];
    if (!pb || pa.nodeId !== pb.nodeId) return { kind: 'other' };
    const na = pa.components.map(c => c.matchName), nb = pb.components.map(c => c.matchName);
    if (nb.length > na.length) {
      // Um efeito a mais: o efeito que estava selecionado foi colado. Recebem a curva as propriedades animadas dele.
      const count = {};
      na.forEach(m => { count[m] = (count[m] || 0) + 1; });
      const extra = nb.find(m => !(count[m]--));
      if (!extra || nb.length !== na.length + 1) return { kind: 'other' };
      const keys = occKey(pa.kind, pa.components);
      pa.components.forEach((c, ci) => {
        if (c.matchName !== extra) return;
        c.params.forEach((t, pi) => { if (t && t.length >= 2) ids.push(`${keys[ci]}|${pi}`); });
      });
      return ids.length ? { kind: 'effect', effect: extra, ids } : { kind: 'other' };
    }
    if (!sameList(na, nb)) return { kind: 'other' };
    const keys = occKey(pa.kind, pa.components);
    pa.components.forEach((c, ci) => c.params.forEach((t, pi) => {
      const u = pb.components[ci].params[pi];
      if (!sameList(t, u)) ids.push(`${keys[ci]}|${pi}`);
    }));
  }
  return ids.length ? { kind: 'keyframes', ids } : { kind: 'none' };
}

// O clipe voltou exatamente ao estado de antes (mesmos efeitos e mesmos tempos de keyframe em tudo)?
function restored(before, after) {
  const a = parts(before), b = parts(after);
  return a.length === b.length && a.every((p, i) => b[i] && p.nodeId === b[i].nodeId && sameList(p.components, b[i].components));
}

// A leitura do alvo (read) no formato do probeState, só com o que probeTime usa: escolhe o tempo da agulha sem
// outra ida ao Premiere.
function fromRead(read) {
  const list = [read, read && read.audio].filter(p => p && p.trackIndex >= 0);
  return { parts: list.map(p => ({ inTicks: p.inTicks, startTicks: p.startTicks, endTicks: p.endTicks,
    components: (p.components || []).map(c => ({ params: (c.params || []).map(r => r.keys ? r.keys.map(k => k.ticks) : null) })) })) };
}

// ---------- Cabeçalho de efeito selecionado ----------
// Colar o cabeçalho de um efeito fixo (Motion, Opacity, Volume) sobre o próprio clipe não muda nada: o efeito volta
// igual. Para saber qual foi, o painel põe um keyframe marcador (temporário) em todas as propriedades animadas e cola
// de novo: o efeito colado volta ao estado copiado, sem o marcador. As propriedades que perderam o marcador são as do
// efeito selecionado. Tudo é desfeito em seguida.

// Tempo do marcador, no tempo da mídia (o mesmo dos keyframes): longe dos keyframes e da agulha da primeira leitura.
function markTime(state, probeTicks) {
  const p = parts(state)[0];
  if (!p) return null;
  const start = BigInt(p.startTicks), end = BigInt(p.endTicks), inT = BigInt(p.inTicks);
  const avoid = new Set();
  for (const part of parts(state)) for (const c of part.components) for (const t of c.params) if (t) t.forEach(k => avoid.add(BigInt(k)));
  if (probeTicks !== undefined && probeTicks !== null) avoid.add(inT + (BigInt(probeTicks) - start));
  const len = end - start;
  if (len <= 0n) return null;
  const gap = len / 20n;
  for (const f of [61n, 79n, 23n, 89n, 50n, 13n, 37n, 71n, 31n]) {
    const media = inT + len * f / 100n;
    if ([...avoid].every(k => (k > media ? k - media : media - k) > gap)) return String(media);
  }
  return null;
}

// Ids (como em diff) das propriedades animadas que têm um keyframe no tempo `at`.
function marked(state, at) {
  const ids = [];
  for (const part of parts(state)) {
    const keys = occKey(part.kind, part.components);
    part.components.forEach((c, ci) => c.params.forEach((t, pi) => { if (t && t.includes(String(at))) ids.push(`${keys[ci]}|${pi}`); }));
  }
  return ids;
}

// Entre o estado com marcadores e o de depois da colagem: quais propriedades perderam o marcador (o efeito colado).
// Qualquer outra mudança (efeito a mais, keyframe novo, outro clipe) é 'other'.
function unmarked(withMarks, after, at) {
  const a = parts(withMarks), b = parts(after), ids = [];
  if (a.length !== b.length) return { kind: 'other' };
  for (let i = 0; i < a.length; i++) {
    const pa = a[i], pb = b[i];
    if (!pb || pa.nodeId !== pb.nodeId || !sameList(pa.components.map(c => c.matchName), pb.components.map(c => c.matchName))) return { kind: 'other' };
    const keys = occKey(pa.kind, pa.components);
    for (let ci = 0; ci < pa.components.length; ci++) {
      for (let pi = 0; pi < pa.components[ci].params.length; pi++) {
        const t = pa.components[ci].params[pi], u = pb.components[ci].params[pi];
        if (sameList(t, u)) continue;
        // Perdeu só o marcador: o resto dos keyframes ficou igual.
        if (t && u && t.includes(String(at)) && sameList(t.filter(k => k !== String(at)), u)) ids.push(`${keys[ci]}|${pi}`);
        else return { kind: 'other' };
      }
    }
  }
  return ids.length ? { kind: 'keyframes', ids, header: true } : { kind: 'none' };
}

module.exports = { MENU, EFFECT_CONTROLS_NAMES, probeTime, fromRead, diff, restored, markTime, marked, unmarked };
