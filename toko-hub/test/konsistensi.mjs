// Menguji KONSISTENSI angka pesanan di semua halaman dan pengecekan langsung ke TikTok.
// Satu definisi penjualan (bukan sampel, bukan batal, bukan belum dibayar) harus memberi angka yang SAMA di Pesanan, Ringkasan (summary), Realtime (live) dan Analisa harian.
// Data: 8 pesanan hari ini: 4 terjual, 2 batal (satu di antaranya batal SETELAH dibayar dan punya transaksi refund), 1 belum dibayar, 1 sampel.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const mk = (id, status, sub, extra = {}) => ({ id, status, create_time: now() - 600 - Object.keys(ORD).length * 60, payment: { sub_total: String(sub), original_total_product_price: String(sub), total_amount: String(sub + 9000) }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', quantity: 1, sale_price: String(sub) }], ...extra });
const ORD = {};
const add = (id, status, sub, extra) => { ORD[id] = mk(id, status, sub, extra); };
add('S1', 'COMPLETED', 100000); add('S2', 'COMPLETED', 100000); add('A1', 'AWAITING_SHIPMENT', 60000); add('T1', 'IN_TRANSIT', 80000);
add('C1', 'CANCELLED', 50000, { cancel_reason: 'Tidak perlu lagi', cancellation_initiator: 'BUYER' }); add('C2', 'CANCELLED', 70000, { cancel_reason: 'Pengiriman gagal', cancellation_initiator: 'SYSTEM' });
add('U1', 'UNPAID', 40000); add('X1', 'COMPLETED', 30000, { is_sample_order: true });
const SETTLED = ['S1', 'S2', 'C2'];   // C2 batal setelah dibayar: ada transaksi refund di pencairan
const tx = id => ({ order_id: id, type: 'ORDER', settlement_amount: id === 'C2' ? '0' : '88000', revenue_amount: id === 'C2' ? '0' : '100000', fee_amount: id === 'C2' ? '0' : '-12000', platform_commission_amount: '-5000', affiliate_commission_amount: '0' });
const verify = (u, body, hdr) => {
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
let searchCalls = 0;
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30 });
    if (!verify(u, b, req.headers)) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ code: 36004001, message: 'tanda tangan / token salah' })); }
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') { searchCalls++; return out({ orders: Object.values(ORD), next_page_token: '', total_count: Object.keys(ORD).length }); }
    if (P === '/finance/202309/statements') return out({ statements: [{ id: 'ST1', statement_time: now() - 300 }], next_page_token: '' });
    if (P === '/finance/202309/statements/ST1/statement_transactions') return out({ statement_transactions: SETTLED.map(tx), next_page_token: '', total_count: SETTLED.length });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P === '/analytics/202405/shop/performance') return out({ performance: { intervals: [] } });
    if (P === '/analytics/202409/shop_videos/performance') return out({ videos: [], next_page_token: '' });
    if (P === '/affiliate_seller/202410/orders/search') return out({ orders: [], total_count: 0, next_page_token: '' });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API });
