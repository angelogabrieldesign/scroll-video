#!/usr/bin/env node
/*
 * make-video.mjs: prepara um vídeo para scroll-video.js (modo vídeo). Só Node + ffmpeg (Mac, Windows, Linux).
 *
 * uso: node make-video.mjs <entrada> <saida.mp4> [largura=1280] [fps=30] [crf=auto] [inicio=0] [fim=] [--mobile crop|fit]
 * gera:
 *   saida.mp4     computador: lado maior até <largura> px, sem áudio, keyframe a cada 8 quadros
 *   saida.jpg     capa (1º quadro), mostrada enquanto o vídeo carrega
 *   saida-m.mp4   celular: recorte central vertical 9:16, até 720 px de largura (--mobile fit mantém o quadro inteiro)
 *   saida-m.jpg   capa do celular
 *
 * crf auto: começa em 24 e sobe até 30 se o arquivo passar de 3 MB. Com crf escolhido, ele é respeitado
 * (celular = crf + 1). Passou de 3 MB mesmo assim: avisa e segue. 1080p: largura 1920.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as c from './comum.mjs';

const USO = 'uso: node make-video.mjs <entrada> <saida.mp4> [largura=1280] [fps=30] [crf=auto] [inicio=0] [fim=] [--mobile crop|fit]';

c.principal(USO, async () => {
  const o = c.leArgumentosVideo(process.argv.slice(2), process.env);
  await c.confereFerramentas();
  const base = o.saida.replace(/\.mp4$/i, '');
  const nomes = { pc: o.saida, celular: `${base}-m.mp4`, capaPc: `${base}.jpg`, capaCelular: `${base}-m.jpg` };
  const entrada = path.resolve(o.entrada);
  c.confereEntrada(entrada, Object.values(nomes));
  const tmp = c.pastaTemporaria(path.dirname(path.resolve(o.saida)));
  const t = { pc: path.join(tmp, 'pc.mp4'), celular: path.join(tmp, 'celular.mp4'), capaPc: path.join(tmp, 'pc.jpg'), capaCelular: path.join(tmp, 'celular.jpg') };

  const converte = async (saida, celular) => {
    let crf = (o.crf ?? c.CRF_INICIAL) + (celular ? 1 : 0);
    for (;;) {
      await c.ffmpeg(c.argumentosVideo(o, entrada, saida, crf, celular));
      await c.duracao(saida);
      const bytes = fs.statSync(saida).size, novo = o.crf === null ? c.proximoCrf(crf, bytes) : null;
      if (novo === null) return { bytes, crf };
      console.log(`${celular ? 'celular' : 'computador'}: ${c.megas(bytes)} com crf ${crf}, tentando crf ${novo}`);
      crf = novo;
    }
  };
  const pc = await converte(t.pc, false), cel = await converte(t.celular, true);
  await c.ffmpeg(c.argumentosCapa(t.pc, t.capaPc));
  await c.ffmpeg(c.argumentosCapa(t.celular, t.capaCelular));
  const d = await c.duracao(t.pc);
  for (const k of Object.keys(t)) if (!fs.statSync(t[k]).size) throw new Error(`arquivo vazio: ${nomes[k]}`);
  for (const k of Object.keys(t)) fs.renameSync(t[k], nomes[k]);

  const h = c.paraHtml;
  console.log(`computador ${c.megas(pc.bytes)} (crf ${pc.crf}) · celular ${c.megas(cel.bytes)} (crf ${cel.crf}) · ${d.toFixed(2)}s`);
  console.log(`data-length="${c.dataLength(d)}"  (velocidade 1×; 2× = metade do scroll extra, 0,5× = o dobro)`);
  console.log(`data-src="${h(nomes.pc)}" data-poster="${h(nomes.capaPc)}" data-src-mobile="${h(nomes.celular)}" data-poster-mobile="${h(nomes.capaCelular)}"`);
  const pesados = [['computador', pc], ['celular', cel]].filter(([, v]) => v.bytes > c.TETO);
  if (pesados.length) {
    console.warn(`\n*** ATENÇÃO: PASSOU DE 3 MB: ${pesados.map(([n, v]) => `${n} ${c.megas(v.bytes)}`).join(', ')} ***
Para baixar o peso, nesta ordem:
  1. cortar o trecho com [inicio] [fim] (hoje são ${d.toFixed(1)} s)
  2. usar fps 24
  3. diminuir a largura (1280 → 960)${o.mobile === 'fit' ? ' ou tirar o --mobile fit' : ''}
  4. subir o crf (até 32; confira a imagem)`);
  }
});
