// Menguji impor iklan format TikTok Ads (laporan harian + data per video, Excel), mode "ganti semua", hapus data iklan, laporan per produk/video, ekspor, dan izin.
// Semua data FIKTIF dan dibuat bulat supaya bisa dihitung tangan. ID video sengaja 19 digit (lebih dari batas angka aman Excel/JavaScript) dan dikirim sebagai teks.
import assert from 'node:assert/strict';
import { createTestDb, startServer, secret } from './helpers.mjs';
import { makeXlsx } from './xlsx-fixture.mjs';
import { mapRows, mapVideos, jenisFile, periodeDariNama } from '../lib/iklan.js';

const J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const wib = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10), add = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const T = wib(), D1 = add(T, -1), D2 = add(T, -2), D3 = add(T, -3), RANGE = `from=${add(T, -60)}&to=${T}`;

const HARIAN = ['Tanggal', 'Biaya', 'Pesanan SKU (Toko saat ini)', 'Biaya per pesanan (Toko saat ini)', 'Penghasilan bruto (Toko saat ini)', 'ROI (Toko saat ini)', 'Mata uang'];
const hariRow = (d, biaya, pes, omzet) => [d + ' 00:00:00', biaya, pes, Math.round(biaya / pes), omzet, (omzet / biaya).toFixed(2), 'IDR'];
const harianRows = [HARIAN, hariRow(D3, 100000, 4, 400000), hariRow(D2, 50000, 3, 300000), hariRow(D1, 150000, 5, 600000), ['-', 300000, 12, 25000, 1300000, '4.33', 'IDR']];
const VIDEO = ['ID video', 'ID produk', 'Judul video', 'Nama pengguna', 'Nama produk', 'Jenis otorisasi', 'Status otorisasi', 'Penghasilan bruto', 'Waktu posting', 'Pesanan SKU', 'Biaya', 'Biaya per pesanan', 'ROI',
  'Impresi iklan produk', 'Jumlah klik iklan produk', 'Rasio klik iklan produk', 'Tingkat konversi iklan', 'Rasio tayang video iklan 2 detik', 'Rasio tayang video iklan 6 detik', 'Sumber video', 'Mata uang'];
const vid = (id, pid, judul, akun, produk, jenis, rev, pes, biaya, imp, klik, v2, v6) => [id, pid, judul, akun, produk, jenis, 'Diotorisasi', rev, '2026-11-17', pes, biaya, pes ? Math.round(biaya / pes) : 0, rev && biaya ? (rev / biaya).toFixed(2) : '0', imp, klik, imp ? klik / imp : 0, klik ? pes / klik : 0, v2, v6, '-', 'IDR'];
const A1 = '7700000000000000001', A2 = '7700000000000000002', A3 = '7700000000000000003', A4 = '7700000000000000004', A5 = '7700000000000000005', PA = '1700000000000000001', PB = '1700000000000000002';
const videoRows = [VIDEO,
  vid(A1, PA, 'Video terlaris', 'kreator_a', 'Produk A', 'Otorisasi massal afiliasi', 500000, 10, 100000, 10000, 300, 0.5, 0.3),
  vid(A2, PA, 'Video rugi', 'kreator_b', 'Produk A', 'Otorisasi massal afiliasi', 100000, 10, 100000, 9000, 200, 0.4, 0.2),
  vid(A3, PA, 'Video boros tanpa pesanan', 'toko_resmi', 'Produk A', 'Akun resmi TikTok Shop', 0, 0, 50000, 8000, 100, 0.45, 0.25),
  vid(A4, PB, 'Video produk B', 'kreator_a', 'Produk B', 'Otorisasi massal afiliasi', 200000, 4, 20000, 3000, 60, 0.5, 0.3),
  vid(A5, PB, 'Video baru, data sedikit', 'kreator_d', 'Produk B', 'Otorisasi massal afiliasi', 10000, 1, 5000, 500, 10, 0.5, 0.3),
  vid(A1, PA, 'Video terlaris', 'kreator_a', 'Produk A', 'Otorisasi massal afiliasi', 100000, 2, 20000, 10000, 40, 0.7, 0.5),   // baris kembar (ID video + ID produk sama) = digabung
  vid(7700000000000000009, PA, 'ID rusak (angka, bukan teks)', 'kreator_c', 'Produk A', 'Otorisasi massal afiliasi', 1000, 1, 1000, 100, 1, 0.5, 0.3),
];
const xl = rows => makeXlsx([{ name: 'Sheet1', rows }]).toString('base64');

