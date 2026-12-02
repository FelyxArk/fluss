'use strict';
// Desenvolvimento: executa codigo dentro do painel Fluss aberto no Premiere, pela porta de depuracao
// do CEP (arquivo .debug, porta 8099). Serve para medir operacoes do Premiere uma a uma.
//   node tools/cep-eval.cjs --jsx "<ExtendScript>"     roda no ExtendScript e mostra o resultado e o tempo
//   node tools/cep-eval.cjs --js  "<JavaScript>"       roda na pagina do painel (pode usar await)
//   node tools/cep-eval.cjs --jsx-file arquivo.jsx     idem, lendo o ExtendScript de um arquivo
const fs = require('fs');

const PORT = 8099;
const [mode, arg] = process.argv.slice(2);
if (!['--jsx', '--js', '--jsx-file'].includes(mode) || !arg) {
  console.error('Uso: cep-eval.cjs --jsx "<codigo>" | --js "<codigo>" | --jsx-file <arquivo>');
  process.exit(1);
}

async function main() {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = pages.find(p => p.webSocketDebuggerUrl);
  if (!page) throw Error('Painel sem porta de depuracao. Feche e reabra o painel depois de criar o .debug.');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const send = (method, params) => new Promise((resolve, reject) => {
    const my = ++id;
    const onMessage = ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== my) return;
      ws.removeEventListener('message', onMessage);
      if (msg.error) reject(Error(msg.error.message)); else resolve(msg.result);
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  const jsx = mode === '--jsx-file' ? fs.readFileSync(arg, 'utf8') : arg;
  const expression = mode === '--js' ? `(async () => { ${arg} })()`
    : `new Promise(r => { const t = performance.now(); window.__adobe_cep__.evalScript(${JSON.stringify(jsx)}, res => r({ ms: Math.round(performance.now() - t), result: res })); })`;
  const t0 = Date.now();
  const out = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (out.exceptionDetails) throw Error(out.exceptionDetails.exception ? out.exceptionDetails.exception.description : out.exceptionDetails.text);
  console.log(JSON.stringify(out.result.value, null, 1));
  console.error(`(${Date.now() - t0} ms ida e volta)`);
  ws.close();
}
main().catch(err => { console.error(String(err.message || err)); process.exit(1); });
