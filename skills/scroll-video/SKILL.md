---
name: scroll-video
description: "Vídeo que anda conforme a pessoa rola a página: produto girando, peça sendo impressa, drone chegando na praia, tour de um espaço. Converte o vídeo (computador, celular e capas), monta a seção com motor próprio sem dependências e testa. AVALIE em todo site ou landing page nova do Ângelo, sem esperar pedido, junto com cara-propria e frontend-design, e use quando existir vídeo próprio, do cliente ou licenciado em tomada contínua. Use também quando ele disser 'vídeo no scroll', 'vídeo que anda com a rolagem', 'estilo Apple', 'peça girando no site', digitar /scroll-video ou mandar um vídeo para virar página. Não serve para página de serviço rápido (links, pedido, calculadora, painel) nem para vídeo com cortes."
---

# scroll-video

O vídeo fica no lugar e a rolagem escolhe o quadro. O MP4 é codificado com um quadro-chave a cada 8,
então a troca é imediata. Roda no Mac e no Windows: só Node e ffmpeg.

`<skill>` é a pasta deste arquivo (`~/.claude/skills/scroll-video`; no Windows,
`%USERPROFILE%\.claude\skills\scroll-video`).

## Regras do Ângelo (valem acima de tudo)

1. **Avalie sempre, use quando couber.** Em todo site novo, diga em uma linha se cabe e por quê. Cabe quando
   ver a coisa em movimento convence mais que uma foto. No máximo **uma seção por página**.
2. **De onde vem o vídeo:** dele, do cliente (com autorização de quem aparece) ou licenciado, com o ok dele.
   Nunca baixe de banco de vídeo driblando bloqueio. Sem vídeo, siga com foto e diga qual gravação resolveria.
   Gerar por IA (Higgsfield, Magnific) só com o "pode" dele: aprovar em 480p e subir com `upscale-video`.
3. **Identidade aprovada manda.** Esta skill só resolve o movimento: cor, letra e composição vêm da identidade
   do projeto ou da `cara-propria`. Site no ar: propor na prévia, não aplicar.
4. **Conteúdo não depende do vídeo.** Todo texto e botão existe no HTML e é lido com o vídeo parado.
5. **Peso:** 720p e até 3 MB por arquivo. Mais que isso, só com motivo.
6. **Prévia aberta para ele antes de publicar**, e revisão do Codex no código.

## 1. O vídeo

Bom: uma tomada só, câmera andando devagar e sem parar, 6 a 10 segundos, 1080p ou mais, assunto no centro
(o celular corta as laterais), sem texto, logo ou música. Peça o arquivo original (Drive ou cabo, não
WhatsApp). Vídeo com cortes ou parado fica estranho: avise.

Antes de aceitar, olhe uma folha de quadros (`transcrever-video` gera) e escolha o trecho.
Dado de cliente aparecendo no vídeo: censure antes.

## 2. Converter

```bash
node "<skill>/engine/make-video.mjs" entrada.mp4 pagina/media/hero.mp4
#    <entrada> <saida.mp4> [largura=1280] [fps=30] [crf=auto] [inicio=0] [fim=] [--mobile crop|fit]
```

Gera `hero.mp4`, `hero-m.mp4` (celular, recorte vertical) e as capas `hero.jpg` e `hero-m.jpg`, e imprime o
`data-length`. Se passar de 3 MB ele avisa: corte o trecho ou baixe o fps. Se o assunto sai do centro no
celular, use `--mobile fit`. Sem ffmpeg: `brew install ffmpeg` (Mac) ou `winget install Gyan.FFmpeg` (Windows).

Vários vídeos em um filme contínuo, sem corte seco:

```bash
node "<skill>/engine/make-film.mjs" filme.mp4 4.8 0.8 none "a.mp4!r" "b.mp4@6-16" c.mp4
#    <saida> <segundos por trecho> <dissolve> <none|graphite|warm|cool> trechos: arquivo[@início-fim][!r = ao contrário]
```

Ele imprime o trecho 0–1 de cada capítulo (use em `data-from`/`data-to`). Depois passe o filme no `make-video.mjs`.
Use sempre aspas duplas: o Windows não entende as simples.

## 3. Montar

Copie `scroll-video.js` e `scroll-video.css` para o projeto, seguindo a regra de nome e cache do site.

```html
<link rel="stylesheet" href="scroll-video.css">
<section class="sv" data-src="media/hero.mp4" data-src-mobile="media/hero-m.mp4"
         data-poster="media/hero.jpg" data-poster-mobile="media/hero-m.jpg" data-length="300">
  <div class="sv-sticky">
    <picture class="sv-poster">
      <source media="(orientation: portrait) and (max-width: 900px)" srcset="media/hero-m.jpg">
      <img src="media/hero.jpg" alt="" loading="lazy">
    </picture>
    <div class="sv-step" data-from="-0.01" data-to="0.45">Primeiro texto</div>
    <div class="sv-step" data-from="0.5" data-to="1">Segundo texto</div>
  </div>
</section>
<script src="scroll-video.js" defer></script>
```

- Na primeira tela da página, tire o `loading="lazy"` da capa.
- **CSS que sobrepõe textos fica sob `.sv-pinned`** (ex.: `.sv-pinned .sv-step { position: absolute; }`). Fora
  dele os textos ficam em fluxo normal, um embaixo do outro, e é assim que aparecem no celular e parados.
- **Celular:** a seção não prende a tela; o vídeo avança enquanto ela passa. Prender só com `data-pin-mobile`
  e motivo. "Celular" é até 900px de largura ou aparelho de toque deitado.