console.log('Iklan format TikTok Ads: pembacaan file (murni)');
await ok('jenis file dikenali dari judul kolom: ada ID video + ID produk + biaya = per video; selain itu harian', () => {
  assert.equal(jenisFile(['tanggal', 'biaya', 'pesanan_sku_toko_saat_ini']), 'harian');
  assert.equal(jenisFile(['id_video', 'id_produk', 'biaya', 'judul_video']), 'video');
  assert.equal(jenisFile(['id_video', 'biaya']), 'harian');   // tanpa ID produk bukan file per video
});
await ok('laporan harian: baris total (tanggal "-") tidak dijumlahkan, angkanya disimpan untuk pengecekan, dan jumlah kita cocok dengan total file', () => {
  const rows = harianRows.slice(1).map(r => Object.fromEntries(HARIAN.map((h, i) => [h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''), r[i]])));
  const r = mapRows(rows); assert.equal(r.error, undefined);
  assert.equal(r.items.length, 3); assert.equal(r.barisTotalDiabaikan, 1); assert.deepEqual(r.totalFile, { spend: 300000, orders: 12, revenue: 1300000 });
  assert.equal(r.jumlah.spend, 300000); assert.equal(r.jumlah.revenue, 1300000); assert.equal(r.jumlah.orders, 12); assert.equal(r.cocok, true);
  assert.equal(r.dikenali.orders, 'pesanan_sku_toko_saat_ini'); assert.equal(r.dikenali.revenue, 'penghasilan_bruto_toko_saat_ini');
});
await ok('per video: ID 19 digit sebagai teks utuh; baris kembar digabung (impresi sebagai bobot rasio tayang); ID berupa angka besar ditolak dan dihitung', () => {
  const rows = videoRows.slice(1).map(r => Object.fromEntries(VIDEO.map((h, i) => [h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''), r[i]])));
  const r = mapVideos(rows); assert.equal(r.error, undefined);
  assert.equal(r.items.length, 5); assert.equal(r.idRusak, 1);
  const a1 = r.items.find(x => x.video_id === A1); assert.ok(a1, 'ID 19 digit harus utuh');
  assert.deepEqual([a1.spend, a1.revenue, a1.orders, a1.impressions, a1.clicks], [120000, 600000, 12, 20000, 340]);
  assert.ok(Math.abs(a1.view2 - 0.6) < 1e-9 && Math.abs(a1.view6 - 0.4) < 1e-9, `view2=${a1.view2} view6=${a1.view6}`);
  assert.equal(r.jumlah.spend, 295000);
});
await ok('periode data per video dibaca dari nama file; nama lain = tidak diketahui', () => {
  assert.deepEqual(periodeDariNama('Creatives_video_data_20261001_-_20261206.xlsx'), { dari: '2026-10-01', sampai: '2026-12-06' });
  assert.equal(periodeDariNama('data-iklan.xlsx'), null); assert.equal(periodeDariNama('x_20261301_-_20261206.xlsx'), null);
});

