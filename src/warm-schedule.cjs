'use strict';
// Fluss: quando o pré-aquecimento pode rodar. A primeira importação de cada arquivo auxiliar trava o Premiere por
// ~3,4 s (5 s na primeira da sessão), qualquer que seja o tamanho do arquivo: o custo é fixo, então o que dá para
// escolher é o momento. Aquece enquanto quem usa está parado (sem teclado e mouse no computador) e o Premiere não
// está reproduzindo, nunca no meio do uso do painel. Sem efeitos: o painel (cep/host.js) junta os dados e decide aqui.

const DEFAULTS = {
  stableMs: 15000,     // projeto aberto há pelo menos isso (incidente de 02/12/2026: aquecer enquanto um projeto abria)
  idleMs: 3000,        // tempo sem teclado e mouse
  responsiveMs: 6000,  // o Premiere respondendo rápido há pelo menos isso (um projeto grande ainda abrindo demora)
  slowMs: 250          // uma consulta ao Premiere acima disso conta como "ocupado"
};

// s: {
//   enabled, failed, pending (falta aquecer algum arquivo), busy (aplicando ou aquecendo),
//   project: { path, since },          // caminho do projeto aberto e desde quando
//   slowAt,                            // última consulta lenta (ou que falhou) ao Premiere
//   input: { idleMs, at } | null,      // tempo sem teclado e mouse, medido em `at`; null = não dá para saber
//   lastWarmEnd,                       // fim do último aquecimento (0 = nenhum)
//   playing                            // a agulha andou entre duas consultas
// }
// Devolve { go, why }: why diz o que falta (para o diagnóstico, nunca aparece no painel).
// Ainda há o que aquecer? (sem isso o painel nem consulta o Premiere)
function wanted(s) {
  if (!s.enabled) return { go: false, why: 'desligado' };
  if (s.failed) return { go: false, why: 'falhou nesta sessão' };
  if (!s.pending) return { go: false, why: 'aquecido' };
  return { go: true, why: '' };
}

// Tudo o que não depende do tempo sem uso (sem isso o painel nem pergunta ao ajudante).
function ready(s, now, cfg = {}) {
  const c = Object.assign({}, DEFAULTS, cfg);
  const w = wanted(s);
  if (!w.go) return w;
  if (s.busy) return { go: false, why: 'ocupado' };
  if (!s.project || !s.project.path) return { go: false, why: 'nenhum projeto aberto' };
  if (now - s.project.since < c.stableMs) return { go: false, why: 'projeto aberto há pouco tempo' };
  if (now - (s.slowAt || 0) < c.responsiveMs) return { go: false, why: 'Premiere ocupado' };
  return { go: true, why: '' };
}

function decide(s, now, cfg = {}) {
  const c = Object.assign({}, DEFAULTS, cfg);
  const r = ready(s, now, c);
  if (!r.go) return r;
  if (!s.input || !Number.isFinite(s.input.idleMs)) return { go: false, why: 'sem tempo de inatividade' };
  const lastInput = s.input.at - s.input.idleMs;
  // Só depois de alguém usar o Premiere com o projeto aberto: enquanto um projeto abre, quem usa costuma só esperar.
  if (lastInput <= s.project.since) return { go: false, why: 'esperando o primeiro uso do projeto' };
  // Um aquecimento por pausa: o segundo arquivo espera a próxima.
  if (lastInput <= (s.lastWarmEnd || 0)) return { go: false, why: 'esperando a próxima pausa' };
  if (s.input.idleMs < c.idleMs) return { go: false, why: 'em uso' };
  if (s.playing) return { go: false, why: 'reproduzindo' };
  return { go: true, why: '' };
}

// Configuração vinda do settings.json (só números válidos).
function config(settings) {
  const s = settings || {}, out = {};
  const map = { warmupStableMs: 'stableMs', warmupIdleMs: 'idleMs', warmupResponsiveMs: 'responsiveMs' };
  for (const k of Object.keys(map)) if (Number.isFinite(s[k]) && s[k] >= 0) out[map[k]] = s[k];
  return out;
}

module.exports = { wanted, ready, decide, config, DEFAULTS };
