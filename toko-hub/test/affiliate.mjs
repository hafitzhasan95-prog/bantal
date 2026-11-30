// Menguji diagnostik kreator & afiliasi TikTok terhadap server TikTok PALSU: kandidat endpoint dicoba berurutan, izin token tampil,
// dan yang dilaporkan hanya BENTUK respons (tidak ada nama kreator / handle / angka bisnis yang bocor).
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000);
const SCOPES = ['seller.order.info', 'seller.affiliate_collaboration.read'];
const verify = (u, body, hdr) => {
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
const hits = [];
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    const err = (code, message) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code, message })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30, seller_name: 'Penjual Palsu', granted_scopes: SCOPES });
    if (!verify(u, b, req.headers)) return err(36004001, 'tanda tangan / token salah');
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') return out({ orders: [], next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P.startsWith('/affiliate_seller/')) {
      hits.push(P + ' cipher=' + u.searchParams.get('shop_cipher'));
      const BAD_VER = "Invalid API version. The 'version' query parameter is invalid. For more details: https://m.tiktok.shop/s/XXXX";
      if (P === '/affiliate_seller/202406/marketplace_creators/search') return err(36009004, BAD_VER);
      if (P === '/affiliate_seller/202405/marketplace_creators/search') return out({ creators: [
        { user_id: 'U-RAHASIA-1', username: 'kreator_rahasia', nickname: 'Nama Kreator Asli', follower_count: 123456, avatar: { url: 'https://x/foto.jpg' }, categories: ['Otomotif'], stats: { a: { b: { c: { d: { e: 987654 } } } } } },
        { user_id: 'U-RAHASIA-2', username: 'kreator_dua', bio_links: ['https://rahasia.example/bio'] },   // bidang yang hanya ada di elemen kedua
      ], next_page_token: 'TOKEN-HALAMAN-RAHASIA', total_count: 7 });
      if (P === '/affiliate_seller/202410/orders/search') return err(36009004, "Invalid API version. The 'version' query parameter is invalid.");
      if (P === '/affiliate_seller/202409/orders/search') { res.statusCode = 404; res.setHeader('content-type', 'text/html'); return res.end('<html>Not Found</html>'); }   // balasan bukan JSON
      return err(105005, 'izin seller.affiliate_collaboration.read belum diberikan');   // semua kandidat pesanan afiliasi gagal
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API });
const base = srv.base; let n = 0, cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', ...(o.cookie === false ? {} : { cookie }) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  console.log('Diagnostik kreator & afiliasi TikTok (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await sleep(1500);

  await ok('tanpa login ditolak (401)', async () => assert.equal((await get('/api/uji-kreator', { method: 'POST', cookie: false })).s, 401));
  let r;
  await ok('mengembalikan hasil per toko, dengan izin (scope) yang benar-benar ada di token', async () => {
    r = await get('/api/uji-kreator', { method: 'POST' }); assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.hasil.length, 1); assert.equal(r.j.hasil[0].toko, 'Toko Palsu TikTok'); assert.deepEqual(r.j.hasil[0].scopes, SCOPES);
  });
  await ok('kandidat dicoba berurutan sampai ada yang berhasil (202406 ditolak, lalu 202405 berhasil) dan setiap panggilan memakai shop_cipher', async () => {
    const g = r.j.hasil[0].groups.find(x => x.name === 'Cari kreator di marketplace'); assert.equal(g.ok, true); assert.equal(g.path, '/affiliate_seller/202405/marketplace_creators/search');
    assert.deepEqual(g.invalidVersions, ['202406'], 'versi yang ditolak TikTok dicatat ringkas'); assert.equal(g.tries.length, 0);
    assert.ok(hits.every(h => h.endsWith('cipher=CIPHER1')), hits.join(' | '));
  });
  await ok('yang gagal di semua kandidat melaporkan pesan TikTok per kandidat (bukan diam)', async () => {
    const g = r.j.hasil[0].groups.find(x => x.name === 'Pesanan afiliasi penjual'); assert.equal(g.ok, false);
    assert.deepEqual(g.invalidVersions, ['202410']); assert.equal(g.tries.length, 2, JSON.stringify(g.tries));
    assert.match(g.tries[0].error, /Balasan tidak dikenali/, 'balasan bukan JSON harus dilaporkan jelas, dan pencarian lanjut');
    assert.match(g.tries[1].error, /seller\.affiliate_collaboration\.read.*105005/, 'galat izin dari TikTok sampai apa adanya (kode di akhir kalimat)');
    assert.ok(!hits.some(h => h.startsWith('/affiliate_seller/202405/orders/search')), 'berhenti di galat selain versi tidak valid: 202405 tidak boleh dicoba');
  });
  await ok('HANYA bentuk yang dilaporkan: nama bidang & tipe ada, isi teks/angka bisnis tidak bocor', async () => {
    const g = r.j.hasil[0].groups[0], raw = JSON.stringify(r.j);
    for (const k of ['user_id', 'username', 'nickname', 'follower_count', 'categories', 'next_page_token']) assert.ok(g.shape.includes(k), 'bidang tidak tampak: ' + k + ' | ' + g.shape);
    assert.ok(g.shape.includes('total_count: angka(7)'), 'total_count boleh tampil: ' + g.shape);
    assert.ok(g.shape.includes('bio_links'), 'bidang yang hanya ada di elemen ke-2 harus tampak (kunci digabung): ' + g.shape);
    assert.ok(/e: angka/.test(g.shape), 'data bersarang dalam (6 tingkat) harus tampak: ' + g.shape);
    for (const leak of ['kreator_rahasia', 'Nama Kreator Asli', 'U-RAHASIA-1', '123456', 'TOKEN-HALAMAN-RAHASIA', 'foto.jpg', 'Otomotif', '987654', 'rahasia.example', 'kreator_dua', 'U-RAHASIA-2']) assert.ok(!raw.includes(leak), 'BOCOR: ' + leak);
  });
  await ok('rahasia (token, app secret) tidak ada di jawaban, database mentah, maupun log', async () => {
    const raw = JSON.stringify(r.j); assert.ok(!raw.includes('AT-PALSU') && !raw.includes('RT-PALSU') && !raw.includes(SECRET));
    const dump = await tdb.dump(); assert.ok(!dump.includes('AT-PALSU') && !dump.includes('RT-PALSU')); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET));
  });
  await ok('GET ke /api/uji-kreator tidak menjalankan uji (rute hanya untuk POST)', async () => assert.notEqual((await get('/api/uji-kreator')).s, 200));
} finally { await srv.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
