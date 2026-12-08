const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/warm-schedule.cjs');

// Projeto aberto há 1 min, Premiere respondendo, alguém usou o Premiere há 5 s e parou.
const NOW = 1000000;
const base = () => ({ enabled: true, failed: false, pending: true, busy: false, project: { path: 'C:/p.prproj', since: NOW - 60000 },
  slowAt: NOW - 60000, input: { idleMs: 5000, at: NOW }, lastWarmEnd: 0, playing: false });
const why = (patch, cfg) => S.decide(Object.assign(base(), patch), NOW, cfg).why;

test('aquecimento: numa pausa de quem usa, com o projeto aberto há tempo e o Premiere parado', () => {
  assert.deepStrictEqual(S.decide(base(), NOW), { go: true, why: '' });
});

test('aquecimento: nunca no meio do uso, nem com o Premiere reproduzindo', () => {
  assert.strictEqual(why({ input: { idleMs: 800, at: NOW } }), 'em uso');
  assert.strictEqual(why({ playing: true }), 'reproduzindo');
});

test('aquecimento: nunca enquanto o projeto abre (incidente de 02/12)', () => {
  assert.strictEqual(why({ project: { path: 'C:/p.prproj', since: NOW - 5000 } }), 'projeto aberto há pouco tempo');
  assert.strictEqual(why({ project: { path: '', since: 0 } }), 'nenhum projeto aberto');
  // Premiere demorando a responder (um projeto grande ainda abrindo).
  assert.strictEqual(why({ slowAt: NOW - 2000 }), 'Premiere ocupado');
  // Ninguém mexeu no Premiere desde que o projeto apareceu: pode estar só esperando ele abrir.
  assert.strictEqual(why({ project: { path: 'C:/p.prproj', since: NOW - 20000 }, input: { idleMs: 30000, at: NOW } }), 'esperando o primeiro uso do projeto');
});

test('aquecimento: um arquivo por pausa', () => {
  // Acabou de aquecer o primeiro e ninguém mexeu desde então: o segundo espera a próxima pausa.
  assert.strictEqual(why({ lastWarmEnd: NOW - 1000 }), 'esperando a próxima pausa');
  // Usou de novo depois do aquecimento e parou: vai.
  assert.strictEqual(why({ lastWarmEnd: NOW - 9000 }), '');
});

test('aquecimento: desligado, já aquecido, falhou, ocupado ou sem medição do tempo sem uso', () => {
  assert.strictEqual(why({ enabled: false }), 'desligado');
  assert.strictEqual(why({ pending: false }), 'aquecido');
  assert.strictEqual(why({ failed: true }), 'falhou nesta sessão');
  assert.strictEqual(why({ busy: true }), 'ocupado');
  assert.strictEqual(why({ input: null }), 'sem tempo de inatividade');
  // Sem nada a aquecer, o painel nem consulta o Premiere.
  assert.strictEqual(S.wanted(Object.assign(base(), { pending: false })).go, false);
  assert.strictEqual(S.ready(Object.assign(base(), { input: null }), NOW).go, true);
});

test('aquecimento: tempos do settings.json (só números válidos)', () => {
  assert.deepStrictEqual(S.config({ warmupStableMs: 0, warmupIdleMs: 1500, warmupResponsiveMs: 'x', outra: 1 }), { stableMs: 0, idleMs: 1500 });
  assert.strictEqual(why({ input: { idleMs: 2000, at: NOW } }, S.config({ warmupIdleMs: 1500 })), '');
});
