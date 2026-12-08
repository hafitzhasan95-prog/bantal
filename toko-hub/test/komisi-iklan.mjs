// Komisi iklan toko (shop ads commission) dari pesanan afiliasi TikTok: disimpan terpisah (orders.commission_ads) dan dihitung sebagai biaya kreator.
// Bentuk bidang disalin dari hasil diagnostik di toko nyata: skus[].{estimated,actual}_paid_shop_ads_commission = {amount,currency}.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000);
const money = a => ({ amount: String(a), currency: 'IDR' });
// AO-0: komisi 1500 aktual + iklan toko 600 aktual | AO-1: komisi 2000 perkiraan + iklan 700 perkiraan | AO-2: tanpa komisi iklan | AO-3: iklan kosong {} dan komisi aktual
const recent = [
  { id: 'AO-0', skus: [{ creator_username: 'kreator_a', estimated_paid_commission: money(1500), actual_paid_commission: money(1500), estimated_paid_shop_ads_commission: money(600), actual_paid_shop_ads_commission: money(600), content_id: 'C0', content_type: 'VIDEO' }] },
  { id: 'AO-1', skus: [{ creator_username: 'kreator_a', estimated_paid_commission: money(2000), actual_paid_commission: {}, estimated_paid_shop_ads_commission: money(700), actual_paid_shop_ads_commission: {}, content_id: 'C1', content_type: 'VIDEO' }] },
  { id: 'AO-2', skus: [{ creator_username: 'kreator_b', estimated_paid_commission: money(1000), actual_paid_commission: {} }] },
  { id: 'AO-3', skus: [{ creator_username: 'kreator_b', estimated_paid_commission: money(900), actual_paid_commission: money(900), estimated_paid_shop_ads_commission: {}, actual_paid_shop_ads_commission: {} }] },
].map((o, i) => ({ ...o, create_time: now() - 600 - i * 3600 }));
const verify = (u, body, hdr) => {
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    const err = (code, message) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code, message })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30 });
    if (!verify(u, b, req.headers)) return err(36004001, 'tanda tangan / token salah');
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') return out({ orders: recent.map(o => ({ id: o.id, status: 'COMPLETED', create_time: o.create_time, payment: { sub_total: '50000' }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', quantity: 1, sale_price: '50000' }] })), next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P === '/affiliate_seller/202410/orders/search') return out({ orders: [...recent].reverse(), total_count: recent.length, next_page_token: '' });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API });
let n = 0, cookie = '';
const get = async (p, o = {}) => { const r = await fetch(srv.base + p, { ...o, headers: { 'content-type': 'application/json', cookie } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(250); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
try {
  console.log('Komisi iklan toko dari pesanan afiliasi (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(srv.base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${srv.base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await get('/api/connlog')).j.some(e => e.step.startsWith('afiliasi') && e.ok));

  await ok('komisi iklan toko tersimpan terpisah: aktual bila sudah dibayar, kalau belum perkiraannya, kosong = 0', async () => {
    const c = async no => (await q('SELECT commission, commission_ads FROM orders WHERE order_no=$1', [no]))[0];
    assert.deepEqual(await c('AO-0'), { commission: 1500, commission_ads: 600 });
    assert.deepEqual(await c('AO-1'), { commission: 2000, commission_ads: 700 });
    assert.deepEqual(await c('AO-2'), { commission: 1000, commission_ads: 0 });
    assert.deepEqual(await c('AO-3'), { commission: 900, commission_ads: 0 });
  });
  await ok('daftar kreator (/api/creators): komisi = komisi biasa + iklan toko', async () => {
    const r = (await get('/api/creators')).j.rows, a = r.find(x => x.handle === '@kreator_a'), b = r.find(x => x.handle === '@kreator_b');
    assert.equal(a.komisiTotal, 1500 + 600 + 2000 + 700); assert.equal(b.komisiTotal, 1000 + 900);
  });
  await ok('laporan Kreator: komisi memuat iklan toko dan rinciannya terpisah', async () => {
    const r = (await get('/api/kreator/laporan?type=bulan')).j;
    assert.equal(r.sekarang.komisi, 1500 + 600 + 2000 + 700 + 1000 + 900); assert.equal(r.sekarang.komisiIklan, 1300);
  });
  await ok('halaman Pesanan: komisi kreator per pesanan memuat iklan toko', async () => {
    const day = (await q("SELECT day FROM orders WHERE order_no='AO-0'"))[0].day, r = (await get('/api/pesanan?day=' + day)).j, row = r.pesanan.find(x => x.no === 'AO-0');
    assert.equal(row.komisiKreator, 2100);
  });
  await ok('estimasi biaya pesanan yang belum cair memakai komisi biasa + iklan toko (rumus economics)', async () => {
    const { economics, komisiTotal } = await import('../lib/pesanan.js');
    const o = { shop_id: 1, gross: 50000, commission: 2000, commission_ads: 700, pstatus: 'COMPLETED', fee_total: null }, ctx = { hpp: new Map([['1|SKU-A', 10000]]), rates: { other: 0.1, ship: 1000 } };
    const e = economics(o, [{ sku: 'SKU-A', qty: 1 }], ctx);
    assert.equal(komisiTotal(o), 2700); assert.equal(e.biaya, 5000 + 1000 + 2700); assert.equal(e.untung, 50000 - (5000 + 1000 + 2700) - 10000);
  });
  await ok('rahasia tidak bocor ke database mentah dan log', async () => { const dump = await tdb.dump(); assert.ok(!dump.includes('AT-PALSU') && !dump.includes('RT-PALSU')); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET)); });
} finally { await srv.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
