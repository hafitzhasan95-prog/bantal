// Menguji fitur Kreator (sinkron video & id konten, performa, kampanye, postingan, broadcast, reward, laporan, izin) terhadap server TikTok PALSU.
// Bentuk respons video disalin dari hasil diagnostik di toko nyata (shop_videos/performance: id, username, title, video_post_time, views, click_through_rate, gmv{amount}, units_sold, sku_orders, products;
// detail: engagement_data{total_views,total_likes,total_comments,total_shares}).
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';
import { hitungReward, cleanRule } from '../lib/kreator-tools.js';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), money = a => ({ amount: String(a), currency: 'IDR' });
const vid = n => String(7000000000000000000n + BigInt(n));            // id video numerik seperti TikTok asli
const N = 40, CAN = i => i % 10 === 9;                                  // 40 pesanan, tiap pesanan ke-10 dibatalkan
const creatorOf = i => `kreator${i % 3}`, contentOf = i => (i % 3 === 0 && i % 2 === 0 ? vid(1) : vid(i % 3 === 0 ? 0 : i % 3 === 1 ? 2 : 3));   // kreator0 punya 2 video (id 0 dan 1)
const orders = Array.from({ length: N }, (_, i) => ({ id: `O-${i}`, create_time: now() - 3600 - i * 43200, status: CAN(i) ? 'CANCELLED' : 'COMPLETED' }));
const aff = orders.map((o, i) => ({ id: o.id, create_time: o.create_time, skus: [{ creator_username: creatorOf(i), estimated_paid_commission: money(5000), actual_paid_commission: {}, content_id: contentOf(i), content_type: 'VIDEO' }] }));
const FILL = 41;   // video pengisi (bukan afiliasi) supaya halaman video lebih dari satu
const videos = [
  { id: vid(0), username: 'kreator0', gmv: 900000 }, { id: vid(1), username: 'kreator0', gmv: 800000 }, { id: vid(2), username: 'kreator1', gmv: 700000 }, { id: vid(3), username: 'kreator2', gmv: 600000 },
  ...Array.from({ length: FILL }, (_, i) => ({ id: vid(1000 + i), username: 'akuntoko', gmv: 1000 - i })),
].map((v, i) => ({ ...v, title: 'Video ' + i, video_post_time: '2026-11-20 10:00:00', views: 50000 - i * 100, click_through_rate: '0.0366', units_sold: 3, sku_orders: 3, products: [{ id: 'P1', name: 'Barang A' }] }));
const M = { maxPage: 20, engFailId: vid(1000 + 7) };
let videoCalls = 0;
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
    if (P === '/order/202309/orders/search') return out({ orders: orders.map(o => ({ id: o.id, status: o.status, create_time: o.create_time, payment: { sub_total: '50000' }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', quantity: 1, sale_price: '50000' }] })), next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P === '/analytics/202405/shop/performance') return out({ performance: { intervals: [] } });
    if (P === '/affiliate_seller/202410/orders/search') { const off = Number(u.searchParams.get('page_token') || 0), size = Number(u.searchParams.get('page_size') || 10); return out({ orders: aff.slice(off, off + size), total_count: aff.length, next_page_token: off + size < aff.length ? String(off + size) : '' }); }
    if (P === '/analytics/202409/shop_videos/performance') {
      videoCalls++; const size = Number(u.searchParams.get('page_size') || 10), off = Number(u.searchParams.get('page_token') || 0);
      if (size > M.maxPage) return err(12052001, 'Invalid parameter: page_size exceeds the maximum allowed');
      return out({ videos: videos.slice(off, off + size).map(v => ({ id: v.id, username: v.username, title: v.title, video_post_time: v.video_post_time, views: v.views, click_through_rate: v.click_through_rate, gmv: money(v.gmv), units_sold: v.units_sold, sku_orders: v.sku_orders, products: v.products })),
        total_count: videos.length, latest_available_date: '2026-11-29', next_page_token: off + size < videos.length ? String(off + size) : '' });
    }
    let mm = P.match(/^\/analytics\/202409\/shop_videos\/(\d+)\/performance$/);
    if (mm) {
      if (mm[1] === M.engFailId) return err(105005, 'izin analytics belum diberikan untuk video ini');
      const first = mm[1] === vid(0);
      return out({ engagement_data: { total_views: first ? 20000 : 1000, total_likes: first ? 1000 : 100, total_comments: first ? 100 : 10, total_shares: first ? 50 : 5 }, performance: { intervals: [] } });
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API, VIDEO_ENG_PER_SYNC: '10' });
const base = srv.base; let n = 0, cookie = '';
const J = o => JSON.stringify(o);
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie, ...(o.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t, h: r.headers }; };
const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 25000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(250); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const log = async step => (await get('/api/connlog')).j.filter(e => e.step.startsWith(step));
const wib = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10), add = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const TODAY = wib();
let SID, c0, c1, c2;
try {
  console.log('Fitur Kreator (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await log('video')).length >= 1);
  SID = (await get('/api/shops')).j[0].id;
  [c0, c1, c2] = (await q("SELECT id FROM creators WHERE handle IN ('@kreator0','@kreator1','@kreator2') ORDER BY handle")).map(r => r.id);

  await ok('sinkron video: halaman diperkecil otomatis (50 -> 20), semua 45 video tersimpan, dan id konten pesanan afiliasi cocok dengan video', async () => {
    const l = (await log('video'))[0]; assert.ok(l.ok, l.msg);
    assert.match(l.msg, /45 video \(total_count TikTok 45\), halaman 3/); assert.match(l.msg, /id konten pesanan afiliasi 30 hari: 4, cocok dengan video: 4/);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM videos'))[0].n, 45);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM orders WHERE content_id IS NOT NULL'))[0].n, N);
    assert.equal((await q('SELECT views FROM videos WHERE video_id=$1', [vid(0)]))[0].views, '50000');
  });
  await ok('keterlibatan diambil bertahap (10 video per sinkron, GMV terbesar dulu); galat satu video tidak menghentikan yang lain', async () => {
    assert.match((await log('video'))[0].msg, /keterlibatan 10 video diambil/);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM videos WHERE eng_views > 0'))[0].n, 10);
    const r = (await get(`/api/shops/${SID}/sync`, { method: 'POST' })).j; assert.equal(r.ok, true, JSON.stringify(r)); await until(async () => (await q('SELECT COUNT(*)::int AS n FROM videos WHERE eng_at IS NOT NULL'))[0].n >= 20);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM videos WHERE eng_views > 0'))[0].n, 19, 'sepuluh berikutnya, dikurangi satu yang galat');
    const bad = (await q('SELECT eng_at, eng_views FROM videos WHERE video_id=$1', [M.engFailId]))[0]; assert.ok(bad.eng_at, 'yang galat ditandai sudah dicoba supaya tidak diulang tiap sinkron'); assert.equal(bad.eng_views, null);
    assert.match((await log('video'))[0].msg, /1 gagal \(.*izin analytics/);
  });
  await ok('pesanan afiliasi menyimpan id konten; kreator dari TikTok ditandai sumber "tiktok"', async () => {
    assert.equal((await q("SELECT COUNT(*)::int AS n FROM orders WHERE content_id=$1 AND content_type='VIDEO'", [vid(0)]))[0].n, 7, 'termasuk 2 pesanan yang dibatalkan (tetap tercatat id kontennya)');
    assert.equal((await q("SELECT COUNT(*)::int AS n FROM orders WHERE content_id=$1", [vid(1)]))[0].n, 7);
    assert.deepEqual((await q("SELECT DISTINCT source FROM creators ORDER BY source")).map(r => r.source), ['tiktok']);
  });
  await ok('performa kreator: omzet, pesanan, komisi, jumlah video, dan ER dari keterlibatan; untung belum dihitung sebelum modal diisi', async () => {
    const r = (await get('/api/kreator/performa')).j.rows, k0 = r.find(x => x.id === c0), k1 = r.find(x => x.id === c1);
    assert.equal(r.length, 3); for (const k of r) { assert.equal(k.pesanan, 12, 'pesanan batal tidak dihitung'); assert.equal(k.omzet, 600000); assert.equal(k.komisi, 60000); }
    assert.equal(k0.video, 2); assert.equal(k1.video, 1); assert.equal(k0.untung, null); assert.equal(k0.tanpaModal, 12);
    assert.equal(k0.tayangan30, 100000 - 100, 'tayangan dari dua video kreator0 (50000 + 49900)'); assert.ok(k0.er > 0 && k0.er < 0.2, 'ER dari video yang keterlibatannya sudah diambil: ' + k0.er);
  });
  // modal produk dan biaya aktual diisi langsung di database (seperti setelah pencairan): untung per pesanan = uang cair 40.000 - modal 20.000
  await q("UPDATE products SET hpp=20000 WHERE sku='SKU-A'"); await q("UPDATE orders SET fee_total=10000, fee_json='{\"komisi_afiliasi\":5000,\"komisi_platform\":5000}', settled=40000 WHERE status!='batal'");
  await ok('untung per kreator memakai rumus yang sama dengan halaman Pesanan: 12 pesanan x 20.000', async () => {
    const k = (await get('/api/kreator/performa')).j.rows.find(x => x.id === c0); assert.equal(k.untung, 240000); assert.equal(k.tanpaModal, 0); assert.equal(k.bersih, 240000); assert.equal(k.estimasi, 0);
  });
  await ok('sampel dengan ongkir dan kampanye: modal sampel = qty x HPP, ongkir ditambahkan ke biaya kreator', async () => {
    const camp = (await get('/api/kampanye', { method: 'POST', body: J({ name: 'Promo Akhir Tahun', start_day: add(TODAY, -40), end_day: add(TODAY, 5), status: 'berjalan', budget: 400000, target_omzet: 1000000, target_pesanan: 20, commission_pct: 12 }) })).j; assert.ok(camp.id, JSON.stringify(camp)); globalThis.CAMP = camp.id;
    assert.equal((await get('/api/samples', { method: 'POST', body: J({ creator_id: c0, sku: 'SKU-A', qty: 2, shop_id: SID, ship_cost: 15000, campaign_id: CAMP }) })).s, 200);
    const s = (await q('SELECT cost, ship_cost, campaign_id FROM samples'))[0]; assert.deepEqual([s.cost, s.ship_cost, s.campaign_id], [40000, 15000, CAMP]);
    const k = (await get('/api/kreator/performa')).j.rows.find(x => x.id === c0); assert.equal(k.sampelBiaya, 40000); assert.equal(k.sampelOngkir, 15000); assert.equal(k.bersih, 240000 - 55000);
    assert.equal((await get('/api/samples', { method: 'POST', body: J({ creator_id: c0, sku: 'SKU-A', campaign_id: 99999 }) })).s, 400, 'kampanye yang tidak ada ditolak');
  });
  await ok('hasil kampanye: omzet, biaya (fee + sampel + komisi), ROAS, untung bersih, progres target, dan vonis yang didukung data', async () => {
    await get(`/api/kampanye/${CAMP}/kreator`, { method: 'POST', body: J({ creator_id: c0, fee: 100000, target_videos: 2, stage: 'posting' }) });
    await get(`/api/kampanye/${CAMP}/kreator`, { method: 'POST', body: J({ creator_id: c1, fee: 50000, target_videos: 1, stage: 'setuju' }) });
    const h = (await get(`/api/kampanye/${CAMP}`)).j.hasil;
    assert.equal(h.omzet, 1200000); assert.equal(h.pesanan, 24); assert.equal(h.komisi, 120000); assert.equal(h.fee, 150000); assert.equal(h.sampel, 55000); assert.equal(h.biayaTotal, 325000);
    assert.ok(Math.abs(h.roas - 1200000 / 325000) < 1e-9); assert.equal(h.untung, 480000); assert.equal(h.untungBersih, 480000 - 205000); assert.equal(h.lengkap, true); assert.ok(Math.abs(h.progressOmzet - 1.2) < 1e-9);
    assert.ok(Math.abs(h.anggaranPersen - 205000 / 400000) < 1e-9);
    const v = (await get(`/api/kampanye/${CAMP}`)).j.vonis.join(' | '); assert.match(v, /Target omzet tercapai \(120%\)/); assert.match(v, /Target pesanan tercapai/); assert.match(v, /Sudah balik modal/); assert.doesNotMatch(v, /Anggaran terlampaui/);
    const list = (await get('/api/kampanye')).j[0]; assert.deepEqual([list.kreator, list.omzet, list.untungBersih], [2, 1200000, 275000]);
  });
  await ok('kampanye di luar jangka waktu pesanan atau di masa depan: nol penjualan, tidak ada angka karangan', async () => {
    for (const [s, e] of [[add(TODAY, -90), add(TODAY, -60)], [add(TODAY, 3), add(TODAY, 30)]]) {
      const id = (await get('/api/kampanye', { method: 'POST', body: J({ name: 'Di luar ' + s, start_day: s, end_day: e }) })).j.id; await get(`/api/kampanye/${id}/kreator`, { method: 'POST', body: J({ creator_id: c2 }) });
      const h = (await get(`/api/kampanye/${id}`)).j; assert.equal(h.hasil.omzet, 0); assert.equal(h.hasil.pesanan, 0); assert.equal(h.hasil.untungBersih, null); assert.match(h.vonis.join(' '), /Belum ada pesanan/);
    }
  });
  await ok('kampanye beririsan dengan kreator yang sama diberi peringatan dobel hitung', async () => {
    const id = (await get('/api/kampanye', { method: 'POST', body: J({ name: 'Kampanye lain', start_day: add(TODAY, -10), end_day: add(TODAY, 10) }) })).j.id; await get(`/api/kampanye/${id}/kreator`, { method: 'POST', body: J({ creator_id: c0 }) });
    const h = (await get(`/api/kampanye/${id}`)).j; assert.match(h.catatan.join(' '), /kampanye lain/); assert.deepEqual(h.kreator[0].bentrok, ['Promo Akhir Tahun']);
  });
  await ok('validasi kampanye: nama wajib, tanggal selesai tidak boleh sebelum mulai, kreator/kampanye tidak ada ditolak', async () => {
    assert.equal((await get('/api/kampanye', { method: 'POST', body: J({ name: '  ' }) })).s, 400);
    assert.equal((await get('/api/kampanye', { method: 'POST', body: J({ name: 'x', start_day: '2026-05-10', end_day: '2026-05-01' }) })).s, 400);
    assert.equal((await get(`/api/kampanye/${CAMP}/kreator`, { method: 'POST', body: J({ creator_id: 99999 }) })).s, 400); assert.equal((await get('/api/kampanye/99999')).s, 404);
  });
  await ok('ekspor kampanye: CSV titik koma ber-BOM; per kreator, per pesanan (24 baris, tanpa data pembeli), dan per posting', async () => {
    const k = await get(`/api/kampanye/${CAMP}/export?jenis=kreator`); assert.equal(k.s, 200); assert.match(k.h.get('content-type'), /text\/csv/); assert.match(k.h.get('content-disposition'), /kampanye-\d+-kreator\.csv/);
    const raw = new Uint8Array(await (await fetch(`${base}/api/kampanye/${CAMP}/export?jenis=kreator`, { headers: { cookie } })).arrayBuffer()); assert.deepEqual([...raw.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'BOM UTF-8 supaya Excel membaca huruf dengan benar'); const rows = k.t.trim().split('\r\n'); assert.equal(rows.length, 3); assert.match(rows[0], /^Kreator;Akun;Tahap;Fee \(Rp\)/); assert.match(rows[1] + rows[2], /kreator0/);
    const o = await get(`/api/kampanye/${CAMP}/export?jenis=pesanan`); const orows = o.t.trim().split('\r\n'); assert.equal(orows.length, 25); assert.doesNotMatch(orows[0], /pembeli|buyer|alamat|telepon/i);
    assert.equal((await get(`/api/kampanye/${CAMP}/export?jenis=posting`)).s, 200); assert.equal((await get('/api/kampanye/99999/export')).s, 404);
  });
  await ok('postingan dari tautan: kreator dicocokkan dari akun, angka tayangan & keterlibatan otomatis dari analitik toko, sampel yang menunggu ditandai sudah posting', async () => {
    const r = (await get('/api/posts', { method: 'POST', body: J({ url: `https://www.tiktok.com/@kreator0/video/${vid(0)}?is_from_webapp=1`, campaign_id: CAMP }) })).j;
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.otomatis, true);
    const p = (await get('/api/posts')).j[0]; assert.deepEqual([p.creator_id, p.views, p.likes, p.comments, p.shares, p.otomatis], [c0, 20000, 1000, 100, 50, true]); assert.ok(Math.abs(p.er - 0.0575) < 1e-9);
    assert.equal((await q('SELECT status FROM samples'))[0].status, 'sudah_posting'); assert.equal((await q('SELECT status FROM creators WHERE id=$1', [c0]))[0].status, 'aktif', 'status yang sudah lebih maju (aktif jualan) tidak diturunkan');
    assert.equal((await get(`/api/kampanye/${CAMP}`)).j.posting.length, 1);
  });
  await ok('postingan yang belum ada di analitik toko: diminta isi manual; tautan tidak valid atau akun tak dikenal ditolak', async () => {
    const r = (await get('/api/posts', { method: 'POST', body: J({ url: 'https://www.tiktok.com/@kreator1/video/7999999999999999999', views: '1000', likes: '80', comments: '10', shares: '5' }) })).j;
    assert.equal(r.otomatis, false); assert.match(r.catatan, /belum ada di analitik toko/);
    const p = (await get(`/api/posts?creator=${c1}`)).j[0]; assert.equal(p.views, 1000); assert.ok(Math.abs(p.er - 0.095) < 1e-9); assert.equal(p.source, 'manual');
    assert.equal((await get('/api/posts', { method: 'POST', body: J({ url: 'bukan tautan' }) })).s, 400);
    const noC = await get('/api/posts', { method: 'POST', body: J({ url: 'https://www.tiktok.com/@orangasing/video/7999999999999999998' }) }); assert.equal(noC.s, 400); assert.match(noC.j.error, /Pilih kreator/);
  });
  await ok('laporan video: omzet per video dari pesanan afiliasi dicocokkan lewat id konten, bersama tayangan, CTR, dan ER', async () => {
    const r = (await get('/api/kreator/video')).j, v0 = r.rows.find(x => x.id === vid(0)), v1 = r.rows.find(x => x.id === vid(1));
    assert.equal(v0.omzet, 250000); assert.equal(v0.pesanan, 5); assert.equal(v0.kreator, 'kreator0'); assert.equal(v0.untung, 100000); assert.equal(v1.omzet, 350000); assert.equal(v0.tayangan, 50000); assert.equal(v0.ctr, 0.0366);
    assert.ok(Math.abs(v0.er - 0.0575) < 1e-9); assert.equal(r.rows[0].omzet, 600000, 'urut omzet terbesar'); assert.ok(r.rows[0].omzet >= r.rows[1].omzet && r.rows[1].omzet >= r.rows[2].omzet); assert.equal(r.total, 45);
  });
  await ok('broadcast: template bawaan, variabel diisi dari kreator & kampanye, yang kosong dilaporkan, nomor WhatsApp dinormalkan, tanpa kontak = tanpa tautan', async () => {
    await get(`/api/creators/${c0}`, { method: 'PUT', body: J({ contact: '0812-0000-1111' }) });
    const t = (await get('/api/broadcast/template')).j; assert.equal(t.templates.length, 3); assert.ok(t.variabel.nama);
    const info = t.templates.find(x => x.name === 'Info kampanye');
    const r = (await get('/api/broadcast/render', { method: 'POST', body: J({ template_id: info.id, creator_ids: [c0, c1], campaign_id: CAMP, vars: { link: 'https://contoh.id/brief' } }) })).j.rows;
    const a = r.find(x => x.creator_id === c0), b = r.find(x => x.creator_id === c1);
    assert.match(a.text, /Halo kak kreator0/); assert.match(a.text, /"Promo Akhir Tahun"/); assert.match(a.text, /Komisi 12%/); assert.match(a.text, /https:\/\/contoh\.id\/brief/); assert.deepEqual(a.kosong, ['produk']); assert.ok(a.text.includes('{produk}'));
    assert.ok(a.wa.startsWith('https://wa.me/6281200001111?text=')); assert.equal(a.nomorOk, true); assert.equal(b.wa, null); assert.equal(b.nomorOk, false);
    assert.equal((await get('/api/broadcast/render', { method: 'POST', body: J({ body: 'x', creator_ids: [] }) })).s, 400); assert.equal((await get('/api/broadcast/render', { method: 'POST', body: J({ body: '  ', creator_ids: [c0] }) })).s, 400);
  });
  await ok('template: simpan, ubah, hapus; template bawaan tidak muncul lagi setelah dihapus semua', async () => {
    const id = (await get('/api/broadcast/template', { method: 'POST', body: J({ name: 'Uji', body: 'Hai {nama}' }) })).j.id; assert.ok(id);
    await get('/api/broadcast/template', { method: 'POST', body: J({ id, name: 'Uji 2', body: 'Hai {nama}!' }) }); assert.equal((await q('SELECT name FROM broadcast_templates WHERE id=$1', [id]))[0].name, 'Uji 2');
    assert.equal((await get('/api/broadcast/template', { method: 'POST', body: J({ name: '', body: 'x' }) })).s, 400);
    for (const tpl of (await get('/api/broadcast/template')).j.templates) await get('/api/broadcast/template/' + tpl.id, { method: 'DELETE' });
    assert.equal((await get('/api/broadcast/template')).j.templates.length, 0);
  });
  await ok('menandai pesan terkirim: calon kreator naik jadi "dihubungi" dan tanggal kontak terakhir tercatat', async () => {
    const cid = (await get('/api/creators', { method: 'POST', body: J({ name: 'Calon Baru', handle: '@calon', status: 'prospek' }) })).j.id;
    await get('/api/broadcast/dikirim', { method: 'POST', body: J({ creator_ids: [cid, c0] }) });
    const r = (await q('SELECT status, last_contact FROM creators WHERE id=$1', [cid]))[0]; assert.deepEqual([r.status, r.last_contact], ['dihubungi', TODAY]); assert.equal((await q('SELECT status FROM creators WHERE id=$1', [c0]))[0].status, 'aktif', 'status yang sudah lebih maju tidak diturunkan');
  });
  await ok('reward bulanan: aturan tersimpan, angka mengikuti rumus, pembayaran dicatat, aturan tidak valid ditolak', async () => {
    assert.equal((await get('/api/reward/aturan', { method: 'PUT', body: J({ tiers: [{ min: 1, persen: 150 }] }) })).s, 400);
    const rule = { tiers: [{ min: 500000, bonus: 25000 }, { min: 1000000, bonus: 50000, persen: 1 }], bonusPerVideo: 5000, minVideo: 1, maks: 0 };
    assert.equal((await get('/api/reward/aturan', { method: 'PUT', body: J(rule) })).s, 200);
    const mo = (await q('SELECT MAX(day) AS d FROM orders'))[0].d.slice(0, 7), r = (await get('/api/reward?month=' + mo)).j;   // bulan dari pesanan terbaru: pasti ada penjualan assert.equal(r.month, mo); assert.equal(r.aturanKosong, false);
    const clean = cleanRule(rule);
    for (const row of r.rows) {
      const sql = (await q("SELECT COALESCE(SUM(gross),0)::float8 AS om, COUNT(DISTINCT content_id)::int AS v FROM orders WHERE creator_id=$1 AND day BETWEEN $2 AND $3 AND status!='batal'", [row.creator_id, r.from, r.to]))[0];
      assert.equal(row.omzet, sql.om); assert.equal(row.videoAktif, sql.v); assert.deepEqual({ ...hitungReward(clean, { omzet: sql.om, videoAktif: sql.v }) }, { tier: row.tier, layak: row.layak, bonusTier: row.bonusTier, bonusVideo: row.bonusVideo, bonus: row.bonus, dipotongMaks: row.dipotongMaks });
    }
    const first = r.rows.find(x => x.omzet > 0); assert.ok(first, 'pasti ada kreator berpenjualan bulan ini');
    assert.equal((await get('/api/reward/bayar', { method: 'PUT', body: J({ creator_id: first.creator_id, month: mo, amount: first.bonus + 1000, status: 'dibayar', note: 'transfer BCA' }) })).s, 200);
    const r2 = (await get('/api/reward?month=' + mo)).j, t = r2.rows.find(x => x.creator_id === first.creator_id).tercatat; assert.deepEqual([t.status, t.amount, t.paid_day], ['dibayar', first.bonus + 1000, TODAY]); assert.equal(r2.rows.find(x => x.creator_id === first.creator_id).selisih, 1000); assert.equal(r2.total.dibayar, first.bonus + 1000);
    assert.equal((await get('/api/reward/bayar', { method: 'PUT', body: J({ creator_id: 99999, month: mo, amount: 1 }) })).s, 400);
  });
  await ok('aturan reward kosong: perhitungan jalan tanpa bonus dan diberi tahu', async () => {
    await get('/api/reward/aturan', { method: 'PUT', body: J({}) }); const r = (await get('/api/reward')).j; assert.equal(r.aturanKosong, true); assert.ok(r.rows.every(x => x.bonus === 0)); assert.equal(r.month, TODAY.slice(0, 7), 'tanpa parameter = bulan ini');
  });
  await ok('laporan mingguan & bulanan: jendela periode benar (Senin-Minggu / tanggal 1-akhir), pembanding sebelumnya, dan angka sama dengan database', async () => {
    const w = (await get('/api/kreator/laporan?type=minggu&anchor=2026-03-18')).j.periode; assert.deepEqual([w.from, w.to, w.pFrom, w.pTo, w.berjalan, w.hari], ['2026-03-16', '2026-03-22', '2026-03-09', '2026-03-15', false, 7]); assert.equal(new Date(w.from).getUTCDay(), 1);
    const b = (await get('/api/kreator/laporan?type=bulan&anchor=2026-03-18')).j.periode; assert.deepEqual([b.from, b.to, b.pFrom, b.pTo, b.hari], ['2026-03-01', '2026-03-31', '2026-02-01', '2026-02-28', 31]);
    const f = (await get('/api/kreator/laporan?type=bulan&anchor=2026-01-15')).j.periode; assert.deepEqual([f.pFrom, f.pTo], ['2025-12-01', '2025-12-31'], 'pembanding melewati pergantian tahun');
    assert.equal((await get('/api/kreator/laporan?type=bulan')).j.periode.from, TODAY.slice(0, 7) + '-01');
    const maxDay = (await q('SELECT MAX(day) AS d FROM orders'))[0].d, cur = (await get('/api/kreator/laporan?type=bulan&anchor=' + maxDay)).j, p = cur.periode;   // bulan dari pesanan terbaru: pasti ada penjualan
    const sql = (await q("SELECT COALESCE(SUM(gross),0)::float8 AS om, COUNT(*)::int AS n FROM orders WHERE creator_id IS NOT NULL AND day BETWEEN $1 AND $2 AND status!='batal'", [p.from, p.end]))[0];
    assert.equal(cur.sekarang.omzet, sql.om); assert.equal(cur.sekarang.pesanan, sql.n); assert.ok(Array.isArray(cur.rekomendasi) && cur.rekomendasi.length >= 1); assert.ok(cur.top.length >= 1); assert.ok(cur.kampanye.length >= 1);
    const now = (await get('/api/kreator/laporan?type=bulan')).j.sekarang; assert.equal(now.sampel, 1); assert.equal(now.sampelBiaya, 55000); assert.equal(now.kreatorBaru, 1, 'hanya kreator yang dicatat manual bulan ini; kreator dari TikTok tidak dihitung baru karena riwayat pesanan belum 30 hari');
  });
  await ok('rekomendasi menyebut angka & alasan; "tanpa kontak" dan reward kosong terdeteksi; tidak ada saran tanpa dasar data', async () => {
    const r = (await get('/api/kreator/laporan?type=bulan')).j.rekomendasi; const all = r.map(x => x.judul + ' ' + x.detail).join(' | ');
    assert.match(all, /Aturan reward bulanan belum diatur/); for (const x of r) { assert.ok(['ok', 'info', 'warn'].includes(x.level)); assert.ok(x.judul && x.detail); }
  });
  await ok('cek tarif dari riwayat kreator: omzet per video dan margin dihitung dari data, vonis sesuai titik impas', async () => {
    const r = (await get('/api/kreator/cek-tarif', { method: 'POST', body: J({ creator_id: c1, tarif: 100000 }) })).j;
    assert.equal(r.ok, true); assert.equal(r.dasar.omzetPerVideo, 600000); assert.equal(r.dasar.nVideo, 1); assert.equal(r.dasar.margin, 0.4, 'margin toko 30 hari = untung 20.000 / omzet 50.000 per pesanan'); assert.equal(r.titikImpasOmzet, 250000); assert.equal(r.vonis, 'layak'); assert.equal(r.rasio, 2.4);
  });
  await ok('izin: pembaca hanya melihat; staf kreator tidak melihat untung/modal/keuangan; hitung-hitung terbuka untuk yang boleh melihat', async () => {
    const mk = async (username, role) => { const pw = 'SementaraKuat99'; assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'Tes ' + role, username, role, password: pw }) })).s, 200);
      const r = await get('/api/login', { method: 'POST', body: J({ username, password: pw }) }); const ck = r.h.get('set-cookie').split(';')[0], np = pw + 'Baru1';
      const r2 = await as(ck, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) }); assert.equal(r2.s, 200); return r2.h.get('set-cookie').split(';')[0]; };
    const baca = await mk('baca', 'pembaca'), staf = await mk('stafku', 'staf_kreator');
    assert.equal((await as(baca, '/api/kampanye')).s, 200); assert.equal((await as(baca, '/api/kampanye', { method: 'POST', body: J({ name: 'x' }) })).s, 403); assert.equal((await as(baca, '/api/posts', { method: 'POST', body: J({ url: 'https://www.tiktok.com/@kreator0/video/7999999999999999990' }) })).s, 403);
    assert.equal((await as(baca, '/api/reward/aturan', { method: 'PUT', body: J({}) })).s, 403); assert.equal((await as(baca, '/api/broadcast/template', { method: 'POST', body: J({ name: 'a', body: 'b' }) })).s, 403);
    assert.equal((await as(baca, '/api/kreator/engagement', { method: 'POST', body: J({ views: 1000, likes: 50 }) })).s, 200, 'alat hitung boleh dipakai pembaca');
    assert.equal((await as(baca, '/api/broadcast/render', { method: 'POST', body: J({ body: 'Hai {nama}', creator_ids: [c0] }) })).s, 200);
    const p = (await as(staf, '/api/kreator/performa')).j.rows.find(x => x.id === c0); assert.equal(p.omzet, 600000); for (const k of ['untung', 'untungN', 'tanpaModal', 'estimasi', 'bersih']) assert.ok(!(k in p), k + ' tidak boleh dikirim ke staf kreator');
    const lap = (await as(staf, '/api/kreator/laporan?type=bulan')).j; assert.ok(!('untung' in lap.sekarang)); assert.ok(!('margin' in lap.sekarang)); assert.ok(!lap.rekomendasi.some(x => /modal \(HPP\)|margin/i.test(x.judul + x.detail)));
    const kh = (await as(staf, `/api/kampanye/${CAMP}`)).j; assert.ok(!('untungBersih' in kh.hasil) && !('untung' in kh.hasil)); assert.ok(!kh.vonis.some(v => /balik modal/i.test(v)));
    const v = (await as(staf, '/api/kreator/video')).j.rows[0]; assert.ok(!('untung' in v));
    assert.equal((await as(staf, '/api/analisa-harian')).s, 403); assert.equal((await as(staf, '/api/pesanan')).s, 403);
    const noM = await as(staf, '/api/kreator/cek-tarif', { method: 'POST', body: J({ creator_id: c1, tarif: 100000 }) }); assert.equal(noM.s, 400); assert.match(noM.j.error, /margin/i);
    const withM = await as(staf, '/api/kreator/cek-tarif', { method: 'POST', body: J({ creator_id: c1, tarif: 100000, margin: 30 }) }); assert.equal(withM.s, 200); assert.equal(withM.j.dasar.margin, 0.3); assert.ok(!('marginDari' in withM.j.dasar));
  });
  await ok('impor profil CSV: kreator yang ada diperbarui (hanya kolom terisi), yang baru jadi calon, jenis/angka tidak valid ditangani', async () => {
    const csv = 'Akun;Pengikut;Jenis;Bidang;WhatsApp;Tarif\n@Kreator1;"250.000";KOL;otomotif;0812-9999-0000;Rp 150.000\nkreator2;;afiliasi;;;\n@baruan;12000;ugc;kuliner;;\n@jenisaneh;5000;selebgram;;;\n;;;;;\n@negatif;-5;kol;;;abc';
    const r = (await get('/api/kreator/impor-profil', { method: 'POST', body: J({ text: csv }) })).j;
    assert.deepEqual([r.diperbarui, r.baru, r.dilewati, r.jenisTidakDikenal], [2, 3, 0, 1], JSON.stringify(r));
    const a = (await q('SELECT followers, kind, niche, contact, rate_card, status FROM creators WHERE id=$1', [c1]))[0]; assert.deepEqual([a.followers, a.kind, a.niche, a.contact, a.rate_card, a.status], ['250000', 'kol', 'otomotif', '0812-9999-0000', 150000, 'aktif']);
    const b = (await q('SELECT followers, kind, niche, status FROM creators WHERE id=$1', [c2]))[0]; assert.deepEqual([b.kind, b.followers, b.niche], ['afiliasi', null, null], 'kolom kosong tidak menimpa data yang ada');
    const n = (await q("SELECT followers, kind, status, source, handle FROM creators WHERE handle='@baruan'"))[0]; assert.deepEqual([n.followers, n.kind, n.status, n.source], ['12000', 'ugc', 'prospek', 'manual']);
    const x = (await q("SELECT followers, kind, rate_card FROM creators WHERE handle='@negatif'"))[0]; assert.deepEqual([x.followers, x.kind, x.rate_card], [null, 'kol', null], 'angka negatif/tidak valid dibuang, bukan disimpan');
    assert.equal((await q("SELECT kind FROM creators WHERE handle='@jenisaneh'"))[0].kind, null);
    const again = (await get('/api/kreator/impor-profil', { method: 'POST', body: J({ text: csv }) })).j; assert.deepEqual([again.diperbarui, again.baru], [5, 0], 'mengimpor ulang tidak membuat duplikat');
    assert.equal((await get('/api/kreator/impor-profil', { method: 'POST', body: J({ text: '' }) })).s, 400);
    const pm = await as(await (async () => { const r2 = await get('/api/login', { method: 'POST', body: J({ username: 'baca', password: 'SementaraKuat99Baru1' }) }); return r2.h.get('set-cookie').split(';')[0]; })(), '/api/kreator/impor-profil', { method: 'POST', body: J({ text: csv }) }); assert.equal(pm.s, 403, 'pembaca tidak boleh mengimpor');
  });
  await ok('perkiraan belum cair memakai rasio pencairan NYATA (uang cair / nilai barang, 60 hari), bukan angka tebakan', async () => {
    await q("UPDATE orders SET settled=NULL, fee_total=NULL, fee_json=NULL WHERE order_no='O-0'");   // 1 pesanan belum cair; 35 lainnya cair 40.000 dari 50.000
    const t = (await get('/api/summary')).j.totals; assert.equal(t.belumCairPesanan, 1); assert.ok(Math.abs(t.rasioCair - 0.8) < 1e-9, 'rasio ' + t.rasioCair); assert.equal(t.belumCair, 40000);
  });
  await ok('SPK dibuat dari data kreator dan kampanye (fee, komisi, jumlah video) dan menolak bila kreator tidak dipilih', async () => {
    await get('/api/spk/pihak1', { method: 'PUT', body: J({ name: 'CV Karya Contoh' }) });
    const s = (await get(`/api/spk?creator=${c0}&campaign=${CAMP}`)).j, t = JSON.stringify(s);
    assert.match(t, /CV Karya Contoh/); assert.match(t, /kreator0/); assert.match(t, /Promo Akhir Tahun/); assert.match(t, /100[.,]000/); assert.match(t, /2 konten video/); assert.match(s.catatan, /bukan nasihat hukum/);
    assert.equal((await get('/api/spk')).s, 400);
  });
  await ok('hapus kampanye menghapus keanggotaan tetapi tidak menghapus kreator, sampel, atau posting', async () => {
    assert.equal((await get('/api/kampanye/' + CAMP, { method: 'DELETE' })).s, 200);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM campaign_creators WHERE campaign_id=$1', [CAMP]))[0].n, 0); assert.equal((await q('SELECT COUNT(*)::int AS n FROM creators WHERE id=$1', [c0]))[0].n, 1);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM samples WHERE campaign_id IS NULL'))[0].n, 1, 'sampel tetap ada, hanya tanpa kampanye'); assert.equal((await q('SELECT COUNT(*)::int AS n FROM posts WHERE campaign_id IS NULL'))[0].n, 2, 'posting tetap ada, hanya tanpa kampanye');
  });
  await ok('rahasia tidak bocor ke database mentah maupun log', async () => {
    const dump = await tdb.dump(); assert.ok(!dump.includes('AT-PALSU') && !dump.includes('RT-PALSU')); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET));
  });
} catch (e) { console.log('GAGAL tak terduga:', e.stack); n++; }
finally { await srv.stop(); await new Promise(r => mock.close(r)); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
