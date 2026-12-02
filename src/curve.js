// Fluss: matematica da curva, compartilhada entre a interface (navegador) e a ponte (Node).
// Uma curva e uma cubic-bezier normalizada [x1, y1, x2, y2]: tempo no eixo x, valor no eixo y.
// No Premiere (e no After Effects) cada lado de um keyframe Bezier guarda velocidade e influencia:
//   saida do 1o keyframe: influencia = x1,      velocidade = (y1 / x1) * media
//   entrada do 2o keyframe: influencia = 1 - x2, velocidade = ((1 - y2) / (1 - x2)) * media
// com media = (valorFinal - valorInicial) / segundos. Com y1 = 0 e y2 = 1 a velocidade nas pontas e 0:
// a curva depende so das influencias (as "porcentagens"), nao dos valores nem da duracao.
(function (root, factory) {
  // No CEP com Node ligado, a pagina tem `module` E `window`: registra nos dois.
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.FlussCurve = api;
  else if (root) root.FlussCurve = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN_INFLUENCE = 0.01;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function point(b, t) {
    const [x1, y1, x2, y2] = b, u = 1 - t;
    return {
      x: 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t,
      y: 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t
    };
  }
  function derivative(b, t) {
    const [x1, y1, x2, y2] = b, u = 1 - t;
    return {
      x: 3 * u * u * x1 + 6 * u * t * (x2 - x1) + 3 * t * t * (1 - x2),
      y: 3 * u * u * y1 + 6 * u * t * (y2 - y1) + 3 * t * t * (1 - y2)
    };
  }
  // Parametro t tal que X(t) = x (X e monotona porque x1 e x2 estao em [0, 1]).
  function solveT(b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = point(b, t).x - x, d = derivative(b, t).x;
      if (Math.abs(err) < 1e-7) return t;
      if (Math.abs(d) < 1e-6) break;
      t = clamp(t - err / d, 0, 1);
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 40; i++) {
      const px = point(b, t).x;
      if (Math.abs(px - x) < 1e-9) break;
      if (px < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return t;
  }
  // Valor normalizado no tempo normalizado x.
  function valueAt(b, x) { return point(b, solveT(b, x)).y; }
  // Velocidade relativa a media (1 = velocidade constante da interpolacao linear).
  function speedAt(b, x) {
    const t = solveT(b, x), d = derivative(b, t);
    if (Math.abs(d.x) < 1e-9) {
      // Alca vertical: usa o limite pela vizinhanca.
      const e = 1e-4, a = valueAt(b, clamp(x - e, 0, 1)), c = valueAt(b, clamp(x + e, 0, 1));
      return (c - a) / (Math.min(1, x + e) - Math.max(0, x - e));
    }
    return d.y / d.x;
  }

  // Campos do Premiere para um segmento.
  function toPremiere(b, from, to, seconds) {
    const [x1, y1, x2, y2] = b;
    const average = (to - from) / seconds;
    const outInfluence = clamp(x1, MIN_INFLUENCE, 1);
    const inInfluence = clamp(1 - x2, MIN_INFLUENCE, 1);
    const z = v => (v === 0 ? 0 : v); // sem -0
    return { outSpeed: z((y1 / outInfluence) * average), outInfluence, inSpeed: z(((1 - y2) / inInfluence) * average), inInfluence };
  }
  function fromPremiere({ outSpeed, outInfluence, inSpeed, inInfluence }, from, to, seconds) {
    const average = (to - from) / seconds;
    if (average === 0) return [outInfluence, 0, 1 - inInfluence, 1];
    return [outInfluence, outSpeed * outInfluence / average, 1 - inInfluence, 1 - inSpeed * inInfluence / average];
  }

  // Curvas por porcentagem de influencia (0 a 100). out = alca de saida do 1o keyframe, in = entrada do 2o.
  // Lado com 0% fica com a alca sobre a diagonal (velocidade igual a media), como uma interpolacao linear.
  function fromPercent(outPercent, inPercent) {
    const o = clamp(outPercent / 100, 0, 1), i = clamp(inPercent / 100, 0, 1);
    return [o || 1 / 6, o ? 0 : 1 / 6, i ? 1 - i : 5 / 6, i ? 1 : 5 / 6];
  }
  function toPercent(b) {
    const [x1, y1, x2, y2] = b;
    return { out: Math.round(x1 * 1000) / 10, in: Math.round((1 - x2) * 1000) / 10, outEase: Math.abs(y1) < 1e-6, inEase: Math.abs(1 - y2) < 1e-6 };
  }

  const PRESETS = {
    'Linear': [1 / 6, 1 / 6, 5 / 6, 5 / 6],
    'Suave 33': fromPercent(33.3, 33.3),
    'Acelera 50': fromPercent(50, 0),
    'Desacelera 50': fromPercent(0, 50),
    'Suave 75': fromPercent(75, 75),
    'Out Expo': [0.16, 1, 0.3, 1],
    'In Expo': [0.7, 0, 0.84, 0],
    'Back Out': [0.34, 1.56, 0.64, 1],
    'Back In': [0.36, 0, 0.66, -0.56]
  };

  return { point, derivative, solveT, valueAt, speedAt, toPremiere, fromPremiere, fromPercent, toPercent, PRESETS, MIN_INFLUENCE };
}));
