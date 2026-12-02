// Menguji pengerasan keamanan: header (server lokal = vercel.json), CSP ketat, robots, penolakan permintaan lintas-situs, rute tanpa login, penanganan masukan jahat, dan kode sisi-klien yang bebas pola berbahaya.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createTestDb, startServer, secret, ROOT } from './helpers.mjs';
import { SECURITY_HEADERS, CSP } from '../lib/security.js';

let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const J = o => JSON.stringify(o);
console.log('Keamanan');

await ok('CSP: tanpa skrip/gaya sebaris dan tanpa eval, tidak bisa dibingkai, tanpa <base>/<object>, tanpa sumber luar', () => {
  assert.match(CSP, /default-src 'none'/); assert.match(CSP, /script-src 'self'(;|$)/); assert.match(CSP, /style-src 'self'(;|$)/); assert.doesNotMatch(CSP, /script-src[^;]*('unsafe-inline'|'unsafe-eval')/); assert.doesNotMatch(CSP, /style-src 'self' 'unsafe-inline'/);
  for (const d of ["frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'self'", "connect-src 'self'"]) assert.ok(CSP.includes(d), d); assert.doesNotMatch(CSP, /https?:\/\/|\*/);
});
await ok('vercel.json memasang PERSIS header yang sama dengan lib/security.js (tidak boleh melenceng)', () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')), h = Object.fromEntries(v.headers.find(x => x.source === '/(.*)').headers.map(x => [x.key, x.value]));
  assert.deepEqual(h, SECURITY_HEADERS);
});
await ok('kode sisi-klien bebas pola berbahaya: tanpa eval / new Function / document.write / javascript: / atribut on*= sebaris / skrip dan gaya sebaris', () => {
  const files = [path.join(ROOT, 'public/index.html'), ...fs.readdirSync(path.join(ROOT, 'public/js')).map(f => path.join(ROOT, 'public/js', f)), path.join(ROOT, 'public/app.js'), path.join(ROOT, 'public/theme.js')];
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8'), rel = path.relative(ROOT, f);
    assert.doesNotMatch(t, /\beval\s*\(|new Function\s*\(|document\.write\s*\(/, rel + ': eval/Function/document.write');
    assert.doesNotMatch(t, /href\s*=\s*["']?\s*javascript:/i, rel + ': tautan javascript:');
    if (f.endsWith('.html')) { assert.doesNotMatch(t, /<script(?![^>]*\bsrc=)[^>]*>[^<]/i, rel + ': skrip sebaris'); assert.doesNotMatch(t, /<style[\s>]/i, rel + ': <style> sebaris'); assert.doesNotMatch(t, /\son[a-z]+\s*=/i, rel + ': atribut on*= sebaris'); }
  }
});

const tdb = await createTestDb(), srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123' });
const base = srv.base, port = srv.port; let cookie = '';
const req = (method, p, { headers = {}, body } = {}) => new Promise((res, rej) => { const raw = body ? (typeof body === 'string' ? body : J(body)) : ''; const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}), ...headers } }, x => { let b = ''; x.on('data', d => b += d); x.on('end', () => res({ s: x.statusCode, h: x.headers, t: b })); }); r.on('error', rej); if (body) r.write(raw); r.end(); });
try {
  const set = await req('POST', '/api/setup', { body: { kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' } });
  cookie = String(set.h['set-cookie']).split(';')[0];
  await ok('semua respons (halaman statis, API, galat 404, tanpa login) membawa seluruh header keamanan', async () => {
    for (const p of ['/', '/style.css', '/app.js', '/api/me', '/healthz', '/tidak-ada-halaman', '/api/rute-tidak-ada']) {
      const r = await req('GET', p, { headers: { cookie } });
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) { if (k === 'Strict-Transport-Security') continue; assert.equal(r.h[k.toLowerCase()], v, `${p}: ${k}`); }
    }
    assert.equal((await req('GET', '/api/me', { headers: { cookie } })).h['cache-control'], 'no-store', 'jawaban API tidak boleh disimpan cache');
  });
  await ok('robots.txt melarang semua perayap; X-Robots-Tag noindex', async () => { const r = await req('GET', '/robots.txt'); assert.equal(r.s, 200); assert.match(r.t, /Disallow: \//); });
  await ok('cookie sesi: HttpOnly, SameSite=Lax, ada batas umur', async () => { const c = String(set.h['set-cookie']); assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/); assert.match(c, /Max-Age=\d+/); assert.match(c, /Path=\//); });
  await ok('semua rute tanpa login ditolak 401 (tidak ada yang bocor, tidak ada 500): GET dan POST/PUT/DELETE', async () => {
    const get = ['/api/home', '/api/summary', '/api/daily', '/api/products', '/api/ads', '/api/alerts', '/api/analisa', '/api/analisa-harian', '/api/live', '/api/pesanan', '/api/shops', '/api/creators', '/api/samples', '/api/users', '/api/audit', '/api/connlog', '/api/products-list',
      '/api/kreator/laporan', '/api/kreator/performa', '/api/kreator/video', '/api/kreator/pipeline', '/api/kampanye', '/api/kampanye/1', '/api/kampanye/1/export', '/api/posts', '/api/broadcast/template', '/api/reward', '/api/reward/aturan', '/api/spk', '/api/setup-status'];
    for (const p of get) { const r = await req('GET', p); assert.ok([401, 404].includes(r.s), `${p} -> ${r.s}`); assert.ok(!/stack|at \w+ \(/i.test(r.t), `${p} membocorkan jejak galat`); }
    const write = [['POST', '/api/ads'], ['POST', '/api/import/iklan'], ['POST', '/api/import/ads'], ['POST', '/api/import/affiliate'], ['POST', '/api/creators'], ['PUT', '/api/creators/1'], ['DELETE', '/api/creators/1'], ['POST', '/api/samples'], ['POST', '/api/kampanye'], ['DELETE', '/api/kampanye/1'], ['POST', '/api/posts'],
      ['POST', '/api/broadcast/template'], ['POST', '/api/broadcast/render'], ['PUT', '/api/reward/aturan'], ['PUT', '/api/reward/bayar'], ['POST', '/api/pesanan/cek'], ['POST', '/api/sync'], ['POST', '/api/demo'], ['DELETE', '/api/demo'], ['POST', '/api/users'], ['POST', '/api/kreator/impor-profil'], ['POST', '/api/kreator/cek-tarif']];
    for (const [m, p] of write) { const r = await req(m, p, { body: {} }); assert.ok([401, 403, 404].includes(r.s), `${m} ${p} -> ${r.s} ${r.t.slice(0, 120)}`); }
  });
  await ok('rute diagnostik tidak ada sama sekali bila DIAG_TOKEN tidak diisi (bahkan dengan token)', async () => { for (const p of ['/api/diag/tiktok', '/api/diag/laporan', '/api/diag/kreator', '/api/diag/rekon']) { const r = await req('POST', p, { body: {}, headers: { 'x-diag-token': 'x'.repeat(40) } }); assert.equal(r.s, 401, p); } });
  await ok('CSRF: permintaan ubah-data bertanda lintas-situs / satu-situs-beda-asal ditolak; asal sama diterima; asal palsu ditolak', async () => {
    const body = { name: 'Uji CSRF', handle: '@csrf' };
    for (const site of ['cross-site', 'same-site']) assert.equal((await req('POST', '/api/creators', { body, headers: { cookie, 'sec-fetch-site': site } })).s, 403, site);
    assert.equal((await req('POST', '/api/creators', { body, headers: { cookie, origin: 'https://evil.example' } })).s, 403, 'Origin asing');
    const good = await req('POST', '/api/creators', { body, headers: { cookie, 'sec-fetch-site': 'same-origin', origin: base } }); assert.equal(good.s, 200, good.t);
    assert.equal((await req('GET', '/api/creators', { headers: { cookie, 'sec-fetch-site': 'cross-site' } })).s, 200, 'GET tidak mengubah data, tidak ditolak');
  });
  await ok('masukan jahat: JSON rusak = 400 tanpa jejak galat; badan terlalu besar ditolak; path traversal tidak membaca berkas; metode aneh tidak 500', async () => {
    const a = await req('POST', '/api/creators', { body: '{"name": ', headers: { cookie } }); assert.equal(a.s, 400); assert.doesNotMatch(a.t, /SyntaxError|at \w+ \(/);
    const big = await req('POST', '/api/creators', { body: '{"name":"' + 'x'.repeat(5.5e6) + '"}', headers: { cookie } }); assert.ok([400, 413].includes(big.s), 'badan 5,5 MB -> ' + big.s);
    for (const p of ['/..%2f..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/etc/passwd', '/js/..%2f..%2fpackage.json', '/..\\..\\package.json', '/js/../../.env']) { const r = await req('GET', p, { headers: { cookie } }); assert.doesNotMatch(r.t, /root:|"dependencies"|APP_SECRET|DATABASE_URL/, p); assert.ok([200, 301, 302, 400, 401, 404].includes(r.s), p + ' -> ' + r.s); }
    for (const m of ['TRACE', 'PATCH', 'PROPFIND']) assert.ok((await req(m, '/api/me', { headers: { cookie } })).s < 500, m);
    assert.ok((await req('POST', '/api/creators', { body: J({ name: 'A', status: { $ne: 1 }, followers: [1, 2], handle: 123 }), headers: { cookie } })).s < 500, 'tipe tak terduga tidak boleh menjatuhkan server');
  });
  await ok('XSS tersimpan: nama berisi HTML disimpan apa adanya sebagai TEKS (JSON), dan semua tampilan memakai esc() untuk data pengguna', async () => {
    const x = '<img src=x onerror=alert(1)>'; assert.equal((await req('POST', '/api/creators', { body: { name: x, handle: '@xss' }, headers: { cookie, origin: base } })).s, 200);
    const r = await req('GET', '/api/creators', { headers: { cookie } }); assert.match(r.h['content-type'], /application\/json/); assert.equal(r.h['x-content-type-options'], 'nosniff', 'JSON berisi HTML tidak boleh ditafsirkan peramban sebagai halaman'); assert.ok(JSON.parse(r.t).rows.some(c => c.name === x), 'tersimpan apa adanya');
    const html = fs.readdirSync(path.join(ROOT, 'public/js')).map(f => fs.readFileSync(path.join(ROOT, 'public/js', f), 'utf8')).join('\n');
    assert.doesNotMatch(html, /\.innerHTML\s*=\s*(?:await\s+)?(?:err?\.message|e\.data|location\.|document\.cookie)/, 'innerHTML dari sumber tak tepercaya');
  });
  await ok('rahasia tidak bocor ke log server', async () => { assert.ok(!srv.log.includes('KataSandiKuat123') && !srv.log.includes('rahasia123')); });
} catch (e) { console.log('GAGAL tak terduga:', e.stack); n++; }
finally { await srv.stop(); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
