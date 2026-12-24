#!/usr/bin/env node
/*
 * make-alpha.mjs — recorta o objeto do fundo e gera um MP4 "stacked alpha" para scroll-video
 * (cor em cima, máscara embaixo, no mesmo quadro). Funciona em TODO navegador, Safari incluído,
 * e busca de quadro tão rápida quanto o vídeo normal (GOP 8). Só Node + ffmpeg, sem dependências.
 *
 * uso: node make-alpha.mjs <entrada> <saida.mp4> [opções]
 *   --key green|blue|warm|brown  green/blue = fundo chroma key; warm = objeto quente sobre fundo FRIO
 *                           (azulado/lilás); brown = objeto marrom sobre fundo cinza/branco neutro. padrão green
 *   --track                 mantém o objeto parado no centro (segue o centróide quadro a quadro)
 *   --size 960              lado do quadrado de saída (px). Sem --track: recorte central
 *   --crop 1.0              com --track: lado do recorte = size × crop, em px da fonte
 *   --shadow 0.5            guarda a sombra real do objeto no fundo como transparência (0 = sem)
 *   --clean                 tira pontinhos soltos (fica só o objeto principal) e fecha furos pequenos
 *   --erode 0               encolhe a máscara N px (tira auréola clara de foto com fundo branco)
 *   --circle                objeto redondo visto de cima (xícara, prato): o disco central fica sólido
 *   --core-light 115        com --track/--circle no modo warm: o centro é medido pela parte CLARA
 *                           do objeto (ex.: o café dentro da xícara), não pela alça
 *   --start 0 --end 0       trecho do original (s)
 *   --fps 30 --crf 20
 *   --still <t> <saida.png> em vez de vídeo, recorta UM quadro (ou foto) em PNG transparente
 *
 * O vídeo sai com altura dobrada (size × 2·size). Na página: <section class="sv" data-alpha="stacked">.
 */
import fs from 'node:fs';
import path from 'node:path';
import { abre, confereEntrada, confereFerramentas, pastaTemporaria } from './comum.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const KEY = opt('key', 'green'), TRACK = !!opt('track', false), SIZE = +opt('size', 960), CROP = +opt('crop', 1);
const SHADOW = +opt('shadow', 0.5), START = +opt('start', 0), END = +opt('end', 0), FPS = +opt('fps', 30), CRF = +opt('crf', 20);
const STILL = opt('still', null);
// as duas ordens valem: "entrada saida.png --still 3" e "entrada --still 3 saida.png"
const IN = args[0], OUT = args[1]?.startsWith('--') && STILL !== null ? args[args.indexOf('--still') + 2] : args[1];
const ERODE = +opt('erode', 0), CLEAN = !!opt('clean', false), CIRCLE = !!opt('circle', false), CORE = +opt('core-light', 0);
const DISK = +opt('disk', 0);   // --disk N: borda = círculo perfeito (raio medido − N px), sem alça; contorno liso
let diskR = 0, diskX = 0, diskY = 0;
if (!IN || !OUT || OUT.startsWith('--')) { console.log('uso: node make-alpha.mjs entrada saida.mp4 [--key warm --track --size 960 --shadow 0.5]'); process.exit(1); }

const falha = (m) => { console.error(`erro: ${m}`); process.exit(1); };
try { await confereFerramentas(); confereEntrada(IN, [OUT]); } catch (e) { falha(e.message); }
const PARTE = path.join(pastaTemporaria(path.dirname(path.resolve(OUT))), 'parte' + path.extname(OUT));   // só vira OUT quando ficou pronto
const run = (cmd, a) => {
  const p = abre(cmd, a, ['pipe', 'pipe', 'inherit']);
  p.stdin.on('error', () => {});                            // quem avisa é o código de saída
  p.on('error', (e) => falha(`${cmd}: ${e.message}`));
  p.on('close', (codigo) => { if (codigo !== 0) falha(`${cmd} parou com erro (${codigo})`); });
  return p;
};
const probe = () => new Promise((res) => {
  const p = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation:format=duration', '-of', 'json', IN]);
  let s = ''; p.stdout.on('data', (d) => (s += d)); p.on('close', () => { const j = JSON.parse(s || '{}'); const v = j.streams?.[0];
    if (!v) return falha(`sem vídeo dentro de ${IN}`);
    const deitado = (v.side_data_list || []).some((x) => Math.abs(x.rotation || 0) % 180 === 90);   // celular em pé: o ffmpeg já entrega girado
    res({ w: deitado ? v.height : v.width, h: deitado ? v.width : v.height, d: +j.format?.duration || 0 }); });
});
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// alpha do objeto (0–1) + "é fundo onde pode haver sombra?"
function keyPx(r, g, b) {
  if (KEY === 'brown') {                   // objeto marrom sobre fundo cinza/branco NEUTRO (foto de estúdio)
    // fundo neutro = pouca saturação e não muito escuro; o grão é saturado ou bem escuro (lado da sombra)
    const sat = Math.max(r, g, b) - Math.min(r, g, b), L = 0.3 * r + 0.59 * g + 0.11 * b;
    return { a: Math.max(smooth(6, 16, sat), 1 - smooth(40, 80, L)), shadowable: true };
  }
  if (KEY === 'warm') {                    // objeto quente sobre fundo frio/neutro
    const d = r - b, L = 0.3 * r + 0.59 * g + 0.11 * b;
    // partes claras do objeto (reflexo, esmalte claro) são neutras, o fundo frio tem r−b bem negativo
    const a = L > 150 ? Math.max(smooth(8, 34, d), smooth(-19, -5, d)) : smooth(8, 34, d);
    return { a, shadowable: d > -45 };
  }
  const [c, o1, o2] = KEY === 'blue' ? [b, r, g] : [g, r, b];
  const spill = c - Math.max(o1, o2);
  return { a: 1 - smooth(18, 70, spill), shadowable: true };
}

