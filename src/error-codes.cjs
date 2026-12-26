'use strict';
// Catálogo dos códigos de erro do Fluss (Felix 04/12: "detalhe os erros, não descreva erros genéricos").
// Cada falha do Aplicar tem um código próprio, sempre o mesmo para o mesmo problema, e aqui fica o que ele significa.
// O registro (src/error-log.cjs) põe essa explicação no detalhe de cada linha, junto com a causa técnica.
// tests/error-codes.test.cjs confere que todo código usado no painel, no ExtendScript e no ajudante está aqui.

const CODES = {
  // Painel e infraestrutura
  FLUSS_PANEL_START_FAILED: 'Os módulos do painel não carregaram ao abrir (arquivo faltando ou com erro na instalação).',
  FLUSS_TEMPLATE_MISSING: 'Falta o projeto-modelo template\\FlussModelo.prproj na instalação.',
  FLUSS_NOT_WINDOWS: 'Os comandos de menu do Premiere (Copiar, Colar, Desfazer) só existem no Windows e no macOS; este sistema não tem ajudante.',
  FLUSS_SCRIPT_NOT_LOADED: 'O ExtendScript do Fluss não respondeu: o jsx não carregou no Premiere ou o objeto Fluss não existe.',
  FLUSS_SCRIPT_BAD_REPLY: 'O ExtendScript respondeu algo que não é JSON.',
  FLUSS_READ_EMPTY: 'A leitura do clipe voltou vazia.',

  // Ajudante do menu (cep/keys.ps1 no Windows, cep/keys-mac.js pelo osascript no macOS)
  FLUSS_AGENT_START_FAILED: 'O ajudante de menu (PowerShell no Windows, osascript no macOS) não abriu.',
  FLUSS_AGENT_CLOSED: 'O ajudante de menu (PowerShell ou osascript) fechou no meio de um comando.',
  FLUSS_AGENT_TIMEOUT: 'O ajudante de menu não respondeu em 15 s (Premiere travado ou diálogo aberto).',
  FLUSS_AGENT_BAD_REPLY: 'O ajudante de menu respondeu algo que não é JSON.',
  FLUSS_AGENT_PREMIERE_NOT_FOUND: 'O ajudante não achou o processo "Adobe Premiere Pro" com janela.',
  FLUSS_AGENT_KEYS_HELD: 'Shift, Ctrl, Alt (ou Option e Command no Mac) ficaram pressionados por 4 s; o ajudante não manda comandos com tecla presa.',
  FLUSS_AGENT_NOT_FOREGROUND: 'O sistema não deixou o Premiere vir para o primeiro plano em 1,5 s.',
  FLUSS_AGENT_UNKNOWN_ACTION: 'O painel pediu ao ajudante um comando que ele não conhece (versões misturadas de host.js e do ajudante).',
  FLUSS_PASTE_DIALOG_NOT_OPENED: 'Edit › Paste Attributes foi enviado, mas o diálogo não abriu em 4 s.',
  // Só no macOS (cep/keys-mac.js)
  FLUSS_MAC_ACCESSIBILITY: 'O macOS não deu permissão de Acessibilidade: libere o Adobe Premiere Pro em Ajustes do Sistema › Privacidade e Segurança › Acessibilidade e reabra o Premiere.',
  FLUSS_MAC_MENU_NOT_FOUND: 'O ajudante do Mac não achou o menu ou o item pelo nome (idioma sem suporte ou menu mudado nesta versão do Premiere).',
  FLUSS_MAC_MENU_NOT_PRESSED: 'O item do menu do Premiere não respondeu ao clique da Acessibilidade (AXPress).',
  FLUSS_PASTE_DIALOG_NOT_CLOSED: 'O Enter foi enviado ao diálogo Paste Attributes, mas ele não fechou em 4 s.',

  // Leitura do alvo (jsx read)
  FLUSS_NO_ACTIVE_SEQUENCE: 'Não há sequência ativa no Premiere.',
  FLUSS_HELPER_SEQUENCE_ACTIVE: 'A sequência ativa é a auxiliar do Fluss, não a da pessoa.',
  FLUSS_NO_CLIP_SELECTED: 'Nenhum clipe selecionado na timeline.',
  FLUSS_MANY_VIDEO_CLIPS: 'Mais de um clipe de vídeo selecionado.',
  FLUSS_MANY_AUDIO_CLIPS: 'Mais de um clipe de áudio selecionado.',
  FLUSS_CLIPS_NOT_LINKED: 'Um vídeo e um áudio selecionados, mas sem vínculo entre eles.',
  FLUSS_AUDIO_NOT_STEREO: 'O áudio não é estéreo (mono ou 5.1): o modelo só tem Volume estéreo.',

  // Seleção do Effect Controls (detecção)
  FLUSS_CLIP_TRACK_UNKNOWN: 'A leitura não achou a trilha do clipe; sem ela a seleção do Effect Controls não pode ser lida.',
  FLUSS_NO_PROBE_TIME: 'Não há tempo livre de keyframe dentro do clipe para colar a seleção do Effect Controls.',
  FLUSS_NOT_IN_TIMELINE: 'A sequência ativa mudou durante a leitura: o clipe não está na timeline em foco.',
  FLUSS_NO_EFFECT_CONTROLS_MENU: 'O item Window › Effect Controls não foi achado no menu (idioma do Premiere sem suporte).',
  FLUSS_SELECTION_NOT_PASTED: 'Copiar + Colar no Effect Controls não mudou o clipe nem o histórico: nada selecionado lá (ou o painel não estava pronto).',
  FLUSS_SELECTION_EFFECT_NOT_ANIMATED: 'O cabeçalho de um efeito estava selecionado no Effect Controls, mas nenhuma propriedade dele tem keyframes.',
  FLUSS_SELECTION_UNCHANGED: 'A colagem entrou no histórico, mas nenhum keyframe do clipe mudou.',
  FLUSS_SELECTION_OTHER: 'A colagem mudou algo que não são keyframes (efeito inteiro ou outro clipe).',
  FLUSS_SELECTION_NOT_ANIMATED: 'Os keyframes selecionados são de propriedades que o Fluss não anima.',
  FLUSS_SELECTION_UNDO_FAILED: 'A leitura da seleção mudou o clipe e o Desfazer não o devolveu ao estado de antes.',

  // Planejamento (src/target-plan.cjs)
  FLUSS_PLAN_NO_READ: 'O planejamento recebeu uma leitura do clipe vazia ou com erro.',
  FLUSS_AUDIO_TOO_LONG: 'O clipe de áudio passa do limite do clipe-modelo (20 min).',
  FLUSS_EFFECT_PARAMS_UNKNOWN: 'O Premiere mostra mais propriedades num efeito do que o modelo conhece (versão do Premiere diferente).',
  FLUSS_PARAM_READ_ERROR: 'O Premiere deu erro ao ler o valor de uma propriedade.',
  FLUSS_PARAM_TOGGLE_ANIMATED: 'Uma propriedade de ligar/desligar (ex.: Uniform Scale) está ligada ou animada, o que o modelo não cobre.',
  FLUSS_PARAM_SHAPE_MISMATCH: 'Uma propriedade tem estrutura diferente do modelo (ponto contra número).',
  FLUSS_TOO_FEW_KEYFRAMES: 'A propriedade tem menos de 2 keyframes.',
  FLUSS_KEYFRAME_VALUE_INVALID: 'Um keyframe tem valor que não é número finito.',
  FLUSS_NOTHING_ANIMATED: 'O clipe não tem keyframes em Motion, Opacity ou Volume.',
  FLUSS_CHOSEN_NOT_FOUND: 'As propriedades escolhidas no painel não existem neste clipe.',
  FLUSS_TRACK_NOT_FOUND: 'A leitura não trouxe a trilha do clipe (Substituir).',
  FLUSS_MANY_LINKED_AUDIO: 'O clipe tem mais de um áudio vinculado; o Substituir aceita um.',
  FLUSS_LINKED_TRACK_NOT_FOUND: 'Não achei a trilha do áudio vinculado (Substituir).',
  FLUSS_NOTHING_TO_CURVE: 'Nenhuma propriedade do clipe tem keyframes que a curva possa mudar.',

  // Curva e preset (src/preset-builder.cjs)
  FLUSS_CURVE_BACKWARDS_POSITION: 'A curva volta para trás (velocidade negativa), o que não vale em Position e Anchor Point.',
  FLUSS_KEYFRAMES_OUT_OF_ORDER: 'Dois keyframes no mesmo tempo ou fora de ordem.',
  FLUSS_CURVE_SEGMENT_MISSING: 'Falta a curva de um dos trechos entre keyframes.',
  FLUSS_PRESET_UNKNOWN_EFFECT: 'O modelo não tem esse efeito.',
  FLUSS_PRESET_NOT_FINITE: 'Valor não finito ao gravar o modelo.',
  FLUSS_PRESET_BAD_TICKS: 'Tempo (ticks) inválido ao gravar o modelo.',
  FLUSS_PRESET_POINT_SHAPE: 'Valor de ponto sem [x, y] ao gravar o modelo.',
  FLUSS_PRESET_NOT_BOOLEAN: 'Propriedade de ligar/desligar sem true/false ao gravar o modelo.',
  FLUSS_PRESET_NOT_NUMBER: 'Valor numérico inválido ao gravar o modelo.',
  FLUSS_PRESET_NOT_INTEGER: 'Propriedade inteira com valor quebrado ao gravar o modelo.',
  FLUSS_PRESET_UNKNOWN_PARAM: 'Parâmetro que não existe no efeito do modelo.',
  FLUSS_PRESET_MISSING_VALUE: 'Falta o valor atual de uma propriedade estática.',
  FLUSS_PRESET_MISSING_MARKER: 'Marcador do modelo sem valor ao gravar.',
  FLUSS_PRESET_NO_PRESETS: 'Nada para gravar no modelo.',
  FLUSS_PRESET_NOTHING_ANIMATED: 'Nenhum parâmetro animado para gravar no modelo.',

  // Projeto-modelo (src/helper-project.cjs)
  FLUSS_TEMPLATE_SEQUENCE_COUNT: 'O projeto-modelo não tem exatamente uma sequência-modelo.',
  FLUSS_TEMPLATE_CLIP_COUNT: 'A sequência-modelo não tem exatamente um clipe de vídeo.',
  FLUSS_TEMPLATE_NO_EFFECTS: 'O clipe do modelo não tem efeitos gravados.',
  FLUSS_TEMPLATE_EFFECT_MISSING: 'O modelo não tem um dos efeitos (Motion, Opacity, Volume ou efeito nativo).',
  FLUSS_TEMPLATE_PARAM_KIND: 'Uma propriedade do modelo tem tipo diferente da do clipe.',
  FLUSS_TEMPLATE_NO_START_VALUE: 'Uma propriedade do modelo não tem valor inicial gravado.',
  FLUSS_TEMPLATE_PARAM_COUNT: 'Um efeito do modelo tem um número de propriedades diferente do que o Fluss conhece.',
  FLUSS_TEMPLATE_PARAM_ORDER: 'As propriedades de um efeito do modelo estão fora da ordem esperada.',
  FLUSS_TEMPLATE_NO_AUDIO: 'O projeto-modelo não tem o clipe de áudio (trilha A1).',
  FLUSS_TEMPLATE_CLIP_NO_NAME: 'O clipe do modelo não tem nome gravado.',
  FLUSS_TEMPLATE_SEQUENCE_NAME: 'Não achei o nome da sequência-modelo para renomear.',
  FLUSS_TEMPLATE_NO_VERSION: 'O projeto-modelo não tem o número de versão do Premiere no cabeçalho.',
  FLUSS_TEMPLATE_VERSION_REJECTED: 'Premiere 23 a 25: o modelo gravado com a versão de projeto desta versão não importou ou não ficou igual; a aplicação seguiu pelo Substituir.',

  // Importar a auxiliar (jsx importSequence/importHelper/importSource)
  FLUSS_IMPORT_UNSUPPORTED: 'Esta versão do Premiere não tem app.project.importSequences.',
  FLUSS_IMPORT_EMPTY: 'importSequences voltou sem sequência nova, mesmo na segunda tentativa.',
  FLUSS_IMPORT_MANY: 'importSequences trouxe mais de uma sequência nova.',
  FLUSS_IMPORT_WRONG_NAME: 'A sequência importada não tem o nome que o Fluss gravou.',
  FLUSS_HELPER_CLIP_COUNT: 'A sequência auxiliar importada não tem exatamente um clipe do tipo pedido.',
  FLUSS_HELPER_MISMATCH: 'O clipe-modelo importado não ficou igual ao planejado (tempos, valores ou duração); nada foi colado.',

  // Sequências e clipes (jsx)
  FLUSS_SEQUENCE_GONE: 'A sequência da pessoa não existe mais no projeto (fechada ou apagada no meio).',
  FLUSS_CLIP_GONE: 'O clipe não está mais na sequência (movido, cortado ou apagado no meio).',
  FLUSS_SEQUENCE_NOT_OPENED: 'openSequence/activeSequence não deixou a sequência pedida ativa.',
  FLUSS_SELECTION_NOT_SET: 'setSelected não deixou selecionado só o clipe pedido.',

  // Colar atributos
  FLUSS_COPY_HELPER_NOTHING: 'Edit › Copy não copiou nada nas duas tentativas (a timeline não estava em foco).',
  FLUSS_COPY_HELPER_WRONG: 'Edit › Copy copiou outra coisa, não o clipe-modelo (outro painel ou clipe em foco).',
  FLUSS_TARGET_NOT_ACTIVE: 'Depois do Copiar, a sequência da pessoa não ficou ativa; nada foi colado.',
  FLUSS_RESULT_OTHER_SEQUENCE: 'Na conferência, a sequência ativa era outra: a colagem pode ter ido para outra sequência.',
  FLUSS_RESULT_MISMATCH: 'Depois de colar, a releitura mostrou mudanças além da curva.',

  // Substituir
  FLUSS_EXPORT_UNSUPPORTED: 'Esta versão do Premiere não tem sequence.exportAsProject.',
  FLUSS_EXPORT_NO_FILE: 'exportAsProject terminou sem criar o arquivo.',
  FLUSS_EXPORT_NO_SEQUENCE: 'A sequência exportada não está no arquivo que o Premiere gravou.',
  FLUSS_EXPORT_CLIP_NOT_FOUND: 'O clipe não está na cópia exportada da sequência.',
  FLUSS_EXPORT_PARAM_ERROR: 'Erro ao trocar os keyframes de uma propriedade na cópia exportada.',
  FLUSS_EXPORT_PARAM_MISSING: 'A cópia exportada não tem a propriedade escolhida com keyframes.',
  FLUSS_REPLACE_NOTHING: 'Nada para trocar na cópia exportada.',
  FLUSS_REPLACE_TOO_BIG: 'A cópia do clipe passa de 40 MB (efeitos com muitos dados); importar travaria o Premiere.',
  FLUSS_SOURCE_CLIP_MISSING: 'A cópia importada não ficou com o clipe sozinho na trilha original.',
  FLUSS_REPLACE_SYNTHETIC: 'Clipe sem arquivo (camada de ajuste, cor sólida) com efeito nativo animado: a cópia importada viria com outro tamanho.',
  FLUSS_REPLACE_NESTED: 'Sequência aninhada no Substituir: a importação traria cópias das aninhadas e a colagem ligaria o clipe a elas.',
  FLUSS_SOURCE_MISMATCH: 'A cópia importada não ficou igual ao clipe original; nada foi trocado.',
  FLUSS_COPY_SOURCE_NOTHING: 'Edit › Copy não copiou nada da cópia nas duas tentativas (a timeline não estava em foco).',
  FLUSS_COPY_SOURCE_WRONG: 'Edit › Copy copiou outra coisa, não o clipe da cópia.',
  FLUSS_PASTE_WENT_ELSEWHERE: 'O Colar criou algo no painel Project (foco fora da timeline) e foi desfeito.',
  FLUSS_PASTE_MISSED_TIMELINE: 'Depois do Colar nenhum clipe foi trocado em 2,5 s.',
  FLUSS_PASTE_PARTIAL: 'O Colar trocou só parte dos clipes (vídeo sem áudio ou o contrário).',
  FLUSS_REPLACE_RESULT_MISMATCH: 'Depois do Colar, a releitura mostrou mudanças além da curva no clipe trocado.',

  // Pré-aquecimento (não interrompe o Aplicar; fica registrado porque pode deixar algo no projeto)
  FLUSS_WARMUP_FILE_TOO_BIG: 'O arquivo auxiliar passou de 2 MB; o aquecimento não importa arquivos grandes.',
  FLUSS_WARMUP_IMPORT_UNEXPECTED: 'O aquecimento importou algo diferente de uma sequência e não desfez.',
  FLUSS_WARMUP_UNDO_INCOMPLETE: 'O aquecimento desfez a importação, mas o projeto não voltou ao que era.',
  FLUSS_WARMUP_OPEN_FAILED: 'O projeto temporário de aquecimento não abriu.',
  FLUSS_WARMUP_TEMP_MISSING: 'O projeto temporário de aquecimento abriu, mas não apareceu na lista de projetos.'
};

