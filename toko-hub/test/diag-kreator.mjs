// Menguji diagnostik akurasi kreator (lib/diag.js runKreatorAkurasi) terhadap server TikTok PALSU: membandingkan pesanan afiliasi di TikTok, database, dan halaman Kreator.
// Diagnostik hanya mengembalikan angka (tanpa nama/akun/id kreator) dan mati tanpa DIAG_TOKEN.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), TOKEN = crypto.randomBytes(24).toString('hex');
const money = a => ({ amount: String(a), currency: 'IDR' });
const aff = (id, t, i) => {
  let skus;
  if (i === 4) skus = [{ sku_id: 'x', quantity: 1 }];
  else if (i > 0 && i % 7 === 0) skus = [{ creator_username: 'dua_a', estimated_paid_commission: money(1000), actual_paid_commission: {} }, { creator_username: 'dua_b', estimated_paid_commission: money(5000), actual_paid_commission: {} }];
  else skus = [{ creator_username: `kreator${i % 5}`, estimated_paid_commission: money(2000), actual_paid_commission: i % 2 === 0 ? money(1500) : {}, content_id: 'C' + i, content_type: 'VIDEO', settlement_status: 'PENDING' }];
  return { id, create_time: t, status: 'DELIVERED', skus };
};
const recent = Array.from({ length: 30 }, (_, i) => aff(`AO-${i}`, now() - 600 - i * 3600, i));   // 30 pesanan afiliasi; hanya 25 pertama ada di toko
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
    if (P === '/order/202309/orders/search') return out({ orders: recent.slice(0, 25).map(o => ({ id: o.id, status: 'COMPLETED', create_time: o.create_time, payment: { sub_total: '50000' }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', quantity: 1, sale_price: '50000' }] })), next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P === '/affiliate_seller/202410/orders/search') {
      const size = Number(u.searchParams.get('page_size') || 10), off = Number(u.searchParams.get('page_token') || 0), list = [...recent].reverse();
      return out({ orders: list.slice(off, off + size), total_count: list.length, next_page_token: off + size < list.length ? String(off + size) : '' });
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const env = { DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API };
const srv = await startServer({ ...env, DIAG_TOKEN: TOKEN }), off = await startServer(env);
let n = 0, cookie = '';
const get = async (p, o = {}) => { const r = await fetch(srv.base + p, { ...o, headers: { 'content-type': 'application/json', cookie } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const diag = async (body = {}, base = srv.base, hdr = { 'x-diag-token': TOKEN }) => { const r = await fetch(base + '/api/diag/kreator-akurasi', { method: 'POST', headers: { 'content-type': 'application/json', ...hdr }, body: JSON.stringify(body) }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, j, raw }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(250); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
try {
  console.log('Diagnostik akurasi kreator (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(srv.base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${srv.base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await get('/api/connlog')).j.some(e => e.step.startsWith('afiliasi')));

  await ok('mati tanpa DIAG_TOKEN dan menolak token salah', async () => {
    assert.notEqual((await diag({}, off.base)).s, 200);
    assert.equal((await diag({}, srv.base, { 'x-diag-token': 'salah' })).s, 403);
    assert.equal((await diag({}, srv.base, {})).s, 403);
  });
  await ok('data cocok: komisi sama, tidak ada selisih kreator; 5 pesanan afiliasi memang belum ada di tabel pesanan', async () => {
    const r = await diag({ days: 30 }); assert.equal(r.s, 200, r.raw);
    assert.equal(r.j.tiktok.pesananMentah, 30); assert.equal(r.j.tiktok.pesananBerkreator, 29);   // AO-4 tanpa kreator
    assert.equal(r.j.tiktok.skuTanpaKreator, 1); assert.equal(r.j.tiktok.pesananBanyakKreator, 4);   // AO-7, 14, 21, 28
    assert.equal(r.j.silang.tiktokTidakAdaDiTabelPesanan, 5); assert.equal(r.j.database.tersambung, 24);
    assert.equal(r.j.silang.komisiBeda, 0); assert.equal(r.j.silang.kreatorBeda, 0); assert.equal(r.j.silang.tersambungTapiTidakAdaDiTikTok, 0);
    assert.equal(r.j.halamanKreator.pesananPenjualan, 24);
    assert.equal(r.j.perKreator.denganSelisih, 0, 'pembanding per kreator hanya memakai pesanan yang ada di toko dan terhitung penjualan');
    assert.equal(r.j.omzetBanding.pesananJual, 24); assert.equal(r.j.omzetBanding.grossDatabase, 24 * 50000);
    assert.equal(r.j.tiktok.sebaranNilai['pesanan.status'].DELIVERED, 30); assert.equal(r.j.tiktok.sebaranNilai['sku.settlement_status'].PENDING > 0, true);
  });
  await ok('selisih komisi terdeteksi, lengkap dengan nilainya', async () => {
    await q("UPDATE orders SET commission = commission + 700 WHERE order_no='AO-1'");
    const r = (await diag({})).j; assert.equal(r.silang.komisiBeda, 1); assert.equal(r.silang.totalSelisihAbsolut, 700);
    assert.deepEqual(r.silang.contohKomisiBeda, [{ tiktok: 2000, db: 2700, pstatus: 'COMPLETED' }]);
  });
  await ok('pesanan batal dan tersambung ke kreator: tidak ikut halaman Kreator, tapi komisinya terlihat sebagai "dibuang app"', async () => {
    await q("UPDATE orders SET pstatus='CANCELLED' WHERE order_no='AO-2'");
    const r = (await diag({})).j; assert.equal(r.perKreator.denganSelisih, 1, 'hanya kreator AO-1 (komisi diubah di langkah sebelumnya); pesanan batal bukan selisih'); assert.equal(r.halamanKreator.pesananPenjualan, 23); assert.equal(r.database.perPstatus.CANCELLED, 1); assert.equal(r.database.komisiDiPesananDibuangApp, 1500);
  });
  await ok('tautan salah dan tautan yang tidak ada di TikTok terdeteksi', async () => {
    await q("UPDATE orders SET creator_id=(SELECT id FROM creators WHERE handle='@kreator1') WHERE order_no='AO-0'");   // AO-0 milik kreator0 di TikTok
    await q("UPDATE orders SET creator_id=(SELECT id FROM creators WHERE handle='@kreator0') WHERE order_no='AO-4'");   // AO-4 tidak berkreator di TikTok
    const r = (await diag({})).j; assert.equal(r.silang.kreatorBeda, 1); assert.equal(r.silang.tersambungTapiTidakAdaDiTikTok, 1);
    assert.ok(r.perKreator.denganSelisih >= 2, 'kreator yang salah tautan muncul di perbandingan'); assert.equal(r.silang.contohTersambungTanpaTikTok.length, 1);
  });
  await ok('privasi: tidak ada nama/akun/id kreator maupun id pesanan di hasil', async () => {
    const r = await diag({}); assert.ok(!/kreator\d|dua_[ab]|AO-\d|CIPHER1|AT-PALSU/i.test(r.raw), 'hasil memuat identitas');
  });
} finally { await srv.stop(); await off.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
