'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
const {summarize}=require('../src/apply-timing.cjs');
const args=process.argv.slice(2),file=args.find(a=>a!=='--json')||path.join(process.env.APPDATA||path.join(os.homedir(),'Library','Application Support'),'Fluss','measurements','apply-timings.json');
if(!fs.existsSync(file)){console.log(args.includes('--json')?JSON.stringify({samples:0,measured:false}):'Ainda não há medições registradas do Aplicar.');process.exit(0);}
const history=JSON.parse(fs.readFileSync(file,'utf8'));if(history.schema!==1||!Array.isArray(history.samples))throw Error('Formato de medição não reconhecido.');
const report=summarize(history.samples);
if(args.includes('--json')) console.log(JSON.stringify({file,...report},null,2));
else {console.log('Aplicações: '+report.count+'; concluídas: '+report.successful+'; interrompidas: '+report.failed);console.log('Primeira: '+report.firstTotalMs+' ms; última: '+report.latestTotalMs+' ms; mediana concluídas: '+report.medianTotalMs+' ms');console.table(report.stages.map(s=>({Etapa:s.label,Amostras:s.count,'Mediana ms':s.medianMs,'P90 ms':s.p90Ms,'Máximo ms':s.maxMs})));}