// Códigos com uma parte variável: o nome da função, da etapa, da ação ou do erro do sistema.
const FAMILIES = {
  FLUSS_SCRIPT_ERROR_IN_: 'O Premiere lançou uma exceção dentro desta função do ExtendScript (veja função, linha e erro na causa).',
  FLUSS_PANEL_ERROR_IN_: 'Exceção do JavaScript do painel nesta etapa (veja arquivo e linha na causa).',
  FLUSS_AGENT_ERROR_IN_: 'Exceção do PowerShell no ajudante de menu durante este comando (veja a linha na causa).',
  FLUSS_FILE_: 'Erro do sistema de arquivos (o nome do erro está no código; operação e arquivo na causa).'
};

const SAFE = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'DESCONHECIDO';
const scriptCode = fn => 'FLUSS_SCRIPT_ERROR_IN_' + SAFE(fn);
const panelCode = stage => 'FLUSS_PANEL_ERROR_IN_' + SAFE(stage || 'apply');
const agentCode = action => 'FLUSS_AGENT_ERROR_IN_' + SAFE(action);
const fileCode = errno => 'FLUSS_FILE_' + SAFE(errno);

const valid = code => typeof code === 'string' && /^FLUSS_[A-Z0-9_]{2,80}$/.test(code);

function explain(code) {
  if (CODES[code]) return CODES[code];
  for (const prefix of Object.keys(FAMILIES)) if (String(code).startsWith(prefix)) return FAMILIES[prefix];
  return '';
}

module.exports = { CODES, FAMILIES, explain, valid, scriptCode, panelCode, agentCode, fileCode };