// lê quadros crus (rgb24) de um ffmpeg
function frames(w, h, vf, extra = []) {
  const a = ['-v', 'error'];
  if (START) a.push('-ss', String(START));
  if (END) a.push('-t', String(END - START));
  a.push('-i', IN, ...extra, '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-');
  const p = run('ffmpeg', a);
  const size = w * h * 3; let buf = Buffer.alloc(0); const q = []; let done = false, wake = null;
  p.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= size) { q.push(buf.subarray(0, size)); buf = buf.subarray(size); } if (wake) { wake(); wake = null; } if (q.length > 8) p.stdout.pause(); });
  p.on('close', () => { done = true; if (wake) wake(); });
  return { async next() { while (!q.length && !done) await new Promise((r) => (wake = r)); const f = q.shift() || null; if (q.length < 4) p.stdout.resume(); return f; } };
}

const { w: W, h: H, d: DUR } = await probe();

// 1) trilha do centro (em resolução pequena): centróide do miolo do objeto
let track = null;
if (TRACK) {
  const sw = 320, sh = Math.round(H * sw / W / 2) * 2;
  const src = frames(sw, sh, `fps=${FPS},scale=${sw}:${sh}`);
  track = [];
  for (let f; (f = await src.next());) {
    // centróide aparado: mede, descarta o que está fora do disco equivalente (alça, respingos), repete
    const pts = [];
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * 3; const { a } = keyPx(f[i], f[i + 1], f[i + 2]);
      if (a > 0.95 && (!CORE || 0.3 * f[i] + 0.59 * f[i + 1] + 0.11 * f[i + 2] > CORE)) pts.push(x, y);
    }
    let cx = 0, cy = 0, n = pts.length / 2;
    for (let k = 0; k < pts.length; k += 2) { cx += pts[k]; cy += pts[k + 1]; }
    cx /= n || 1; cy /= n || 1;
    const R = Math.sqrt(n / Math.PI) * (CIRCLE ? 0.85 : 1.2);
    for (let it = 0; it < 6 && n; it++) {
      let sx = 0, sy = 0, m = 0;
      for (let k = 0; k < pts.length; k += 2) if ((pts[k] - cx) ** 2 + (pts[k + 1] - cy) ** 2 < R * R) { sx += pts[k]; sy += pts[k + 1]; m++; }
      if (!m) break; cx = sx / m; cy = sy / m;
    }
    track.push(n ? [cx * W / sw, cy * H / sh] : track[track.length - 1] || [W / 2, H / 2]);
  }
  // suaviza a trilha (média móvel de 9 quadros) para não tremer
  track = track.map((_, i) => { let x = 0, y = 0, k = 0; for (let j = Math.max(0, i - 4); j <= Math.min(track.length - 1, i + 4); j++) { x += track[j][0]; y += track[j][1]; k++; } return [x / k, y / k]; });
  console.log(`trilha: ${track.length} quadros, centro de (${track[0].map(Math.round)}) a (${track[track.length - 1].map(Math.round)})`);
}

// 2) quadros em resolução cheia → recorte → chave → empilha cor+máscara
// com --track: recorte de lado size×crop seguindo o objeto; sem: o maior quadrado central, redimensionado
const side = Math.round((TRACK ? Math.min(W, H, SIZE * CROP) : Math.min(W, H)) / 2) * 2;
const outSide = SIZE;
const src = frames(W, H, `fps=${FPS}`, STILL ? ['-ss', String(STILL === true ? 0 : STILL), '-frames:v', '1'] : []);

