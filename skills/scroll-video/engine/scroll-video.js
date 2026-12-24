/*!
 * scroll-video.js v4 — vídeo controlado pelo scroll. Zero dependências. Vários por página.
 * MIT, © 2026 Matheus Bueno Mongarde. v4: padrão seguro, celular solto e carga adiada.
 *
 * MODO VÍDEO (recomendado: qualidade cheia, arquivo leve, decodificação por hardware)
 * <section class="sv" data-src="media/tour.mp4" data-src-mobile="media/tour-m.mp4" data-length="500">
 *   <div class="sv-sticky">
 *     <picture class="sv-poster">
 *       <source media="(orientation: portrait) and (max-width: 900px)" srcset="media/tour-m.jpg">
 *       <img src="media/tour.jpg" alt="" loading="lazy">      (na 1ª tela da página: sem o loading="lazy")
 *     </picture>
 *     <div class="sv-step" data-from="0.05" data-to="0.30">…texto…</div>
 *   </div>
 * </section>
 * O MP4 precisa ser gerado com engine/make-video.mjs (keyframes curtos = busca instantânea).
 * A capa no HTML é a que aparece sem JavaScript. data-poster / data-poster-mobile continuam valendo: sem
 * .sv-poster no HTML, o motor cria a capa a partir deles (mas aí, sem JavaScript, não há capa).
 *
 * MODO QUADROS (alternativa: sequência de imagens em <canvas>, com crossfade entre quadros)
 * <section class="sv" data-frames="frames/tour/f_" data-count="167" data-ext="webp">…</section>
 *
 * TRÊS ESTADOS. O HTML e o CSS sozinhos já são a versão parada: capa e todos os textos, um embaixo do outro.
 *   parado   (sem JS, movimento reduzido, economia de dados, falha)  classe .sv-static quando há JS; nada de vídeo é baixado
 *   solto    (padrão no celular)   .sv-on: o vídeo avança enquanto a seção passa pela tela; todos os textos visíveis
 *   preso    (padrão no computador) .sv-on.sv-pinned: seção alta, vídeo preso na tela, textos entram e saem
 * O CSS da página que posiciona os textos por cima uns dos outros deve ficar sob .sv-pinned.
 * O estado preso/solto é decidido uma vez, ao abrir. O motor nunca mexe na rolagem da página.
 *
 * data-pin-mobile  prende também no celular (até 900 px de largura, ou celular deitado)
 * data-length  altura do trecho preso em vh (quanto scroll o vídeo consome). padrão 500
 * data-speed   alternativa ao data-length: 1 = 4 s de vídeo por tela rolada (2 = mais rápido).
 *              A altura é calculada quando o vídeo informa a duração.
 * data-smooth  0–1, quanto o vídeo persegue o scroll por quadro de tela. 1 = colado. padrão 0.22
 * data-fit     cover | contain. padrão cover
 *
 * data-timemap "p:t,p:t,…" mapa não linear scroll → tempo (ambos 0–1). Ex.: "0:0,0.4:0.45,0.5:0.48,1:1"
 *              faz o vídeo andar devagar entre 40% e 50% do scroll (pausa sem quadro duplicado).
 * data-snap    salto maior que isso (0–1) vai direto, sem perseguir (recarregar no meio). padrão 0.3
 * data-reduced aceito por compatibilidade: "static" agora é sempre o comportamento.
 * Um .sv-frame dentro do .sv-sticky recebe o vídeo (para a página mover/recortar o quadro).
 *              A .sv-poster vai dentro dele também (ou antes dele, se a capa for a tela toda).
 * data-alpha   "stacked": vídeo com transparência gerado pelo engine/make-alpha.mjs (cor em cima,
 *              máscara embaixo). Vira um <canvas class="sv-media sv-alpha"> por cima da página; a capa
 *              (imagem transparente) aparece até o 1º quadro e fica se o WebGL/vídeo falhar.
 *
 * No <section>: CSS vars --p (progresso 0–1) e --load (0–1); classes .is-ready, .is-loaded, .is-failed.
 * Em cada .sv-step: classe .is-active dentro da janela e --sp (0–1) progresso local (solto: sempre ativos, --sp 1).
 * Evento "sv:progress": detail {progress (scroll cru), smooth (progresso suavizado = o que o vídeo
 * mostra; use este para animar geometria em sincronia), time, duration}. Evento "sv:error" se o vídeo falhar.
 * No estado parado não há sv:progress.
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const CALMA = matchMedia('(prefers-reduced-motion: reduce)');
  const EM_PE = '(orientation: portrait) and (max-width: 900px)';
  const CELULAR = '(max-width: 900px), (pointer: coarse) and (max-height: 500px)';

  class ScrollVideo {
    constructor(el) {
      this.el = el;
      const d = el.dataset;
      this.sticky = el.querySelector('.sv-sticky');
      if (!this.sticky) throw new Error('falta o .sv-sticky dentro da .sv');
      this.host = el.querySelector('.sv-frame') || this.sticky;
      this.posterEl = el.querySelector('.sv-poster');
      if (this.posterEl) el.classList.add('is-ready');
      this.fit = d.fit || (d.alpha === 'stacked' ? 'contain' : 'cover');
      this.isVideo = !!d.src;
      if (d.frames) {
        this.base = d.frames; this.count = parseInt(d.count, 10);
        this.ext = d.ext || 'webp'; this.pad = parseInt(d.pad || '4', 10);
      }
      const portrait = matchMedia(EM_PE).matches;
      this.src = (portrait && d.srcMobile) || d.src;
      this.poster = (portrait && d.posterMobile) || d.poster || (d.frames ? this.frameUrl(0) : '');

      const moderno = window.IntersectionObserver && window.ResizeObserver && window.AbortController;
      this.off = !moderno || CALMA.matches || !!(navigator.connection && navigator.connection.saveData);
      this.watchNear();
      if (this.off) { el.classList.add('sv-static'); return; }

      this.smooth = parseFloat(d.smooth || '0.22');
      this.snap = parseFloat(d.snap || '0.3');
      this.map = (d.timemap || '0:0,1:1').split(',').map((pt) => pt.split(':').map(Number)).sort((a, b) => a[0] - b[0]);
      this.steps = [...el.querySelectorAll('.sv-step')].map((s) => ({
        el: s, from: parseFloat(s.dataset.from || 0), to: parseFloat(s.dataset.to || 1), on: null,
      }));
      this.progress = 0; this.sp = 0; this.current = 0; this.visible = false; this.fresh = true;
      this.tick = this.tick.bind(this);
      this.measure = this.measure.bind(this);
      this.onScroll = this.onScroll.bind(this);

      // Preso ou solto: decidido uma vez, para a página não mudar de altura quando a tela gira.
      this.pinned = !matchMedia(CELULAR).matches || ('pinMobile' in d && d.pinMobile !== 'false');
      if (d.length) el.style.setProperty('--sv-length', d.length + 'vh');
      el.classList.add('sv-on');
      el.classList.toggle('sv-pinned', this.pinned);
      if (!this.pinned) this.showSteps();

      this.measure();
      this.ends = new AbortController();
      const live = { passive: true, signal: this.ends.signal };
      window.addEventListener('resize', this.measure, live);
      window.addEventListener('scroll', this.onScroll, live);
      if (CALMA.addEventListener) CALMA.addEventListener('change', () => { if (CALMA.matches) this.turnOff(); }, live);
      this.sizes = new ResizeObserver(this.measure); this.sizes.observe(document.body); // fontes/imagens mudam a altura da página
      this.sight = new IntersectionObserver((e) => { this.visible = e[e.length - 1].isIntersecting; if (this.visible) this.start(); },
        { rootMargin: '50% 0px' });
      this.sight.observe(el);
    }

    showSteps() { for (const s of this.steps) { s.el.classList.add('is-active'); s.el.style.setProperty('--sp', 1); } }

    /* ---------- carga: capa e vídeo só a ~1,5 tela de distância; quem já abre visível pede a capa na hora ---------- */
    watchNear() {
      const r = this.el.getBoundingClientRect();
      if (!window.IntersectionObserver || (r.top < window.innerHeight && r.bottom > 0)) this.setupPoster(true);
      if (!window.IntersectionObserver) return;
      const io = new IntersectionObserver((e) => {
        if (!e[e.length - 1].isIntersecting) return;
        io.disconnect(); this.setupPoster(false);
        if (this.off) return;
        if (this.isVideo) this.setupVideo(); else if (this.base) this.setupFrames();
      }, { rootMargin: '150% 0px' });
      io.observe(this.el);
    }

    setupPoster(urgent) {
      if (this.posterEl || !this.poster || !this.host) return;
      const img = this.posterEl = document.createElement('img');
      img.className = 'sv-media sv-poster'; img.alt = ''; img.decoding = 'async';
      if (urgent) img.fetchPriority = 'high';
      img.addEventListener('load', () => this.el.classList.add('is-ready'));
      img.src = this.poster;
      this.host.prepend(img);
    }

    // a mídia entra logo acima da capa, embaixo do conteúdo, sempre dentro do .sv-frame quando ele existe
    place(node) { if (this.posterEl && this.posterEl.parentNode === this.host) this.posterEl.after(node); else this.host.prepend(node); }
    reveal(node) { node.classList.add('is-on'); this.el.classList.add('is-ready'); }

    /* ---------- desligar: falha do vídeo ou movimento reduzido ligado com a página aberta ---------- */
    fail() {
      if (this.off) return;
      this.turnOff();
      this.el.classList.add('is-failed');
      this.el.dispatchEvent(new CustomEvent('sv:error'));
    }

    turnOff() {
      if (this.off) return;
      this.off = true;
      const v = this.video;
      this.video = null; this.ctx = null; this.pending = false;
      if (v) { v.remove(); v.removeAttribute('src'); v.load(); }
      if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
      for (const c of [this.canvas, this.alphaCanvas]) if (c) c.remove();
      this.canvas = null;
      if (this.posterEl) this.posterEl.style.visibility = '';
      this.settle();
    }

    // A altura só some quando a pessoa ainda não entrou na seção: assim a página nunca pula debaixo dela.
    settle() {
      if (this.pinned && this.el.getBoundingClientRect().top < 0) return;
      this.pinned = false;
      this.ends.abort(); this.sizes.disconnect(); this.sight.disconnect();
      cancelAnimationFrame(this.raf);
      this.el.classList.remove('sv-on', 'sv-pinned');
      this.el.classList.add('sv-static');
      this.el.style.setProperty('--p', 0);
      this.showSteps();
    }

    /* ---------- geometria: medida 1x, sem getBoundingClientRect no scroll ---------- */
    measure() {
      const r = this.el.getBoundingClientRect(), h = window.innerHeight, top = r.top + window.scrollY;
      if (this.pinned) { this.from = top; this.span = r.height - h; }
      else {
        // solto: começa com a seção entrando na tela e termina com ela saindo (sem passar do fim da página)
        this.from = Math.max(0, top - h * 0.6);
        this.span = Math.min(top + r.height - h * 0.25, document.documentElement.scrollHeight - h) - this.from;
      }
      if (this.canvas) this.sizeCanvas();
      this.onScroll();
    }

    onScroll() {
      const p = this.span > 0 ? clamp((window.scrollY - this.from) / this.span, 0, 1) : 0;
      this.progress = p;
      this.el.style.setProperty('--p', p.toFixed(4));
      if (this.pinned) for (const s of this.steps) {
        const sp = (p - s.from) / (s.to - s.from);
        const on = sp >= 0 && sp <= 1;
        if (on !== s.on) { s.el.classList.toggle('is-active', on); s.on = on; }
        if (on) s.el.style.setProperty('--sp', sp.toFixed(3));
      }
      if (this.off && p === 0) { this.settle(); if (!this.pinned) return; }
      this.start();
    }

    length() { return this.isVideo ? (this.duration || 0) : (this.count - 1); }
    start() { if (!this.raf) this.raf = requestAnimationFrame(this.tick); }

    // mapa não linear: interpolação linear entre os pontos de data-timemap
    timeAt(p) {
      const m = this.map;
      if (p <= m[0][0]) return m[0][1];
      for (let i = 1; i < m.length; i++) {
        if (p <= m[i][0]) { const [p0, t0] = m[i - 1], [p1, t1] = m[i]; return t0 + (t1 - t0) * ((p - p0) / (p1 - p0 || 1)); }
      }
      return m[m.length - 1][1];
    }

    // Uma só fonte de verdade: o progresso suavizado (sp). Tempo do vídeo e geometria saem dele.
    tick() {
      this.raf = 0;
      const diff = this.progress - this.sp;
      if (this.fresh || Math.abs(diff) > this.snap || Math.abs(diff) < 0.00015) this.sp = this.progress;
      else this.sp += diff * this.smooth;
      this.fresh = false;
      this.current = this.timeAt(this.sp) * this.length();
      if (this.video) this.seek(); else this.draw();
      this.el.dispatchEvent(new CustomEvent('sv:progress', {
        detail: { progress: this.progress, smooth: this.sp, time: this.isVideo ? this.current : this.current / (this.count - 1), duration: this.duration || 1 },
      }));
      if ((this.sp !== this.progress || this.pending) && this.visible) this.start();
    }

    /* ---------------------------------- VÍDEO ---------------------------------- */
    setupVideo() {
      const v = this.video = document.createElement('video');
      v.className = 'sv-media sv-video';
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.tabIndex = -1;
      v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.disablePictureInPicture = true;
      v.setAttribute('aria-hidden', 'true');
      v.style.objectFit = this.fit;
      if (this.el.dataset.alpha === 'stacked') { if (!this.setupAlpha(v)) return this.fail(); }
      else this.place(v);
      v.addEventListener('error', () => { if (this.video === v) this.fail(); });

      v.addEventListener('loadedmetadata', () => {
        this.duration = v.duration - 0.001;
        const sp = parseFloat(this.el.dataset.speed || '');
        if (this.pinned && sp > 0 && !this.el.dataset.length) {
          this.el.style.setProperty('--sv-length', Math.max(150, 100 + (v.duration / (4 * sp)) * 100) + 'vh');
          this.measure();
        }
        this.onScroll();
      });
      v.addEventListener('loadeddata', () => {
        this.start();                                             // 1º quadro certo ao abrir no meio
        // O iPhone só libera a busca de quadro depois de um play (mudo). Se ele recusar, fica a capa.
        const t = v.play();
        if (t && t.then) t.then(() => { v.pause(); if (this.video === v) this.start(); }, () => {});
      }, { once: true });
      v.addEventListener('seeked', () => {
        if (this.video !== v) return;
        this.reveal(v);
        if (this.pending) this.start();
      });
      this.fetchVideo(this.src);
    }

    /* ------------------------- VÍDEO COM TRANSPARÊNCIA ------------------------- */
    setupAlpha(v) {
      v.className = 'sv-alpha-src';
      v.style.cssText = 'position:absolute;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
      const c = this.alphaCanvas = document.createElement('canvas');
      c.className = 'sv-media sv-alpha'; c.setAttribute('aria-hidden', 'true'); c.style.objectFit = 'contain';
      this.place(c);
      this.host.append(v);
      const gl = c.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false });
      if (!gl) return false;                                      // sem WebGL: fica a capa
      const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 uv;uniform sampler2D t;uniform float e;' +
        'void main(){vec3 col=texture2D(t,vec2(uv.x,min(uv.y*.5,.5-e))).rgb;float a=texture2D(t,vec2(uv.x,.5+e+uv.y*(.5-e))).r;gl_FragColor=vec4(col*a,a);}'));
      gl.linkProgram(pr); gl.useProgram(pr);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
      this.gl = gl; this.glE = gl.getUniformLocation(pr, 'e');
      const draw = () => this.drawAlpha();
      v.addEventListener('seeked', draw);
      v.addEventListener('loadeddata', draw);
      return true;
    }

    drawAlpha() {
      const v = this.video, gl = this.gl, c = this.alphaCanvas;
      if (!v || !v.videoWidth || v.readyState < 2) return;
      const w = v.videoWidth, h = v.videoHeight / 2;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; gl.viewport(0, 0, w, h); }
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); } catch (e) { return; }
      gl.uniform1f(this.glE, 0.5 / v.videoHeight);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!this.drawn) { this.drawn = true; if (this.posterEl) this.posterEl.style.visibility = 'hidden'; this.el.classList.add('is-drawn', 'is-ready'); }
    }

    // Baixa o arquivo inteiro e toca da memória: busca local = sem espera de rede no scroll.
    fetchVideo(src) {
      const v = this.video;
      fetch(src).then(async (res) => {
        if (!res.ok) { this.fail(); return null; }                 // não existe: não adianta pedir de novo
        const total = +res.headers.get('content-length') || 0;
        if (!res.body || !total) return res.blob();
        const reader = res.body.getReader(), chunks = []; let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); got += value.length;
          this.el.style.setProperty('--load', (got / total).toFixed(3));
        }
        return new Blob(chunks, { type: 'video/mp4' });
      }).then((blob) => {
        if (!blob || this.video !== v) return;                    // falhou ou foi desligado durante a carga
        v.src = this.blobUrl = URL.createObjectURL(blob);
        this.el.style.setProperty('--load', 1);
        this.el.classList.add('is-loaded');
      }).catch(() => { if (this.video === v) v.src = src; });        // outro domínio ou file://: toca direto
    }

    seek() {
      const v = this.video;
      if (!this.duration) return;
      const t = clamp(this.current, 0, this.duration);
      if (v.seeking) { this.pending = true; return; }   // nunca empilha buscas
      this.pending = false;
      if (Math.abs(v.currentTime - t) > 1 / 120) v.currentTime = t;
      else if (v.readyState >= 2) this.reveal(v);
    }

    /* --------------------------------- QUADROS --------------------------------- */
    setupFrames() {
      this.canvas = this.el.querySelector('.sv-canvas') || Object.assign(document.createElement('canvas'), { className: 'sv-canvas sv-media' });
      if (!this.canvas.parentNode) this.place(this.canvas);
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.frames = new Array(this.count); this.loaded = 0; this.drawnKey = '';
      this.sizeCanvas(); this.loadFrames();
    }

    frameUrl(i) { return this.base + String(i + 1).padStart(this.pad, '0') + '.' + this.ext; }

    sizeCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.canvas.clientWidth * dpr);
      this.canvas.height = Math.round(this.canvas.clientHeight * dpr);
      this.drawnKey = ''; this.draw();
    }

    loadFrames() {
      const seen = new Uint8Array(this.count), q = [];
      const push = (i) => { if (i < this.count && !seen[i]) { seen[i] = 1; q.push(i); } };
      push(0); push(this.count - 1);
      for (let step = 64; step >= 1; step >>= 1) for (let i = 0; i < this.count; i += step) push(i);
      let next = 0;
      const worker = () => {
        if (this.off || next >= q.length) return;
        const i = q[next++], img = new Image();
        img.src = this.frameUrl(i);
        img.decode().then(() => {
          this.frames[i] = img; this.loaded++;
          this.el.style.setProperty('--load', (this.loaded / this.count).toFixed(3));
          if (this.loaded === this.count) this.el.classList.add('is-loaded');
          this.drawnKey = ''; this.draw(); worker();
        }, () => { if (++this.loaded === this.count && !this.frames.some(Boolean)) this.fail(); worker(); });
      };
      for (let k = 0; k < 6; k++) worker();
    }

    nearest(i) {
      if (this.frames[i]) return this.frames[i];
      for (let o = 1; o < this.count; o++) {
        if (this.frames[i - o]) return this.frames[i - o];
        if (this.frames[i + o]) return this.frames[i + o];
      }
      return null;
    }

    paint(img, alpha) {
      const { width: cw, height: ch } = this.canvas, iw = img.naturalWidth, ih = img.naturalHeight;
      const s = this.fit === 'contain' ? Math.min(cw / iw, ch / ih) : Math.max(cw / iw, ch / ih);
      this.ctx.globalAlpha = alpha;
      this.ctx.drawImage(img, (cw - iw * s) / 2, (ch - ih * s) / 2, iw * s, ih * s);
    }

    // Crossfade entre o quadro atual e o próximo: 12 fps de imagem parecem movimento contínuo.
    draw() {
      if (!this.ctx) return;
      const f = clamp(this.current, 0, this.count - 1), i = Math.floor(f), frac = f - i;
      const a = this.nearest(i), b = frac > 0.02 ? this.frames[i + 1] : null;
      const key = i + ':' + (b ? frac.toFixed(2) : 0);
      if (!a || key === this.drawnKey) return;
      this.paint(a, 1);
      if (b) this.paint(b, frac);
      this.drawnKey = this.frames[i] ? key : '';
      this.reveal(this.canvas);
    }
  }

  const init = () => document.querySelectorAll('.sv:not([data-sv-init])').forEach((el) => {
    el.dataset.svInit = '1';
    try { el.scrollVideo = new ScrollVideo(el); } catch (e) {     // marcação incompleta: fica a versão parada
      el.classList.remove('sv-on', 'sv-pinned'); el.classList.add('sv-static'); console.warn('scroll-video:', e);
    }
  });
  window.ScrollVideo = ScrollVideo;
  window.initScrollVideos = init;
  // Liga já o que o HTML acima do script trouxe (menos tempo na versão parada) e completa no fim da leitura,
  // com um sv:progress a mais para quem só começou a escutar depois.
  init();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => {
    init();
    document.querySelectorAll('.sv.sv-on').forEach((el) => el.scrollVideo.start());
  });
})();
