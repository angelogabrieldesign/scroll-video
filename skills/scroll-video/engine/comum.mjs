/*
 * comum.mjs: peças usadas por make-video.mjs, make-film.mjs e make-alpha.mjs.
 * Só Node, sem dependências. As funções de cima são puras (texto e número entram, texto e número saem).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const TETO = 3_000_000;            // 3 MB por arquivo de vídeo
export const CRF_INICIAL = 24, CRF_MAXIMO = 30;

/* ------------------------------------ funções puras ------------------------------------ */

export function numero(valor, nome, { min = -Infinity, max = Infinity, inteiro = false } = {}) {
  const n = String(valor).trim() === '' ? NaN : Number(valor);
  if (!Number.isFinite(n) || n < min || n > max || (inteiro && !Number.isInteger(n))) throw new Error(`${nome} inválido: "${valor}"`);
  return n;
}

// "arquivo[@inicio-fim][!r]", lido do fim para o começo: o nome pode ter @, espaço, acento e "C:\"
export function separaTrecho(texto) {
  const contrario = texto.endsWith('!r');
  const resto = contrario ? texto.slice(0, -2) : texto;
  const m = /^(.+)@(\d*\.?\d+)-(\d*\.?\d+)$/s.exec(resto);
  if (!m) return { arquivo: resto, inicio: null, fim: null, contrario };
  const inicio = Number(m[2]), fim = Number(m[3]);
  if (!(fim > inicio)) throw new Error(`trecho inválido em "${texto}": o fim precisa ser maior que o início`);
  return { arquivo: m[1], inicio, fim, contrario };
}

// Posicionais na ordem do original e --mobile em qualquer lugar. MOBILE=fit continua valendo no Mac.
export function leArgumentosVideo(argv, env = {}) {
  const pos = []; let mobile = env.MOBILE || 'crop';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--mobile') mobile = argv[++i];
    else if (argv[i].startsWith('--mobile=')) mobile = argv[i].slice(9);
    else if (argv[i].startsWith('--')) throw new Error(`opção desconhecida: ${argv[i]}`);
    else pos.push(argv[i]);
  }
  if (mobile !== 'crop' && mobile !== 'fit') throw new Error(`--mobile aceita crop ou fit, não "${mobile}"`);
  if (pos.length > 7) throw new Error('argumentos demais: caminho com espaço precisa de aspas');
  const [entrada, saida, largura, fps, crf, inicio, fim] = pos;
  if (!entrada || !saida) throw new Error('faltou a entrada ou a saída');
  if (!/\.mp4$/i.test(saida)) throw new Error('a saída precisa terminar em .mp4');
  const o = {
    entrada, saida, mobile,
    largura: numero(largura || 1280, 'largura', { min: 16, inteiro: true }),
    fps: numero(fps || 30, 'fps', { min: 1, max: 120 }),
    crf: crf && crf !== 'auto' ? numero(crf, 'crf', { min: 0, max: 51 }) : null,   // null = procura um que caiba em 3 MB
    inicio: numero(inicio || 0, 'início', { min: 0 }),
    fim: fim ? numero(fim, 'fim', { min: 0 }) : null,
  };
  if (o.fim !== null && o.fim <= o.inicio) throw new Error('o fim precisa ser maior que o início');
  return o;
}

// As aspas simples são da sintaxe de filtro do ffmpeg (protegem as vírgulas), não do shell.
export function filtroVideo({ largura, fps, mobile }, celular = false) {
  const par = (v) => `trunc(${v}/2)*2`;                          // H.264 4:2:0 não aceita lado ímpar
  let f;
  if (!celular) f = `scale='if(gte(iw,ih),${par(`min(${largura},iw)`)},-2)':'if(gte(iw,ih),-2,${par(`min(${largura},ih)`)})':flags=lanczos`;
  else if (mobile === 'fit') f = `scale='${par('min(1280,iw)')}':-2:flags=lanczos`;
  else f = `crop='if(gt(iw/ih,9/16),ih*9/16,iw)':'if(gt(iw/ih,9/16),ih,iw*16/9)',scale='${par('min(720,iw)')}':-2:flags=lanczos`;
  return `fps=${fps},${f},format=yuv420p`;
}

export function argumentosVideo(o, entrada, saida, crf, celular = false) {
  return ['-ss', String(o.inicio), ...(o.fim !== null ? ['-to', String(o.fim)] : []), '-i', entrada, '-an',
    '-vf', filtroVideo(o, celular), '-crf', String(crf),
    '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-g', '8', '-keyint_min', '8', '-sc_threshold', '0', '-bf', '0',
    '-movflags', '+faststart', saida];
}

export const argumentosCapa = (video, saida) => ['-i', video, '-frames:v', '1', '-update', '1', '-q:v', '3', saida];

// Cada +6 de crf corta o arquivo mais ou menos pela metade. Devolve null se não há o que tentar.
export function proximoCrf(crf, bytes, teto = TETO) {
  if (bytes <= teto || crf >= CRF_MAXIMO) return null;
  return Math.min(CRF_MAXIMO, crf + Math.max(1, Math.ceil(6 * Math.log2(bytes / teto))));
}

