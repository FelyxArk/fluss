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

**Automático, pela seleção do Effect Controls.** Selecione no Effect Controls a propriedade (clique no nome dela, que seleciona os keyframes dela) ou alguns keyframes, e clique em Aplicar: só essa(s) propriedade(s) recebem a curva; as outras ficam **exatamente como estão**, com as curvas que já tinham. Selecionando um efeito inteiro (ex.: o cabeçalho Transform), todas as propriedades animadas dele recebem a curva.

Como o painel descobre a seleção (o ExtendScript não informa: propriedades e keyframes não têm "selecionado", e a exportação não guarda a seleção):
1. Põe a agulha dentro do clipe, num tempo sem keyframe.
2. Manda, por comando do menu do Windows (não depende do painel com o teclado nem dos seus atalhos), **Window › Effect Controls**, **Edit › Copy** e **Edit › Paste**: o Premiere cola a seleção de volta no mesmo clipe.
3. Vê por script o que mudou (keyframes a mais numa propriedade, ou um efeito a mais) e **desfaz** (Edit › Undo), conferindo que o clipe voltou exatamente ao que era; se não voltar, para tudo e avisa. A agulha volta para onde estava.
4. Segue com a curva só nessas propriedades (modo Substituir). O último passo do histórico continua sendo a aplicação: um Ctrl+Z desfaz.

Custo: ~0,5 a 1,1 s a mais. Para desligar: `%APPDATA%\Fluss\settings.json` com `{ "detectSelection": false }`. O item Window › Effect Controls é procurado pelo texto no menu (inglês, português e outros idiomas); os de Copy, Paste e Undo são os ids padrão do Windows.

**Sem seleção no Effect Controls, o painel não aplica nada** e avisa ("Selecione no Effect Controls os keyframes que vão receber a curva."). A curva vai só no que está selecionado.

**Visual:** minimalista, paleta neutra Grafite (cinza levemente frio). As cores ficam em variáveis no `ui/curves.css` (o gráfico também lê de lá); há duas alternativas prontas, `data-theme="carvao"` e `data-theme="areia"` no `<html>`.

**O painel mostra só o que se usa:** botões da curva, editor, prévia, Aplicar e biblioteca. Não há descrição do clipe, dicas nem mensagens de sucesso ou de tempo; só erros curtos aparecem. Os tempos de cada aplicação continuam no registro (`%APPDATA%\Fluss\measurements\apply-timings.json`).

- **Atenção à seleção antiga:** a seleção de keyframes do Effect Controls continua valendo enquanto o clipe for o mesmo, mesmo depois de clicar em outro efeito ou de reselecionar o clipe. Se keyframes do Transform ficaram selecionados (em azul) e você clica só no cabeçalho do Basic 3D, quem recebe a curva é o Transform, como no Copiar do próprio Premiere. Clique nos keyframes ou no nome da propriedade certa antes de aplicar.
- Com todas as propriedades animadas selecionadas, Motion/Opacity/Volume seguem pelo Colar atributos. Com só parte delas, o clipe vai pelo modo Substituir, inclusive num clipe só de áudio: o Colar atributos colaria o efeito inteiro, e as alças das outras propriedades não podem ser lidas por script.
- O registro de tempos (`apply-timings.json`) guarda o que a detecção achou (`detected`, `detectedProperties`, só nomes de propriedades) para entender uma aplicação depois.
- Diagnóstico: `FlussHost.detectSelection()` roda só a detecção (copia, cola, desfaz) e diz o que achou, sem aplicar curva.
- Com `{ "detectSelection": false }` no `settings.json`, a detecção fica desligada e todas as propriedades animadas recebem a curva.
- Testado no Premiere 26 (02/12/2026), clipe com Basic 3D (Swivel, Tilt) e Transform (Position, Scale, Opacity): com Position selecionada, só Position mudou; com um keyframe do Swivel clicado, só Swivel mudou; sem nada selecionado, recusou sem mudar nada. Um Ctrl+Z voltou tudo.

## Comandos do Premiere (sem atalhos de teclado)

O painel não depende dos atalhos de quem usa: Copiar, Colar, Colar atributos, Desfazer e Window › Effect Controls são mandados como comandos de menu do Windows. Copy, Paste e Undo usam os ids padrão do Windows; Colar atributos e Effect Controls são procurados pelo texto no menu (vários idiomas), porque o id deles muda de uma sessão para outra. A única tecla é o Enter que confirma o diálogo do Colar atributos. Ao abrir uma sequência por script, ela fica ativa na Timeline, e os comandos agem nela. O atalho da Timeline (Shift+3) não é usado: com a Timeline em foco, ele pula para a próxima sequência aberta.

Se no seu Premiere o Copiar não chegar à Timeline, crie `%APPDATA%\Fluss\settings.json` com o atalho que deve ser apertado antes do Copiar, no formato do Windows SendKeys:

