# Fluss

**Curvas Bézier de verdade nos keyframes do Premiere Pro.** Fluss é um painel (extensão CEP) para o Premiere Pro que edita a aceleração entre keyframes como num editor de gráficos: você puxa as alças, vê o movimento antes, e a curva entra **exatamente** como foi desenhada, com as alças nativas do Premiere.

*English summary at the end.*

## O que ele faz

- Editor de curva com as alças de saída e de chegada (arraste ou digite a influência em %), gráfico de velocidade e prévia em loop.
- Curvas prontas (Suave, Acelera, Desacelera, Back Out…) e as suas curvas salvas.
- Exporte as curvas salvas para um arquivo `.json` e importe em outro PC (ou as de outra pessoa): botões na aba **Salvas**.
- A prévia com a bolinha pode ser desligada em **Ajustes da curva › Animar**.
- A primeira aplicação da sessão já sai rápida: o Fluss se prepara numa pausa sua (alguns segundos sem mexer no computador e nada tocando no Premiere), e não mais quando o mouse entra no painel.
- Aplica a curva nos keyframes que você já criou, em **Motion** (Position, Scale, Rotation, Anchor Point, Crop), **Opacity**, **Volume** do áudio (estéreo) e efeitos nativos animados (Transform, Basic 3D e outros).
- A curva vai **só nas propriedades selecionadas no Effect Controls**. As outras ficam exatamente como estavam.
- **Um Ctrl+Z** (Cmd+Z no Mac) desfaz a aplicação inteira.

## Requisitos

