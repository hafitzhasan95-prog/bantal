// Menguji aturan modal (HPP) per produk & variasi: daftar awal, pencocokan pada nama produk nyata (judul · variasi), penerapan saat sinkron, modal manual menang,
// aturan yang paling spesifik menang, validasi, izin, dan efeknya pada halaman Pesanan.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
// Katalog palsu dengan nama persis seperti toko nyata (judul etalase panjang + variasi)
const ACC = 'Accuro Air Aki Kering Cairan Vitamin Perbaikan Perawatan Aki Eccu Kering Basah Motor Mobil', ACC2 = 'Accuro Cairan Perawatan Aki Motor Mobil Basah Air Accu Cairan Perawatan Kendaraan', KAR = 'Karpet Karet Spakbor Truk Isi 2 Pcs Karet Slebor Lumpur Pickup Traga L300', ULT = 'Ultragloss Pengkilap Serbaguna Kinclong KAM 100ml 250ml untuk Pengkilap Dashboard';
const CAT = [
  { id: 'P1', title: ACC, skus: [['A250', '250ml'], ['A500', '500ml']] }, { id: 'P2', title: ACC2, skus: [['B250', '250ml'], ['B500', '500ml']] },
  { id: 'P3', title: ULT, skus: [['U60', '60ml'], ['U100', '100ml'], ['U250', '250ml']] }, { id: 'P4', title: 'Foam Cleaner 500ml Free Kain Lap Microfiber Pembersih Interior', skus: [['F1', null]] },
  { id: 'P5', title: KAR, skus: [['K1', 'Truk Dump (50x40 cm)'], ['K2', 'Truk Fuso(70x60 cm)'], ['K3', 'Truk Fuso(60x50 cm)'], ['K4', 'L300 (30X25 cm)'], ['K5', 'Pick Up (40x30 cm)'], ['K6', 'Traga (40x25 cm)'], ['K7', 'Truk (60 x 40 cm)']] },
  { id: 'P6', title: 'Paket 2PCS Accuro Cairan Perawatan Aki Motor Mobil Lebih Hemat', skus: [['PK2', null]] }, { id: 'P7', title: 'Rok Floral Motif Bunga Bawahan Wanita', skus: [['R1', null]] },
];
const orders = [['O1', 'A250'], ['O2', 'B500'], ['O3', 'K1']].map(([id, sku], i) => ({ id, status: 'AWAITING_SHIPMENT', create_time: now() - 600 - i * 60, payment: { sub_total: '50000' }, line_items: [{ seller_sku: sku, product_name: 'x', quantity: 1, sale_price: '50000' }] }));
const verify = (u, body, hdr) => { const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token; return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU'; };
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30 });
    if (!verify(u, b, req.headers)) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ code: 36004001, message: 'tanda tangan / token salah' })); }
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') return out({ orders, next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: CAT.map(p => ({ id: p.id, title: p.title, skus: p.skus.map(([id]) => ({ id, seller_sku: id, inventory: [{ quantity: 10 }] })) })), next_page_token: '' });
    const m = P.match(/^\/product\/202309\/products\/(P\d)$/);
    if (m) { const p = CAT.find(x => x.id === m[1]); return out({ skus: p.skus.map(([id, v]) => ({ id, sales_attributes: v ? [{ value_name: v }] : [] })) }); }
    if (P === '/analytics/202405/shop/performance') return out({ performance: { intervals: [] } });
    if (P === '/analytics/202409/shop_videos/performance') return out({ videos: [], next_page_token: '' });
    if (P === '/affiliate_seller/202410/orders/search') return out({ orders: [], total_count: 0, next_page_token: '' });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb(), env = { DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API };
