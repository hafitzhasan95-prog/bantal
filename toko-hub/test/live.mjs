// Menguji tampilan pesanan realtime terhadap server TikTok PALSU (bukan TikTok asli):
// webhook hanya isyarat (tidak dipercaya), penyegaran cepat, pembatasan banjir, jalur cadangan tanpa webhook, dan keamanan.
// Bentuk respons TikTok ditulis dari dokumentasi publik; tes ini memastikan jalur kode kita benar, bukan bahwa TikTok sama persis.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000);
const mk = (id, ago, qty, price, status = 'AWAITING_SHIPMENT') => ({ id, status, create_time: now() - ago, payment: { sub_total: String(qty * price) }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', quantity: qty, sale_price: String(price) }] });
const orders = [mk('TT-A1', 600, 2, 25000)];   // daftar pesanan "di TikTok"; tes menambah isinya
let searchCalls = 0;
const verify = (u, body, hdr) => {   // tanda tangan permintaan TikTok (algoritma dokumentasi), dihitung ulang secara terpisah
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  const base = SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET;
  return crypto.createHmac('sha256', SECRET).update(base).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30, seller_name: 'Penjual Palsu' });
    if (!verify(u, b, req.headers)) return res.end(JSON.stringify({ code: 36004001, message: 'tanda tangan / token salah' }));
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') { searchCalls++; return out({ orders, total_count: orders.length, next_page_token: '' }); }
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mport = mock.address().port, API = `http://127.0.0.1:${mport}`;
const tdb = await createTestDb(), APP_SECRET = secret();
const env = { DATABASE_URL: tdb.url, APP_SECRET, APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API, LIVE_GAP_MS: '500' };
const srv = await startServer(env);              // instance utama: jalur cadangan nyaris tidak aktif (LIVE_STALE 60 dtk)
const base = srv.base; let n = 0, cookie = '';
const get = async (p, o = {}, b = base) => { const r = await fetch(b + p, { ...o, headers: { 'content-type': 'application/json', ...(o.cookie === false ? {} : { cookie }), ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 9000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(200); } };
const dbOrders = async () => (await tdb.query('SELECT order_no, ordered_at FROM orders ORDER BY order_no')).rows;
const signed = b => crypto.createHmac('sha256', SECRET).update(KEY + b).digest('hex');   // seperti TikTok: HMAC-SHA256(app secret, app key + isi)
const hook = (body, extra = {}) => { const b = typeof body === 'string' ? body : JSON.stringify(body); return get('/api/webhook/tiktok', { method: 'POST', cookie: false, body: b, ...extra, headers: { authorization: signed(b), ...(extra.headers || {}) } }); };
let srv2, srv3;
try {
  console.log('Pesanan realtime & webhook TikTok (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await dbOrders()).length === 1);
  await sleep(1200);   // biarkan sinkron latar belakang & pemicu cadangan awal tenang

  await ok('/api/live tanpa login ditolak (401)', async () => assert.equal((await get('/api/live', { cookie: false })).s, 401));
  await ok('skema v2: waktu pesanan dibuat tersimpan (ordered_at) dari TikTok', async () => { const r = (await dbOrders())[0]; assert.equal(r.order_no, 'TT-A1'); assert.ok(r.ordered_at && Math.abs(Date.parse(r.ordered_at) - (Date.now() - 600e3)) < 30e3, 'ordered_at: ' + r.ordered_at); });
  await ok('/api/live: hitungan hari ini, omzet, status, dan barang per pesanan', async () => { const j = (await get('/api/live')).j; assert.equal(j.count, 1); assert.equal(j.omzet, 50000); assert.equal(j.perStatus.AWAITING_SHIPMENT, 1); assert.deepEqual([j.semua, j.batal, j.sampel], [1, 0, 0]); assert.equal(j.latest[0].order_no, 'TT-A1'); assert.deepEqual(j.latest[0].items, [{ name: 'Barang A', qty: 2 }]); assert.equal(j.latest[0].platform, 'tiktok'); });

  await ok('webhook publik (tanpa login) dijawab 200 dan memicu penyegaran: pesanan baru masuk', async () => {
    orders.push(mk('TT-A2', 5, 1, 70000));
    const r = await hook({ type: 1, shop_id: 'S1', data: { order_id: 'TT-A2', order_status: 'AWAITING_SHIPMENT' } });
    assert.equal(r.s, 200); assert.equal(r.j.ok, true);
    await until(async () => (await dbOrders()).some(o => o.order_no === 'TT-A2'));
    const j = (await get('/api/live')).j; assert.equal(j.count, 2); assert.equal(j.omzet, 120000); assert.equal(j.latest[0].order_no, 'TT-A2', 'pesanan terbaru harus di atas');
  });
  await ok('webhook tercatat: waktu terakhir tampil di /api/live, dan Catatan koneksi mencatat penerimaannya', async () => {
    assert.ok((await get('/api/live')).j.webhookAt); const steps = (await get('/api/connlog')).j.map(e => e.step);
    assert.ok(steps.includes('webhook diterima'), steps.join('|'));
  });
  await ok('webhook PALSU tidak bisa menyuntikkan pesanan (isi webhook tidak dipercaya)', async () => {
    const before = (await dbOrders()).length;
    const r = await hook({ type: 1, shop_id: 'S1', data: { order_id: 'TT-PALSU', order_status: 'COMPLETED', amount: 99999999 } }, { headers: { authorization: 'tanda-tangan-ngawur' } });
    assert.equal(r.s, 200); await sleep(1500);
    const o = await dbOrders(); assert.equal(o.length, before); assert.ok(!o.some(x => x.order_no === 'TT-PALSU'));
    assert.equal((await tdb.query("SELECT value FROM settings WHERE k='tiktok_webhook_sig'")).rows[0].value, 'cocok', 'tanda tangan ngawur tidak boleh mengubah catatan webhook yang sah');
  });
  await ok('webhook tanpa tanda tangan, salah, atau untuk isi lain DIABAIKAN (tidak memicu penyegaran dan tidak mengubah catatan); yang sah memicu', async () => {
    orders.push(mk('TT-A9', 6, 1, 33000)); const b = JSON.stringify({ type: 1, shop_id: 'S1', data: { order_id: 'TT-A9' } });
    const last = async () => (await tdb.query("SELECT value FROM settings WHERE k='tiktok_webhook_last'")).rows[0]?.value, before = await last();
    for (const h of [{}, { authorization: 'salah' }, { authorization: signed(b + ' ') }, { authorization: signed(b).toUpperCase() }]) assert.equal((await get('/api/webhook/tiktok', { method: 'POST', cookie: false, body: b, headers: h })).s, 200, 'tetap dijawab 200 supaya TikTok tidak mencoba ulang');
    await sleep(1500); assert.ok(!(await dbOrders()).some(o => o.order_no === 'TT-A9'), 'webhook tak sah tidak boleh memicu penyegaran'); assert.equal(await last(), before);
    assert.equal((await hook(b)).s, 200); await until(async () => (await dbOrders()).some(o => o.order_no === 'TT-A9'));
  });
  await ok('badan bukan JSON / kosong tetap dijawab 200 (tidak ada galat 500 untuk TikTok)', async () => { assert.equal((await hook('halo bukan json')).s, 200); assert.equal((await hook('')).s, 200); assert.equal((await hook('[1,2,3]')).s, 200); });
  await ok('GET ke webhook ditolak 405', async () => assert.equal((await get('/api/webhook/tiktok', { cookie: false })).s, 405));
  await ok('banjir webhook digabung: panggilan ke TikTok dibatasi (bukan satu per webhook)', async () => {
    await sleep(2000); const before = searchCalls;
    await Promise.all(Array.from({ length: 8 }, () => hook({ type: 1, shop_id: 'S1' })));
    await sleep(3000);
    const d = searchCalls - before; assert.ok(d >= 1 && d <= 3, `panggilan ke TikTok: ${d} (harus 1 sampai 3 untuk 8 webhook)`);
  });
  await ok('status pesanan ikut berubah lewat penyegaran (TT-A1 dikirim)', async () => {
    orders[0].status = 'IN_TRANSIT'; await sleep(700); await hook({ type: 1, shop_id: 'S1' });
    await until(async () => (await get('/api/live')).j.perStatus.IN_TRANSIT === 1);
  });
  await ok('rahasia tidak bocor ke database mentah maupun log', async () => { const raw = await tdb.dump(); assert.ok(!raw.includes('AT-PALSU') && !raw.includes('RT-PALSU')); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET)); });

  // Jalur cadangan: tanpa webhook, halaman yang terbuka memicu penyegaran sendiri (instance kedua, ambang basi 300 ms)
  srv2 = await startServer({ ...env, LIVE_STALE_MS: '300' });
  await ok('cadangan tanpa webhook: membuka /api/live memicu penyegaran, pesanan baru muncul di pemanggilan berikutnya', async () => {
    orders.push(mk('TT-A3', 2, 3, 10000));
    await sleep(700); await get('/api/live', {}, srv2.base);
    await until(async () => (await dbOrders()).some(o => o.order_no === 'TT-A3'));
    await until(async () => (await get('/api/live', {}, srv2.base)).j.latest.some(o => o.order_no === 'TT-A3'));
  });

  // Jalur upgrade: produksi sudah di skema v1 dan berisi data asli; migrasi ke v2 harus menambah kolom tanpa menghilangkan satu pesanan pun.
  await srv2.stop(); srv2 = null; await srv.stop();
  const sebelum = (await tdb.query('SELECT COUNT(*)::int AS n FROM orders')).rows[0].n;
  await tdb.query('ALTER TABLE orders DROP COLUMN ordered_at');   // menyerupai database v1 (indeksnya ikut hilang)
  await tdb.query("INSERT INTO creators(name, handle, status, source) VALUES ('autoku', '@autoku', 'aktif', 'manual'), ('Manualku', '@manualku', 'prospek', 'manual'), ('Manual aktif', '@manualaktif', 'aktif', 'manual')");   // dua kreator sebelum kolom source ada: satu dibuat otomatis, dua dicatat manual
  await tdb.query("UPDATE creators SET followers=5000 WHERE handle='@manualaktif'");
  await tdb.query("UPDATE settings SET value='1' WHERE k='schema_version'");
  srv3 = await startServer(env);
  await ok('migrasi v1 -> v7 pada database berisi data: kolom ordered_at & kolom/tabel baru muncul, versi 3, semua pesanan utuh, aplikasi tetap jalan', async () => {
    assert.equal((await get('/api/live', {}, srv3.base)).s, 200);
    assert.equal((await tdb.query("SELECT value FROM settings WHERE k='schema_version'")).rows[0].value, '11');
    assert.equal((await tdb.query("SELECT COUNT(*)::int AS n FROM information_schema.columns WHERE table_name='orders' AND column_name IN ('ordered_at','pstatus','cancel_by','is_cod','is_sample','fee_total','fee_json')")).rows[0].n, 7);
    assert.equal((await tdb.query("SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_name='shop_daily'")).rows[0].n, 1);
    assert.equal((await tdb.query('SELECT COUNT(*)::int AS n FROM orders')).rows[0].n, sebelum);
    assert.equal((await tdb.query("SELECT COUNT(*)::int AS n FROM pg_indexes WHERE indexname='ix_orders_ordered_at'")).rows[0].n, 1);
    assert.equal((await get('/api/home?platform=tiktok', {}, srv3.base)).s, 200);
    const src = Object.fromEntries((await tdb.query("SELECT handle, source FROM creators WHERE handle IN ('@autoku','@manualku','@manualaktif')")).rows.map(r => [r.handle, r.source]));
    assert.deepEqual(src, { '@autoku': 'tiktok', '@manualku': 'manual', '@manualaktif': 'manual' }, 'kreator otomatis lama ditandai tiktok; yang punya isian manual atau belum aktif tetap manual');
  });
  await ok('setelah migrasi, penyegaran cepat mengisi ordered_at pada pesanan lama (data yang sudah ada tidak perlu diimpor ulang)', async () => {
    { const b = JSON.stringify({ type: 1, shop_id: 'S1' }); await get('/api/webhook/tiktok', { method: 'POST', cookie: false, body: b, headers: { authorization: signed(b) } }, srv3.base); }   // srv pertama sudah dimatikan
    await until(async () => (await tdb.query('SELECT 1 FROM orders WHERE ordered_at IS NOT NULL')).rowCount >= 1);
  });
} finally { await srv.stop(); if (srv2) await srv2.stop(); if (srv3) await srv3.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
