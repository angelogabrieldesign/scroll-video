<p align="center"><a href="#bugs-e-prs"><img src="https://img.shields.io/badge/%F0%9F%90%9E%20Bugs%20e%20PRs-leia%20antes%20de%20abrir-ef4444?style=for-the-badge" alt="Bugs e PRs: leia antes de abrir"></a></p>

<p><img src="assets/banner.png" width="100%" alt="scroll-video: mascote laranja felpudo em forma de pedaço de filme, ao lado do nome scroll video"></p>

Uma skill para Claude Code que transforma qualquer vídeo em landing page que anda com o scroll:
tour de apartamento, carro passando, produto girando, filme em capítulos, objeto 3D flutuando por cima do layout.

- **Motor sem dependências** (`scroll-video.js`): vídeo preso na tela, o scroll define o quadro. Busca em 0–7 ms (keyframe a cada 8 quadros, arquivo inteiro na memória).
- **Conversores** com ffmpeg: computador + celular (vertical, leve) + capas, filme costurado de vários vídeos, vídeo com transparência para Safari.
- **Seis landings de exemplo** em [`demos/`](demos), com os vídeos.

> **Pedágio:** a skill é grátis. O pedágio não custa nada: é só seguir o [@mongarde no X](https://x.com/mongarde),
> onde saem as próximas ferramentas e skills.

> **Fork de Ângelo Gabriel Designer**, adaptado de [matheusmongarde/scroll-video](https://github.com/matheusmongarde/scroll-video) (MIT).
> Mudou aqui: scripts em Node (Mac e Windows), celular sem prender a tela, versão parada como padrão seguro,
> 720p com alvo de 3 MB e nenhum download de banco de vídeo. As demos continuam com o motor original.

## Exemplos

| | |
| --- | --- |
| **Casa Mirante**: tour de apartamento<br><img src="assets/previews/casa-mirante.gif" width="100%" alt="Rolando a landing Casa Mirante: o vídeo percorre a casa por dentro"> | **Rosso V8**: carro, contadores ligados ao vídeo<br><img src="assets/previews/rosso.gif" width="100%" alt="Rolando a landing Rosso: carro vermelho em movimento com velocidade em km/h"> |
| **Halekai**: casa na praia, vídeo em moldura<br><img src="assets/previews/halekai.gif" width="100%" alt="Rolando a landing Halekai: piscina com vista para o mar numa moldura à direita"> | **LUDI Logistics**: 5 vídeos costurados num filme<br><img src="assets/previews/ludi.gif" width="100%" alt="Rolando a landing LUDI: armazém, caminhão, rodovia e porto em sequência"> |
| **ORIGIN**: o vídeo muda de forma e posição no layout<br><img src="assets/previews/origin.gif" width="100%" alt="Rolando a landing ORIGIN: o vídeo encolhe, muda de lado e volta a tela cheia"> | **torra.**: xícara e grãos flutuando por cima da página<br><img src="assets/previews/torra.gif" width="100%" alt="Rolando a landing torra.: xícara girando com grãos em órbita"> |

Para ver ao vivo: `cd demos && python3 -m http.server 8787` e abra `http://127.0.0.1:8787`.

## Instalar

```sh
ln -s "$PWD/skills/scroll-video" ~/.claude/skills/scroll-video   # Windows: copie a pasta
```

Precisa de `ffmpeg` (`brew install ffmpeg`) e Node 18+ (testes: 22+). Para sprites em WebP, `cwebp` (`brew install webp`).

## Usar

No Claude Code, digite `/scroll-video` e diga o que quer ("landing de imobiliária com tour do apartamento").
A skill converte, monta a página e testa antes de entregar.

Os conversores também rodam sozinhos:

```sh
E=skills/scroll-video/engine
node $E/make-video.mjs entrada.mp4 pagina/media/hero.mp4            # computador + celular + capas
node $E/make-film.mjs filme.mp4 4.8 0.8 graphite a.mp4 "b.mp4@6-16" c.mp4  # vários vídeos → um filme
node $E/make-alpha.mjs objeto.mp4 media/obj.mp4 --key warm --track   # objeto recortado (transparência)
```

```html
<link rel="stylesheet" href="scroll-video.css">
<section class="sv" data-src="media/hero.mp4" data-poster="media/hero.jpg"
         data-src-mobile="media/hero-m.mp4" data-poster-mobile="media/hero-m.jpg" data-length="625">
  <div class="sv-sticky">
    <div class="sv-step" data-from="0" data-to="0.2">Título</div>
  </div>
</section>
<script src="scroll-video.js"></script>
```

## Editar sem gastar token: PageCraft

Depois que a página está pronta, ajustar texto, cor, fonte, espaçamento ou trocar uma imagem não
precisa passar pela IA. Abra a página no [PageCraft](https://github.com/matheusmongarde/pagecraft),
um editor visual (estilo Elementor) que roda no navegador: você edita com o mouse, de graça, e a IA só
entra quando você clica em "Pedir para a IA" num elemento (e vê só aquele elemento, ~1–3k tokens).

```sh
git clone https://github.com/matheusmongarde/pagecraft.git
cd pagecraft && node scripts/install-skill.mjs     # instala /pagecraft no Claude Code e no Codex
```

Depois, no Claude Code: `/pagecraft demos/torra/index.html` (ou a pasta da sua página).

O PageCraft também monta o efeito sozinho, sem IA: **Efeitos → Seção → Vídeo no scroll → Subir vídeo**.
Ele converte o vídeo no seu computador com a mesma receita desta skill (precisa do ffmpeg).

O manual completo (tempo não linear, vídeo como elemento do layout, movimento reduzido, falhas,
vídeo com transparência) está em [`skills/scroll-video/SKILL.md`](skills/scroll-video/SKILL.md).

## Créditos

As marcas dos exemplos são fictícias. Vídeos e fotos do [Pexels](https://www.pexels.com):
Casa Mirante 7578546, 7578552 · Rosso 32098956, 5309351 · Halekai 12109183, 20648190, 8974141 ·
LUDI 18380170, 20654636, 29928090, 4156510, 8457857 · ORIGIN 28889090, 30143569, 37754236, 4052733, 8936498 ·
torra. 4225166 (vídeo), 942733 (foto). Cada página credita os seus no rodapé.

## Licença

Código sob [MIT](LICENSE). Vídeos e fotos dos exemplos seguem a [licença do Pexels](https://www.pexels.com/license/).

Mascote feito com [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) (MIT), material `fluffy`;
a definição está em [`assets/scrolly.json`](assets/scrolly.json).

## Bugs e PRs

**Este projeto é de vocês.** O código está inteiro aqui, de graça. Baixe, modifique, adapte para o seu cliente, venda, monte sua empresa em cima dele e vá ganhar dinheiro. Sério, fique à vontade: foi para isso que ele foi aberto.

**Não aceitamos Pull Requests.** 🙏 Não é falta de humildade: PR foge do escopo do projeto e atrapalha o desenvolvimento local. Quer algo diferente? Faça um fork e deixe do seu jeito. Os Pull Requests estão desligados neste repositório.

**Achou um bug ou um problema?** Abra uma [issue](../../issues) contando o que aconteceu e como reproduzir. A gente vai ter o maior prazer do mundo em corrigir. 💚

**Não colocamos empresas comerciais nos nossos projetos.** Todas as funções são grátis, 0800, para todo mundo. Integração, patrocínio ou serviço pago de terceiro não entra, nem por PR nem por issue.

**Bots abrindo PR e issue automática:** economizem seus tokens. Vão ser fechados sem leitura. 😄
