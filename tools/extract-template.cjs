'use strict';
// Extrai de um .prfpset um efeito (FilterPreset + componente + parametros) como modelo com marcadores.
// Uso: node tools/extract-template.cjs <arquivo.prfpset> <ObjectID do FilterPreset> <nome>
// Gera template/efeitos/<nome>.xml e <nome>.json (lista dos parametros).
// Marcadores: {{ID0..n}}, {{TYPE}}, {{ANCHOR_IN}}, {{ANCHOR_OUT}}, {{DESC}} e, por ParameterID p,
// {{KF_p}} (keyframes), {{TV_p}} (IsTimeVarying) e {{SV_p}} (valor estatico do StartKeyframe).
const fs = require('fs');
const path = require('path');

const [file, presetId, name] = process.argv.slice(2);
if (!file || !presetId || !name) { console.error('Uso: extract-template.cjs <prfpset> <FilterPresetID> <nome>'); process.exit(1); }
const xml = fs.readFileSync(file, 'utf8');
const objects = new Map();
for (const m of xml.matchAll(/\t<(\w+) ObjectID="(\d+)"[\s\S]*?\n\t<\/\1>/g)) objects.set(m[2], m[0]);

const preset = objects.get(presetId);
if (!preset || !preset.startsWith('\t<FilterPreset ')) throw Error('FilterPreset nao encontrado: ' + presetId);
const componentId = /<Component ObjectRef="(\d+)"/.exec(preset)[1];
const component = objects.get(componentId);
const paramIds = [...component.matchAll(/<Param Index="\d+" ObjectRef="(\d+)"\/>/g)].map(m => m[1]);
const order = [presetId, componentId, ...paramIds];
const local = new Map(order.map((id, i) => [id, i]));

const params = [];
const blocks = order.map(id => {
  let text = objects.get(id).replace(/Object(ID|Ref)="(\d+)"/g, (m, kind, ref) => {
    if (!local.has(ref)) throw Error(`Referencia externa ${ref} em ${id}`);
    return `Object${kind}="{{ID${local.get(ref)}}}"`;
  });
  if (id === presetId) {
    text = text.replace(/<Type>\d+<\/Type>/, '<Type>{{TYPE}}</Type>')
      .replace(/<AnchorInPoint>-?\d+<\/AnchorInPoint>/, '<AnchorInPoint>{{ANCHOR_IN}}</AnchorInPoint>')
      .replace(/<AnchorOutPoint>-?\d+<\/AnchorOutPoint>/, '<AnchorOutPoint>{{ANCHOR_OUT}}</AnchorOutPoint>')
      .replace(/<Description>[\s\S]*?<\/Description>/, '<Description>{{DESC}}</Description>');
  } else if (id !== componentId) {
    const pid = /<ParameterID>(\d+)<\/ParameterID>/.exec(text)[1];
    const tag = (/<\/?(\w+)/.exec(text.trim()) || [])[1];
    const start = /<StartKeyframe>-?\d+,([^,]*),/.exec(text);
    params.push({
      id: Number(pid),
      name: ((/<Name>([\s\S]*?)<\/Name>/.exec(text) || [])[1] || '').trim(),
      kind: tag === 'PointComponentParam' ? 'point' : 'scalar',
      controlType: Number(/<ParameterControlType>(\d+)/.exec(text)[1]),
      startValue: start ? start[1] : ''
    });
    text = text.replace(/<Keyframes>[\s\S]*?<\/Keyframes>/, `<Keyframes>{{KF_${pid}}}</Keyframes>`)
      .replace(/<IsTimeVarying>\w+<\/IsTimeVarying>/, `<IsTimeVarying>{{TV_${pid}}}</IsTimeVarying>`)
      .replace(/(<StartKeyframe>-?\d+,)[^,]*,/, `$1{{SV_${pid}}},`);
    // CurrentValue dos escalares acompanha o valor estatico (o do modelo vinha do clipe de origem).
    if (tag !== 'PointComponentParam') text = text.replace(/<CurrentValue>[^<]*<\/CurrentValue>/, `<CurrentValue>{{SV_${pid}}}</CurrentValue>`);
  }
  return text;
});

const matchName = /<FilterMatchName>(.*?)<\/FilterMatchName>/.exec(preset)[1];
const displayName = /<DisplayName>(.*?)<\/DisplayName>/.exec(component)[1];
const outDir = path.join(__dirname, '..', 'template', 'efeitos');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, name + '.xml'), blocks.join('\n') + '\n');
fs.writeFileSync(path.join(outDir, name + '.json'), JSON.stringify({ matchName, displayName, objectCount: order.length, params }, null, 2) + '\n');
console.log(`${name}: ${matchName} (${displayName}), ${params.length} parametros, ${order.length} objetos`);
