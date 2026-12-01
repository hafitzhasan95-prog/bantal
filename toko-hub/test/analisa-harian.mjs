// Menguji Analisa harian / periode terhadap server TikTok PALSU. Angka dibuat bulat supaya semuanya bisa dihitung tangan:
// 8 hari x 3 pesanan cair (harga 100.000, potongan 12.000, modal 40.000 => untung 48.000 per pesanan) + hari ini 2 pesanan (1 belum cair, 1 batal);
// analitik TikTok: 7 hari terakhir (GMV 2.000.000/hari, 30 pesanan, 600 pengunjung, 20.000 tayangan, 500 dilihat) vs sebelumnya (1.000.000, 20, 500, 25.000, 500). Hari ini: analitik belum terbit.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), DAY = 86400;
const wib = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10), TODAY = wib(Date.now());
const daysAgoOf = d => Math.round((Date.parse(TODAY + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / (DAY * 1000));
const dayStr = n => wib(Date.now() - n * DAY * 1000);
const verify = (u, body, hdr) => {
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
let seq = 0;
const ord = ({ id, ago, status, user, sub = 100000, cancel, initiator }) => ({ id, status, create_time: now() - ago, user_id: user, is_cod: false, is_sample_order: false, payment_method_name: 'Transfer bank', cancel_reason: cancel, cancellation_initiator: initiator,
  payment: { sub_total: String(sub), original_total_product_price: String(sub), total_amount: String(sub + 9000), currency: 'IDR' }, line_items: [{ id: 'L' + (++seq), product_name: 'Kunci Pas', sku_name: '12 Pcs', seller_sku: 'KP-12', sku_id: 'ID-KP', sale_price: String(sub), original_price: String(sub), quantity: 1 }] });
const ORD = [], SETTLED = [];
for (let d = 1; d <= 8; d++) for (let k = 0; k < 3; k++) { const o = ord({ id: `S${d}-${k}`, ago: d * DAY - k * 60, status: 'COMPLETED', user: `B${d}${k}` }); ORD.push(o); SETTLED.push(o.id); }
ORD.push(ord({ id: 'T1', ago: 300, status: 'AWAITING_SHIPMENT', user: 'BT1' }));
ORD.push(ord({ id: 'T2', ago: 240, status: 'CANCELLED', user: 'BT2', cancel: 'Tidak perlu lagi', initiator: 'BUYER' }));
const txOf = id => ({ order_id: id, type: 'ORDER', settlement_amount: '88000', revenue_amount: '100000', fee_amount: '-12000', platform_commission_amount: '-5000', affiliate_commission_amount: '0', isr_income_tax_amount: '-500', shipping_cost_amount: '-2000' });
const interval = D => { const a = daysAgoOf(D), cur = a <= 7, g = cur ? 2000000 : 1000000;
  return { start_date: D, end_date: D, gmv: { amount: String(g) + '.00', currency: 'IDR' }, orders: cur ? 30 : 20, sku_orders: cur ? 30 : 20, units_sold: cur ? 33 : 22, buyers: 28, avg_product_page_visitors: cur ? 600 : 500, product_impressions: cur ? 20000 : 25000, product_page_views: 500, refunds: { amount: '0.00' }, cancellations_and_returns: 2,
    gmv_breakdowns: [{ type: 'LIVE', amount: '0.00' }, { type: 'VIDEO', amount: String(g * 0.75) }, { type: 'PRODUCT_CARD', amount: String(g * 0.25) }] }; };
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    const err = (code, message) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code, message })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30 });
    if (!verify(u, b, req.headers)) return err(36004001, 'tanda tangan / token salah');
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') return out({ orders: ORD, next_page_token: '', total_count: ORD.length });
    if (P === '/finance/202309/statements') return out({ statements: [{ id: 'ST1', statement_time: now() - 600 }], next_page_token: '' });
    if (P === '/finance/202309/statements/ST1/statement_transactions') return out({ statement_transactions: SETTLED.map(txOf), next_page_token: '', total_count: SETTLED.length });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P === '/affiliate_seller/202410/orders/search') return out({ orders: [], total_count: 0, next_page_token: '' });
    if (P === '/analytics/202405/shop/performance') {   // satu interval per hari di jendela yang diminta, KECUALI hari ini (analitik belum terbit)
      const a = u.searchParams.get('start_date_ge'), z = u.searchParams.get('end_date_lt'), iv = [];
      for (let t = Date.parse(a + 'T00:00:00Z'); t < Date.parse(z + 'T00:00:00Z'); t += DAY * 1000) { const D = new Date(t).toISOString().slice(0, 10); if (D < TODAY) iv.push(interval(D)); }
      return out({ latest_available_date: dayStr(1), performance: { intervals: iv } });
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API });
const base = srv.base; let n = 0, cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', ...(o.cookie === false ? {} : { cookie }) } }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, j, raw, h: r.headers }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 40000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(300); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const A = (from, to) => get(`/api/analisa-harian?from=${from}&to=${to}`);
try {
  console.log('Analisa harian / periode (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=K&state=${st}`, { redirect: 'manual' });
  await until(async () => (await get('/api/connlog')).j.some(e => e.step.startsWith('afiliasi') && e.ok) && (await q('SELECT COUNT(*)::int AS n FROM shop_daily'))[0].n >= 100);
  await get('/api/products/KP-12', { method: 'PUT', body: JSON.stringify({ hpp: '40000' }) });

  await ok('tanpa login ditolak (401)', async () => assert.equal((await get('/api/analisa-harian', { cookie: false })).s, 401));
  let W7;
  await ok('7 hari (H-7..H-1): GMV, pesanan, pengunjung, tayangan, dilihat langsung dari analitik TikTok; CTR, konversi, AOV dihitung benar', async () => {
    W7 = (await A(dayStr(7), dayStr(1))).j; const t = W7.tiktok;
    assert.equal(W7.harian.length, 7); assert.deepEqual({ g: t.gmv, o: t.orders, v: t.visitors, i: t.impressions, p: t.page_views, h: t.hari }, { g: 14000000, o: 210, v: 4200, i: 140000, p: 3500, h: 7 });
    assert.ok(Math.abs(t.ctr - 0.025) < 1e-12 && Math.abs(t.konversi - 0.05) < 1e-12); assert.equal(t.aov, Math.round(14000000 / 210)); assert.equal(t.tersedia, true);
    assert.deepEqual([t.gmv_live, t.gmv_video, t.gmv_card], [0, 10500000, 3500000], 'komposisi GMV per jenis konten');
  });
  await ok('perubahan dibanding 7 hari sebelumnya: GMV +100%, pesanan +50%, CTR +0,5 poin, konversi +1 poin', async () => {
    const d = W7.delta, s = W7.sebelumnya; assert.deepEqual({ g: s.gmv, o: s.orders }, { g: 7000000, o: 140 });
    assert.ok(Math.abs(d.gmv - 1) < 1e-9 && Math.abs(d.orders - 0.5) < 1e-9 && Math.abs(d.visitors - (4200 - 3500) / 3500) < 1e-9 && Math.abs(d.ctrPoin - 0.005) < 1e-9 && Math.abs(d.konversiPoin - 0.01) < 1e-9, JSON.stringify(d));
  });
  await ok('hari berjalan tanpa analitik: perubahan dihitung dari RATA-RATA PER HARI (6 hari beranalitik vs 7 hari sebelumnya), bukan total', async () => {
    const r = (await A(dayStr(6), TODAY)).j; assert.equal(r.tiktok.hari, 6); assert.equal(r.sebelumnya.hari, 7); assert.equal(r.deltaPerHari, true);
    assert.equal(r.tiktok.gmv, 12000000); assert.equal(r.sebelumnya.gmv, 8000000);   // total (bukan rata-rata) tetap apa adanya
    assert.ok(Math.abs(r.delta.gmv - (2000000 / (8000000 / 7) - 1)) < 1e-9, 'GMV: ' + r.delta.gmv); assert.ok(Math.abs(r.delta.gmv - 0.75) < 1e-9);
    assert.equal(W7.deltaPerHari, false, 'jumlah hari sama: perubahan dari total, seperti sebelumnya');
  });
  await ok('untung per hari dari pesanan (rumus yang sama dengan halaman Pesanan): 3 x 48.000 = 144.000/hari; periode 1.008.000, margin 48%', async () => {
    assert.ok(W7.harian.every(h => h.pesananJual === 3 && h.omzet === 300000 && h.untung === 144000 && h.biaya === 36000 && h.modal === 120000), JSON.stringify(W7.harian[0]));
    assert.deepEqual({ o: W7.app.omzet, u: W7.app.untung, b: W7.app.biaya, m: W7.app.modal, t: W7.app.tanpaModal }, { o: 2100000, u: 1008000, b: 252000, m: 840000, t: 0 }); assert.ok(Math.abs(W7.app.margin - 0.48) < 1e-12);
  });
  await ok('hari ini: analitik TikTok belum terbit -> ditandai; angka aplikasi tetap ada (1 pesanan jual belum cair = estimasi 48.000, 1 batal)', async () => {
    const r = (await A(TODAY, TODAY)).j, h = r.harian[0]; assert.equal(h.analitik, false); assert.equal(h.gmv, null); assert.equal(r.tiktok.tersedia, false); assert.deepEqual(r.tiktok.hariTanpaAnalitik, [TODAY]);
    assert.deepEqual({ a: h.pesananApp, j: h.pesananJual, b: h.batal, o: h.omzet, u: h.untung, e: h.estimasi }, { a: 2, j: 1, b: 1, o: 100000, u: 48000, e: 1 }); assert.ok(Math.abs(r.rate.persenBiaya - 0.10) < 1e-9);
  });
  await ok('3 bulan (90 hari) dan batas 120 hari: tidak gagal, jumlah hari benar', async () => {
    assert.equal((await A(dayStr(89), TODAY)).j.harian.length, 90); assert.equal((await A(dayStr(400), TODAY)).j.harian.length, 120);
  });
  await ok('pola jam pesanan: 24 jam, jumlahnya = pesanan penjualan pada periode', async () => { assert.equal(W7.jam.length, 24); assert.equal(W7.jam.reduce((a, b) => a + b, 0), 21); });
  await ok('tanpa modal (HPP) untung TIDAK ditebak: kosong, margin kosong, dan jumlah pesanan tanpa modal dilaporkan', async () => {
    await get('/api/products/KP-12', { method: 'PUT', body: JSON.stringify({ hpp: '' }) }); const r = (await A(dayStr(7), dayStr(1))).j;
    assert.equal(r.app.untung, null); assert.equal(r.app.margin, null); assert.equal(r.app.tanpaModal, 21); assert.ok(r.harian.every(h => h.untung === null)); assert.equal(r.tiktok.gmv, 14000000, 'angka TikTok tidak terpengaruh modal');
  });
  await ok('rahasia tidak bocor ke jawaban maupun log', async () => { const raw = (await A(dayStr(7), dayStr(1))).raw; assert.ok(!raw.includes('AT-PALSU') && !raw.includes(SECRET) && !srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET)); });
} finally { await srv.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