- Windows ou macOS. O suporte ao Mac veio de um usuário de Mac da comunidade (veja [Licença e créditos](#licença-e-créditos)); ainda não foi testado pelo Felix num Mac.
- Premiere Pro 2025 ou mais novo.

## Instalar

**Pelo Frey Hub:** abra o Frey Hub, vá em **Premiere Pro › Fluss** e clique em **Instalar**.

**À mão:**
1. Baixe o `Fluss-<versão>.zip` em [Releases](../../releases/latest) e extraia.
2. Feche o Premiere.
3. Clique duas vezes em `Instalar.cmd`.
4. Abra o Premiere: **Janela › Extensões › Fluss**.

Para remover, feche o Premiere e clique duas vezes em `Remover.cmd`.

**No Mac:** extraia o mesmo zip, feche o Premiere e clique duas vezes em `Instalar-Mac.command` (se o macOS bloquear: botão direito › Abrir). No primeiro Aplicar, libere o Premiere em **Ajustes do Sistema › Privacidade e Segurança › Acessibilidade** e reabra o Premiere: o Fluss usa os menus do Premiere por essa permissão. Para remover, `Remover-Mac.command`. No Mac, a seleção de keyframes some depois de cada aplicação: selecione de novo antes do próximo Aplicar. O painel não é assinado: o instalador liga o `PlayerDebugMode` do CEP para o Premiere carregá-lo.

## Como usar

1. Crie os keyframes no clipe, como sempre.
2. Selecione o clipe na timeline.
3. No **Effect Controls**, selecione o que vai receber a curva: clique no nome da propriedade (seleciona os keyframes dela), em alguns keyframes ou no cabeçalho de um efeito.
4. Desenhe ou escolha a curva no Fluss e clique em **Aplicar curva**.

Sem nada selecionado no Effect Controls, o Fluss não aplica e avisa. Durante a aplicação (de 4 a 6 segundos), não use o teclado nem o mouse no Premiere.

## Como funciona

O ExtendScript (a linguagem de automação do Premiere) não consegue criar alças Bézier, mas o arquivo de projeto (`.prproj`) guarda as alças exatas. O Fluss usa isso:

1. Lê os keyframes e os valores do seu clipe.
2. Descobre o que está selecionado no Effect Controls: copia e cola a seleção no próprio clipe, vê o que mudou e desfaz.
3. Grava a curva num **clipe-modelo**, dentro de um projeto pequeno, com os mesmos tempos e valores e as alças calculadas.
4. Importa esse projeto e **confere o clipe-modelo** antes de tocar no seu. Se algo não bater, nada é colado.
5. Copia o clipe-modelo e cola no seu: **Colar atributos** para Motion, Opacity e Volume, ou **Colar por cima** (modo Substituir) quando há efeitos nativos ou só parte das propriedades. A sequência auxiliar é apagada antes da colagem, então nada fica no seu projeto.
6. Relê o seu clipe e confere que só as alças mudaram.

Todos os comandos vão pelo menu do Premiere (não dependem dos seus atalhos de teclado). Os detalhes, as medições e o que foi testado e descartado estão em [docs/TECNICO.md](docs/TECNICO.md).

## Limites

- Time Remapping: o ExtendScript não expõe os keyframes de velocidade.
- Áudio: só estéreo, até 20 minutos.
- Em Position e Anchor Point, curvas que voltam para trás (como Back In) são recusadas.
- O diálogo **Colar atributos** usa as opções marcadas nele: se o clipe tiver Time Remapping ou máscaras, desmarque essas opções lá.

## Relatório de erros

Quando o Aplicar falha, o Fluss guarda o erro em `%APPDATA%\Fluss\erros.jsonl` (no Mac, `~/Library/Application Support/Fluss/erros.jsonl`): um código próprio para cada problema (por exemplo `FLUSS_SELECTION_NOT_PASTED` ou `FLUSS_PASTE_DIALOG_NOT_OPENED`; a lista com o que cada um significa está em [`src/error-codes.cjs`](src/error-codes.cjs)), a mensagem que apareceu, a etapa que falhou, a causa técnica e o que foi feito (versões, modo, o que a leitura da seleção viu e o tempo de cada etapa). O arquivo não leva nome de clipe, de projeto nem caminho, e nada sai do computador sozinho.

Para mandar para o Felix: **Frey Hub › Erros › Enviar relatório** (Hub 0.1.22 ou mais novo). Escreva o que você estava fazendo, se ajudar.

## Desenvolvimento

```powershell
node --test tests/*.test.cjs        # testes (o Premiere é simulado)
.\install-cep.ps1                    # liga esta pasta ao Premiere (modo de desenvolvimento)
.\tools\package.ps1                  # gera dist\Fluss-<versão>.zip
```

Estrutura:

| Pasta | Conteúdo |
| --- | --- |
| `CSXS/` | Manifesto da extensão (`com.felix.fluss`) |
| `ui/` | A janela: editor de curva, gráfico, prévia e biblioteca (abre também no navegador) |
| `cep/` | O fluxo do Aplicar (`host.js`) e os comandos de menu do Premiere (`keys.ps1` no Windows, `keys-mac.js` no Mac) |
| `jsx/` | ExtendScript: ler o clipe, importar, apagar e selecionar |
| `src/` | Matemática da curva, gravação no `.prproj`, planejamento e conferências |
| `template/` | O projeto-modelo, o arquivo de silêncio do áudio e os modelos de efeito (`efeitos/`) |
| `tools/` | Pacote, instalador, limpeza de caminhos e ferramentas de medição |
| `tests/` | Testes com o Premiere simulado |

## Licença e créditos

O Fluss foi criado por **Felix ([FelyxArk](https://github.com/FelyxArk))** e é distribuído sob a [licença Apache 2.0](LICENSE).

O suporte ao macOS (o ajudante `cep/keys-mac.js`, os cuidados de foco no Mac e o instalador `Instalar-Mac.command`) foi feito por um usuário de Mac da comunidade e integrado na 0.5.4. Obrigado!

Você pode usar, estudar, modificar e publicar outras versões do Fluss, inclusive com outro nome, **desde que dê os devidos créditos**:
- mantenha o arquivo [NOTICE](NOTICE) e a licença na sua versão;
- diga, na descrição ou na tela "sobre" da sua versão, que ela é baseada no Fluss, de Felix (FelyxArk), com o link deste repositório;
- indique o que você mudou.

---

## English summary

**Fluss** is a CEP panel for Adobe Premiere Pro (Windows and macOS; tested on version 2026 and newer; 2023–2025 run the same way but are not tested yet) that applies true Bézier easing curves to existing keyframes. You draw the curve in a graph editor, select the keyframes or properties in Effect Controls, and click Apply. Fluss writes the curve into a small helper project, imports it, verifies it, and pastes the attributes onto your clip, so the native Premiere handles end up exactly as drawn. One Ctrl+Z (Cmd+Z on Mac) undoes it. Install it from Frey Hub or from the [Releases](../../releases/latest) zip (`Instalar.cmd` on Windows, `Instalar-Mac.command` on Mac; macOS support was contributed by a Mac user from the community). When Apply fails, Fluss keeps the error (a code, the step that failed and what was done, without clip names or paths) in `%APPDATA%\Fluss\erros.jsonl`; send it from Frey Hub › Erros › Enviar relatório.

Created by Felix ([FelyxArk](https://github.com/FelyxArk)). Licensed under [Apache 2.0](LICENSE): you may use, modify and publish your own versions, as long as you give credit, keep the [NOTICE](NOTICE) file, and state that your version is based on Fluss by Felix (FelyxArk).
