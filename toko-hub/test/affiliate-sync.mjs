// Menguji sinkron kreator & komisi dari pesanan afiliasi TikTok terhadap server TikTok PALSU.
// Bentuk respons pesanan afiliasi disalin dari hasil diagnostik di toko nyata (id, create_time, skus[].creator_username, *_paid_commission {amount,currency});
// perilaku yang BELUM diketahui dari API asli (filter tanggal, batas page_size, urutan, izin dicabut) ditiru sebagai skenario.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000);
const money = a => ({ amount: String(a), currency: 'IDR' });
// i = nomor urut (0 = terbaru). Variasi: komisi aktual vs perkiraan, kreator ganda, tanpa kreator, handle kreator yang sudah ada.
const aff = (id, t, i) => {
  let skus;
  if (i === 4) skus = [{ sku_id: 'x', quantity: 1 }];                                                               // afiliasi tanpa kreator -> dilewati
  else if (i > 0 && i % 7 === 0) skus = [{ creator_username: 'dua_a', estimated_paid_commission: money(1000), actual_paid_commission: {} }, { creator_username: 'dua_b', estimated_paid_commission: money(5000), actual_paid_commission: {} }];
  else skus = [{ creator_username: i === 3 ? '@Budi123' : `kreator${i % 5}`, estimated_paid_commission: money(2000), actual_paid_commission: i % 2 === 0 ? money(1500) : {}, content_id: 'C' + i, content_type: 'VIDEO' }];
  return { id, create_time: t, delivery_time: t + 3600, skus };
};
const recent = Array.from({ length: 120 }, (_, i) => aff(`AO-${i}`, now() - 600 - i * 3600, i));
const old = Array.from({ length: 150 }, (_, i) => aff(`OLD-${i}`, now() - (100 + i) * 86400, 1000 + i));
let AFF = recent, affCalls = 0;
const M = { honorFilter: true, rejectFilter: false, maxPage: 100, fail: false, sort: 'none', flaky: 0 };   // sort: none = diabaikan diam-diam | honor = urutan menurun | reject = ditolak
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
    if (P === '/order/202309/orders/search' && M.flaky > 0) { M.flaky--; return err(36009003, 'Internal error. Retry later. If the issue persists, contact platform support and provide the response request_id.'); }
    if (P === '/order/202309/orders/search') return out({ orders: recent.slice(0, 100).map(o => ({ id: o.id, status: 'COMPLETED', create_time: o.create_time, payment: { sub_total: '50000' }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', quantity: 1, sale_price: '50000' }] })), next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P === '/affiliate_seller/202410/orders/search') {
      affCalls++;
      if (M.fail) return err(105005, 'izin seller.affiliate_collaboration.read belum diberikan');
      const size = Number(u.searchParams.get('page_size') || 10);
      if (size > M.maxPage) return err(12052001, 'Invalid parameter: page_size exceeds the maximum allowed');
      let body = {}; try { body = JSON.parse(b || '{}'); } catch {}
      if ('create_time_ge' in body && M.rejectFilter) return err(12052002, 'Invalid parameter: create_time_ge is not supported');
      const sortP = u.searchParams.get('sort_order');
      if (sortP && M.sort === 'reject') return err(12052003, 'Invalid parameter: sort_order is not supported');
      let list = AFF; if ('create_time_ge' in body && M.honorFilter) list = list.filter(o => o.create_time >= body.create_time_ge && o.create_time < body.create_time_lt);
      if (!(sortP === 'DESC' && M.sort === 'honor')) list = [...list].reverse();   // alami: TERLAMA dulu, seperti API asli di toko nyata
      const off = Number(u.searchParams.get('page_token') || 0);
      return out({ orders: list.slice(off, off + size), total_count: list.length, next_page_token: off + size < list.length ? String(off + size) : '' });
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API });
const base = srv.base; let n = 0, cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(250); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const afLog = async () => (await get('/api/connlog')).j.filter(e => e.step.startsWith('afiliasi'));   // terbaru dulu
let SID;   // nomor toko asli: data contoh dibuat lalu dihapus, jadi bukan 1
const sync = async () => (await get(`/api/shops/${SID}/sync`, { method: 'POST' })).j;
try {
  console.log('Sinkron kreator & komisi dari pesanan afiliasi TikTok (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const mid = (await get('/api/creators', { method: 'POST', body: JSON.stringify({ name: 'Budi Manual', handle: '@budi123', status: 'dihubungi' }) })).j.id;   // kreator yang sudah dicatat manual
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await afLog()).length >= 1);
  SID = (await get('/api/shops')).j[0].id;

  await ok('sinkron pertama menarik riwayat penuh dan mencatat statistiknya (halaman, total_count, urutan, filter)', async () => {
    const l = (await afLog())[0]; assert.ok(l.ok, l.msg);
    assert.match(l.msg, /119 pesanan afiliasi, 99 dihubungkan ke kreator, 6 kreator baru/); assert.match(l.msg, /halaman 3, total_count TikTok 120, urutan naik, sort dikirim, filter tanggal dikirim, riwayat penuh/);
  });
  await ok('kreator dibuat dari creator_username; yang sudah dicatat manual dicocokkan (huruf besar-kecil & "@" diabaikan), tanpa duplikat', async () => {
    const h = (await q('SELECT handle FROM creators ORDER BY handle')).map(r => r.handle);
    assert.deepEqual(h, ['@budi123', '@dua_b', '@kreator0', '@kreator1', '@kreator2', '@kreator3', '@kreator4']);
    assert.equal((await q("SELECT COUNT(*)::int AS n FROM orders WHERE creator_id=$1", [mid]))[0].n, 1, 'AO-3 harus terhubung ke kreator manual yang sudah ada');
  });
  await ok('pesanan terhubung ke kreator; pesanan afiliasi tanpa kreator dan yang belum ada di toko dilewati', async () => {
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM orders WHERE creator_id IS NOT NULL'))[0].n, 99);   // 100 pesanan ada di toko, dikurangi AO-4 (tanpa kreator)
    assert.equal((await q("SELECT creator_id FROM orders WHERE order_no='AO-4'"))[0].creator_id, null);
  });
  await ok('komisi: aktual bila sudah dibayar, kalau belum perkiraannya; pesanan berkreator ganda dikaitkan ke kreator berkomisi terbesar', async () => {
    const c = async no => (await q("SELECT o.commission, c.handle FROM orders o JOIN creators c ON c.id=o.creator_id WHERE o.order_no=$1", [no]))[0];
    assert.deepEqual(await c('AO-0'), { commission: 1500, handle: '@kreator0' });   // aktual 1500
    assert.deepEqual(await c('AO-1'), { commission: 2000, handle: '@kreator1' });   // aktual kosong -> perkiraan 2000
    assert.deepEqual(await c('AO-7'), { commission: 5000, handle: '@dua_b' });      // dua kreator: yang terbesar
  });
  await ok('laporan Kreator (/api/creators) menampilkan pesanan, omzet, dan komisi per kreator dari data TikTok', async () => {
    const r = (await get('/api/creators')).j.rows.find(x => x.handle === '@dua_b');
    assert.equal(r.pesananTotal, 14); assert.equal(r.omzetTotal, 14 * 50000); assert.equal(r.komisiTotal, 14 * 5000);
  });
  await ok('sinkron ulang idempoten: tidak ada kreator ganda, jumlah terhubung sama', async () => {
    const r = await sync(); assert.equal(r.ok, true); assert.equal(r.afiliasi.ok, true); assert.equal(r.afiliasi.kreatorBaru, 0); assert.equal(r.afiliasi.dihubungkan, 99);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM creators'))[0].n, 7);
    assert.doesNotMatch((await afLog())[0].msg, /riwayat penuh/, 'sinkron berikutnya hanya 35 hari');
  });
  await ok('sort menurun diterima: berhenti dini setelah halaman yang sudah lebih tua dari jendela (filter tanggal diabaikan API)', async () => {
    AFF = recent.concat(old); M.honorFilter = false; M.sort = 'honor'; affCalls = 0;
    const r = await sync(); assert.equal(r.afiliasi.ok, true, JSON.stringify(r));
    assert.equal(affCalls, 3, `270 pesanan = 6 halaman; harus berhenti di halaman ke-3, panggilan: ${affCalls}`);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM orders WHERE creator_id IS NOT NULL'))[0].n, 99, 'pesanan lama (di luar jendela) tidak mengubah apa pun');
  });
  await ok('API mengabaikan sort (urutan naik, seperti toko nyata): menyisir semua halaman, hasil tetap benar', async () => {
    M.sort = 'none'; affCalls = 0; const r = await sync(); assert.equal(r.afiliasi.ok, true, JSON.stringify(r)); assert.equal(r.afiliasi.dihubungkan, 99);
    assert.equal(affCalls, 6, `270 pesanan = 6 halaman tanpa berhenti dini, panggilan: ${affCalls}`); assert.match((await afLog())[0].msg, /urutan naik/);
  });
  await ok('sort ditolak API: dilepas otomatis, tetap berhasil, dan pesan penolakan asli TikTok dicatat untuk dipelajari', async () => {
    M.sort = 'reject'; const r = await sync(); assert.equal(r.afiliasi.ok, true, JSON.stringify(r)); const m = (await afLog())[0].msg;
    assert.match(m, /sort ditolak API/); assert.match(m, /parameter ditolak TikTok: "Invalid parameter: sort_order is not supported/);
  });
  await ok('filter tanggal ditolak API: otomatis diulang tanpa filter, tetap berhasil, dan pesan penolakannya dicatat', async () => {
    M.rejectFilter = true; const r = await sync(); assert.equal(r.afiliasi.ok, true, JSON.stringify(r)); const m = (await afLog())[0].msg;
    assert.match(m, /filter tanggal ditolak API/); assert.match(m, /parameter ditolak TikTok: "Invalid parameter: create_time_ge is not supported/);
  });
  await ok('page_size dibatasi API: turun otomatis (50 -> 20) dan tetap berhasil', async () => {
    M.maxPage = 20; const r = await sync(); assert.equal(r.afiliasi.ok, true, JSON.stringify(r)); assert.equal(r.afiliasi.dihubungkan, 99);
  });
  await ok('galat sementara TikTok ("Internal error. Retry later", kode 36009003) diulang otomatis dan sinkron tetap berhasil', async () => {
    M.flaky = 2; const r = await sync(); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(M.flaky, 0, 'kedua galat sementara harus sudah dilewati lewat ulangan');
  });
  await ok('galat sementara yang menetap: menyerah setelah 3 percobaan, toko ditandai bermasalah, lalu pulih di sinkron berikutnya', async () => {
    M.flaky = 5; const r = await sync(); assert.equal(r.ok, false); assert.match(r.error, /36009003/); assert.equal(M.flaky, 2, 'tepat 3 percobaan (5 - 3)');
    assert.ok((await get('/api/shops')).j[0].last_error, 'harus tampil bermasalah');
    M.flaky = 0; assert.equal((await sync()).ok, true); assert.equal((await get('/api/shops')).j[0].last_error, null, 'pulih setelah sinkron berhasil');
  });
  await ok('izin afiliasi dicabut: sinkron pesanan tetap berhasil, toko TIDAK ditandai bermasalah, galat tercatat jelas', async () => {
    M.fail = true; const r = await sync(); assert.equal(r.ok, true); assert.equal(r.afiliasi.ok, false);
    assert.equal((await get('/api/shops')).j[0].last_error, null, 'toko tidak boleh jadi "Bermasalah" karena afiliasi');
    const l = (await afLog())[0]; assert.equal(l.ok, false); assert.match(l.msg, /seller\.affiliate_collaboration\.read/);
  });
  await ok('rahasia tidak bocor ke database mentah, Catatan koneksi, maupun log', async () => {
    const dump = await tdb.dump(); assert.ok(!dump.includes('AT-PALSU') && !dump.includes('RT-PALSU')); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET));
    const log = JSON.stringify((await get('/api/connlog')).j); assert.ok(!/kreator\d|dua_b|budi/i.test(log), 'nama pengguna kreator tidak perlu masuk Catatan koneksi');
  });
} finally { await srv.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
