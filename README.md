# Fluss

**Curvas Bézier de verdade nos keyframes do Premiere Pro.** Fluss é um painel (extensão CEP) para o Premiere Pro que edita a aceleração entre keyframes como num editor de gráficos: você puxa as alças, vê o movimento antes, e a curva entra **exatamente** como foi desenhada, com as alças nativas do Premiere.

*English summary at the end.*

## O que ele faz

- Editor de curva com as alças de saída e de chegada (arraste ou digite a influência em %), gráfico de velocidade e prévia em loop.
- Curvas prontas (Suave, Acelera, Desacelera, Back Out…) e as suas curvas salvas.
- Aplica a curva nos keyframes que você já criou, em **Motion** (Position, Scale, Rotation, Anchor Point, Crop), **Opacity**, **Volume** do áudio (estéreo) e efeitos nativos animados (Transform, Basic 3D e outros).
- A curva vai **só nas propriedades selecionadas no Effect Controls**. As outras ficam exatamente como estavam.
- **Um Ctrl+Z** desfaz a aplicação inteira.

## Requisitos

- Windows.
- Premiere Pro 2026 (versão 26) ou mais novo: é onde o Fluss foi testado.
- Premiere Pro 2023, 2024 e 2025 (versões 23 a 25): **liberado, mas sem testes feitos**. Nessas versões toda aplicação vai pelo modo Substituir (veja [Como funciona](#como-funciona)). Se algo der errado, abra uma [issue](../../issues) dizendo a versão do Premiere.

## Instalar

**Pelo Frey Hub:** abra o Frey Hub, vá em **Premiere Pro › Fluss** e clique em **Instalar**.

**À mão:**
1. Baixe o `Fluss-<versão>.zip` em [Releases](../../releases/latest) e extraia.
2. Feche o Premiere.
3. Clique duas vezes em `Instalar.cmd`.
4. Abra o Premiere: **Janela › Extensões › Fluss**.

Para remover, feche o Premiere e clique duas vezes em `Remover.cmd`. O painel não é assinado: o instalador liga o `PlayerDebugMode` do CEP para o Premiere carregá-lo.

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
| `cep/` | O fluxo do Aplicar (`host.js`) e os comandos de menu do Premiere (`keys.ps1`) |
| `jsx/` | ExtendScript: ler o clipe, importar, apagar e selecionar |
| `src/` | Matemática da curva, gravação no `.prproj`, planejamento e conferências |
| `template/` | O projeto-modelo, o arquivo de silêncio do áudio e os modelos de efeito (`efeitos/`) |
| `tools/` | Pacote, instalador, limpeza de caminhos e ferramentas de medição |
| `tests/` | Testes com o Premiere simulado |

## Licença e créditos

O Fluss foi criado por **Felix ([FelyxArk](https://github.com/FelyxArk))** e é distribuído sob a [licença Apache 2.0](LICENSE).

Você pode usar, estudar, modificar e publicar outras versões do Fluss, inclusive com outro nome, **desde que dê os devidos créditos**:
- mantenha o arquivo [NOTICE](NOTICE) e a licença na sua versão;
- diga, na descrição ou na tela "sobre" da sua versão, que ela é baseada no Fluss, de Felix (FelyxArk), com o link deste repositório;
- indique o que você mudou.

---

## English summary

**Fluss** is a CEP panel for Adobe Premiere Pro (Windows; tested on version 2026 and newer; 2023–2025 are allowed but untested) that applies true Bézier easing curves to existing keyframes. You draw the curve in a graph editor, select the keyframes or properties in Effect Controls, and click Apply. Fluss writes the curve into a small helper project, imports it, verifies it, and pastes the attributes onto your clip, so the native Premiere handles end up exactly as drawn. One Ctrl+Z undoes it. Install it from Frey Hub or from the [Releases](../../releases/latest) zip (`Instalar.cmd`).

Created by Felix ([FelyxArk](https://github.com/FelyxArk)). Licensed under [Apache 2.0](LICENSE): you may use, modify and publish your own versions, as long as you give credit, keep the [NOTICE](NOTICE) file, and state that your version is based on Fluss by Felix (FelyxArk).
