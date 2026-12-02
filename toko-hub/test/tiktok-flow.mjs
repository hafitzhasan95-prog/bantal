// Menguji alur "Hubungkan toko TikTok" dari ujung ke ujung terhadap server TikTok PALSU (bukan TikTok asli).
// Bentuk respons ditulis dari dokumentasi publik; tes ini memastikan jalur kode kita benar, bukan bahwa TikTok sama persis.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = Math.floor(Date.now() / 1000);
const verify = (u, body, hdr) => {   // tanda tangan TikTok (algoritma dokumentasi), dihitung ulang secara terpisah
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  const base = SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET;
  return crypto.createHmac('sha256', SECRET).update(base).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
const calls = [];
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    calls.push(P);
    if (P === '/api/v2/token/get') { assert.equal(u.searchParams.get('auth_code'), 'KODE123'); return out({ access_token: 'AT-PALSU', access_token_expire_in: now + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now + 86400 * 30, seller_name: 'Penjual' }); }
    if (!verify(u, b, req.headers)) { res.statusCode = 200; return res.end(JSON.stringify({ code: 36004001, message: 'tanda tangan / token salah' })); }
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    assert.equal(u.searchParams.get('shop_cipher'), 'CIPHER1', 'shop_cipher harus ikut di setiap panggilan toko: ' + P);
    if (P === '/order/202309/orders/search') return out({ orders: [{ id: 'TT-O1', status: 'COMPLETED', create_time: now - 3 * 86400, payment: { sub_total: '50000' }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', sale_price: '25000' }, { seller_sku: 'SKU-A', product_name: 'Barang A', sale_price: '25000' }] }, { id: 'TT-O2', status: 'IN_TRANSIT', create_time: now - 86400, payment: { sub_total: '30000' }, line_items: [{ seller_sku: 'SKU-B', product_name: 'Barang B', sale_price: '30000' }] }], next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [{ id: 'ST1', statement_time: now - 86400 }] });
    if (P === '/finance/202309/statements/ST1/statement_transactions') return out({ statement_transactions: [{ order_id: 'TT-O1', settlement_amount: '41000' }] });
    if (P === '/product/202309/products/search') return out({ products: [{ title: 'Barang A', skus: [{ seller_sku: 'SKU-A', inventory: [{ quantity: 7 }, { quantity: 2 }] }] }], next_page_token: '' });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mport = mock.address().port;
const tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: `http://127.0.0.1:${mport}`, TIKTOK_AUTH_BASE: `http://127.0.0.1:${mport}` });
const base = srv.base; let n = 0, cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const ok = (name, fn) => Promise.resolve(fn()).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
try {
  console.log('Alur Hubungkan toko TikTok (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  let state;
  await ok('tombol Hubungkan mengarah ke alamat izin TikTok dengan Service ID & state', async () => { const r = await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' }); const u = new URL(r.headers.get('location')); assert.equal(u.hostname, 'services.tiktokshop.com'); assert.equal(u.searchParams.get('service_id'), '777'); state = u.searchParams.get('state'); assert.ok(state); });
  await ok('callback tanpa cookie login (alamat berbeda) tetap diproses lewat state', async () => { const r = await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${state}`, { redirect: 'manual' }); assert.match(decodeURIComponent(r.headers.get('location')), /#\/toko\?ok=1 toko TikTok terhubung/); });
  await new Promise(r => setTimeout(r, 1500));
  await ok('toko tersimpan & token terenkripsi (tidak ada token mentah di database)', async () => { const shops = (await get('/api/shops')).j; assert.equal(shops.length, 1); assert.equal(shops[0].name, 'Toko Palsu TikTok'); assert.equal(shops[0].last_error, null); const raw = await tdb.dump(); assert.ok(!raw.includes('AT-PALSU') && !raw.includes('RT-PALSU')); });
  await ok('sinkron: pesanan, jumlah dari baris barang, pencairan, stok', async () => { const t = (await get('/api/home?platform=tiktok')).j.totals; assert.equal(t.pesanan, 2); assert.equal(t.omzet, 80000); assert.equal(t.cair, 41000); assert.equal(t.pesananCair, 1); const p = (await get('/api/products-list')).j.find(x => x.sku === 'SKU-A'); assert.equal(p.stock, 9); const pr = (await get('/api/products')).j.rows.find(x => x.sku === 'SKU-A'); assert.equal(pr.qty, 2); });
  await ok('status pesanan dipetakan (selesai / dikirim) & perkiraan belum cair', async () => { const t = (await get('/api/home?platform=tiktok')).j.totals; assert.equal(t.belumCairPesanan, 1); assert.equal(t.belumCair, null, 'tanpa >= 20 pesanan cair, perkiraan TIDAK ditebak (dulu 90% nilai barang)'); assert.equal(t.rasioCair, null); });
  await ok('state hanya sekali pakai', async () => { const r = await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${state}`, { redirect: 'manual' }); assert.match(decodeURIComponent(r.headers.get('location')), /kedaluwarsa|tidak dikenali/); });
  await ok('catatan koneksi memuat setiap langkah', async () => { const steps = (await get('/api/connlog')).j.map(e => e.step).join('|'); for (const x of ['mulai', 'kembali dari TikTok', 'tukar kode jadi akses', 'ambil daftar toko']) assert.ok(steps.includes(x), 'tidak ada langkah: ' + x); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET), 'rahasia bocor ke catatan'); });
  await ok('ketika TikTok menolak, pesan galat sampai ke layar (bukan diam)', async () => { const r = await fetch(`${base}/auth/tiktok/callback?error=access_denied&error_description=Pengguna%20menolak`, { redirect: 'manual' }); assert.match(decodeURIComponent(r.headers.get('location')), /TikTok menolak: Pengguna menolak/); });
} finally { await srv.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
