#!/usr/bin/env node
/*
 * make-film.mjs: costura vários trechos num filme contínuo para scroll-video (um capítulo por trecho).
 * Só Node + ffmpeg (Mac, Windows, Linux).
 *
 * uso: node make-film.mjs <saida.mp4> <seg> <fade> <cor> <trecho1> <trecho2> …      (sugestão: seg 4.8, fade 0.8)
 *   trecho = arquivo[@inicio-fim][!r]
 *     @inicio-fim  pedaço do original em segundos, com ponto decimal (padrão: inteiro)
 *     !r           toca ao contrário (drone que SOBE vira drone que DESCE)
 *   seg    duração de cada capítulo no filme (o trecho é acelerado/desacelerado para caber)
 *   fade   dissolve entre capítulos (sem corte seco: funciona rolando para frente e para trás)
 *   cor    none | graphite (frio, dessaturado, aço) | warm (dourado suave) | cool (azul limpo)
 *
 * total = N*seg − (N−1)*fade. Capítulo k começa em k*(seg−fade).
 * Saída 1920×1080 30 fps em alta qualidade, só para trabalho: passe depois pelo make-video.mjs.
 *
 * ex.: node make-film.mjs filme.mp4 4.8 0.8 graphite "drone.mp4!r" "armazem.mp4@8-18" doca.mp4
 */
import fs from 'node:fs';
import path from 'node:path';
import * as c from './comum.mjs';

const USO = 'uso: node make-film.mjs <saida.mp4> <seg> <fade> <none|graphite|warm|cool> <trecho1> <trecho2> …   trecho = "arquivo[@inicio-fim][!r]"';

c.principal(USO, async () => {
  const [saida, segTexto, fadeTexto, cor, ...textos] = process.argv.slice(2);
  if (!saida || !/\.mp4$/i.test(saida)) throw new Error('a saída precisa terminar em .mp4');
  const seg = c.numero(segTexto, 'seg', { min: 0.2 }), fade = c.numero(fadeTexto, 'fade', { min: 0 });
  if (fade >= seg) throw new Error('o fade precisa ser menor que o seg');
  if (!Object.hasOwn(c.CORES, cor)) throw new Error(`cor desconhecida: "${cor}" (use ${Object.keys(c.CORES).join(', ')})`);
  if (textos.length < 2) throw new Error('precisa de pelo menos 2 trechos');
  await c.confereFerramentas();

  const trechos = [];
  for (const texto of textos) {
    const t = c.separaTrecho(texto), arquivo = path.resolve(t.arquivo);
    c.confereEntrada(arquivo, [saida]);
    const total = await c.duracao(arquivo), inicio = t.inicio ?? 0;
    if (inicio >= total) throw new Error(`"${texto}" começa depois do fim do vídeo (${total.toFixed(1)}s)`);
    if (t.fim > total + 0.05) console.warn(`aviso: "${texto}" passa do fim do vídeo; usando até ${total.toFixed(1)}s`);
    trechos.push({ arquivo, inicio, duracao: Math.max(0.1, Math.min(t.fim ?? total, total) - inicio), contrario: t.contrario });
  }

  const parte = path.join(c.pastaTemporaria(path.dirname(path.resolve(saida))), 'filme.mp4');
  await c.ffmpeg(c.argumentosFilme({ saida: parte, seg, fade, cor, trechos }));
  const n = trechos.length, total = await c.duracao(parte), previsto = n * seg - (n - 1) * fade;
  if (Math.abs(total - previsto) > 0.5) throw new Error(`o filme saiu com ${total.toFixed(2)}s e devia ter ${previsto.toFixed(2)}s`);
  fs.renameSync(parte, saida);

  console.log(`filme: ${total.toFixed(2)}s · ${n} capítulos de ${seg}s · dissolve ${fade}s → ${saida}`);
  console.log('capítulos em progresso 0–1 (use em data-from/data-to, já sem a área do dissolve):');
  c.capitulos(n, seg, fade, total).forEach(([a, b], k) => console.log(`  ${String(k + 1).padStart(2, '0')}: ${a.toFixed(3)} – ${b.toFixed(3)}`));
});
