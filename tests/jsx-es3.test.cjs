'use strict';
// O ExtendScript do Premiere é ES3: uma palavra reservada como chave sem aspas (ex.: { native: true }) ou como
// propriedade com ponto (x.native) é erro de sintaxe, o arquivo inteiro não carrega e o painel para de responder
// ("O ExtendScript do Fluss não respondeu"). O Node aceita esse código, então os outros testes não pegam.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RESERVED = ['abstract', 'boolean', 'byte', 'char', 'class', 'const', 'debugger', 'double', 'enum', 'export', 'extends',
  'final', 'float', 'goto', 'implements', 'import', 'int', 'interface', 'long', 'native', 'package', 'private', 'protected',
  'public', 'short', 'static', 'super', 'synchronized', 'throws', 'transient', 'volatile',
  'delete', 'default', 'catch', 'finally', 'new', 'in', 'instanceof', 'typeof', 'void', 'with', 'switch', 'case', 'do', 'for', 'if', 'else', 'return', 'var', 'function', 'this', 'throw', 'try', 'while', 'break', 'continue'];

test('jsx/fluss.jsx não usa palavra reservada do ES3 como chave ou propriedade', () => {
  // Só sem os comentários: tirar os textos com uma regex se confunde com as regex do próprio arquivo (/[\\"]/g).
  const src = fs.readFileSync(path.join(__dirname, '..', 'jsx', 'fluss.jsx'), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  const words = RESERVED.join('|');
  const keys = [...src.matchAll(new RegExp(`[{,]\\s*(${words})\\s*:`, 'g'))].map(m => m[1]);
  const dots = [...src.matchAll(new RegExp(`\\.(${words})\\b`, 'g'))].map(m => m[1]);
  assert.deepStrictEqual(keys, [], 'chave sem aspas');
  assert.deepStrictEqual(dots, [], 'propriedade com ponto');
});
