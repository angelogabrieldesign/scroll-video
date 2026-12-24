// Conversão de verdade, com vídeo gerado na hora, numa pasta com espaço e acento.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MOTOR = fileURLToPath(new URL('../engine/', import.meta.url));
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sv vídeo ção '));
const em = (...p) => path.join(pasta, ...p);
const roda = (cmd, args, extra = {}) => spawnSync(cmd, args, { encoding: 'utf8', cwd: pasta, ...extra });
const node = (script, args, extra) => roda(process.execPath, [path.join(MOTOR, script), ...args], extra);
const gera = (args) => { const r = roda('ffmpeg', ['-v', 'error', '-y', ...args]); assert.equal(r.status, 0, r.stderr); };
const sobras = () => fs.readdirSync(pasta, { recursive: true }).filter((n) => n.includes('.sv-tmp-'));

function examina(arquivo) {
  const j = JSON.parse(roda('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-show_entries', 'frame=pict_type,key_frame', '-select_streams', 'v:0', '-of', 'json', arquivo]).stdout);
  const audio = roda('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', arquivo]).stdout.trim();
  const v = j.streams[0], b = fs.readFileSync(arquivo);
  return { codec: v.codec_name, w: v.width, h: v.height, audio, dur: +j.format.duration, quadros: j.frames, faststart: b.indexOf('moov') < b.indexOf('mdat') };
}
function confere(arquivo, w, h) {
  const v = examina(arquivo);
  assert.deepEqual([v.codec, v.w, v.h, v.audio, v.faststart], ['h264', w, h, '', true]);
  v.quadros.forEach((q, i) => assert.equal(q.key_frame, i % 8 === 0 ? 1 : 0, `quadro ${i}`));
  assert.equal(v.quadros.filter((q) => q.pict_type === 'B').length, 0);
  return v;
}

before(() => {
  gera(['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=4', '-f', 'lavfi', '-i', 'sine=d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', em('clipe á 1@2x.mp4')]);
  gera(['-f', 'lavfi', '-i', 'testsrc2=s=607x1081:r=24:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv444p', em('ímpar em pé.mp4')]);
});
after(() => fs.rmSync(pasta, { recursive: true, force: true }));

test('make-video: 4 arquivos em 720p, keyframe a cada 8, sem B-frames, sem áudio', () => {
  const r = node('make-video.mjs', ['clipe á 1@2x.mp4', 'saída ü/hero.mp4']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(em('saída ü')).sort(), ['hero-m.jpg', 'hero-m.mp4', 'hero.jpg', 'hero.mp4']);
  const v = confere(em('saída ü', 'hero.mp4'), 1280, 720);
  assert.ok(Math.abs(v.dur - 4) < 0.05);
  confere(em('saída ü', 'hero-m.mp4'), 608, 1080);   // 9:16, lados pares
  assert.match(r.stdout, /data-length="200"/);
  assert.match(r.stdout, /data-src="saída ü\/hero\.mp4" data-poster="saída ü\/hero\.jpg" data-src-mobile="saída ü\/hero-m\.mp4"/);
  assert.doesNotMatch(r.stderr, /PASSOU/);
});

test('make-video: 1080p, crf, trecho e --mobile fit pelos argumentos', () => {
  const r = node('make-video.mjs', ['clipe á 1@2x.mp4', 'cheio.mp4', '1920', '24', '30', '1', '3', '--mobile', 'fit']);
  assert.equal(r.status, 0, r.stderr);
  const v = confere(em('cheio.mp4'), 1920, 1080);
  assert.equal(v.quadros.length, 48);
  confere(em('cheio-m.mp4'), 1280, 720);
});

test('make-video: vídeo em pé com lado ímpar', () => {
  const r = node('make-video.mjs', ['ímpar em pé.mp4', 'pe.mp4']);
  assert.equal(r.status, 0, r.stderr);
  const v = examina(em('pe.mp4'));
  assert.equal(v.h, 1080); assert.equal(v.w % 2, 0);
});