// velocidade 1× = 4 s de vídeo por tela rolada (+ 1 tela de entrada)
export const dataLength = (segundos) => Math.max(150, Math.round(100 + (segundos / 4) * 100));

export const CORES = {
  none: 'null',
  graphite: 'eq=saturation=0.58:contrast=1.07:brightness=-0.025:gamma=0.96,colorbalance=rs=-0.035:gs=-0.005:bs=0.045:rm=-0.02:bm=0.025:rh=-0.01:bh=0.015',
  warm: 'eq=saturation=0.85:contrast=1.04:gamma=0.98,colorbalance=rs=0.03:bs=-0.03:rh=0.02:bh=-0.02',
  cool: 'eq=saturation=0.8:contrast=1.05,colorbalance=rs=-0.02:bs=0.03',
};

// trechos: [{ arquivo, inicio, duracao, contrario }]
export function argumentosFilme({ saida, seg, fade, cor, trechos }) {
  const entradas = [], filtros = [];
  trechos.forEach((t, i) => {
    entradas.push('-ss', String(t.inicio), '-t', String(t.duracao), '-i', t.arquivo);
    filtros.push(`[${i}:v]${t.contrario ? 'reverse,' : ''}setpts=(PTS-STARTPTS)*${seg}/${t.duracao},fps=30,` +
      `scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080,setsar=1,format=yuv420p,${CORES[cor]},` +
      `trim=duration=${seg},setpts=PTS-STARTPTS,fps=30[c${i}]`);
  });
  let ultimo = 'c0';
  for (let k = 1; k < trechos.length; k++) {
    filtros.push(`[${ultimo}][c${k}]xfade=transition=fade:duration=${fade}:offset=${+(k * (seg - fade)).toFixed(3)}[x${k}]`);
    ultimo = `x${k}`;
  }
  return [...entradas, '-filter_complex', filtros.join(';'), '-map', `[${ultimo}]`, '-an',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', '30', saida];
}

// progresso 0–1 de cada capítulo, já sem a área do dissolve
export function capitulos(n, seg, fade, total) {
  return Array.from({ length: n }, (_, k) => [
    (k * (seg - fade) + (k ? fade / 2 : 0)) / total,
    (k * (seg - fade) + seg - (k < n - 1 ? fade / 2 : 0)) / total,
  ]);
}

export const paraHtml = (caminho, separador = path.sep) => (separador === '\\' ? caminho.replaceAll('\\', '/') : caminho);
export const megas = (bytes) => (bytes / 1e6).toFixed(1).replace('.', ',') + ' MB';

/* ------------------------------------ processos e arquivos ------------------------------------ */

const FALTOU = (cmd) => `${cmd} não encontrado. Instale o ffmpeg e abra o terminal de novo:
  Mac:     brew install ffmpeg
  Windows: winget install Gyan.FFmpeg`;

const vivos = new Set();

// spawn direto, sem shell: espaço, acento e aspas no caminho não precisam de tratamento
export function abre(cmd, args, stdio) {
  const p = spawn(cmd, args, { stdio, windowsHide: true });
  vivos.add(p);
  p.on('close', () => vivos.delete(p));
  return p;
}

export function roda(cmd, args) {
  return new Promise((ok, erro) => {
    const p = abre(cmd, args, ['ignore', 'pipe', 'inherit']);
    let saida = '';
    p.stdout.setEncoding('utf8').on('data', (d) => (saida += d));
    p.on('error', (e) => erro(new Error(e.code === 'ENOENT' ? FALTOU(cmd) : `${cmd}: ${e.message}`)));
    p.on('close', (codigo, sinal) => (codigo === 0 ? ok(saida) : erro(new Error(`${cmd} parou com erro (${sinal || codigo})`))));
  });
}

export const ffmpeg = (args) => roda('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]);

export async function confereFerramentas() {
  await roda('ffmpeg', ['-version']);
  await roda('ffprobe', ['-version']);
}

export async function duracao(arquivo) {
  const d = parseFloat(await roda('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arquivo]));
  if (!(d > 0)) throw new Error(`sem vídeo dentro de ${arquivo} (o trecho pedido existe no original?)`);
  return d;
}

export function confereEntrada(arquivo, saidas) {
  const info = (f) => fs.statSync(f, { throwIfNoEntry: false, bigint: true });   // no Windows o ino não cabe num número comum
  const e = info(arquivo);
  if (!e?.isFile()) throw new Error(`não achei: ${arquivo}`);
  for (const s of saidas) {
    const st = info(s);
    if (st && e.ino && st.dev === e.dev && st.ino === e.ino) throw new Error(`a saída apagaria o original: ${s}`);
  }
}

// Tudo é escrito numa pasta temporária ao lado do destino e só muda de nome quando ficou pronto.
export function pastaTemporaria(destino) {
  fs.mkdirSync(destino, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(destino, '.sv-tmp-'));
  const limpa = () => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.on('exit', limpa);
  for (const [sinal, codigo] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    process.once(sinal, () => { for (const p of vivos) p.kill('SIGKILL'); process.exit(codigo); });
  }
  return tmp;
}

export function principal(uso, tarefa) {
  tarefa().catch((e) => {
    console.error(`erro: ${e.message}`);
    if (process.argv.length < 4) console.error(uso);
    process.exit(1);
  });
}
