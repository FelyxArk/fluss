'use strict';
// Efeitos intrinsecos de audio (clipe estereo), na ordem em que o ExtendScript e o .prproj os mostram.
// Os parametros de audio nao tem ParameterID no arquivo: sao identificados pela posicao (id = indice).
// templateOnly: o .prproj nao grava valor inicial deles (Mute, Bypass); ficam como no modelo, e o clipe precisa estar igual.
const CHANNELS = 32;

const AUDIO = {
  volume: {
    matchName: 'Internal Volume Stereo',
    label: 'Volume',
    params: [
      { id: 0, name: 'Mute', kind: 'scalar', controlType: 4, templateOnly: true, expect: false },
      { id: 1, name: 'Level', kind: 'scalar', controlType: 2 }
    ]
  },
  channelVolume: {
    matchName: 'Internal Channel Volume Stereo',
    label: 'Channel Volume',
    params: [{ id: 0, name: 'Bypass', kind: 'scalar', controlType: 4, templateOnly: true, expect: false }]
      .concat(Array.from({ length: CHANNELS }, (_, i) => ({ id: i + 1, name: i === 0 ? 'Left' : i === 1 ? 'Right' : 'Canal ' + (i + 1), kind: 'scalar', controlType: 2 })))
  }
};

const isAudio = effect => Object.prototype.hasOwnProperty.call(AUDIO, effect);
const audioParams = effect => AUDIO[effect].params;
const byMatchName = matchName => Object.keys(AUDIO).find(k => AUDIO[k].matchName === matchName) || null;

// Limite do audio do clipe-modelo (template/silencio-estereo.wav tem 20 minutos).
const MAX_AUDIO_SECONDS = 20 * 60;

module.exports = { AUDIO, isAudio, audioParams, byMatchName, MAX_AUDIO_SECONDS };