```json
{ "timelineKey": "+3" }
```

No SendKeys, `+` é Shift, `^` é Ctrl, `%` é Alt e `{F2}` é a tecla F2.

## Diálogo Colar atributos

O painel confirma o diálogo com Enter e usa as opções que estiverem marcadas nele. No Premiere 26, elas vêm assim: Scale Attribute Times, Motion, Opacity, Time Remapping e Unassigned Masks. Como o clipe-modelo tem a mesma duração do seu clipe, escalar os tempos não muda nada. **Time Remapping e Unassigned Masks também são colados.** Se o seu clipe tiver remapeamento de tempo ou máscaras, desmarque essas opções no diálogo (Editar › Colar atributos) antes de aplicar; confira se o Premiere mantém a escolha nas próximas vezes.

## Premiere 23 a 25 (sem testes)

O projeto-modelo foi gravado no Premiere 26, e uma versão anterior não importa projeto de versão mais nova. Por isso, no 23, 24 e 25, toda aplicação vai pelo Substituir, que parte da exportação da própria sequência (`exportAsProject`, na versão de quem usa), e o pré-aquecimento não roda (ele importa o modelo). Até a 0.5.1 essas versões eram recusadas. **Nada foi testado nelas**: o formato dos keyframes no `.prproj`, os textos do menu (Window › Effect Controls, Paste Attributes) e o Node do CEP dessas versões podem ser diferentes.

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

Gera `dist\Fluss-<versão>.zip` só com o que o painel usa (sem testes, ferramentas, cópias do modelo nem `.debug`), com `Instalar.cmd`, `Remover.cmd` e um `LEIA-ME.txt`. O instalador copia o painel para `%APPDATA%\Adobe\CEP\extensions\com.felix.fluss`, liga o `PlayerDebugMode` (CSXS 9 a 20, porque o painel não é assinado) e recusa se o Premiere estiver aberto. Com um certificado e o `ZXPSignCmd.exe` da Adobe, `.\tools\package.ps1 -Sign -Cert arquivo.p12 -Password …` também gera o `.zxp` assinado.

## Arquivos

| Caminho | Papel |
| --- | --- |
| `CSXS/manifest.xml` | Painel `com.felix.fluss` |
| `ui/` | Janela: curva, gráfico de velocidade, porcentagens, curvas prontas, favoritos e prévia. Também abre no navegador, sem o Premiere |
| `cep/host.js` | Fluxo do Aplicar |
| `cep/keys.ps1` | Comandos de menu do Premiere (Copiar, Colar, Colar atributos, Desfazer, Effect Controls), com as conferências |
| `jsx/fluss.jsx` | ExtendScript: ler o clipe, importar a sequência auxiliar e selecionar clipes |
| `src/helper-project.cjs` | Grava a curva no clipe-modelo (`.prproj`) |
| `src/target-plan.cjs` | Leitura do clipe → pedido, recusas e conferências (Colar atributos e Substituir) |
| `src/overwrite-project.cjs` | Substituir: monta a fonte a partir da sequência exportada, com a curva |
| `src/curve.js`, `src/preset-builder.cjs` | Matemática da curva e formato dos keyframes do Premiere |
| `tools/` | Pacote de distribuição (`package.ps1`, `instalar-usuario.ps1`), modelos de efeito, extrator e gerador dos presets de teste |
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

**Pré-aquecimento (ligado por padrão).** A primeira importação de cada arquivo auxiliar na sessão custa 3–5 s; as seguintes, ~150 ms. Quando o mouse entra no painel, com um projeto aberto há pelo menos 15 s e um clipe selecionado, o painel importa no **próprio projeto** o arquivo que a próxima aplicação vai usar (Colar atributos ou Substituir, pelo clipe selecionado) e desfaz na mesma chamada pelo QE (`qe.project.undo()`). Depois confere que o histórico, as sequências e os itens da raiz voltaram ao que eram e que a sequência ativa é a mesma. Não troca de projeto nem de sequência, e nada fica no projeto. No hover seguinte aquece o outro arquivo (uma seleção parcial no Effect Controls também vai pelo Substituir). Regras:
- Só arquivos pequenos feitos do projeto-modelo, nunca a cópia da sua sequência.
- No máximo uma tentativa a cada 3 s.
- Se algo falhar, não tenta de novo na sessão.
- Um Aplicar durante o aquecimento espera ele terminar.

Efeitos colaterais: o Premiere marca o projeto como modificado (*) e fica um Refazer no histórico até a próxima ação. Para desligar, `{ "warmup": false }` no `settings.json`. A primeira versão (02/12/2026) importava num projeto temporário e foi abandonada: trocava o projeto visível, um clique no Aplicar se perdia e o projeto aparecia nos Recentes.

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