let enc, pngOut;
if (STILL) {
  pngOut = run('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${side}x${side}`, '-i', '-', '-vf', `scale=${outSide}:${outSide}:flags=lanczos`, '-frames:v', '1', PARTE]);
} else {
  enc = run('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${side}x${side * 2}`, '-r', String(FPS), '-i', '-',
    '-vf', `scale=${outSide}:${outSide * 2}:flags=lanczos,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(CRF),
    '-g', '8', '-keyint_min', '8', '-sc_threshold', '0', '-bf', '0', '-movflags', '+faststart', PARTE]);
}

let n = 0;
for (let f; (f = await src.next());) {
  const c = TRACK ? track[Math.min(n, track.length - 1)] : [W / 2, H / 2];
  const x0 = Math.round(Math.min(W - side, Math.max(0, c[0] - side / 2)));
  const y0 = Math.round(Math.min(H - side, Math.max(0, c[1] - side / 2)));
  // luminância de referência do fundo (para medir a sombra): percentil 90 do fundo no recorte
  let base = 0; const bg = [0, 0, 0];
  {
    const hist = new Uint32Array(256); let cnt = 0;
    for (let y = y0; y < y0 + side; y += 4) for (let x = x0; x < x0 + side; x += 4) {
      const i = (y * W + x) * 3, r = f[i], g = f[i + 1], b = f[i + 2]; const k = keyPx(r, g, b);
      if (k.a < 0.05 && k.shadowable) { hist[Math.round(0.3 * r + 0.59 * g + 0.11 * b)]++; cnt++; bg[0] += r; bg[1] += g; bg[2] += b; }
    }
    let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= cnt * 0.9) { base = v; break; } }
    if (cnt) { bg[0] /= cnt; bg[1] /= cnt; bg[2] /= cnt; }
  }
  const N = side * side, A0 = new Float32Array(N), S0 = new Float32Array(N), RGB = new Uint8Array(N * 3);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const i = ((y + y0) * W + (x + x0)) * 3, j = y * side + x; let r = f[i], g = f[i + 1], b = f[i + 2];
    const k = keyPx(r, g, b); let sa = 0;
    if (SHADOW > 0 && k.shadowable && base > 0 && k.a < 1) {
      const L = 0.3 * r + 0.59 * g + 0.11 * b;
      sa = Math.min(SHADOW, Math.max(0, (base - L) / base - 0.07) * 2.2);
      const dx = x - side / 2, dy = y - side / 2, dist = Math.sqrt(dx * dx + dy * dy) / (side / 2);
      sa *= 1 - smooth(0.62, 0.96, dist);               // a sombra some antes da borda do recorte
    }
    if (KEY === 'green' && k.a > 0) g = Math.min(g, Math.max(r, b));      // despill
    if (KEY === 'blue' && k.a > 0) b = Math.min(b, Math.max(r, g));
    A0[j] = k.a; S0[j] = sa; RGB[j * 3] = r; RGB[j * 3 + 1] = g; RGB[j * 3 + 2] = b;
  }
  const cx = c[0] - x0, cy = c[1] - y0;
  if (CIRCLE) {
    // preenchimento polar: cada uma das 360 direções enche até a SUA borda medida (o contorno real,
    // mesmo com a câmera fora do eixo), limitada à mediana para a alça não virar disco
    const K = 360, rs = new Float32Array(K);
    for (let k = 0; k < K; k++) {
      const an = k / K * Math.PI * 2; let last = 0, gap = 0;
      for (let d = 4; d < side / 2; d++) {
        const x = Math.round(cx + Math.cos(an) * d), y = Math.round(cy + Math.sin(an) * d);
        if (x < 0 || y < 0 || x >= side || y >= side) break;
        if (A0[y * side + x] > 0.5) { last = d; gap = 0; } else if (++gap > side * 0.08) break;
      }
      rs[k] = last;
    }
    const med = [...rs].sort((a, b) => a - b)[K >> 1];
    if (DISK) {
      // círculo ajustado à borda (mínimos quadrados, Kåsa) com descarte de pontos fora (alça, prato)
      let P = [];
      for (let k = 0; k < K; k++) if (rs[k] > med * 0.6) { const an = k / K * Math.PI * 2; P.push([cx + Math.cos(an) * rs[k], cy + Math.sin(an) * rs[k]]); }
      let fx = cx, fy = cy, fr = med;
      for (let it = 0; it < 6 && P.length > 20; it++) {
        let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sz = 0, sxz = 0, syz = 0; const n = P.length;
        for (const [x, y] of P) { const z = x * x + y * y; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sz += z; sxz += x * z; syz += y * z; }
        // resolve [sxx sxy sx; sxy syy sy; sx sy n]·[a b c] = [sxz syz sz]  →  centro (a/2, b/2)
        const M = [[sxx, sxy, sx, sxz], [sxy, syy, sy, syz], [sx, sy, n, sz]];
        for (let i = 0; i < 3; i++) { const pv = M[i][i]; for (let j = i; j < 4; j++) M[i][j] /= pv; for (let r = 0; r < 3; r++) if (r !== i) { const f = M[r][i]; for (let j = i; j < 4; j++) M[r][j] -= f * M[i][j]; } }
        fx = M[0][3] / 2; fy = M[1][3] / 2; fr = Math.sqrt(M[2][3] + fx * fx + fy * fy);
        const res = P.map(([x, y]) => Math.abs(Math.hypot(x - fx, y - fy) - fr)); const cut = Math.max(2, [...res].sort((a, b) => a - b)[Math.floor(res.length * 0.7)] * 1.5);
        P = P.filter((_, i) => res[i] <= cut);
      }
      if (!diskR) { diskR = fr; diskX = fx; diskY = fy; } else { diskR = diskR * 0.85 + fr * 0.15; diskX = diskX * 0.7 + fx * 0.3; diskY = diskY * 0.7 + fy * 0.3; }
      const Rd = diskR - DISK;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const d = Math.sqrt((x - diskX) ** 2 + (y - diskY) ** 2);
        A0[y * side + x] = Math.max(0, Math.min(1, Rd - d + 0.5));   // 1 px de antialias
      }
    } else {
    const lim = new Float32Array(K);
    for (let k = 0; k < K; k++) {                         // borda suavizada (mediana de 9 vizinhos) e limitada
      const w = []; for (let j = -4; j <= 4; j++) w.push(rs[(k + j + K) % K]);
      lim[k] = Math.min(w.sort((a, b) => a - b)[4], med * 1.04) - 2;
    }
    const Rm = med * 1.05;
    for (let y = Math.max(0, Math.floor(cy - Rm)); y < Math.min(side, cy + Rm); y++)
      for (let x = Math.max(0, Math.floor(cx - Rm)); x < Math.min(side, cx + Rm); x++) {
        const dx = x - cx, dy = y - cy, d = Math.sqrt(dx * dx + dy * dy);
        const k = Math.round(((Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * K) % K;
        if (d < lim[k]) A0[y * side + x] = 1;
      }
    }
  }
  if (CLEAN) {
    // 1) fica só o que está ligado ao objeto principal (componente que contém o centro / maior)
    const lab = new Int32Array(N).fill(-1), stack = new Int32Array(N); let best = -1, bestN = 0, cur = 0;
    const seedIdx = Math.round(cy) * side + Math.round(cx);
    for (let s0 = 0; s0 < N; s0++) {
      if (A0[s0] <= 0.3 || lab[s0] >= 0) continue;
      let sp = 0, cnt = 0; stack[sp++] = s0; lab[s0] = cur; let hasSeed = false;
      while (sp) { const p = stack[--sp]; cnt++; if (p === seedIdx) hasSeed = true; const x = p % side, y = (p / side) | 0;
        if (x > 0 && A0[p - 1] > 0.3 && lab[p - 1] < 0) { lab[p - 1] = cur; stack[sp++] = p - 1; }
        if (x < side - 1 && A0[p + 1] > 0.3 && lab[p + 1] < 0) { lab[p + 1] = cur; stack[sp++] = p + 1; }
        if (y > 0 && A0[p - side] > 0.3 && lab[p - side] < 0) { lab[p - side] = cur; stack[sp++] = p - side; }
        if (y < side - 1 && A0[p + side] > 0.3 && lab[p + side] < 0) { lab[p + side] = cur; stack[sp++] = p + side; } }
      if (hasSeed) cnt = Infinity;
      if (cnt > bestN) { bestN = cnt; best = cur; }
      cur++;
    }
    for (let p = 0; p < N; p++) if (A0[p] > 0 && lab[p] !== best) {
      // pixel de borda suave (≤0.3) encostado no objeto fica; ilha solta sai
      const x = p % side, y = (p / side) | 0; let near = false;
      for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) { const q = (y + dy) * side + (x + dx); if (q >= 0 && q < N && lab[q] === best) { near = true; break; } }
      if (!near || lab[p] >= 0) A0[p] = 0;
    }
    // 2) furos pequenos (< 0,15% da área) dentro do objeto viram sólidos; o vão da alça fica
    const seen = new Uint8Array(N), maxHole = Math.round(N * 0.0015);
    for (let s0 = 0; s0 < N; s0++) {
      if (A0[s0] > 0.5 || seen[s0]) continue;
      const comp = []; let sp = 0, border = false; stack[sp++] = s0; seen[s0] = 1;
      while (sp) { const p = stack[--sp]; comp.push(p); const x = p % side, y = (p / side) | 0;
        if (x === 0 || y === 0 || x === side - 1 || y === side - 1) border = true;
        for (const q of [x > 0 ? p - 1 : -1, x < side - 1 ? p + 1 : -1, y > 0 ? p - side : -1, y < side - 1 ? p + side : -1])
          if (q >= 0 && !seen[q] && A0[q] <= 0.5) { seen[q] = 1; stack[sp++] = q; } }
      if (!border && comp.length < maxHole) for (const p of comp) A0[p] = 1;
    }
  }
  if (ERODE > 0) {                                        // min separável (horizontal → vertical), depois 1px de suavização
    const tmp = new Float32Array(N), r = ERODE;
    for (let j = 0; j < N; j++) if (A0[j] > 0.5) A0[j] = 1;  // miolo sólido: só a borda externa encolhe
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) { let m = 1; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < side) m = Math.min(m, A0[y * side + xx]); } tmp[y * side + x] = m; }
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) { let m = 1; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < side) m = Math.min(m, tmp[yy * side + x]); } A0[y * side + x] = m; }
    tmp.set(A0);
    for (let y = 1; y < side - 1; y++) for (let x = 1; x < side - 1; x++) { const j = y * side + x; A0[j] = (tmp[j] * 4 + tmp[j - 1] + tmp[j + 1] + tmp[j - side] + tmp[j + side]) / 8; }
  }
  const out = Buffer.alloc(STILL ? N * 4 : N * 2 * 3), sh = [24, 16, 12];
  for (let j = 0; j < N; j++) {
    const a = A0[j], sa = S0[j], r = RGB[j * 3], g = RGB[j * 3 + 1], b = RGB[j * 3 + 2];
    let r2 = r, g2 = g, b2 = b;
    if ((KEY === 'brown' || KEY === 'warm') && a > 0.02 && a < 0.98 && bg[0] + bg[1] + bg[2] > 0) {   // tira a cor do fundo da borda (sem auréola)
      r2 = Math.max(0, Math.min(255, (r - (1 - a) * bg[0]) / a)); g2 = Math.max(0, Math.min(255, (g - (1 - a) * bg[1]) / a)); b2 = Math.max(0, Math.min(255, (b - (1 - a) * bg[2]) / a));
    }
    if (KEY === 'warm' && a > 0 && b2 > r2) b2 = r2;               // reflexo azul do fundo no objeto quente
    const A = a + (1 - a) * sa;
    const mr = A > 0 ? (r2 * a + sh[0] * sa * (1 - a)) / A : sh[0];
    const mg = A > 0 ? (g2 * a + sh[1] * sa * (1 - a)) / A : sh[1];
    const mb = A > 0 ? (b2 * a + sh[2] * sa * (1 - a)) / A : sh[2];
    if (STILL) { const o = j * 4; out[o] = mr; out[o + 1] = mg; out[o + 2] = mb; out[o + 3] = Math.round(A * 255); }
    else { const o = j * 3, o2 = (N + j) * 3, av = Math.round(A * 255); out[o] = mr; out[o + 1] = mg; out[o + 2] = mb; out[o2] = out[o2 + 1] = out[o2 + 2] = av; }
  }
  if (STILL) { pngOut.stdin.write(out); break; }
  if (!enc.stdin.write(out)) await new Promise((r) => enc.stdin.once('drain', r));
  n++;
  if (n % 60 === 0) process.stdout.write(`\r${n} quadros…`);
}
const sink = STILL ? pngOut : enc;
sink.stdin.end();
await new Promise((r) => sink.on('close', r));
if (!STILL && !n) falha('nenhum quadro no trecho pedido');
fs.renameSync(PARTE, OUT);
if (!STILL) {
  const mb = (fs.statSync(OUT).size / 1048576).toFixed(1);
  console.log(`\r${OUT}: ${n} quadros · ${outSide}×${outSide * 2} (cor em cima, máscara embaixo) · ${mb} MB`);
} else console.log(`${OUT}: PNG transparente ${outSide}×${outSide}`);
