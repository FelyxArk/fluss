#!/usr/bin/env node
// Tira de um .prproj os caminhos do PC onde ele foi salvo (pastas, nome de usuário, cache de forma de onda), para o
// arquivo poder ir para o repositório. Os nomes dos arquivos de mídia ficam; as pastas viram C:\Fluss\midia.
// O painel reaponta o silêncio do projeto-modelo para a pasta dos auxiliares em cada PC (helper.relinkMedia).
//
//   node tools/limpar-caminhos.cjs entrada.prproj [saida.prproj] [--sequencia "Nome antigo=Nome novo"]
//   node tools/limpar-caminhos.cjs --conferir arquivo.prproj ...   só lista o que ainda parece caminho pessoal
'use strict';
const path = require('path');
const helper = require('../src/helper-project.cjs');

const NEUTRAL = 'C:\\Fluss\\midia';
const base = p => String(p).split(/[\\/]/).pop();
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function clean(xml, renames = []) {
  let out = xml
    .replace(/\s*<project\.settings\.lastknowngoodprojectpath>[^<]*<\/project\.settings\.lastknowngoodprojectpath>/g, '')
    .replace(/\s*<project\.settings\.lastknownparentdirectorypathaboveprojectpath>[^<]*<\/project\.settings\.lastknownparentdirectorypathaboveprojectpath>/g, '');
  for (const tag of ['FilePath', 'ActualMediaFilePath'])
    out = out.replace(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'), (_, p) => `<${tag}>${esc(NEUTRAL + '\\' + base(p))}</${tag}>`);
  out = out.replace(/<RelativePath>([^<]*)<\/RelativePath>/g, (_, p) => `<RelativePath>.\\${esc(base(p))}</RelativePath>`);
  // Cache de forma de onda: em outro PC o Premiere gera de novo.
  for (const tag of ['ConformedAudioPath', 'PeakFilePath'])
    out = out.replace(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'), (_, p) => `<${tag}>${esc(NEUTRAL + '\\' + base(p))}</${tag}>`);
  for (const [from, to] of renames) out = out.split(`<Name>${from}</Name>`).join(`<Name>${to}</Name>`);
  return out;
}

// O que ainda parece pessoal: letra de unidade seguida de pasta que não seja a neutra, ou pasta de usuário.
function suspects(xml) {
  const found = new Set();
  for (const m of xml.matchAll(/(?:\\\\\?\\)?[A-Za-z]:\\[^<>"\r\n]{0,80}/g)) if (!m[0].startsWith(NEUTRAL)) found.add(m[0]);
  for (const m of xml.matchAll(/\\Users\\[^\\<"]+/g)) found.add(m[0]);
  return [...found];
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === '--conferir') {
    let bad = 0;
    for (const f of args.slice(1)) {
      const s = suspects(helper.load(f));
      console.log(`${path.basename(f)}: ${s.length ? s.length + ' caminho(s)\n  ' + s.join('\n  ') : 'limpo'}`);
      bad += s.length;
    }
    process.exit(bad ? 1 : 0);
  }
  const renames = [];
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--sequencia') { renames.push(args[++i].split('=')); continue; }
    files.push(args[i]);
  }
  if (!files.length) { console.error('Uso: limpar-caminhos.cjs entrada.prproj [saida.prproj] [--sequencia "Antigo=Novo"]'); process.exit(2); }
  const [input, output = input] = files;
  const out = clean(helper.load(input), renames);
  helper.save(output, out, { overwrite: true });
  const left = suspects(out);
  console.log(`${path.basename(output)} gravado.${left.length ? ' Ainda parecem caminhos:\n  ' + left.join('\n  ') : ' Sem caminhos pessoais.'}`);
}

module.exports = { clean, suspects };
