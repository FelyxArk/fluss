# Fluss: notas técnicas

Como o painel funciona por dentro, o que foi medido e o que foi testado e descartado. Para instalar e usar, veja o [README](../README.md).

## Como funciona

1. Crie os keyframes no clipe. A curva pode entrar em **Motion** (Position, Scale, Rotation, Anchor Point, Crop…), em **Opacity** e no **Volume** do áudio (estéreo). Tudo o que estiver animado no clipe recebe a curva numa aplicação só: vídeo e o áudio vinculado juntos.
2. Selecione o clipe, escolha a curva no painel e clique em **Aplicar**. O painel faz o resto sozinho:
   1. Lê os keyframes e os valores atuais do clipe.
   2. Grava a curva num **clipe-modelo**, que é uma cópia do projeto-modelo. Os keyframes ficam na mesma distância do início do clipe, com os mesmos valores e as alças Bézier exatas.
   3. Importa a sequência auxiliar "Fluss Modelo …" para o seu projeto e ajusta o clipe-modelo à duração do seu clipe.
   4. **Confere o clipe-modelo antes de tocar no seu clipe**: os valores, os keyframes e a duração precisam bater. Se algo não bater, nada é colado.
   5. Copia o clipe-modelo (Edit › Copy) e cola os atributos no seu clipe (Edit › Paste Attributes e Enter), por comandos de menu, sem atalhos e sem o mouse.
   6. Relê o seu clipe e confirma que os tempos e valores continuam iguais. Só as alças mudaram.
3. Um **Ctrl+Z** desfaz a colagem inteira.

Durante a aplicação o Premiere fica em primeiro plano por um instante. Não use o teclado nesse momento. Antes de colar, o painel limpa a área de transferência e confirma que o Copiar funcionou, para nunca colar algo que você tenha copiado antes.

A sequência auxiliar é apagada logo depois do Copiar: o Premiere guarda o que foi copiado e volta sozinho para a sua sequência, e o projeto não fica com nada dela. A remoção entra no histórico antes da colagem, então um Ctrl+Z continua desfazendo só a colagem. (Se uma aplicação parar no meio, a auxiliar que sobrar é apagada na próxima.)

## Projeto-modelo

O clipe-modelo sai de um projeto pequeno feito no Premiere (`template/FlussModelo.prproj`, já no repositório). Para refazer:

1. Crie um projeto novo, **FlussModelo**, e salve em `template\`. O arquivo final é `template\FlussModelo.prproj`.
2. No painel Project, crie um **Color Matte** com qualquer cor e tamanho.
3. Crie uma sequência chamada exatamente **Fluss Modelo** e ponha o Color Matte na V1. A sequência precisa ter um clipe só.
4. Selecione o clipe e, em Effect Controls, crie **2 keyframes em Motion › Scale** e **2 keyframes em Opacity › Opacity**, com quaisquer valores. Sem keyframes, o Premiere nem grava esses efeitos no arquivo.
5. Salve e feche o projeto.
6. Tire os caminhos do seu PC antes de publicar: `node tools/limpar-caminhos.cjs template/FlussModelo.prproj`.

## Áudio (Volume)

- **Alvos aceitos:** um clipe de vídeo com o áudio vinculado, só o vídeo, ou só um clipe de áudio (uma música com fade, por exemplo). Se só o vídeo estiver selecionado ("Linked Selection" desligado), o áudio vinculado entra junto quando tiver Volume animado; sem animação, ele fica de fora e não muda.
- **Projeto-modelo:** a sequência "Fluss Modelo" tem, na trilha A1, o arquivo `template\silencio-estereo.wav` (20 minutos de silêncio, nunca tocado), **vinculado** ao Color Matte e com keyframes de Volume. O vínculo é necessário: sem ele, o Colar atributos só enxerga o lado do vídeo.
- **No arquivo**, os keyframes de Volume têm o mesmo formato dos de vídeo, com o nível em ganho linear. Os parâmetros de áudio não têm ParameterID e são identificados pela posição. Em áudio, o padrão é "animado": um parâmetro estático precisa de `IsTimeVarying=false` explícito.
- **Limites:** só áudio estéreo, por enquanto. Mute e Bypass precisam estar desligados. O áudio pode ter até 20 minutos, a duração do silêncio.
- **A curva no ouvido:** o Premiere interpola o volume na escala dele (entre ganho e dB), não em ganho linear. A curva sai com as mesmas alças que você faria à mão no Premiere, então a forma real segue o comportamento dele, e não exatamente o gráfico do painel.

## O que não é viável por este caminho

- **Time Remapping:** o ExtendScript não expõe o Time Remapping nem os keyframes de velocidade (testado com keyframes no clipe). Sem lê-los, o clipe-modelo não reproduziria o seu clipe.
- **Efeitos nativos pelo Colar atributos:** ele **acrescenta** uma cópia do efeito em vez de substituir (testado: o clipe ficou com dois Transform). Por isso esses clipes usam o modo Substituir, abaixo.

## Efeitos nativos (modo Substituir)

Quando o clipe de vídeo tem um efeito nativo animado (Transform, por exemplo), o painel troca o clipe inteiro por uma cópia dele com as curvas:

1. Exporta a sua sequência com `exportAsProject` (~60 ms). A cópia aponta para os mesmos itens de mídia do projeto: ao importar, o Premiere não duplica a mídia.
2. Na cópia, deixa só o seu clipe (e o áudio vinculado, se houver), cada um na trilha original, e grava a curva em todas as propriedades animadas que interpolam (lineares ou Bézier; menus e caixas ficam como estão). A sequência ganha id e nome de auxiliar (`Fluss Modelo …`) e vai para o mesmo arquivo do clipe-modelo, que o Premiere reimporta em ~150 ms.
3. Importa a cópia, confere que o clipe dela é igual ao seu (mídia, trecho, efeitos, keyframes) e manda **Edit › Copy** com ele selecionado.
4. Apaga a cópia (já copiada), o que devolve a sua sequência à frente, deixa o alvo só nas trilhas do clipe, põe a agulha no início dele e manda **Edit › Paste**: o clipe é colado por cima do original, no mesmo lugar. Alvo de trilha, agulha e seleção não entram no histórico e voltam ao que eram.
5. Confere em segundo plano: mesmo lugar, mesma mídia, mesmo trecho, os mesmos efeitos (sem duplicar), os mesmos keyframes e o vínculo com o áudio.

**Cópia enxuta.** A exportação traz o projeto inteiro (num projeto real com Warp Stabilizer, 259 MB). Antes de gravar, o painel tira da cópia os outros clipes, os vínculos que apontavam para eles, as outras sequências e os itens de pasta que o seu clipe não usa, e tudo o que ficou sem referência: nesse projeto, a cópia caiu para 0,6 MB. Se mesmo assim passar de 40 MB (efeitos do próprio clipe com muitos dados), o painel recusa em vez de importar um arquivo enorme.

**Um Ctrl+Z desfaz.** O que foi testado e descartado no caminho:
- `overwriteClip` por script e o Sobrescrever com a sequência no Source Monitor e o botão "aninhar" ligado: o clipe vira uma sequência aninhada.
- Sobrescrever pelo Source Monitor com o botão desligado: funciona, mas trilhas vazias da fonte **apagam** o que está nas outras trilhas no mesmo trecho, e uma fonte com uma trilha só sempre cai em V1. O mapeamento das trilhas da fonte não é acessível por script, e travar trilhas entra no histórico de desfazer.
- Colar (Ctrl+V) respeita a trilha de onde o clipe foi copiado e o alvo de trilha, que o script controla. Testado com clipes em V1 e V2 e outras trilhas no mesmo trecho: só o clipe muda.

Se o Colar for parar em outro painel (o painel Project duplicaria itens), o painel percebe e desfaz com Ctrl+Z; se não chegar a lugar nenhum, nada muda.

## Quais propriedades recebem a curva

**Automático, pela seleção do Effect Controls.** Selecione no Effect Controls a propriedade (clique no nome dela, que seleciona os keyframes dela) ou alguns keyframes, e clique em Aplicar: só essa(s) propriedade(s) recebem a curva; as outras ficam **exatamente como estão**, com as curvas que já tinham. Selecionando um efeito inteiro (o cabeçalho dele, ex.: Transform, Motion ou Opacity), todas as propriedades animadas desse efeito recebem a curva, e só elas.

Como o painel descobre a seleção (o ExtendScript não informa: propriedades e keyframes não têm "selecionado", e a exportação não guarda a seleção):
1. Põe a agulha dentro do clipe, num tempo sem keyframe.
2. Manda, por comando do menu do Windows (não depende do painel com o teclado nem dos seus atalhos), **Window › Effect Controls**, **Edit › Copy** e **Edit › Paste**: o Premiere cola a seleção de volta no mesmo clipe.
3. Vê por script o que mudou (keyframes a mais numa propriedade, ou um efeito a mais) e **desfaz** (Edit › Undo), conferindo que o clipe voltou exatamente ao que era; se não voltar, para tudo e avisa. A agulha volta para onde estava.
4. **Cabeçalho de efeito fixo (Motion, Opacity, Volume).** Colar esse efeito sobre o próprio clipe não muda nada (o histórico anda, mas o efeito volta igual), então o passo 3 não diz qual foi. O painel põe um **keyframe marcador** temporário (`probeMark` no ExtendScript) num tempo livre, em todas as propriedades animadas, e manda **Edit › Paste** de novo: a área de transferência ainda tem o efeito copiado sem o marcador, então as propriedades que perdem o marcador são as do efeito selecionado. Desfaz a colagem e tira os marcadores (pelo histórico, se o Premiere registrou; senão, por script) e confere que o clipe voltou exatamente ao que era. Também roda quando a versão não tem o contador do histórico e a primeira colagem não mudou nada. Um cabeçalho sem nenhuma propriedade animada é recusado (`FLUSS_SELECTION_EFFECT_NOT_ANIMATED`). Custa ~0,5 s a mais, só nesse caso.
5. Segue com a curva só nessas propriedades (Colar atributos se forem todas as animadas de Motion/Opacity/Volume; senão, Substituir). O último passo do histórico continua sendo a aplicação: um Ctrl+Z desfaz.

Custo: ~0,5 a 1,1 s a mais. Para desligar: `%APPDATA%\Fluss\settings.json` com `{ "detectSelection": false }`. O item Window › Effect Controls é procurado pelo texto no menu (inglês, português e outros idiomas); os de Copy, Paste e Undo são os ids padrão do Windows.

**Sem seleção no Effect Controls, o painel não aplica nada** e avisa ("Selecione no Effect Controls os keyframes que vão receber a curva."). A curva vai só no que está selecionado.

**Visual:** minimalista, paleta neutra Grafite (cinza levemente frio). As cores ficam em variáveis no `ui/curves.css` (o gráfico também lê de lá); há duas alternativas prontas, `data-theme="carvao"` e `data-theme="areia"` no `<html>`.

**O painel mostra só o que se usa:** botões da curva, editor, prévia, Aplicar e biblioteca. Não há descrição do clipe, dicas nem mensagens de sucesso ou de tempo; só erros curtos aparecem. Os tempos de cada aplicação continuam no registro (`%APPDATA%\Fluss\measurements\apply-timings.json`).

- **Atenção à seleção antiga:** a seleção de keyframes do Effect Controls continua valendo enquanto o clipe for o mesmo, mesmo depois de clicar em outro efeito ou de reselecionar o clipe. Se keyframes do Transform ficaram selecionados (em azul) e você clica só no cabeçalho do Basic 3D, quem recebe a curva é o Transform, como no Copiar do próprio Premiere. Clique nos keyframes ou no nome da propriedade certa antes de aplicar.
- Com todas as propriedades animadas selecionadas, Motion/Opacity/Volume seguem pelo Colar atributos. Com só parte delas, o clipe vai pelo modo Substituir, inclusive num clipe só de áudio: o Colar atributos colaria o efeito inteiro, e as alças das outras propriedades não podem ser lidas por script.
- O registro de tempos (`apply-timings.json`) guarda o que a detecção achou (`detected`, `detectedProperties`, só nomes de propriedades) para entender uma aplicação depois.
- Diagnóstico: `FlussHost.detectSelection()` roda só a detecção (copia, cola, desfaz) e diz o que achou, sem aplicar curva.
- Com `{ "detectSelection": false }` no `settings.json`, a detecção fica desligada e todas as propriedades animadas recebem a curva.
- Testado no Premiere 26.5.3 (04/12/2026), clipe com Position e Scale animados: com o cabeçalho Motion selecionado, Position e Scale receberam a curva (Colar atributos, 5,3 s) e nenhum marcador sobrou; um Ctrl+Z voltou a curva anterior. Até a 0.5.2, o cabeçalho Motion era recusado como "nada selecionado".
- Testado no Premiere 26 (02/12/2026), clipe com Basic 3D (Swivel, Tilt) e Transform (Position, Scale, Opacity): com Position selecionada, só Position mudou; com um keyframe do Swivel clicado, só Swivel mudou; sem nada selecionado, recusou sem mudar nada. Um Ctrl+Z voltou tudo.

## Comandos do Premiere (sem atalhos de teclado)

O painel não depende dos atalhos de quem usa: Copiar, Colar, Colar atributos, Desfazer e Window › Effect Controls são mandados como comandos de menu do Windows. Copy, Paste e Undo usam os ids padrão do Windows; Colar atributos e Effect Controls são procurados pelo texto no menu (vários idiomas), porque o id deles muda de uma sessão para outra. A única tecla é o Enter que confirma o diálogo do Colar atributos. Ao abrir uma sequência por script, ela fica ativa na Timeline, e os comandos agem nela. O atalho da Timeline (Shift+3) não é usado: com a Timeline em foco, ele pula para a próxima sequência aberta.

Se no seu Premiere o Copiar não chegar à Timeline, crie `%APPDATA%\Fluss\settings.json` com o atalho que deve ser apertado antes do Copiar, no formato do Windows SendKeys:

```json
{ "timelineKey": "+3" }
```

No SendKeys, `+` é Shift, `^` é Ctrl, `%` é Alt e `{F2}` é a tecla F2.

## macOS (0.5.4)

Contribuição de um usuário de Mac da comunidade, feita sobre a 0.5.0 e integrada na 0.5.4 sem mudar o caminho do Windows. O fluxo é o mesmo; muda o ajudante e alguns cuidados:

- **Ajudante:** `cep/keys-mac.js` (JavaScript for Automation, rodado por `/usr/bin/osascript -l JavaScript`) fala o mesmo protocolo do `keys.ps1` (uma linha JSON por pedido). Os comandos são cliques nos itens de menu pela Acessibilidade (AXPress), procurados pelo texto (vários idiomas); os ids são `ax:[caminho]`, e 57634/57637/57643 (Copiar/Colar/Desfazer) e 90001 (Deselect All) são traduzidos para os itens do Mac. O Copiar é conferido pelo `changeCount` da área de transferência; o diálogo Colar atributos é achado pela lista de janelas e confirmado pelo botão OK. Precisa do Premiere liberado em Privacidade e Segurança › Acessibilidade (`FLUSS_MAC_ACCESSIBILITY`).
- **Foco:** no Mac o Colar só chega à Timeline com ela em foco. Antes de cada colagem, o painel manda `focus` (Window › Timelines › sua sequência).
- **Leitura da seleção:** logo depois do clique no painel, o primeiro Copiar/Colar no Effect Controls costuma se perder; o painel espera até 0,6 s, repete uma vez (até 3 s) e lê de novo antes de comparar. O desfazer volta até 5 passos (3 no Windows).
- **Colar atributos:** com keyframes selecionados no Effect Controls o Premiere do Mac não abre o diálogo; depois da leitura, o painel limpa a seleção (Edit › Deselect All com o Effect Controls em foco). Por isso a seleção some depois de cada aplicação. Se o diálogo não abrir por automação naquele Mac, `{ "macReplace": true }` no `settings.json` manda tudo pelo Substituir.
- **Painel:** o divisor e as alças do gráfico usam eventos de mouse (no Chromium do CEP no Mac, `pointerdown`/`pointerup` não chegam certos); o arrasto segue pela janela inteira, também no Windows.
- **Arquivos:** `~/Library/Application Support/Fluss` (registro de erros e `settings.json`); instalador `Instalar-Mac.command` copia para `~/Library/Application Support/Adobe/CEP/extensions/com.felix.fluss` e liga o `PlayerDebugMode` (CSXS 9 a 20).
- **Esperas maiores:** a troca no Substituir espera até 5 s (2,5 s no Windows).

## Diálogo Colar atributos

O painel confirma o diálogo com Enter e usa as opções que estiverem marcadas nele. No Premiere 26, elas vêm assim: Scale Attribute Times, Motion, Opacity, Time Remapping e Unassigned Masks. Como o clipe-modelo tem a mesma duração do seu clipe, escalar os tempos não muda nada. **Time Remapping e Unassigned Masks também são colados.** Se o seu clipe tiver remapeamento de tempo ou máscaras, desmarque essas opções no diálogo (Editar › Colar atributos) antes de aplicar; confira se o Premiere mantém a escolha nas próximas vezes.

## Premiere 23 a 25 (mesmo caminho do 26, sem testes)

Desde a 0.5.3 o 23, o 24 e o 25 seguem exatamente o caminho do 26: Colar atributos, Substituir quando precisa, e pré-aquecimento. Até a 0.5.1 essas versões eram recusadas; na 0.5.2, iam sempre pelo Substituir.

O que muda é só o número de versão do projeto-modelo. O Premiere recusa importar projeto gravado numa versão mais nova, e o que ele confere é o `Version` de `<Project ObjectID="1" …>` (45 no modelo, gravado no 26). Abaixo do 26, o painel grava o modelo com o número da versão de quem usa (`helper.withProjectVersion`, o mesmo que as ferramentas de "rebaixar projeto" fazem; o resto do arquivo fica igual). O número vem:

1. da exportação da sequência no modo Substituir (`exportAsProject`): é exatamente o desta versão;
2. senão, do cabeçalho do projeto aberto (`helper.fileProjectVersion` lê só os primeiros 256 KB): gravado por esta versão ou por uma anterior, então ela aceita esse número.

Sem nenhum dos dois, a aplicação vai pelo Substituir e aprende o número com a exportação. Se esta versão não aceitar o modelo regravado (importação ou conferência do clipe-modelo falham, antes de qualquer colagem), a mesma aplicação segue pelo Substituir, o modelo não é mais usado na sessão e fica no registro de erros um `FLUSS_TEMPLATE_VERSION_REJECTED` com o que o Premiere recusou. As medições levam `templateVersion`, `templateWhy` e `templateFallback`.

A leitura da seleção do Effect Controls também não depende mais só do contador do histórico (`qe.project.undoStackIndex`, sem documentação): a colagem é vista pelo contador ou pelo próprio clipe, lido antes e depois. Sem o contador, o desfazer é um passo por vez, até o clipe voltar igual. O relatório diz qual foi o caso (`detectCounter`: `mudou`, `parado` ou `ausente`).

**Nada disso foi testado num Premiere 23 a 25 de verdade** (só com o Premiere simulado dos testes). Os textos do menu (Window › Effect Controls, Paste Attributes) e o Node do CEP dessas versões podem ser diferentes; o relatório de erros mostra onde.

## Registro de erros (0.5.3)

`src/error-log.cjs`: cada Aplicar que falha (recusa ou erro, inclusive na conferência em segundo plano) vira uma linha em `%APPDATA%\Fluss\erros.jsonl`, no formato do registro do Frey (`id`, `at`, `tool: "Fluss"`, `code`, `message`, `where`, `detail`). Ficam as 300 últimas. O Frey Hub (0.1.22+) lê esse arquivo junto com o do Frey, mostra na página Erros e manda no relatório (também na edição Usuário, com chave própria).

Cada falha tem um código próprio, sempre o mesmo para o mesmo problema (nada de "falhou na etapa X"). O catálogo, com o que cada código significa, é `src/error-codes.cjs`; `tests/error-codes.test.cjs` confere que todo código usado no painel, no ExtendScript, no ajudante e nos módulos está nele e que nenhum código genérico de etapa voltou.

- **De onde vem o código.** O ExtendScript responde `{ error, code, fn, line, premiere }` (`fail(código, mensagem)` em `jsx/fluss.jsx`). O ajudante responde `{ ok:false, code, error, action }` (`Fail código mensagem` em `cep/keys.ps1`). O painel e os módulos lançam o erro com `code` e `cause`. Exemplos: `FLUSS_NO_CLIP_SELECTED`, `FLUSS_SELECTION_NOT_PASTED`, `FLUSS_HELPER_MISMATCH`, `FLUSS_COPY_HELPER_WRONG`, `FLUSS_PASTE_DIALOG_NOT_OPENED`, `FLUSS_PASTE_PARTIAL`, `FLUSS_CURVE_BACKWARDS_POSITION`.
- **Exceções sem código do Fluss** ganham um código pela origem, com a causa exata:
  - `FLUSS_SCRIPT_ERROR_IN_<FUNÇÃO>`: exceção do Premiere dentro de uma função do ExtendScript, com a linha e a mensagem original.
  - `FLUSS_AGENT_ERROR_IN_<AÇÃO>`: exceção do PowerShell no ajudante, com a linha e o tipo.
  - `FLUSS_FILE_<ERRO>`: erro de arquivo do Node (ex.: `FLUSS_FILE_EPERM`), com a operação e o nome do arquivo.
  - `FLUSS_PANEL_ERROR_IN_<ETAPA>`: bug do painel, com o tipo, a mensagem e `arquivo:linha` da pilha.
- `detail`, nesta ordem:
  1. o que o código significa (do catálogo);
  2. `causa:` (função e linha do ExtendScript, ação do ajudante, o que a conferência achou de diferente, tentativas do Copiar, histórico de desfazer...);
  3. versão do Fluss e do Premiere e o modo;
  4. `detectWhy` / `detectUndo` / `detectCounter` / `detectMenu` / `detectParts` (e, no 23 a 25, `templateVersion` / `templateWhy` / `templateFallback`) e as propriedades escolhidas;
  5. as etapas com o tempo (✗ na que falhou).
- **Privacidade:** sem nome de clipe nem de sequência. Caminhos viram só o nome do arquivo (`%APPDATA%` etc. no lugar da pasta do usuário).
- Uma falha do pré-aquecimento também é registrada (`where: "warmup"`): um aquecimento que não desfez pode deixar uma sequência "Fluss Modelo" no projeto.

## O que o painel recusa antes de mudar qualquer coisa

- Nenhum clipe, mais de um clipe ou nenhuma sequência ativa.
- Menos de 2 keyframes numa propriedade animada.
- Um Motion com estrutura diferente do modelo, por exemplo em outra versão do Premiere.
- Em Position ou Anchor Point, uma curva que volta para trás (velocidade negativa, como Back In).
- Um clipe-modelo importado que não reproduz o seu clipe.

Todas as propriedades animadas de Motion e Opacity recebem a curva escolhida, porque Colar atributos cola o efeito inteiro. Em Position e Anchor Point, a velocidade é medida ao longo do caminho, e o caminho sai em Auto Bézier, o padrão do Premiere. Com 3 ou mais keyframes, um caminho ajustado à mão volta ao Auto Bézier, e o painel avisa antes.

## Instalar (modo de desenvolvimento)

Com o Premiere fechado:

```powershell
.\install-cep.ps1
```

Depois abra o Premiere em **Janela › Extensões › Fluss**. Depois de atualizar os arquivos, o botão **↻** do painel recarrega tudo sem reiniciar o Premiere. Para remover, use `.\install-cep.ps1 -Remove`.

## Distribuir

```powershell
.\tools\package.ps1
```

Gera `dist\Fluss-<versão>.zip` só com o que o painel usa (sem testes, ferramentas, cópias do modelo nem `.debug`), com `Instalar.cmd`, `Remover.cmd`, `Instalar-Mac.command`, `Remover-Mac.command` e um `LEIA-ME.txt`. O zip é gravado pelo `tools/zip-package.py` (Python), para os `.command` irem executáveis; sem Python, vai pelo `tar.exe`. O instalador copia o painel para `%APPDATA%\Adobe\CEP\extensions\com.felix.fluss`, liga o `PlayerDebugMode` (CSXS 9 a 20, porque o painel não é assinado) e recusa se o Premiere estiver aberto. Com um certificado e o `ZXPSignCmd.exe` da Adobe, `.\tools\package.ps1 -Sign -Cert arquivo.p12 -Password …` também gera o `.zxp` assinado.

## Arquivos

| Caminho | Papel |
| --- | --- |
| `CSXS/manifest.xml` | Painel `com.felix.fluss` |
| `ui/` | Janela: curva, gráfico de velocidade, porcentagens, curvas prontas, favoritos e prévia. Também abre no navegador, sem o Premiere |
| `cep/host.js` | Fluxo do Aplicar |
| `cep/keys.ps1` | Comandos de menu do Premiere (Copiar, Colar, Colar atributos, Desfazer, Effect Controls), com as conferências |
| `cep/keys-mac.js` | O mesmo no Mac, pela Acessibilidade (contribuição da comunidade) |
| `jsx/fluss.jsx` | ExtendScript: ler o clipe, importar a sequência auxiliar e selecionar clipes |
| `src/helper-project.cjs` | Grava a curva no clipe-modelo (`.prproj`) |
| `src/error-codes.cjs` | Catálogo dos códigos de erro (o que cada um significa) |
| `src/error-log.cjs` | Registro de erros para o relatório do Frey Hub |
| `src/target-plan.cjs` | Leitura do clipe → pedido, recusas e conferências (Colar atributos e Substituir) |
| `src/overwrite-project.cjs` | Substituir: monta a fonte a partir da sequência exportada, com a curva |
| `src/curve.js`, `src/preset-builder.cjs` | Matemática da curva e formato dos keyframes do Premiere |
| `tools/` | Pacote de distribuição (`package.ps1`, `instalar-usuario.ps1`, `instalar-mac.command`, `zip-package.py`), modelos de efeito, extrator e gerador dos presets de teste |
| `tests/` | `node --test tests/*.test.cjs` (testes incluindo os fluxos do Aplicar e do Substituir com o Premiere simulado; `tests/fixtures/` tem uma sequência exportada pelo Premiere 26) |
| `tools/cep-eval.cjs`, `.debug` | Desenvolvimento: executa ExtendScript no painel aberto pela porta de depuração 8099 (crie o `.debug` só no seu PC; ele fica fora do Git e do pacote). |
| `tools/limpar-caminhos.cjs` | Tira de um `.prproj` os caminhos do PC onde ele foi salvo |

## Testado no Premiere 26 (01/12/2026)

- Scale, Position e Opacity, juntas ou separadas: curva aplicada, caminho de Position reto, Blend Mode mantido.
- Um Ctrl+Z desfaz a colagem inteira, e um Redo a restaura.
- Taxas de quadros (02/12/2026): 23,976, 24, 25, 29,97, 30, 50, 59,94 e 60 fps, pelo Colar atributos e pelo Substituir. Em todas, os keyframes ficaram nos mesmos quadros, a curva com o valor exato, e o Ctrl+Z voltou tudo.

## Desempenho

Medido no Premiere 26 com `tools/cep-eval.cjs`:

| Operação | Tempo |
| --- | --- |
| `importSequences` de um arquivo **novo** | ~3,4 s |
| `importSequences` de um arquivo **já importado** na sessão, mesmo com conteúdo novo | 40–60 ms (picos de ~0,9 s) |
| Trocar a sequência ativa (`openSequence` ou `activeSequence`) | 0,3–0,7 s |
| Diálogo Colar atributos | ~0,3 s |
| `getValue` de uma propriedade | ~11 ms |

Por isso o clipe-modelo é gravado **sempre no mesmo arquivo** (`%APPDATA%\Fluss\helpers\Fluss_Modelo_atual.prproj`): só a primeira aplicação da sessão paga a abertura do projeto pelo Premiere. As seguintes levavam ~1,9–2,8 s até a curva estar colada, antes da detecção da seleção (tempos atuais abaixo).

**Pré-aquecimento (ligado por padrão).** A primeira importação de cada arquivo auxiliar na sessão trava o Premiere por ~3,4 s (5 s na primeira da sessão); as seguintes, ~150 ms. Medido em 08/12/2026 (Premiere 26.5.3): o tempo é o mesmo com o modelo, com 1 s de silêncio no lugar do áudio de 19 MB ou com uma sequência exportada de outro projeto. É um custo fixo por caminho, e o que dá para escolher é **quando** ele acontece.

O painel importa no **próprio projeto** o arquivo que a aplicação vai usar e desfaz na mesma chamada pelo QE (`qe.project.undo()`). Depois confere que o histórico, as sequências e os itens da raiz voltaram ao que eram e que a sequência ativa é a mesma. Não troca de projeto nem de sequência, e nada fica no projeto. Primeiro o do Colar atributos, depois o do Substituir. Não depende de clipe selecionado.

**Quando** (`src/warm-schedule.cjs`, desde a 0.5.5): numa pausa de quem usa. A cada 1,5 s, enquanto falta aquecer, o painel lê o projeto aberto e a posição da agulha (`Fluss.poll`) e, se o resto deixa, pergunta ao ajudante de menus há quanto tempo não há teclado nem mouse no computador (`GetLastInputInfo` no Windows, `CGEventSourceSecondsSinceLastEventType` no Mac). Aquece quando:
- o projeto está aberto há pelo menos 15 s e o Premiere responde rápido (menos de 250 ms) há 6 s;
- alguém usou o Premiere depois que o projeto apareceu (enquanto um projeto abre, quem usa costuma só esperar);
- não há teclado nem mouse há 3 s;
- a agulha não andou nos últimos 5 s (reproduzindo, mesmo em loop, não aquece);
- um arquivo por pausa: o segundo só depois de alguém usar de novo e parar.

Até a 0.5.4 o aquecimento rodava quando o mouse entrava no painel, e a trava caía justo quando a pessoa ia usar o painel (e, com um clique logo em seguida no Aplicar, a espera era a mesma). O hover só vale agora se o tempo sem uso não puder ser medido (ajudante sem a medição). Regras que continuam:
- Só arquivos pequenos feitos do projeto-modelo, nunca a cópia da sua sequência.
- Se algo falhar, não tenta de novo na sessão.
- Um Aplicar durante o aquecimento espera ele terminar.

Tempos ajustáveis no `settings.json`: `warmupStableMs`, `warmupIdleMs`, `warmupResponsiveMs`. Efeitos colaterais: o Premiere marca o projeto como modificado (*) e fica um Refazer no histórico até a próxima ação. Para desligar, `{ "warmup": false }` no `settings.json`. A primeira versão (02/12/2026) importava num projeto temporário e foi abandonada: trocava o projeto visível, um clique no Aplicar se perdia e o projeto aparecia nos Recentes.

**Substituir depois de uma importação vazia.** Quando o Premiere devolve vazio a importação do arquivo de sempre (relatórios de 05/12), a cópia vai para um arquivo novo com id novo e a sessão segue nesse arquivo, com um id novo a cada aplicação. Até a 0.5.4 era um arquivo novo a cada aplicação, e cada uma pagava os ~3,4 s da primeira importação; reimportar o mesmo caminho com conteúdo e id novos leva ~150 ms (medido em 08/12/2026, sem nenhuma importação vazia em 9 seguidas). Se voltar vazio de novo, outro arquivo novo.

**Tempos depois da otimização** (02/12/2026, projeto de teste, cache quente):

| Etapa | Tempo |
| --- | --- |
| Ler o clipe | 0,13–0,20 s |
| Detectar a seleção do Effect Controls | 0,9–1,1 s (antes ~1,3 s) |
| Importar a auxiliar e abrir a aba dela | 1,5–1,8 s (abrir ~0,6–0,9 s; o Premiere digerindo a importação ~0,3 s) |
| Apagar a auxiliar e voltar à sua sequência | 1,1–1,5 s |
| Colar | 0,4–0,5 s |
| Conferência em segundo plano | 0,3–0,75 s |

Do clique até a curva colada: ~4,3 s pelo Colar atributos (Opacity) e ~4,5–5,3 s pelo Substituir (Basic 3D). O que sobra é quase todo redesenho da timeline e dos painéis pelo Premiere.

Às vezes a importação pelo cache volta sem nenhuma sequência em ~350 ms. Em importações seguidas, a cada 1 a 2 s, isso aconteceu de 1 em 4 a 1 em 12 vezes; nas aplicações reais registradas, não apareceu. Quando acontece, o painel importa de novo na mesma chamada. Essa segunda importação recarrega o arquivo inteiro (~3 s) e aparece como `importRetry` nos passos da medição.

O que foi testado e descartado:
- **Montar a área de transferência:** o Premiere cola a sua cópia interna e ignora o XML `PProAE/Exchange/TrackItem`.
- **Reaproveitar um clipe-modelo com outra duração e "Scale Attribute Times":** os valores e as tangentes se ajustam, mas o ponto de entrada é arredondado pelo Premiere (~0,5 ms), e os keyframes sairiam de cima dos frames.
- **Modelo menor (sem estado de painéis, menos trilhas):** diferença dentro da variação.
- **Ativar a auxiliar com `app.project.activeSequence =`** (70 ms contra ~850 ms do `openSequence`): o Premiere cria a aba mas não a traz para a frente, e o Copiar pega a timeline visível.
- **Apagar a auxiliar antes ou depois:** mesmo tempo (o redesenho só muda de etapa); ficou o "logo depois do Copiar" porque não deixa aba nem sequência no projeto.

## Medição do Aplicar

A versão de diagnóstico mede leitura, planejamento, leitura do modelo, montagem, gravação, importação/preparação, conferência da origem, Copiar, retorno ao alvo, Colar atributos e conferências finais. A ordem das operações e as esperas do ajudante de teclado permanecem as mesmas.

O painel mostra os tempos no fim e guarda as últimas 40 medições em `%APPDATA%\Fluss\measurements\apply-timings.json`, sem nomes de clipes, sequências ou caminhos de projetos. O custo de registrar a medição é mostrado separadamente do tempo do fluxo. Nos atalhos, a resposta já existente do ajudante permite comparar tempo dentro dele e tempo de ida e volta. Importar/preparar continua uma etapa agrupada: inclui limpeza, importação, ajuste de duração e seleção.

Para resumir as medições reais: `node tools/summarize-apply-timings.cjs`. Use `--json` para saída estruturada. Faça as aplicações em um projeto descartável, separadas pelo término da operação e alguns segundos entre cliques. Os testes por simulação não fornecem tempos do Premiere.