const base = srv.base; let cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 25000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(250); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const T = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
try {
  console.log('Konsistensi angka pesanan & pengecekan ke TikTok (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await q('SELECT COUNT(*)::int AS n FROM orders'))[0].n >= 8 && (await q('SELECT COUNT(*)::int AS n FROM orders WHERE settled IS NOT NULL'))[0].n >= 3);

  await ok('pesanan batal yang punya transaksi refund tetap berstatus batal (tidak berubah jadi "selesai")', async () => {
    assert.equal((await q("SELECT status FROM orders WHERE order_no='C2'"))[0].status, 'batal'); assert.equal((await q("SELECT status FROM orders WHERE order_no='S1'"))[0].status, 'selesai');
  });
  await ok('Pesanan: rincian cocok (total 8 = 2 batal + 1 belum dibayar + 1 sampel + 4 terjual) dan omzet hanya dari penjualan', async () => {
    const d = (await get(`/api/pesanan?day=${T}`)).j, s = d.ringkas;
    assert.deepEqual([s.total, s.batal, s.belumDibayar, s.sampelAktif, s.pesananJual, s.omzet], [8, 2, 1, 1, 4, 340000]); assert.equal(s.batal + s.belumDibayar + s.sampelAktif + s.pesananJual, s.total, 'rincian harus menjumlah ke total');
    assert.deepEqual(d.perStatus, { COMPLETED: 3, CANCELLED: 2, AWAITING_SHIPMENT: 1, IN_TRANSIT: 1, UNPAID: 1 }, 'jumlah per status memakai nama status asli TikTok');
  });
  await ok('Ringkasan (summary), Realtime (live), dan Analisa harian memberi angka penjualan yang SAMA dengan halaman Pesanan', async () => {
    const sm = (await get(`/api/summary?from=${T}&to=${T}`)).j, lv = (await get('/api/live')).j, ah = (await get(`/api/analisa-harian?from=${T}&to=${T}`)).j;
    assert.deepEqual([sm.totals.pesanan, sm.totals.omzet], [4, 340000], 'summary'); assert.deepEqual([lv.count, lv.omzet, lv.semua, lv.batal, lv.sampel], [4, 340000, 8, 2, 1], 'live'); assert.deepEqual([ah.app.pesananJual, ah.app.omzet], [4, 340000], 'analisa harian');
    assert.deepEqual(lv.perStatus, { COMPLETED: 3, CANCELLED: 2, AWAITING_SHIPMENT: 1, IN_TRANSIT: 1, UNPAID: 1 });
  });
  await ok('Kreator dan Iklan memakai definisi yang sama: pesanan batal/sampel/belum dibayar tidak ikut omzet toko', async () => {
    await get('/api/ads', { method: 'POST', body: J({ shop_id: (await get('/api/shops')).j[0].id, day: T, spend: 34000, ad_revenue: 0 }) });
    const ads = (await get('/api/ads')).j, hari = ads.periode.find(x => x.label === 'Hari ini'); assert.equal(hari.omzetToko, 340000); assert.ok(Math.abs(hari.persenOmzet - 0.1) < 1e-9, 'biaya iklan 34.000 / omzet 340.000 = 10%');
  });
  await ok('cek langsung ke TikTok: cocok bila sama; hanya angka yang dikembalikan', async () => {
    const r = (await get(`/api/pesanan/cek?day=${T}`, { method: 'POST' })).j; assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.cocok, true); assert.deepEqual([r.tiktok.semua, r.aplikasi.semua, r.hilang, r.kelebihan, r.statusBeda, r.diperbarui], [8, 8, 0, 0, 0, 0]);
    assert.deepEqual(r.tiktok.perStatus, r.aplikasi.perStatus); assert.ok(!/"(S1|S2|A1|T1|C1|C2|U1|X1|N1)"/.test(JSON.stringify(r)), 'tidak ada nomor pesanan di hasil');
  });
  await ok('cek menemukan pesanan yang belum masuk dan status yang berubah di TikTok, lalu langsung memperbaikinya; cek ulang = cocok', async () => {
    add('N1', 'AWAITING_SHIPMENT', 90000); ORD.A1.status = 'IN_TRANSIT';
    const r = (await get(`/api/pesanan/cek?day=${T}`, { method: 'POST' })).j; assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.cocok, false); assert.deepEqual([r.tiktok.semua, r.aplikasi.semua, r.hilang, r.statusBeda, r.diperbarui], [9, 8, 1, 1, 2]);
    assert.equal((await q("SELECT pstatus FROM orders WHERE order_no='N1'"))[0].pstatus, 'AWAITING_SHIPMENT'); assert.equal((await q("SELECT pstatus FROM orders WHERE order_no='A1'"))[0].pstatus, 'IN_TRANSIT');
    const again = (await get(`/api/pesanan/cek?day=${T}`, { method: 'POST' })).j; assert.equal(again.cocok, true); assert.equal(again.aplikasi.semua, 9);
    const s = (await get(`/api/pesanan?day=${T}`)).j.ringkas; assert.deepEqual([s.total, s.pesananJual, s.omzet], [9, 5, 430000]);
  });
  await ok('pesanan yang hilang di TikTok (mis. dihapus) terdeteksi sebagai "kelebihan" di aplikasi', async () => {
    delete ORD.U1; const r = (await get(`/api/pesanan/cek?day=${T}`, { method: 'POST' })).j; assert.equal(r.kelebihan, 1); assert.equal(r.cocok, false); assert.equal(r.tiktok.semua, 8); assert.equal(r.aplikasi.semua, 9);
  });
  await ok('dua pengecekan bersamaan: satu jalan, satu ditolak sementara (tidak membanjiri API TikTok)', async () => {
    await sleep(100); const [a, b] = await Promise.all([get(`/api/pesanan/cek?day=${T}`, { method: 'POST' }), get(`/api/pesanan/cek?day=${T}`, { method: 'POST' })]);
    assert.deepEqual([a.s, b.s].sort(), [200, 429]); assert.match((a.s === 429 ? a : b).j.error, /masih berjalan/);
  });
  await ok('izin: hanya yang boleh mengelola toko; pembaca ditolak; tanggal tidak valid dianggap hari ini; harus POST', async () => {
    const pw = 'SementaraKuat99'; assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'Tes', username: 'baca', role: 'pembaca', password: pw }) })).s, 200);
    const r = await get('/api/login', { method: 'POST', body: J({ username: 'baca', password: pw }) }), ck = r.h.get('set-cookie').split(';')[0], np = pw + 'Baru1', r2 = await as(ck, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) });
    assert.equal((await as(r2.h.get('set-cookie').split(';')[0], '/api/pesanan/cek', { method: 'POST' })).s, 403); assert.equal((await get('/api/pesanan/cek')).s === 200, false, 'GET tidak boleh menjalankan pengecekan');
    await sleep(200); assert.equal((await get('/api/pesanan/cek?day=bukan-tanggal', { method: 'POST' })).j.day, T);
  });
  await ok('rahasia tidak bocor ke database mentah maupun log', async () => { const dump = await tdb.dump(); assert.ok(!dump.includes('AT-PALSU') && !dump.includes('RT-PALSU')); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET)); });
} catch (e) { console.log('GAGAL tak terduga:', e.stack); n++; }
finally { await srv.stop(); await new Promise(r => mock.close(r)); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
