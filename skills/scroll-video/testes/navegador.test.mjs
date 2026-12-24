// Confere o motor num Chrome de verdade, sem janela, com perfil temporário. Sem dependências: fala direto com o
// protocolo do Chrome. Outro executável: CHROME=/caminho. Guardar capturas: SV_CAPTURAS=/pasta.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = fileURLToPath(new URL('.', import.meta.url)), MOTOR = path.join(AQUI, '..', 'engine');
const CHROME = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).map((p) => path.join(p, 'Google/Chrome/Application/chrome.exe')),
  '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
const pular = !CHROME && 'Chrome não encontrado (aponte com CHROME=)';
const PC = { width: 1440, height: 900 }, CELULAR = { width: 390, height: 844, mobile: true };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let tmp, media, servidor, origem, chrome, ws, atraso404 = 0, id = 0;
const respostas = new Map(), ouvintes = new Map();

const manda = (method, params = {}, sessionId) => new Promise((ok, erro) => { respostas.set(++id, { ok, erro, method }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

before(async () => {
  if (pular) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-navegador-')); media = path.join(tmp, 'media'); fs.mkdirSync(media);
  const m = (n) => path.join(media, n);
  const roda = (cmd, a) => { const r = spawnSync(cmd, a, { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const ff = (...a) => roda('ffmpeg', ['-v', 'error', '-y', ...a]);
  ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-pix_fmt', 'yuv420p', m('fonte.mp4'));
  roda(process.execPath, [path.join(MOTOR, 'make-video.mjs'), m('fonte.mp4'), m('hero.mp4')]);
  for (const [de, para] of [['hero.mp4', 'longe.mp4'], ['hero.jpg', 'longe.jpg'], ['hero.jpg', 'falha.jpg']]) fs.copyFileSync(m(de), m(para));
  ff('-f', 'lavfi', '-i', 'color=0x00ff00:s=480x480:r=30:d=2,drawbox=x=140:y=140:w=200:h=200:color=red:t=fill', '-pix_fmt', 'yuv420p', m('verde.mp4'));
  roda(process.execPath, [path.join(MOTOR, 'make-alpha.mjs'), m('verde.mp4'), m('recorte.mp4'), '--size', '320']);
  roda(process.execPath, [path.join(MOTOR, 'make-alpha.mjs'), m('verde.mp4'), m('recorte.png'), '--still', '0', '--size', '320']);
  ff('-i', m('fonte.mp4'), '-vf', 'fps=2,scale=640:-2', '-frames:v', '12', m('q_%04d.jpg'));

  const TIPOS = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', mp4: 'video/mp4', jpg: 'image/jpeg', png: 'image/png' };
  servidor = http.createServer((q, r) => {
    const nome = path.basename(new URL(q.url, 'http://x').pathname) || 'index.html';
    const pasta = q.url.startsWith('/media/') ? media : q.url.startsWith('/engine/') ? MOTOR : path.join(AQUI, 'pagina');
    const f = path.join(pasta, nome);
    if (!fs.existsSync(f)) return setTimeout(() => r.writeHead(404).end(), atraso404);
    r.writeHead(200, { 'content-type': TIPOS[nome.split('.').pop()] || 'application/octet-stream', 'content-length': fs.statSync(f).size });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  origem = `http://127.0.0.1:${servidor.address().port}/`;

  const perfil = path.join(tmp, 'perfil');
  chrome = spawn(CHROME, ['--headless=new', '--use-mock-keychain', '--password-store=basic', `--user-data-dir=${perfil}`, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
  const porta = path.join(perfil, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !(fs.existsSync(porta) && fs.readFileSync(porta, 'utf8').includes('\n/')); i++) await espera(100);
  const [p, caminho] = fs.readFileSync(porta, 'utf8').trim().split('\n');
  ws = new WebSocket(`ws://127.0.0.1:${p}${caminho}`);
  await new Promise((ok, erro) => { ws.onopen = ok; ws.onerror = erro; });
  ws.onmessage = ({ data }) => {
    const j = JSON.parse(data);
    if (j.id) { const r = respostas.get(j.id); respostas.delete(j.id); j.error ? r.erro(new Error(`${r.method}: ${j.error.message}`)) : r.ok(j.result); }
    else ouvintes.get(j.sessionId)?.(j.method, j.params);
  };
});

after(async () => {
  if (pular) return;
  const fim = chrome && new Promise((r) => chrome.once('exit', r));
  if (ws) await manda('Browser.close').catch(() => {});
  if (chrome) { const mata = setTimeout(() => chrome.kill('SIGKILL'), 5000); await fim; clearTimeout(mata); }
  servidor?.closeAllConnections(); servidor?.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function abre({ tela = PC, calma = false, semJs = false, antes = '' } = {}) {
  const { browserContextId } = await manda('Target.createBrowserContext');
  const { targetId } = await manda('Target.createTarget', { url: 'about:blank', browserContextId, width: tela.width, height: tela.height });
  const { sessionId } = await manda('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => manda(m, p, sessionId);
  const pedidos = [], erros = [];
  ouvintes.set(sessionId, (m, p) => {
    if (m === 'Network.requestWillBeSent' && p.request.url.startsWith('http')) pedidos.push(new URL(p.request.url).pathname);
    if (m === 'Runtime.exceptionThrown') erros.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    if (m === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(p.type)) erros.push(p.args.map((a) => a.value || a.description).join(' '));
    // o Chrome registra sozinho o 404 do vídeo que a página de teste pede de propósito; nenhuma página consegue calar isso
    if (m === 'Log.entryAdded' && p.entry.level === 'error' && !p.entry.url?.endsWith('/nao-existe.mp4')) erros.push(`${p.entry.text} ${p.entry.url || ''}`);
  });
  for (const d of ['Network', 'Runtime', 'Log', 'Page']) await s(`${d}.enable`);
  const medidas = (t) => s('Emulation.setDeviceMetricsOverride', { width: t.width, height: t.height, deviceScaleFactor: 1, mobile: !!t.mobile });
  const movimento = (v) => s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: v ? 'reduce' : 'no-preference' }] });
  await medidas(tela); await movimento(calma);
  if (tela.mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true });
  if (semJs) await s('Emulation.setScriptExecutionDisabled', { value: true });
  await s('Page.addScriptToEvaluateOnNewDocument', { source: `window.__saltos = 0; for (const n of ['scrollTo', 'scrollBy', 'scroll']) { const f = window[n]; window['__' + n] = f.bind(window); window[n] = (...a) => { window.__saltos++; return f.apply(window, a); }; }\n${antes}` });
  await s('Page.navigate', { url: origem });
  const js = async (expression) => { const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const ate = async (expr, ms = 8000) => { const fim = Date.now() + ms; while (!(await js(`!!(${expr})`))) { if (Date.now() > fim) throw new Error(`não aconteceu: ${expr}`); await espera(60); } };
  const aba = {
    s, js, ate, pedidos, erros, medidas, movimento,
    rola: async (y) => { await js(`document.documentElement.scrollTop = ${y}`); await espera(900); },
    vai: async (sel, telas = 0) => aba.rola(await js(`document.querySelector('${sel}').getBoundingClientRect().top + scrollY + innerHeight * ${telas}`)),
    foto: async (nome) => { if (!process.env.SV_CAPTURAS) return; fs.mkdirSync(process.env.SV_CAPTURAS, { recursive: true }); fs.writeFileSync(path.join(process.env.SV_CAPTURAS, nome + '.png'), Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); },
    fecha: async () => { ouvintes.delete(sessionId); await manda('Target.disposeBrowserContext', { browserContextId }); },
  };
  await ate(`location.href.startsWith('http') && document.readyState === 'complete'`); await espera(700);
  return aba;
}

// Todos os textos da seção visíveis, dentro da tela na largura, sem um cobrir o outro; seção sem altura vazia.
const parada = (sel) => `(() => {
  const s = document.querySelector('${sel}'), r = s.getBoundingClientRect(), k = [...s.querySelectorAll('.sv-step')].map((e) => ({ c: getComputedStyle(e), r: e.getBoundingClientRect() }));
  const img = s.querySelector('.sv-poster img, img.sv-poster');
  return { visiveis: k.every(({ c, r }) => c.opacity === '1' && c.visibility === 'visible' && r.height > 0), dentro: k.every((x) => x.r.left >= 0 && x.r.right <= innerWidth && x.r.top >= r.top && x.r.bottom <= r.bottom + 1),
    separados: k.every((x, i) => !i || x.r.top >= k[i - 1].r.bottom), altura: r.height / innerHeight, posicao: getComputedStyle(s.querySelector('.sv-sticky')).position,
    capa: !!img && getComputedStyle(img).visibility === 'visible' && img.getBoundingClientRect().height > 100, video: !!s.querySelector('video, canvas'), classes: s.className };
})()`;
function confereParada(p, nome, midia = false) {
  assert.deepEqual([p.visiveis, p.dentro, p.separados, p.capa, p.video, p.posicao], [true, true, true, true, midia, 'relative'], `${nome} ${JSON.stringify(p)}`);
  assert.ok(p.altura <= 1.3, `${nome}: altura ${p.altura}`);
}
const semSobraLateral = async (a) => assert.equal(await a.js('document.documentElement.scrollWidth <= innerWidth'), true);
const mp4 = (a) => a.pedidos.filter((p) => p.endsWith('.mp4'));
const tempo = (sel) => `document.querySelector('${sel} video').currentTime`;

test('computador: preso, vídeo e textos andam com a rolagem, carga só perto', { skip: pular }, async () => {
  const a = await abre();
  assert.deepEqual(a.pedidos.filter((p) => p.startsWith('/media/')).sort(), ['/media/hero.jpg', '/media/hero.mp4']);
  await a.ate(`document.querySelector('#abre video.is-on')`);
  assert.equal(await a.js(`document.querySelector('#abre').className.includes('sv-pinned')`), true);
  assert.equal(await a.js(`document.querySelector('#abre').offsetHeight / innerHeight`), 4);
  await a.foto('pc-1-abre');
  const tempos = [];
  for (const t of [0, 0.75, 1.5, 2.25, 2.95]) {
    await a.rola(900 * t); tempos.push(await a.js(tempo('#abre')));
    assert.equal(await a.js(`Math.round(document.querySelector('#abre .sv-sticky').getBoundingClientRect().top)`), 0);
    if (t === 1.5) { await a.foto('pc-2-meio'); assert.deepEqual(await a.js(`[...document.querySelectorAll('#abre .sv-step')].map((e) => +getComputedStyle(e).opacity)`), [0, 1, 0]); }
  }
  [0, 1.5, 3, 4.5, 5.9].forEach((t, i) => assert.ok(Math.abs(tempos[i] - t) < 0.06, `tempos ${tempos}`));
  await a.rola(0); assert.ok(await a.js(tempo('#abre')) < 0.06, 'volta para o começo');

  await a.vai('#meio', 0.25);
  await a.ate(`document.querySelector('#meio video.is-on')`);
  assert.equal(await a.js(`document.querySelector('#meio').offsetHeight / innerHeight`), 2.5, 'data-speed: 6 s = 100 + 150 vh');
  await a.vai('#recorte', 1); await a.ate(`document.querySelector('#recorte.is-drawn')`); await a.foto('pc-3-recorte');
  assert.equal(await a.js(`!!document.querySelector('#recorte .sv-frame > canvas') && !!document.querySelector('#recorte .sv-frame > video')`), true, 'mídia dentro do .sv-frame');
  assert.equal(await a.js(`getComputedStyle(document.querySelector('#recorte .sv-poster img')).visibility`), 'hidden');
  assert.equal(await a.js(`getComputedStyle(document.querySelector('#recorte .sv-step')).transitionDuration`), '0.2s', 'o CSS da página vence');
  assert.ok(Math.abs(await a.js(tempo('#recorte')) - 1) < 0.06);
  await a.vai('#quadros', 1); await a.ate(`document.querySelector('#quadros.is-loaded canvas.is-on')`); await a.foto('pc-4-quadros');
  await semSobraLateral(a); assert.deepEqual(a.erros, []); assert.equal(await a.js('__saltos'), 0);
  await a.fecha();
});

test('computador: Tab leva a um link visível; mudar a janela não mexe na rolagem', { skip: pular }, async () => {
  const a = await abre();
  await a.s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await espera(700);
  assert.equal(await a.js(`document.activeElement.tagName + getComputedStyle(document.activeElement.closest('.sv-step')).opacity`), 'A1');
  await a.rola(1000); await a.medidas({ width: 1200, height: 600 }); await espera(500);
  assert.equal(await a.js('scrollY'), 1000); assert.equal(await a.js('__saltos'), 0); assert.deepEqual(a.erros, []);
  await a.fecha();
});

test('celular: não prende, vídeo vertical avança, todos os textos legíveis, girar não pula', { skip: pular }, async () => {
  const a = await abre({ tela: CELULAR });
  await a.ate(`document.querySelector('#abre video.is-on')`);
  assert.deepEqual(a.pedidos.filter((p) => p.startsWith('/media/')).sort(), ['/media/hero-m.jpg', '/media/hero-m.mp4']);
  confereParada(await a.js(parada('#abre')), 'solto', true); await a.foto('celular-1-abre');
  const tempos = [];
  for (const y of [0, 200, 400, 600]) { await a.rola(y); tempos.push(await a.js(tempo('#abre'))); assert.equal(await a.js(`Math.round(document.querySelector('#abre .sv-sticky').getBoundingClientRect().top + ${y})`), 0); }
  assert.ok(tempos[0] < 0.06 && tempos.every((t, i) => !i || t > tempos[i - 1] + 0.5), `tempos ${tempos}`);
  await a.foto('celular-2-passando');
  await a.vai('#meio', -0.4); await a.ate(`document.querySelector('#meio video.is-on')`); const antes = await a.js(tempo('#meio'));
  await a.vai('#meio', 0.4); assert.ok(await a.js(tempo('#meio')) > antes + 2);
  await semSobraLateral(a);
  const y = await a.js('scrollY'); await a.medidas({ width: 844, height: 390, mobile: true }); await espera(600);
  assert.equal(await a.js('__saltos'), 0); assert.ok(y > 0); await semSobraLateral(a);
  assert.equal(await a.js(`document.querySelectorAll('.sv-pinned').length`), 0); assert.deepEqual(a.erros, []);
  await a.fecha();
});

test('celular deitado também não prende; data-pin-mobile prende', { skip: pular }, async () => {
  const d = await abre({ tela: { width: 932, height: 430, mobile: true } });
  assert.equal(await d.js(`document.querySelectorAll('.sv-pinned').length`), 0); assert.deepEqual(d.erros, []); await d.fecha();
  const a = await abre({ tela: CELULAR, antes: `new MutationObserver(() => document.querySelector('#abre')?.setAttribute('data-pin-mobile', '')).observe(document, { childList: true, subtree: true })` });
  await a.ate(`document.querySelector('#abre.sv-pinned video.is-on')`); await a.rola(1266);
  assert.equal(await a.js(`Math.round(document.querySelector('#abre .sv-sticky').getBoundingClientRect().top)`), 0);
  assert.ok(Math.abs(await a.js(tempo('#abre')) - 3) < 0.1); await a.foto('celular-3-pin-mobile'); assert.deepEqual(a.erros, []);
  await a.fecha();
});

for (const [nome, opcoes] of [['movimento reduzido', { calma: true }], ['sem JavaScript', { semJs: true }],
  ['economia de dados', { antes: `Object.defineProperty(Navigator.prototype, 'connection', { get: () => ({ saveData: true }) })` }]]) {
  for (const [onde, tela] of [['computador', PC], ['celular', CELULAR]]) {
    test(`${nome}, ${onde}: capa e textos, sem altura vazia, sem baixar mp4`, { skip: pular }, async () => {
      const a = await abre({ ...opcoes, tela });
      if (!opcoes.semJs) assert.deepEqual(a.pedidos.filter((p) => p.startsWith('/media/') && !p.includes('hero')), [], 'capa longe não é pedida');
      for (const sel of ['#abre', '#meio', '#falha']) {
        await a.vai(sel); confereParada(await a.js(parada(sel)), `${nome} ${sel}`);
        await a.ate(`(() => { const i = document.querySelector('${sel} .sv-poster img, ${sel} img.sv-poster'); return i.complete && i.naturalWidth > 0; })()`);
        await a.foto(`${nome.replaceAll(' ', '-')}-${onde}-${sel.slice(1)}`);
      }
      await a.vai('#quadros');
      assert.deepEqual(mp4(a), []); assert.ok(a.pedidos.filter((p) => p.includes('/q_')).length <= 1, 'quadros: só a capa');
      assert.ok(a.pedidos.includes(onde === 'celular' ? '/media/hero-m.jpg' : '/media/hero.jpg'));
      await semSobraLateral(a); assert.deepEqual(a.erros, []);
      await a.fecha();
    });
  }
}

test('vídeo inexistente: capa e textos ficam, sem pedir duas vezes', { skip: pular }, async () => {
  for (const [onde, tela] of [['computador', PC], ['celular', CELULAR]]) {
    const a = await abre({ tela });
    await a.vai('#falha', -1.2); await a.ate(`document.querySelector('#falha.is-failed')`); await a.vai('#falha');
    confereParada(await a.js(parada('#falha')), 'falha'); await a.foto(`falha-${onde}`);
    assert.equal(mp4(a).filter((p) => p.includes('nao-existe')).length, 1);
    await semSobraLateral(a); assert.deepEqual(a.erros, []); await a.fecha();
  }
});

test('vídeo que falha com a pessoa dentro da seção: a página não pula; a altura some quando ela volta', { skip: pular }, async () => {
  atraso404 = 2500;
  try {
    const a = await abre(); await a.vai('#falha', 1);
    const y = await a.js('scrollY'); assert.equal(await a.js(`document.querySelector('#falha').className.includes('is-failed')`), false);
    await a.ate(`document.querySelector('#falha.is-failed')`); await espera(300);
    assert.equal(await a.js('scrollY'), y); assert.equal(await a.js(`!!document.querySelector('#falha.sv-pinned')`), true); await a.foto('falha-dentro');
    await a.vai('#falha', -0.2); confereParada(await a.js(parada('#falha')), 'falha depois de voltar'); assert.deepEqual(a.erros, []);
    await a.fecha();
  } finally { atraso404 = 0; }
});

test('play recusado (como no iPhone em pouca energia): sem erro e a rolagem continua valendo', { skip: pular }, async () => {
  const a = await abre({ antes: `window.__plays = 0; HTMLMediaElement.prototype.play = function () { window.__plays++; return Promise.reject(new DOMException('não', 'NotAllowedError')); }` });
  await a.ate(`document.querySelector('#abre video.is-on')`); await a.rola(1350);
  assert.equal(await a.js('__plays'), 1); assert.ok(Math.abs(await a.js(tempo('#abre')) - 3) < 0.06); assert.deepEqual(a.erros, []);
  await a.fecha();
});

test('movimento reduzido ligado com a página aberta: para na hora', { skip: pular }, async () => {
  const a = await abre(); await a.ate(`document.querySelector('#abre video.is-on')`);
  await a.movimento(true); await espera(500);
  confereParada(await a.js(parada('#abre')), 'calma no meio'); assert.equal(await a.js(`!!document.querySelector('.is-failed')`), false); assert.deepEqual(a.erros, []);
  await a.fecha();
});
