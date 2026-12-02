'use strict';
const fs = require('fs');
const path = require('path');

const LABELS = {
  read_target: 'Ler alvo', plan: 'Preparar pedido', template_read: 'Ler modelo',
  model_build: 'Montar modelo', model_write: 'Gravar modelo',
  import_helper: 'Importar e preparar', verify_helper: 'Conferir origem',
  copy: 'Copiar', to_target: 'Voltar ao alvo', paste: 'Colar atributos',
  read_result: 'Reler resultado', verify_result: 'Conferir resultado',
  describe_target: 'Atualizar descrição', recover_target: 'Restaurar seleção',
  read_full: 'Ler clipe e áudio', export: 'Exportar sequência', detect: 'Ler seleção do Effect Controls'
};
// Substituir (efeitos nativos): as mesmas etapas têm outro conteúdo.
const REPLACE_LABELS = { model_build: 'Montar cópia', model_write: 'Gravar cópia', import_helper: 'Importar cópia',
  verify_helper: 'Conferir cópia', to_target: 'Alvo e agulha', paste: 'Colar (Ctrl+V)' };
function clock() {
  const t = process.hrtime();
  return t[0] * 1000 + t[1] / 1e6;
}
const round = value => Math.round(value * 1000) / 1000;
function createMeasurement({ now = clock, metadata = {} } = {}) {
  const started = now(), startedAt = new Date().toISOString();
  const stages = [];
  let active = null, failedStage = null, result = null;
  function end({ ok = true, workerMs } = {}) {
    if (!active) return;
    const stage = { id: active.id, ms: round(Math.max(0, now() - active.started)), completed: ok };
    if (Number.isFinite(workerMs) && workerMs >= 0) {
      stage.workerMs = round(workerMs);
      stage.outsideWorkerMs = round(Math.max(0, stage.ms - workerMs));
    }
    stages.push(stage);
    if (!ok && !failedStage) failedStage = active.id;
    active = null;
  }
  return {
    begin(id) { if (active) end({ ok: false }); active = { id, started: now() }; },
    end,
    setMetadata(data) { Object.assign(metadata, data); },
    finish(ok, failure) {
      if (result) return result;
      if (active) end({ ok: false });
      result = { schema: 1, startedAt, ok: !!ok, totalMs: round(Math.max(0, now() - started)),
        failedStage: failure || failedStage, metadata: { ...metadata }, stages };
      return result;
    }
  };
}

// Diagnóstico local e limitado. Uma falha de gravação não modifica o resultado da aplicação.
function saveMeasurement(file, sample, limit = 40) {
  const started = clock();
  try {
    const keep = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 40));
    let history = [];
    if (fs.existsSync(file)) {
      if (fs.statSync(file).size > 2 * 1024 * 1024) throw Error('Measurement history too large');
      const old = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (old.schema !== 1 || !Array.isArray(old.samples)) throw Error('Unexpected measurement format');
      history = old.samples;
    }
    history = keep === 1 ? [] : history.slice(-(keep - 1));
    history.push(sample);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({ schema: 1, samples: history }, null, 2) + '\n');
    fs.renameSync(temp, file);
    return { saved: true, recordingMs: round(clock() - started) };
  } catch (_) {
    return { saved: false, recordingMs: round(clock() - started) };
  }
}
function formatMeasurement(sample) {
  const replace = sample.metadata && sample.metadata.mode === 'replace';
  const label = id => (replace && REPLACE_LABELS[id]) || LABELS[id] || id;
  const line = stage => label(stage.id) + ': ' + stage.ms.toFixed(1) + ' ms' + (stage.completed ? '' : ' (interrompida)');
  return 'Tempo do fluxo: ' + (sample.totalMs / 1000).toFixed(3) + ' s\n' + sample.stages.map(line).join(' · ');
}
function summarize(samples) {
  const ok = samples.filter(s => s.ok);
  const ids = [...new Set(ok.flatMap(s => s.stages.map(stage => stage.id)))];
  const percentile = (values, q) => {
    const a = values.slice().sort((a,b) => a-b);
    if (!a.length) return null;
    if (q === .5) { const mid = (a.length - 1) / 2; return round((a[Math.floor(mid)] + a[Math.ceil(mid)]) / 2); }
    return round(a[Math.max(0, Math.ceil(q * a.length) - 1)]);
  };
  const rows = ids.map(id => {
    const stages = ok.flatMap(s => s.stages.filter(stage => stage.id === id));
    const ms = stages.map(stage => stage.ms);
    return { id, label: LABELS[id] || id, count: ms.length, medianMs: percentile(ms, .5), p90Ms: percentile(ms, .9), maxMs: round(Math.max(...ms)) };
  }).sort((a,b) => b.medianMs - a.medianMs);
  return { count: samples.length, successful: ok.length, failed: samples.length - ok.length,
    firstTotalMs: samples.length ? samples[0].totalMs : null, latestTotalMs: samples.length ? samples[samples.length-1].totalMs : null,
    medianTotalMs: percentile(ok.map(s => s.totalMs), .5), stages: rows };
}
module.exports = { clock, createMeasurement, saveMeasurement, formatMeasurement, summarize, LABELS };