- `data-length` (em vh) é a velocidade: maior = mais devagar. `data-speed="1"` calcula sozinho.
- Case cada texto com o que aparece no quadro. Deixe uns 0,04 de folga entre um e outro.
- Texto sobre vídeo precisa de fundo que garanta contraste de 4,5:1 em **todos** os quadros do trecho.
- Classes: `.sv-on` (ligado), `.sv-pinned` (preso), `.sv-static` (parado), `.is-failed` (falhou).
  `--p` e `--load` ficam no `<section>`; o evento `sv:progress` traz `{progress, smooth, time, duration}`.

### Vídeo como elemento do layout (o quadro muda de tamanho, posição e recorte)

Para ir além de "vídeo de fundo + texto trocando" (motor v3):
- Ponha `<div class="sv-frame">` dentro do `.sv-sticky`: o motor coloca o vídeo ali. Anime o quadro com
  `clip-path: inset(…)` (tela cheia → janela à direita → à esquerda → produto) e o vídeo com
  `transform: translate() scale()` (ponto focal e zoom). Um só `<video>`: nunca reinicia nem pisca.
- Use **um único valor** para tudo: `e.detail.smooth` do evento `sv:progress` (é o progresso que o
  vídeo está mostrando). Geometria, fundo, textos e cor da navegação = funções puras desse valor.
  Nada de transição CSS por tempo: senão o texto descola do vídeo ao rolar rápido.
- `data-timemap="0:0,0.35:0.4,0.39:0.47,0.51:0.51,…"` cria pausas (o vídeo anda devagar num trecho)
  e segura o último quadro no fim (`0.93:1,1:1`).
- Movimento reduzido, economia de dados e página sem JavaScript já mostram a versão parada (`.sv-static`),
  sem baixar o vídeo. Nela não há `sv:progress`: o layout parado precisa ficar bom só com CSS.
- Falha do vídeo: ficam a capa e os textos; o section ganha `.is-failed` e dispara `sv:error`.
- O motor já cuida de: abrir/recarregar no meio (vai direto ao quadro certo), redimensionar a
  janela e a barra do celular, sem nunca mexer na rolagem da pessoa.
- Com `.sv-frame`, a capa vai dentro dele.

## 4. Conferir antes de mostrar

Navegador **sem janela**, com `--use-mock-keychain --password-store=basic`. Confira a 1440×900 e 390×844:

- o quadro muda ao rolar e cada texto entra na hora certa;
- com movimento reduzido e sem JavaScript: capa e todos os textos, sem espaço vazio, sem baixar o vídeo;
- vídeo com nome errado: continuam a capa e os textos;
- sem rolagem horizontal e sem erro no console;
- depois, a medição da `cara-propria` e, em página pública, `cloudflare:web-perf`.

Chrome sem janela **não prova** Safari nem iPhone. Diga isso e peça para o Ângelo abrir nos dele.
Mexeu no motor ou nos scripts? Rode `node --test` dentro de `<skill>` (Node 22+, ffmpeg e Chrome).

## 5. Ao entregar

Diga o tamanho dos arquivos, de quem é o vídeo e o que falta conferir no Safari e no iPhone. A pasta `media/`
sobe junto com o HTML.

## Objetos "3D" por cima da página (vídeo com transparência)

Um objeto filmado (xícara girando, tênis no giratório, garrafa) recortado do fundo e flutuando sobre
o layout, girando conforme o scroll. O Safari não tem WebM transparente, então o formato é **MP4
empilhado**: cor em cima, máscara embaixo, montado num canvas WebGL pelo motor.

```bash
node "<skill>/engine/make-alpha.mjs" objeto.mp4 media/cup.mp4 --key warm --track --circle --disk 5 --size 900 --crop 1.12 --shadow 0 --start 10.5
#   --key green|blue|warm|brown   fundo a tirar (warm = objeto quente em fundo frio; brown = grão em fundo claro)
#   --track    segue o objeto (centro suavizado)     --clean / --erode N   tira ilhas / auréola
#   --circle --disk N   objeto redondo visto de cima: borda = círculo ajustado (contorno liso, sem alça)
#   --still t saida.png  um quadro como PNG transparente (sprites: grãos, folhas…)
```
Depois converta a capa/sprites para WebP (`cwebp -q 84 -alpha_q 92`): ~10× menor que PNG.

```html
<section class="sv" data-alpha="stacked" data-src="media/cup.mp4" data-poster="media/cup.webp" …>
  <div class="sv-sticky"> … <div class="cup"><div class="sv-frame"></div></div> … </div>
</section>
```
- Sombra: `filter: drop-shadow()` num pai que NÃO gira (sombra embutida giraria junto).
- Profundidade: tudo deriva de `e.detail.smooth` (sv:progress); camadas com z-index trocado por
  `sin(ângulo)` dão a órbita "3D". A capa transparente fica se o vídeo/WebGL falhar.
- **Confira o recorte em tamanho real** (composição sobre fundo claro E escuro) antes de montar a
  página: borda serrilhada só aparece grande. Se o chroma não separa (esmalte parecido com o fundo),
  troque a borda por geometria (`--disk`) em vez de insistir no key.

## Crédito

Adaptada de [matheusmongarde/scroll-video](https://github.com/matheusmongarde/scroll-video), MIT,
© 2026 Matheus Bueno Mongarde. O aviso de licença acompanha qualquer cópia do motor.