let srv = await startServer(env), cookie = '';
const get = async (p, o = {}) => { const r = await fetch(srv.base + p, { ...o, headers: { 'content-type': 'application/json', cookie, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const as = async (ck, p, o = {}) => { const r = await fetch(srv.base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null) }; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 25000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(250); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const hpp = async () => Object.fromEntries((await q('SELECT sku, hpp, hpp_src FROM products')).map(r => [r.sku, [r.hpp, r.hpp_src]]));
try {
  console.log('Aturan modal (HPP) per produk & variasi');
  await ok('daftar awal pemilik toko terisi SEKALI saat migrasi: 12 aturan', async () => {
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM hpp_rules'))[0].n, 12); const r = await q("SELECT hpp FROM hpp_rules WHERE produk='accuro' ORDER BY hpp"); assert.deepEqual(r.map(x => x.hpp), [4000, 6000]);
    assert.equal((await q("SELECT hpp FROM hpp_rules WHERE produk='foam cleaner'"))[0].hpp, 29000);
  });
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(srv.base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${srv.base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await q('SELECT COUNT(*)::int AS n FROM products'))[0].n >= 17 && (await q('SELECT COUNT(*)::int AS n FROM order_items'))[0].n >= 3);
  await sleep(500);

  await ok('modal terisi otomatis saat sinkron pada nama nyata: beberapa etalase Accuro sama-sama memakai modal ukuran yang sama; variasi yang tidak ada di daftar dibiarkan kosong', async () => {
    const h = await hpp();
    for (const [sku, v] of Object.entries({ A250: 4000, B250: 4000, A500: 6000, B500: 6000, U100: 14000, U250: 20000, F1: 29000, K1: 17250, K2: 40250, K4: 9200, K5: 17250, K7: 40250 })) assert.deepEqual(h[sku], [v, 'aturan'], sku);
    for (const sku of ['U60', 'K3', 'K6', 'PK2', 'R1']) assert.deepEqual(h[sku], [null, null], sku + ' tidak ada di daftar: tidak boleh ditebak');
  });
  await ok('variasi dikenali walau tulisan berbeda: spasi, huruf besar, dan tanda kurung diabaikan (Truk (60 x 40 cm) = Truk (60x40cm); L300 (30X25 cm) = L300 (30x25cm))', async () => { const h = await hpp(); assert.equal(h.K7[0], 40250); assert.equal(h.K4[0], 9200); });
  await ok('Pesanan memakai modal dari aturan: pesanan Accuro 250ml = modal 4.000; Accuro 500ml = 6.000; Spakbor Truk Dump = 17.250', async () => {
    const T = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), d = (await get(`/api/pesanan?day=${T}`)).j, by = Object.fromEntries(d.pesanan.map(o => [o.barang[0].sku, o.modal]));
    assert.deepEqual([by.A250, by.B500, by.K1], [4000, 6000, 17250]);
  });
  await ok('API aturan: daftar dengan jumlah produk cocok, dan ringkasan (12 produk terisi dari 17)', async () => {
    const r = (await get('/api/hpp-rules')).j, acc250 = r.rules.find(x => x.produk === 'accuro' && x.varian === '250ml'); assert.equal(acc250.cocok, 2); assert.deepEqual([r.produk.total, r.produk.denganModal, r.produk.dariAturan, r.produk.manual, r.produk.tanpaModal], [17, 12, 12, 0, 5]);
  });
  await ok('modal manual menang atas aturan; mengubah aturan tidak menimpanya; dikosongkan = kembali ke aturan', async () => {
    assert.equal((await get('/api/products/A250', { method: 'PUT', body: J({ hpp: 4500 }) })).s, 200); assert.deepEqual((await hpp()).A250, [4500, 'manual']);
    const id = (await get('/api/hpp-rules')).j.rules.find(x => x.produk === 'accuro' && x.varian === '250ml').id;
    assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J({ id, produk: 'accuro', varian: '250ml', hpp: 5000 }) })).s, 200);
    const h = await hpp(); assert.deepEqual(h.A250, [4500, 'manual'], 'manual tidak ditimpa'); assert.deepEqual(h.B250, [5000, 'aturan'], 'etalase lain ikut aturan baru');
    await get('/api/products/A250', { method: 'PUT', body: J({ hpp: '' }) }); assert.deepEqual((await hpp()).A250, [5000, 'aturan']);
  });
  await ok('aturan yang paling spesifik menang: "accuro" saja (3.000) tidak menimpa "accuro 250ml"; "paket 2pcs accuro" mengisi paket yang tidak punya variasi', async () => {
    assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J({ produk: 'accuro', varian: '', hpp: 3000 }) })).s, 200);
    let h = await hpp(); assert.equal(h.A250[0], 5000); assert.equal(h.A500[0], 6000); assert.deepEqual(h.PK2, [3000, 'aturan'], 'paket tanpa variasi kena aturan umum "accuro"');
    assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J({ produk: 'paket 2pcs accuro', varian: '', hpp: 7500 }) })).s, 200); h = await hpp(); assert.equal(h.PK2[0], 7500, 'aturan lebih spesifik menang');
  });
  await ok('menghapus aturan mengosongkan produk yang modalnya berasal dari aturan itu (dan hanya itu)', async () => {
    const r = (await get('/api/hpp-rules')).j.rules, id = r.find(x => x.produk === 'paket 2pcs accuro').id; assert.equal((await get('/api/hpp-rules/' + id, { method: 'DELETE' })).s, 200);
    let h = await hpp(); assert.deepEqual(h.PK2, [3000, 'aturan'], 'kembali ke aturan umum'); const gid = r.find(x => x.produk === 'accuro' && x.varian === '').id; await get('/api/hpp-rules/' + gid, { method: 'DELETE' }); h = await hpp(); assert.deepEqual(h.PK2, [null, null]); assert.equal(h.A500[0], 6000);
  });
  await ok('validasi: judul kosong / terlalu pendek, modal bukan angka atau negatif, dan aturan ganda ditolak; tidak ada yang tersimpan', async () => {
    const before = (await q('SELECT COUNT(*)::int AS n FROM hpp_rules'))[0].n;
    for (const b of [{ produk: '', varian: 'x', hpp: 1 }, { produk: '!', varian: '', hpp: 1 }, { produk: 'abc', hpp: 'abc' }, { produk: 'abc', hpp: -5 }, { produk: 'abc', hpp: 1e12 }]) assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J(b) })).s, 400, J(b));
    assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J({ produk: 'ACCURO', varian: ' 250 ML ', hpp: 1 }) })).s, 409, 'sama setelah dinormalkan');
    assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J({ id: 99999, produk: 'abc', hpp: 1 }) })).s, 404); assert.equal((await q('SELECT COUNT(*)::int AS n FROM hpp_rules'))[0].n, before);
  });
  await ok('karakter khusus di aturan tidak bisa merusak pencocokan atau SQL (%, _, kutip)', async () => {
    assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J({ produk: "a'b%_c", varian: '%', hpp: 1 }) })).s, 200); const h = await hpp(); assert.equal(h.R1[0], null, 'tanda % tidak boleh jadi wildcard');
    assert.equal((await get('/api/hpp-rules', { method: 'POST', body: J({ produk: "x'; DROP TABLE products; --", hpp: 1 }) })).s, 200); assert.equal((await q('SELECT COUNT(*)::int AS n FROM products'))[0].n, 17);
  });
  await ok('izin: pembaca boleh melihat aturan tetapi tidak mengubah; staf kreator tidak melihat (modal adalah data keuangan)', async () => {
    const mk = async (u, role) => { const pw = 'SementaraKuat99'; assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'T', username: u, role, password: pw }) })).s, 200); const r = await get('/api/login', { method: 'POST', body: J({ username: u, password: pw }) }), ck = r.h.get('set-cookie').split(';')[0], np = pw + 'Baru1', r2 = await fetch(srv.base + '/api/account/password', { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: J({ old: pw, new: np, new2: np }) }); return r2.headers.get('set-cookie').split(';')[0]; };
    const baca = await mk('baca', 'pembaca'), staf = await mk('stafku', 'staf_kreator');
    assert.equal((await as(baca, '/api/hpp-rules')).s, 200); assert.equal((await as(baca, '/api/hpp-rules', { method: 'POST', body: J({ produk: 'abc', hpp: 1 }) })).s, 403); assert.equal((await as(baca, '/api/hpp-rules/1', { method: 'DELETE' })).s, 403); assert.equal((await as(staf, '/api/hpp-rules')).s, 403);
  });
  await ok('migrasi ulang tidak mengisi ulang daftar awal (aturan yang dihapus pemilik tidak muncul lagi)', async () => {
    await q("DELETE FROM hpp_rules WHERE produk='foam cleaner'"); const before = (await q('SELECT COUNT(*)::int AS n FROM hpp_rules'))[0].n;
    await srv.stop(); await q("UPDATE settings SET value='1' WHERE k='schema_version'"); srv = await startServer(env); await get('/api/me');
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM hpp_rules'))[0].n, before); assert.equal((await q("SELECT COUNT(*)::int AS n FROM hpp_rules WHERE produk='foam cleaner'"))[0].n, 0);
  });
} catch (e) { console.log('GAGAL tak terduga:', e.stack); n++; }
finally { await srv.stop(); await new Promise(r => mock.close(r)); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
