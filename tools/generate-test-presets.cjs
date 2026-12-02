'use strict';
// Gera o .prfpset de teste (Transform: Escala 100->120 e Opacidade 0->100, 1 s) pelo mesmo motor da extensao.
// Uso: node tools/generate-test-presets.cjs [saida.prfpset]
const fs = require('fs');
const path = require('path');
const { buildPresetFile, params, TICKS_PER_SECOND } = require('../src/preset-builder.cjs');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, '..', 'presets-teste', 'Fluss-Teste.prfpset'));
const SECONDS = 1;
const END = String(SECONDS * TICKS_PER_SECOND);

const curves = [{ id: 'Linear', bezier: [1 / 6, 1 / 6, 5 / 6, 5 / 6] }];
for (const level of [25, 50, 75]) {
  const p = level / 100;
  curves.push({ id: 'Ease In ' + level, bezier: [p, 0, 5 / 6, 5 / 6] });
  curves.push({ id: 'Ease Out ' + level, bezier: [1 / 6, 1 / 6, 1 - p, 1] });
  curves.push({ id: 'Ease In-Out ' + level, bezier: [p, 0, 1 - p, 1] });
}
// Valores estaticos do Transform: os padroes do efeito.
const transform = Object.fromEntries(params('transform').map(p => [p.id, {
  1: [0.5, 0.5], 2: [0.5, 0.5], 11: true, 3: 100, 4: 100, 5: 0, 6: 0, 7: 0, 8: 100, 9: true, 10: 360, 12: 0
}[p.id]]));
const properties = { Scale: { id: 3, from: 100, to: 120 }, Opacity: { id: 8, from: 0, to: 100 } };

const presets = [];
const add = (name, prop, c, type) => {
  const values = { ...transform };
  delete values[prop.id];
  presets.push({
    name, effect: 'transform', type, anchorInTicks: 0, anchorOutTicks: END, values,
    description: `Fluss teste: cubic-bezier(${c.bezier.map(v => +v.toFixed(4)).join(', ')}), ${SECONDS}s`,
    animated: { [prop.id]: { keys: [{ ticks: 0, value: prop.from }, { ticks: END, value: prop.to }], curves: c.bezier } }
  });
};
for (const [prop, cfg] of Object.entries(properties)) for (const c of curves) add(`FC ${prop} ${c.id}`, cfg, c, 0);
for (const type of [0, 1, 2]) add(`FC Tipo ${type} Scale Ease In-Out 50`, properties.Scale, curves.find(c => c.id === 'Ease In-Out 50'), type);

// Position no Motion: do quarto esquerdo ao quarto direito da tela (os demais valores do Motion no padrao).
const motion = { 2: 100, 3: 100, 4: true, 5: 0, 6: [0.5, 0.5], 7: 0, 8: 0, 9: 0, 10: 0, 11: 0 };
for (const c of curves) presets.push({
  name: `FC Position ${c.id}`, effect: 'motion', type: 0, anchorInTicks: 0, anchorOutTicks: END, values: motion,
  description: `Fluss teste: Position, cubic-bezier(${c.bezier.map(v => +v.toFixed(4)).join(', ')}), ${SECONDS}s`,
  animated: { 1: { keys: [{ ticks: 0, value: [0.25, 0.5] }, { ticks: END, value: [0.75, 0.5] }], curves: c.bezier } }
});

const { xml } = buildPresetFile({ binName: 'Fluss Teste 2', presets });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, xml);
console.log(`${presets.length} presets -> ${OUT}`);
