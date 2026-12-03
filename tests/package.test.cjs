'use strict';
// O pacote (tools/package-files.txt) precisa ter tudo o que o painel le. Em 0.5.0 os modelos de efeito ficaram de fora
// (tools/templates) e o Aplicar falhava com ENOENT em quem instalou pelo zip ou pelo Frey Hub; no PC de desenvolvimento
// o painel e um atalho para a pasta inteira, entao nada aparecia.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const LIST = fs.readFileSync(path.join(ROOT, 'tools', 'package-files.txt'), 'utf8')
  .split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.replace(/\\/g, '/'));

function stage() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluss-pacote-'));
  for (const f of LIST) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  }
  return dir;
}

test('a lista do pacote so tem arquivos que existem e nada de desenvolvimento', () => {
  for (const f of LIST) assert.ok(fs.statSync(path.join(ROOT, f)).isFile(), f);
  assert.ok(!LIST.some(f => /(^|\/)(\.debug|tests?|tools|_local)(\/|$)/.test(f)), 'nada de .debug, testes ou ferramentas');
});

test('todo caminho fixo lido pelo codigo do painel esta no pacote', () => {
  const dir = stage();
  try {
    const code = LIST.filter(f => /\.(c?js)$/.test(f));
    const missing = [];
    for (const f of code) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      // path.join(root | __dirname, 'a', 'b', ...): root e a pasta da extensao, __dirname a do arquivo.
      for (const m of text.matchAll(/path\.join\(\s*(root|__dirname)((?:\s*,\s*'[^']*')+)\s*\)/g)) {
        const parts = [...m[2].matchAll(/'([^']*)'/g)].map(x => x[1]);
        const base = m[1] === 'root' ? dir : path.dirname(path.join(dir, f));
        const target = path.join(base, ...parts);
        if (!fs.existsSync(target)) missing.push(`${f}: ${path.relative(dir, target)}`);
      }
    }
    assert.deepStrictEqual(missing, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('o codigo roda a partir do pacote: modelos de efeito e projeto-modelo', () => {
  const dir = stage();
  try {
    const script = `
      const b = require('./src/preset-builder.cjs');
      for (const e of ['motion', 'opacity', 'transform']) if (!b.params(e).length) throw Error('sem parametros: ' + e);
      const h = require('./src/helper-project.cjs');
      h.load(require('path').join('template', 'FlussModelo.prproj'));
      for (const m of ['target-plan', 'overwrite-project', 'selection-probe', 'apply-timing', 'audio-effects']) require('./src/' + m + '.cjs');
      console.log('ok');`;
    assert.strictEqual(execFileSync(process.execPath, ['-e', script], { cwd: dir, encoding: 'utf8' }).trim(), 'ok');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
