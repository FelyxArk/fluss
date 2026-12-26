'use strict';
// Registro de erros do Fluss, para o relatório que a pessoa manda pelo Frey Hub (página Erros › Enviar relatório).
// Uma linha JSON por erro em %APPDATA%\Fluss\erros.jsonl, no formato que o Hub lê (o mesmo do registro do Frey):
//   id, at, tool "Fluss", code (o tipo de erro, sempre o mesmo para o mesmo problema; catálogo em src/error-codes.cjs),
//   message (o que o painel mostrou), where (a etapa que falhou) e detail: o que o código significa, a causa técnica
//   (função e linha do ExtendScript, comando do ajudante, o que a conferência achou...) e o que foi feito (versões,
//   modo, o que a leitura da seleção viu, as etapas).
// Nada sai do computador sozinho: só o Hub lê o arquivo, e só quando a pessoa envia. Ficam as 300 últimas linhas.
// Sem caminhos (levam o nome do usuário do Windows): sobra só o nome do arquivo.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const codes = require('./error-codes.cjs');

const MAX_LINES = 300;
const MAX_DETAIL = 1000;
const MAX_CAUSE = 450;
const MAX_BYTES = 1024 * 1024;

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Pastas do usuário trocadas pelo nome da variável; caminhos entre aspas, e os que sobrarem, viram só o nome do arquivo.
function scrub(text) {
  let s = String(text == null ? '' : text);
  const dirs = [[process.env.APPDATA, '%APPDATA%'], [process.env.LOCALAPPDATA, '%LOCALAPPDATA%'], [process.env.USERPROFILE, '%USERPROFILE%'],
    [os.homedir(), '%USERPROFILE%']].filter(([d]) => d && d.length > 3);
  for (const [dir, name] of dirs)
    for (const variant of new Set([dir, dir.replace(/\\/g, '/'), encodeURI(dir.replace(/\\/g, '/'))]))
      s = s.replace(new RegExp(escape(variant), 'gi'), name);
  s = s.replace(/(['"])((?:[A-Za-z]:|%[A-Z]+%|file:)[^'"]*)\1/g, (m, q, p) => q + path.basename(p.replace(/[\\/]+$/, '')) + q);
  return s.replace(/(?:[A-Za-z]:[\\/]|%[A-Z]+%[\\/])[^\s'"()<>|]*/g, p => path.basename(p.replace(/[\\/]+$/, '')));
}

// Arquivo:linha dos primeiros quadros da pilha (só o nome do arquivo).
function frames(stack) {
  return String(stack || '').split('\n').slice(1)
    .map(l => /([^\\/()\s]+\.(?:c?js|jsx|html)):(\d+)/.exec(l)).filter(Boolean).slice(0, 4).map(m => m[1] + ':' + m[2]).join(' < ');
}

// Código e causa técnica de um erro lançado no Aplicar.
//   código do Fluss (FLUSS_...)       o próprio, com a causa que quem lançou anotou
//   erro do sistema de arquivos (E…)   FLUSS_FILE_<ERRO>, com a operação e o nome do arquivo
//   qualquer outro (bug do painel)     sem código: a linha vira FLUSS_PANEL_ERROR_IN_<ETAPA>, com tipo, mensagem e pilha
function fromError(err) {
  if (!err || typeof err !== 'object') return { code: null, cause: 'erro sem objeto: ' + String(err) };
  if (codes.valid(err.code)) return { code: err.code, cause: typeof err.cause === 'string' ? err.cause : '' };
  if (typeof err.code === 'string' && /^E[A-Z]{2,}$/.test(err.code))
    return { code: codes.fileCode(err.code), cause: [err.syscall && 'operação=' + err.syscall, err.path && 'arquivo=' + path.basename(err.path),
      err.dest && 'destino=' + path.basename(err.dest), 'erro=' + String(err.message || '')].filter(Boolean).join(' ') };
  const where = frames(err.stack);
  return { code: null, cause: (err.name || 'Error') + ': ' + String(err.message || err) + (where ? ' @ ' + where : '') };
}

const plain = v => (Array.isArray(v) ? v.join('/') : typeof v === 'object' && v ? JSON.stringify(v) : String(v));

// O que foi feito, numa linha: versões, modo e diagnóstico da seleção primeiro (o que mais ajuda), depois as etapas.
function detailOf(measurement, extra) {
  const m = (measurement && measurement.metadata) || {};
  const parts = [];
  if (extra && extra.fluss) parts.push('Fluss ' + extra.fluss);
  if (m.premiere) parts.push('Premiere ' + m.premiere);
  if (measurement) parts.push('modo ' + (m.mode === 'replace' ? 'substituir' : 'colar atributos'));
  const keys = ['detected', 'detectWhy', 'detectUndo', 'detectCounter', 'detectHeader', 'detectRetry', 'platform', 'detectMenu', 'detectParts', 'templateVersion', 'templateWhy', 'templateFallback', 'detectedCount', 'detectedProperties', 'chosenProperties', 'copyRetry', 'exportedMB', 'sourceMB', 'transitions', 'binaries', 'importFresh'];
  for (const k of keys) if (m[k] !== undefined && m[k] !== '') parts.push(k + '=' + plain(m[k]));
  if (m.detectSteps) parts.push('detectSteps=' + Object.entries(m.detectSteps).map(([k, v]) => k + ' ' + Math.round(v) + 'ms').join(', '));
  const stages = ((measurement && measurement.stages) || []).map(s => s.id + ' ' + Math.round(s.ms) + 'ms' + (s.completed ? '' : ' ✗'));
  if (stages.length) parts.push('etapas: ' + stages.join(', '));
  return parts.join(' · ');
}

function line({ code, message, cause, measurement, extra, now = new Date() }) {
  const where = String((measurement && measurement.failedStage) || (extra && extra.where) || 'apply').slice(0, 120);
  const kind = codes.valid(code) ? code : codes.panelCode(where);
  const why = codes.explain(kind);
  const head = [why, cause ? 'causa: ' + scrub(cause).replace(/\s*\n\s*/g, ' | ').slice(0, MAX_CAUSE) : ''].filter(Boolean);
  return {
    id: 'F-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    at: now.toISOString(),
    tool: 'Fluss',
    code: kind,
    message: scrub(String(message || '').split('\n')[0]).slice(0, 300),
    where,
    detail: head.concat(detailOf(measurement, extra)).filter(Boolean).join(' · ').slice(0, MAX_DETAIL),
    related: ''
  };
}

// Acrescenta uma linha e deixa só as últimas. Uma falha ao gravar nunca muda o resultado da aplicação.
function record(file, entry) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let lines = [];
    try {
      if (fs.statSync(file).size <= MAX_BYTES) lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    } catch (_) {}
    lines = lines.slice(-(MAX_LINES - 1));
    lines.push(JSON.stringify(entry));
    const temp = file + '.tmp', text = lines.join('\n') + '\n';
    fs.writeFileSync(temp, text);
    // No Windows a troca pode falhar por um instante (antivírus ou o Hub lendo o arquivo): tenta de novo e, por fim,
    // grava direto no arquivo, para a linha não se perder.
    for (let i = 0; ; i++) {
      try { fs.renameSync(temp, file); return true; } catch (err) {
        if (i < 3) { const until = Date.now() + 15; while (Date.now() < until); continue; }
        fs.writeFileSync(file, text);
        try { fs.unlinkSync(temp); } catch (_) {}
        return true;
      }
    }
  } catch (_) {
    return false;
  }
}

module.exports = { fromError, scrub, frames, detailOf, line, record, MAX_LINES };
