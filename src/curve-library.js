// Fluss: arquivo das curvas salvas (exportar e importar), compartilhado entre a interface e os testes.
// Formato: { "fluss": "curvas", "versao": 1, "curvas": [{ "nome": "...", "bezier": [x1, y1, x2, y2] }] }.
// Importar também aceita uma lista solta de { nome | name, bezier | b }. Curvas iguais (mesmos 4 números) não repetem.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.FlussLibrary = api;
  else if (root) root.FlussLibrary = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX_CURVES = 500, MAX_NAME = 48, MAX_BYTES = 1024 * 1024;

  // Os mesmos limites do editor: tempo de 0 a 1, valor de -2 a 3.
  function validCurve(b) {
    return Array.isArray(b) && b.length === 4 && b.every(v => typeof v === 'number' && Number.isFinite(v)) &&
      b[0] >= 0 && b[0] <= 1 && b[2] >= 0 && b[2] <= 1 && b[1] >= -2 && b[1] <= 3 && b[3] >= -2 && b[3] <= 3;
  }
  const round = v => Math.round(v * 1000) / 1000; // como o editor
  const key = b => b.map(round).join();

  function exportCurves(favorites) {
    const curvas = (favorites || []).filter(f => f && validCurve(f.b)).map(f => ({ nome: String(f.name || '').slice(0, MAX_NAME), bezier: f.b.map(round) }));
    return JSON.stringify({ fluss: 'curvas', versao: 1, curvas }, null, 2) + '\n';
  }

  // Junta as curvas do arquivo às que já existem. Devolve { favorites, added } ou { error } (nada muda).
  function importCurves(text, existing) {
    const current = (existing || []).slice();
    if (typeof text !== 'string' || text.length > MAX_BYTES) return { error: 'Arquivo grande demais para ser uma lista de curvas.' };
    let data;
    try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (_) { return { error: 'O arquivo não é uma lista de curvas do Fluss.' }; }
    const list = Array.isArray(data) ? data : data && Array.isArray(data.curvas) ? data.curvas : null;
    if (!list) return { error: 'O arquivo não é uma lista de curvas do Fluss.' };
    const seen = new Set(current.map(f => key(f.b)));
    let added = 0, valid = 0;
    for (const item of list) {
      const b = item && (item.bezier || item.b);
      if (!validCurve(b)) continue;
      valid++;
      if (seen.has(key(b))) continue;
      if (current.length >= MAX_CURVES) break;
      const raw = item.nome != null ? item.nome : item.name;
      const name = (typeof raw === 'string' && raw.trim() ? raw.trim() : 'Curva ' + (current.length + 1)).slice(0, MAX_NAME);
      current.push({ name, b: b.map(round) });
      seen.add(key(b)); added++;
    }
    if (!valid) return { error: 'Nenhuma curva válida no arquivo.' };
    return { favorites: current, added };
  }

  return { exportCurves, importCurves, validCurve, MAX_CURVES };
}));