console.log('Iklan format TikTok Ads: impor, ganti semua, laporan, hapus (server)');
const tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123' });
const base = srv.base; let cookie = '';
const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* bukan JSON */ } return { s: r.status, j, t, h: r.headers }; };
const get = (p, o) => as(cookie, p, o);
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
let S1, S2;
try {
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  S1 = (await q("INSERT INTO shops(platform,name,external_id,demo,last_sync) VALUES ('tiktok','Toko Satu','X1',0,now()::text) RETURNING id"))[0].id;
  S2 = (await q("INSERT INTO shops(platform,name,external_id,demo,last_sync) VALUES ('tiktok','Toko Dua','X2',0,now()::text) RETURNING id"))[0].id;
  // 36 pesanan nyata 50.000 dengan uang cair 40.000 dan modal 20.000 => margin 0,4 => titik impas ROAS 2,5
  await q("INSERT INTO products(shop_id,sku,name,hpp,stock) VALUES ($1,'SKU-A','Produk A',20000,20)", [S1]);
  for (let i = 0; i < 36; i++) {
    const d = add(T, -(i % 20)), id = (await q(`INSERT INTO orders(shop_id,order_no,day,status,pstatus,gross,ordered_at,buyer_hash,source,fee_total,fee_json,settled) VALUES ($1,$2,$3,'selesai','COMPLETED',50000,$4,$5,'api',10000,$6,40000) RETURNING id`,
      [S1, 'N' + i, d, d + 'T05:00:00Z', 'B' + i, J({ komisi_platform: 10000 })]))[0].id;
    await q("INSERT INTO order_items(order_id,sku,name,qty,price) VALUES ($1,'SKU-A','Produk A',1,50000)", [id]);
  }
  // data iklan LAMA yang harus hilang saat "ganti semua": catatan manual + materi per hari, di toko yang sama; toko lain tidak boleh tersentuh
  await q("INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue,source) VALUES ($1,$2,'',777000,1,'manual')", [S1, add(T, -30)]);
  await q("INSERT INTO ad_creatives(shop_id,day,campaign,creative,spend) VALUES ($1,$2,'Lama','Materi lama',5)", [S1, add(T, -30)]);
  await q("INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue,source) VALUES ($1,$2,'',123,1,'manual')", [S2, D1]);
  const imp = (b, ck) => as(ck || cookie, '/api/import/iklan', { method: 'POST', body: J(b) });

  await ok('impor laporan harian (Excel): jenis dikenali, total file cocok, data lama toko itu diganti, toko lain utuh', async () => {
    const r = await imp({ shop_id: S1, file_b64: xl(harianRows), filename: 'Campaign_overview_data_20261001_-_20261206.xlsx', replace: true }); assert.equal(r.s, 200, r.t);
    assert.equal(r.j.jenis, 'harian'); assert.equal(r.j.hari, 3); assert.equal(r.j.barisTotalDiabaikan, 1); assert.equal(r.j.cocok, true);
    const rows = await q("SELECT day, spend, ad_revenue, orders FROM ad_spend WHERE shop_id=$1 ORDER BY day", [S1]);
    assert.equal(rows.length, 3, 'catatan manual lama harus terhapus'); assert.deepEqual(rows.map(x => x.spend), [100000, 50000, 150000]);
    assert.equal(rows.reduce((s, x) => s + x.ad_revenue, 0), 1300000); assert.equal(rows.reduce((s, x) => s + x.orders, 0), 12);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_creatives WHERE shop_id=$1', [S1]))[0].n, 0);
    assert.equal((await q('SELECT spend FROM ad_spend WHERE shop_id=$1', [S2]))[0].spend, 123);
  });
  await ok('impor per video (Excel): ID utuh, baris kembar digabung, ID rusak dilaporkan, periode dari nama file; impor ulang mengganti (tidak menggandakan)', async () => {
    const b = { shop_id: S1, file_b64: xl(videoRows), filename: 'Creatives_video_data_20261001_-_20261206.xlsx' };
    const r = await imp(b); assert.equal(r.s, 200, r.t); assert.equal(r.j.jenis, 'video'); assert.equal(r.j.idRusak, 1); assert.deepEqual(r.j.periode, { dari: '2026-10-01', sampai: '2026-12-06' });
    assert.equal((await imp(b)).s, 200);
    const v = await q('SELECT video_id, product_id, spend, orders FROM ad_videos WHERE shop_id=$1 ORDER BY video_id', [S1]);
    assert.equal(v.length, 5); assert.deepEqual(v.map(x => x.video_id), [A1, A2, A3, A4, A5]); assert.equal(v[0].spend, 120000); assert.equal(v[0].orders, 12);
    assert.equal((await q("SELECT COUNT(*)::int AS n FROM ad_imports WHERE shop_id=$1 AND kind='video'", [S1]))[0].n, 2, 'setiap impor tercatat');
  });
  await ok('file video tidak menyentuh total harian; file bukan iklan ditolak tanpa menyimpan apa pun', async () => {
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_spend WHERE shop_id=$1', [S1]))[0].n, 3);
    const before = (await q('SELECT (SELECT COUNT(*) FROM ad_spend)::int AS a, (SELECT COUNT(*) FROM ad_videos)::int AS v'))[0];
    assert.equal((await imp({ shop_id: S1, file_b64: xl([['Nama', 'Alamat'], ['x', 'y']]) })).s, 400);
    assert.equal((await imp({ shop_id: S1, file_b64: Buffer.from('bukan excel').toString('base64') })).s, 400);
    assert.deepEqual((await q('SELECT (SELECT COUNT(*) FROM ad_spend)::int AS a, (SELECT COUNT(*) FROM ad_videos)::int AS v'))[0], before);
  });
  await ok('laporan: total harian = file; omzet toko hanya dibandingkan bila riwayat pesanan mencakup seluruh periode; sumber data tercatat', async () => {
    const d = (await get(`/api/ads?${RANGE}&shop=${S1}`)).j;
    assert.equal(d.daily.length > 0, true); assert.equal(d.daily.reduce((s, x) => s + x.iklan, 0), 300000); assert.equal(d.daily.reduce((s, x) => s + x.omzetIklan, 0), 1300000);
    assert.equal(d.margin.nilai, 0.4); assert.equal(d.margin.roasImpas, 2.5);
    assert.ok(d.sumber && (d.sumber.video || d.sumber.harian), 'sumber data tidak ada');
    assert.ok(d.materi, 'ringkasan materi tidak ada');
    assert.equal(d.awalPesanan, add(T, -19), 'pesanan tertua yang tersimpan'); assert.equal(d.omzetTokoLengkap, false, 'periode (60 hari) lebih panjang dari riwayat pesanan (20 hari): rasio terhadap omzet toko tidak boleh ditampilkan');
    assert.equal(d.pilih.persenOmzet, null); assert.equal(d.pilih.porsiOmzetIklan, null);
    const pendek = (await get(`/api/ads?from=${D2}&to=${T}&shop=${S1}`)).j; assert.equal(pendek.omzetTokoLengkap, true, 'periode di dalam riwayat pesanan'); assert.ok(pendek.pilih.persenOmzet > 0);
  });
  await ok('video diberi penilaian berdasarkan titik impas toko: unggul / rugi / boros; video dengan data sedikit tidak dinilai', async () => {
    const r = (await get(`/api/ads/video?${RANGE}&shop=${S1}&all=1`)).j, by = Object.fromEntries(r.rows.map(x => [x.id, x]));
    assert.equal(r.total, 5); assert.equal(by[A1].roas, 5); assert.equal(by[A2].roas, 1); assert.equal(by[A3].pesanan, 0);
    assert.equal(by[A2].label, 'rugi', 'ROAS 1,0 < impas 2,5 dengan 10 pesanan'); assert.equal(by[A3].label, 'boros', '100 klik, 0 pesanan');
    assert.ok(['unggul', 'rata-rata'].includes(by[A1].label)); assert.equal(by[A4].label, 'rata-rata', 'satu-satunya video produk B bagus tapi belum ada pembanding'); assert.equal(by[A5].label, 'data-sedikit', 'biaya Rp5.000 dan 10 klik');
  });
  await ok('daftar video: urut, cari, saring penilaian dan akun, batasi jumlah', async () => {
    const top = (await get(`/api/ads/video?${RANGE}&shop=${S1}&sort=omzet&dir=desc&limit=2`)).j; assert.equal(top.rows.length, 2); assert.equal(top.total, 5); assert.equal(top.rows[0].id, A1);
    const asc = (await get(`/api/ads/video?${RANGE}&shop=${S1}&sort=biaya&dir=asc`)).j; assert.equal(asc.rows[0].id, A5);
    assert.deepEqual((await get(`/api/ads/video?${RANGE}&shop=${S1}&q=boros`)).j.rows.map(x => x.id), [A3]);
    assert.deepEqual((await get(`/api/ads/video?${RANGE}&shop=${S1}&label=rugi`)).j.rows.map(x => x.id), [A2]);
    assert.equal((await get(`/api/ads/video?${RANGE}&shop=${S1}&q=tidak-ada-video-begini`)).j.rows.length, 0);
  });
  await ok('ekspor CSV video: BOM UTF-8, titik koma, ID 19 digit tetap utuh sebagai teks', async () => {
    const raw = await fetch(base + '/api/ads/export?jenis=video', { headers: { cookie } }), buf = Buffer.from(await raw.arrayBuffer()), t = buf.toString('utf8');   // fetch().text() membuang BOM, jadi baca byte mentah
    assert.equal(raw.status, 200); assert.match(raw.headers.get('content-type'), /text\/csv/); assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM UTF-8');
    const lines = t.slice(1).trim().split(/\r?\n/); assert.equal(lines.length, 6, 'judul + 5 video'); assert.ok(lines[0].includes(';'));
    assert.ok(t.includes(A1) && t.includes(A3), 'ID 19 digit harus muncul utuh'); assert.ok(!t.includes('e+18'));
  });
  await ok('izin: pembaca boleh melihat video dan ekspor, tetapi tidak boleh impor atau hapus; konfirmasi hapus wajib', async () => {
    const pw = 'SementaraKuat99', np = pw + 'Baru1';
    assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'Tes baca', username: 'baca', role: 'pembaca', password: pw }) })).s, 200);
    const lg = await get('/api/login', { method: 'POST', body: J({ username: 'baca', password: pw }) }); let ck = lg.h.get('set-cookie').split(';')[0];
    const ch = await as(ck, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) }); if (ch.h.get('set-cookie')) ck = ch.h.get('set-cookie').split(';')[0];
    assert.equal((await as(ck, `/api/ads/video?${RANGE}&shop=${S1}`)).s, 200); assert.equal((await as(ck, '/api/ads/export?jenis=video')).s, 200);
    assert.equal((await imp({ shop_id: S1, file_b64: xl(videoRows) }, ck)).s, 403);
    assert.equal((await as(ck, '/api/ads/reset', { method: 'POST', body: J({ konfirmasi: 'HAPUS' }) })).s, 403);
    assert.equal((await get('/api/ads/reset', { method: 'POST', body: J({}) })).s, 400); assert.equal((await get('/api/ads/reset', { method: 'POST', body: J({ konfirmasi: 'hapus' }) })).s, 400);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_videos'))[0].n, 5, 'tanpa konfirmasi yang benar tidak ada yang terhapus');
  });
  await ok('hapus data iklan: satu toko saja atau semua toko; pesanan, produk, dan modal tidak ikut terhapus', async () => {
    const r1 = await get('/api/ads/reset', { method: 'POST', body: J({ konfirmasi: 'HAPUS', shop_id: S1 }) }); assert.equal(r1.s, 200); assert.deepEqual([r1.j.harian, r1.j.video], [3, 5]);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_spend WHERE shop_id=$1', [S2]))[0].n, 1, 'toko lain utuh');
    const r2 = await get('/api/ads/reset', { method: 'POST', body: J({ konfirmasi: 'HAPUS' }) }); assert.equal(r2.s, 200); assert.equal(r2.j.harian, 1);
    for (const t of ['ad_spend', 'ad_creatives', 'ad_videos', 'ad_imports']) assert.equal((await q(`SELECT COUNT(*)::int AS n FROM ${t}`))[0].n, 0, t);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM orders'))[0].n, 36); assert.equal((await q("SELECT hpp FROM products WHERE sku='SKU-A'"))[0].hpp, 20000);
    const d = (await get(`/api/ads?${RANGE}&shop=${S1}`)).j; assert.equal(d.daily.reduce((s, x) => s + x.iklan, 0), 0); assert.equal((await get(`/api/ads/video?${RANGE}&shop=${S1}`)).j.rows.length, 0);
  });
} catch (e) { console.log('GAGAL tak terduga:', e.stack); n++; }
finally { await srv.stop(); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
