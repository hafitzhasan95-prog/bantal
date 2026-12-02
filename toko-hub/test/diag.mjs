// Menguji pemeriksaan API TikTok oleh pengembang (lib/diag.js): mati tanpa DIAG_TOKEN, hanya-baca, dan hanya BENTUK respons (tanpa data pribadi).
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), TOKEN = crypto.randomBytes(24).toString('hex');
const OID = 'ORD-RAHASIA-123', BUYER = 'BUYER-RAHASIA-9', NAMA = 'Nama Pembeli Asli', HP = '081234567890', ALAMAT = 'Jl. Alamat Rahasia 7';
const verify = (u, body, hdr) => {
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
const seen = [];   // jalur yang benar-benar sampai ke "TikTok"
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    const err = (code, message) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code, message })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30 });
    if (!verify(u, b, req.headers)) return err(36004001, 'tanda tangan / token salah');
    seen.push(req.method + ' ' + P);
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') return out({ orders: [{ id: OID, status: 'AWAITING_SHIPMENT', create_time: now() - 300, user_id: BUYER, cancel_reason: 'Out of stock',
      payment: { sub_total: '50000', total_amount: '45000', currency: 'IDR', shipping_fee: '9000' }, recipient_address: { name: NAMA, phone_number: HP, full_address: ALAMAT },
      line_items: [{ product_name: 'Barang A', sku_name: 'Merah', sale_price: '25000', quantity: 2, seller_sku: 'SKU-A' }] }], next_page_token: '', total_count: 1 });
    if (P === '/order/202309/orders') { assert.equal(u.searchParams.get('ids'), OID, 'nilai {{oid}} yang ditangkap harus dipakai di langkah berikut'); return out({ orders: [{ id: OID, payment: { platform_discount: '1000', seller_discount: '2000' }, packages: [{ id: 'PKG-RAHASIA' }] }] }); }
    if (P === '/finance/202309/statements') return out({ statements: [{ id: 'ST-RAHASIA', statement_time: now(), settlement_amount: '123000' }] });
    if (P === '/analytics/202409/shop/performance') return out({ performance: { intervals: [{ start_date: '2026-11-30', sales: { overall: { gmv: { amount: '999000', currency: 'IDR' } } } }] } });
    if (P.startsWith('/analytics/')) return err(36009004, "Invalid API version. The 'version' query parameter is invalid.");
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb(), APP_SECRET = secret();
const env = { DATABASE_URL: tdb.url, APP_SECRET, APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API };
const off = await startServer(env);                       // tanpa DIAG_TOKEN
const on = await startServer({ ...env, DIAG_TOKEN: TOKEN });
let n = 0, cookie = '';
const call = async (base, body, hdr = {}, method = 'POST') => { const r = await fetch(base + '/api/diag/tiktok', { method, headers: { 'content-type': 'application/json', ...hdr }, body: method === 'POST' ? JSON.stringify(body) : undefined }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, j, raw }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  console.log('Pemeriksaan API TikTok oleh pengembang (diagnostik hanya-baca)');
  const r0 = await fetch(on.base + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) });
  cookie = r0.headers.get('set-cookie').split(';')[0];
  await fetch(on.base + '/api/demo', { method: 'DELETE', headers: { cookie } });
  const st = new URL((await fetch(on.base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${on.base}/auth/tiktok/callback?code=K&state=${st}`, { redirect: 'manual' }); await sleep(1500);

  const spec = { steps: [
    { name: 'cari pesanan', method: 'POST', path: '/order/202309/orders/search', query: { page_size: 3 }, body: { create_time_ge: '{{d3}}', create_time_lt: '{{now}}' }, capture: { oid: 'orders.0.id' } },
    { name: 'detail pesanan', method: 'GET', path: '/order/202309/orders', query: { ids: '{{oid}}' } },
    { name: 'pencairan', method: 'GET', path: '/finance/202309/statements', query: { page_size: 2 } },
    { name: 'analitik toko (versi tidak diketahui)', method: 'GET', path: '/analytics/{v}/shop/performance', versions: ['202405', '202406', '202409'], query: { start_date_ge: '{{ago7}}', end_date_lt: '{{tomorrow}}' } },
  ] };
  await ok('tanpa DIAG_TOKEN rute ini TIDAK ADA (diperlakukan seperti rute tak dikenal: perlu login)', async () => {
    const r = await call(off.base, spec, { 'x-diag-token': TOKEN }); assert.equal(r.s, 401); assert.equal(r.j.error, 'login');
  });
  await ok('dengan DIAG_TOKEN: tanpa header / token salah / metode GET ditolak (403)', async () => {
    assert.equal((await call(on.base, spec)).s, 403); assert.equal((await call(on.base, spec, { 'x-diag-token': 'salah' })).s, 403);
    assert.equal((await call(on.base, spec, { 'x-diag-token': TOKEN }, 'GET')).s, 403);
  });
  let r;
  await ok('token benar: langkah berurutan berjalan, nilai tangkapan ({{oid}}) dipakai di langkah berikut, versi API dipindai', async () => {
    r = await call(on.base, spec, { 'x-diag-token': TOKEN }); assert.equal(r.s, 200, r.raw); const [a, d, f, an] = r.j.steps;
    assert.ok(a.ok && d.ok && f.ok, JSON.stringify(r.j.steps.map(s => s.error))); assert.ok(an.ok); assert.deepEqual(an.invalidVersions, ['202405', '202406']); assert.equal(an.path, '/analytics/202409/shop/performance');
    assert.ok(an.shape.includes('amount: "999000"'), 'jumlah uang (bidang aman) boleh tampil: ' + an.shape);
  });
  await ok('yang dikembalikan hanya BENTUK: nilai bidang uang/status tampil, tapi nama, telepon, alamat, dan SEMUA ID tidak bocor', async () => {
    const raw = r.raw; const a = r.j.steps[0].shape;
    for (const f of ['status', 'cancel_reason', 'sub_total', 'total_amount', 'shipping_fee', 'currency']) assert.ok(a.includes(f), 'bidang tidak tampak: ' + f);
    assert.ok(a.includes('total_amount: "45000"') && a.includes('cancel_reason: "Out of stock"') && a.includes('status: "AWAITING_SHIPMENT"'), a);
    for (const leak of [OID, BUYER, NAMA, HP, ALAMAT, 'PKG-RAHASIA', 'ST-RAHASIA', 'SKU-A', 'Barang A', 'Merah', 'CIPHER1', 'AT-PALSU', SECRET, TOKEN]) assert.ok(!raw.includes(leak), 'BOCOR: ' + leak);
  });
  await ok('hanya-baca: path berverba tulis, akar di luar daftar putih, dan POST selain search/performance/query ditolak SEBELUM menyentuh TikTok', async () => {
    seen.length = 0;
    const bad = await call(on.base, { steps: [
      { name: 'batalkan', method: 'POST', path: '/order/202309/orders/cancel', body: {} },
      { name: 'kirim', method: 'POST', path: '/fulfillment/202309/packages/ship', body: {} },
      { name: 'buat produk', method: 'POST', path: '/product/202309/products', body: {} },
      { name: 'akar lain', method: 'GET', path: '/seller/202309/shops' },
      { name: 'path aneh', method: 'GET', path: '/order/202309/../../etc' },
      { name: 'PUT', method: 'PUT', path: '/order/202309/orders' },
      { name: 'hapus lewat GET', method: 'GET', path: '/product/202309/products/delete' },
    ] }, { 'x-diag-token': TOKEN });
    assert.equal(bad.s, 200); assert.ok(bad.j.steps.every(s => !s.ok && /tidak diizinkan/.test(s.error)), JSON.stringify(bad.j.steps.map(s => s.error)));
    assert.equal(seen.length, 0, 'tidak ada yang boleh sampai ke TikTok: ' + seen.join(', '));
  });
  await ok('laporan diagnostik: butuh token, hanya angka (tanpa kode/ID pembeli), dan rekonsiliasi per hari tersedia', async () => {
    const lap = async (hdr = {}) => { const r = await fetch(on.base + '/api/diag/laporan', { method: 'POST', headers: { 'content-type': 'application/json', ...hdr }, body: '{}' }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, j, raw }; };
    assert.equal((await lap()).s, 403); assert.equal((await lap({ 'x-diag-token': 'salah' })).s, 403);
    const r = await lap({ 'x-diag-token': TOKEN }); assert.equal(r.s, 200, r.raw); assert.ok(r.j.ringkas && Array.isArray(r.j.rekonsiliasi) && r.j.rekonsiliasi.length >= 1 && r.j.cakupan14hari);
    assert.ok(!/BUYER|buyer_hash|kode/i.test(r.raw), 'kode/ID pembeli tidak boleh ada di laporan diagnostik'); assert.equal((await fetch(off.base + '/api/diag/laporan', { method: 'POST', headers: { 'x-diag-token': TOKEN } })).status, 401, 'tanpa DIAG_TOKEN rute tidak ada');
  });
  await ok('laporan harian/mingguan/bulanan diagnostik: butuh token, hanya angka, tanpa kode pembeli dan nama; tanpa DIAG_TOKEN rutenya tidak ada', async () => {
    const lp = async (hdr = {}, b = '{"type":"bulan"}') => { const r = await fetch(on.base + '/api/diag/lap', { method: 'POST', headers: { 'content-type': 'application/json', ...hdr }, body: b }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, j, raw }; };
    assert.equal((await lp()).s, 403); assert.equal((await lp({ 'x-diag-token': 'salah' })).s, 403);
    const r = await lp({ 'x-diag-token': TOKEN }); assert.equal(r.s, 200, r.raw); assert.ok(r.j.kpi && r.j.pelanggan && r.j.seri && r.j.operasi && r.j.periode.type === 'bulan', r.raw.slice(0, 200));
    assert.ok(!/BUYER|buyer_hash|kode|nama|handle/i.test(r.raw), 'nama/kode pembeli tidak boleh ada di laporan diagnostik'); assert.equal((await fetch(off.base + '/api/diag/lap', { method: 'POST', headers: { 'x-diag-token': TOKEN } })).status, 401, 'tanpa DIAG_TOKEN rute tidak ada');
  });
  await ok('ringkasan Kreator diagnostik: butuh token, hanya angka (tanpa nama/akun/id), semua laporan berjalan tanpa galat, dan tanpa DIAG_TOKEN rutenya tidak ada', async () => {
    const kr = async (hdr = {}, b = '{}') => { const r = await fetch(on.base + '/api/diag/kreator', { method: 'POST', headers: { 'content-type': 'application/json', ...hdr }, body: b }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, j, raw }; };
    assert.equal((await kr()).s, 403); assert.equal((await kr({ 'x-diag-token': 'salah' })).s, 403);
    const r = await kr({ 'x-diag-token': TOKEN }); assert.equal(r.s, 200, r.raw); assert.ok(r.j.performa && r.j.video && r.j.reward && r.j.laporan && r.j.laporanMinggu, r.raw.slice(0, 300));
    for (const [k, v] of Object.entries(r.j.waktu)) assert.equal(typeof v, 'number', `${k}: ${v}`);
    assert.ok(!/handle|username|"name"|contact/i.test(r.raw), 'nama/akun/kontak tidak boleh ada di ringkasan diagnostik');
    assert.equal((await fetch(off.base + '/api/diag/kreator', { method: 'POST', headers: { 'x-diag-token': TOKEN } })).status, 401, 'tanpa DIAG_TOKEN rute tidak ada');
  });
  await ok('token pemeriksaan, token toko, dan app secret tidak bocor ke log server', async () => {
    assert.ok(!on.log.includes('AT-PALSU') && !on.log.includes(SECRET) && !on.log.includes(TOKEN), 'rahasia bocor ke log');
  });
} finally { await off.stop(); await on.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
