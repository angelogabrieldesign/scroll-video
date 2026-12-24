import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../engine/comum.mjs';

const t = (arquivo, inicio = null, fim = null, contrario = false) => ({ arquivo, inicio, fim, contrario });

test('separaTrecho: simples, com pedaço, ao contrário', () => {
  assert.deepEqual(c.separaTrecho('a.mp4'), t('a.mp4'));
  assert.deepEqual(c.separaTrecho('a.mp4!r'), t('a.mp4', null, null, true));
  assert.deepEqual(c.separaTrecho('a.mp4@0-16.5'), t('a.mp4', 0, 16.5));
  assert.deepEqual(c.separaTrecho('a.mp4@.5-3!r'), t('a.mp4', 0.5, 3, true));
});

test('separaTrecho: Windows, espaço, acento, @ e hífen no nome', () => {
  assert.deepEqual(c.separaTrecho('C:\\Vídeos do João\\drone 01.mp4@6-16!r'), t('C:\\Vídeos do João\\drone 01.mp4', 6, 16, true));
  assert.deepEqual(c.separaTrecho('C:\\v\\a.mp4'), t('C:\\v\\a.mp4'));
  assert.deepEqual(c.separaTrecho('\\\\servidor\\pasta\\a.mp4@1-2'), t('\\\\servidor\\pasta\\a.mp4', 1, 2));
  assert.deepEqual(c.separaTrecho('/a/foto@2x-final.mp4'), t('/a/foto@2x-final.mp4'));
  assert.deepEqual(c.separaTrecho('/a/foto@2x-final.mp4@1-2'), t('/a/foto@2x-final.mp4', 1, 2));
  assert.throws(() => c.separaTrecho('a.mp4@8-3'), /fim precisa ser maior/);
});

test('leArgumentosVideo: padrões, --mobile e MOBILE', () => {
  const p = c.leArgumentosVideo(['e.mp4', 's.mp4']);
  assert.deepEqual(p, { entrada: 'e.mp4', saida: 's.mp4', mobile: 'crop', largura: 1280, fps: 30, crf: null, inicio: 0, fim: null });
  const q = c.leArgumentosVideo(['e.mp4', 's.mp4', '1920', '24', '22', '1.5', '9', '--mobile', 'fit']);
  assert.deepEqual([q.largura, q.fps, q.crf, q.inicio, q.fim, q.mobile], [1920, 24, 22, 1.5, 9, 'fit']);
  const auto = c.leArgumentosVideo(['e.mp4', 's.mp4', '1280', '30', 'auto', '2', '5']);
  assert.deepEqual([auto.crf, auto.inicio, auto.fim], [null, 2, 5]);
  assert.equal(c.leArgumentosVideo(['--mobile=fit', 'e.mp4', 's.mp4']).mobile, 'fit');
  assert.equal(c.leArgumentosVideo(['e.mp4', 's.mp4'], { MOBILE: 'fit' }).mobile, 'fit');
  assert.equal(c.leArgumentosVideo(['e.mp4', 's.mp4', '--mobile', 'crop'], { MOBILE: 'fit' }).mobile, 'crop');
});

test('leArgumentosVideo: recusa o que está errado', () => {
  const erra = (args, re) => assert.throws(() => c.leArgumentosVideo(args), re);
  erra(['e.mp4'], /faltou/);
  erra(['e.mp4', 's.mov'], /\.mp4/);
  erra(['e.mp4', 's.mp4', 'abc'], /largura/);
  erra(['e.mp4', 's.mp4', '1280', '30', '24', '5', '3'], /fim/);
  erra(['e.mp4', 's.mp4', '--mobile', 'x'], /mobile/);
  erra(['e.mp4', 's.mp4', '--mobil', 'fit'], /desconhecida/);
});

test('argumentosVideo: H.264, GOP 8, sem B-frames, sem áudio, faststart, caminho intacto', () => {
  const o = c.leArgumentosVideo(['x', 's.mp4', '1280', '30', '', '2', '5']);
  const a = c.argumentosVideo(o, 'C:\\Meus vídeos\\é.mp4', 'D:\\s.mp4', 24);
  const depois = (k) => a[a.indexOf(k) + 1];
  assert.deepEqual([depois('-ss'), depois('-to'), depois('-i'), depois('-crf')], ['2', '5', 'C:\\Meus vídeos\\é.mp4', '24']);
  assert.deepEqual([depois('-c:v'), depois('-g'), depois('-keyint_min'), depois('-bf'), depois('-movflags')], ['libx264', '8', '8', '0', '+faststart']);
  assert.ok(a.includes('-an') && a.at(-1) === 'D:\\s.mp4');
  assert.match(depois('-vf'), /^fps=30,scale='if\(gte\(iw,ih\),trunc\(min\(1280,iw\)\/2\)\*2,-2\)'/);
  assert.match(c.filtroVideo(o, true), /crop=.*9\/16/);
  assert.doesNotMatch(c.filtroVideo({ ...o, mobile: 'fit' }, true), /crop/);
});

test('data-length, crf e capítulos', () => {
  assert.deepEqual([1, 2, 4, 21].map(c.dataLength), [150, 150, 200, 625]);
  assert.equal(c.proximoCrf(24, 2_900_000), null);
  assert.equal(c.proximoCrf(24, 4_000_000), 27);
  assert.equal(c.proximoCrf(24, 90_000_000), 30);
  assert.equal(c.proximoCrf(30, 90_000_000), null);
  assert.deepEqual(c.capitulos(2, 2, 0.5, 3.5).flat().map((x) => +x.toFixed(3)), [0, 0.5, 0.5, 1]);
  assert.equal(c.paraHtml('pagina\\media\\a.mp4', '\\'), 'pagina/media/a.mp4');
  assert.equal(c.paraHtml('a\\b.mp4', '/'), 'a\\b.mp4');
});

test('argumentosFilme: ordem, inversão e dissolve', () => {
  const a = c.argumentosFilme({ saida: 's.mp4', seg: 4.8, fade: 0.8, cor: 'none', trechos: [
    { arquivo: 'C:\\a b.mp4', inicio: 0, duracao: 5, contrario: true }, { arquivo: 'b', inicio: 1, duracao: 2, contrario: false }, { arquivo: 'c', inicio: 0, duracao: 9, contrario: false }] });
  assert.deepEqual(a.slice(0, 6), ['-ss', '0', '-t', '5', '-i', 'C:\\a b.mp4']);
  const f = a[a.indexOf('-filter_complex') + 1];
  assert.match(f, /^\[0:v\]reverse,/);
  assert.match(f, /\[c0\]\[c1\]xfade=transition=fade:duration=0\.8:offset=4\[x1\];\[x1\]\[c2\]xfade=.*offset=8\[x2\]$/);
  assert.equal(a[a.indexOf('-map') + 1], '[x2]');
});