test('make-video: acima de 3 MB avisa e não falha; no automático sobe o crf sozinho', () => {
  gera(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=1.5,noise=alls=90:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', em('ruído.mp4')]);
  const r = node('make-video.mjs', ['ruído.mp4', 'pesado.mp4']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /tentando crf/);
  assert.match(r.stderr, /PASSOU DE 3 MB/);
});

test('make-video: erros saem com código diferente de zero, sem arquivo pela metade e sem tocar no que existia', () => {
  fs.writeFileSync(em('antigo.mp4'), 'antigo'); fs.writeFileSync(em('lixo.mp4'), 'isto não é vídeo');
  const casos = [
    [['lixo.mp4', 'antigo.mp4'], /parou com erro/],
    [['não existe.mp4', 'antigo.mp4'], /não achei/],
    [['clipe á 1@2x.mp4', 'antigo.mp4', '1280', '30', '', '50'], /sem vídeo dentro|parou com erro/],
    [['clipe á 1@2x.mp4', 'clipe á 1@2x.mp4'], /apagaria o original/],
  ];
  for (const [args, re] of casos) {
    const r = node('make-video.mjs', args);
    assert.notEqual(r.status, 0, args.join(' ')); assert.match(r.stderr, re);
  }
  assert.equal(fs.readFileSync(em('antigo.mp4'), 'utf8'), 'antigo');
  assert.equal(fs.existsSync(em('antigo-m.mp4')), false);
  assert.deepEqual(sobras(), []);
});

test('sem ffmpeg: diz como instalar no Mac e no Windows', () => {
  for (const [s, args] of [['make-video.mjs', ['a.mp4', 'b.mp4']], ['make-film.mjs', ['f.mp4', '2', '0.5', 'none', 'a', 'b']], ['make-alpha.mjs', ['a.mp4', 'b.mp4']]]) {
    const r = node(s, args, { env: { PATH: pasta, Path: pasta } });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /brew install ffmpeg/); assert.match(r.stderr, /winget install Gyan\.FFmpeg/);
  }
});

test('make-film: 2 trechos, um cortado e um ao contrário', () => {
  const r = node('make-film.mjs', ['filmes/filme ã.mp4', '2', '0.5', 'graphite', 'clipe á 1@2x.mp4@1-3', 'ímpar em pé.mp4!r']);
  assert.equal(r.status, 0, r.stderr);
  const v = examina(em('filmes', 'filme ã.mp4'));
  assert.deepEqual([v.codec, v.w, v.h, v.audio], ['h264', 1920, 1080, '']);
  assert.ok(Math.abs(v.dur - 3.5) < 0.1, `duração ${v.dur}`);
  assert.match(r.stdout, /01: 0\.000 – 0\.500\n\s+02: 0\.500 – 1\.000/);
  assert.deepEqual(sobras(), []);
});

test('make-film: recusa cor errada, trecho único e trecho fora do vídeo', () => {
  assert.match(node('make-film.mjs', ['f.mp4', '2', '0.5', 'clipe á 1@2x.mp4', 'a', 'b']).stderr, /cor desconhecida/);
  assert.match(node('make-film.mjs', ['f.mp4', '2', '0.5', 'none', 'a']).stderr, /2 trechos/);
  const r = node('make-film.mjs', ['f.mp4', '2', '0.5', 'none', 'clipe á 1@2x.mp4@20-30', 'ímpar em pé.mp4']);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /depois do fim/);
  assert.equal(fs.existsSync(em('f.mp4')), false);
});

test('make-alpha: vídeo empilhado, PNG nas duas ordens, vídeo de celular girado', () => {
  gera(['-f', 'lavfi', '-i', 'color=0x00ff00:s=640x480:r=30:d=1,drawbox=x=220:y=140:w=200:h=200:color=red:t=fill', '-pix_fmt', 'yuv420p', em('verde é.mp4')]);
  assert.equal(node('make-alpha.mjs', ['verde é.mp4', 'recorte/a.mp4', '--size', '320']).status, 0);
  confere(em('recorte', 'a.mp4'), 320, 640);
  gera(['-display_rotation', '90', '-i', em('verde é.mp4'), '-c', 'copy', em('girado.mp4')]);
  assert.equal(node('make-alpha.mjs', ['verde é.mp4', 'reto.png', '--still', '0.5', '--size', '320']).status, 0);
  assert.equal(node('make-alpha.mjs', ['girado.mp4', '--still', '0.5', 'girado.png', '--size', '320']).status, 0);
  const cobertura = (f) => { const b = spawnSync('ffmpeg', ['-v', 'error', '-i', em(f), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']).stdout; let n = 0; for (let i = 3; i < b.length; i += 4) if (b[i] > 200) n++; return n / (b.length / 4); };
  assert.ok(Math.abs(cobertura('reto.png') - 0.174) < 0.01, `reto ${cobertura('reto.png')}`);
  assert.ok(Math.abs(cobertura('girado.png') - 0.174) < 0.01, `girado ${cobertura('girado.png')}`);
  const r = node('make-alpha.mjs', ['verde é.mp4', 'nada.mp4', '--start', '9']);
  assert.notEqual(r.status, 0); assert.equal(fs.existsSync(em('nada.mp4')), false);
});
