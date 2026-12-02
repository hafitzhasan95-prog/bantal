// Menguji menu Laporan: periode harian/mingguan/bulanan dengan tanggal bebas (mis. tgl 1 atau 20 Oktober), perbandingan dengan periode sebelumnya,
// pembeli baru vs lama (jumlah & persentase), status & pembatalan, produk, asal pesanan, iklan, jam sibuk, filter platform, ekspor CSV, izin, dan konsistensi dengan halaman lain.
import assert from 'node:assert/strict';
import { createTestDb, startServer, secret } from './helpers.mjs';

const J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const near = (a, b, m = '') => assert.ok(Math.abs(a - b) < 1e-9, `${m} ${a} != ${b}`);
const tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123' });
const base = srv.base; let cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie, ...(o.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t, h: r.headers }; };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const T = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const L = (type, date, extra = '') => get(`/api/laporan?type=${type}&date=${date}${extra}`).then(r => r.j);

try {
  console.log('Laporan harian / mingguan / bulanan');
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });

  // ---- data uji (langsung ke database) ----
  const shop = (await q("INSERT INTO shops(platform,name,external_id,demo) VALUES ('tiktok','Toko Uji','X1',0) RETURNING id"))[0].id;
  const kr = (await q("INSERT INTO creators(name,handle,status,source) VALUES ('Kreator Uji','@uji','aktif','manual') RETURNING id"))[0].id;
  await q("INSERT INTO products(shop_id,sku,name,hpp,stock) VALUES ($1,'SKU-A','Produk A',20000,50),($1,'SKU-B','Produk B',NULL,50)", [shop]);
  // (kode, hari, pembeli, nilai, status TikTok, UTC, opsi, [[sku, qty, harga]])
  const ORD = [
    ['O0', '2026-09-15', 'A', 80000, 'COMPLETED', '2026-09-15T03:00:00Z', {}, [['SKU-A', 1, 80000]]],       // A sudah pernah membeli sebelum Oktober
    ['O1', '2026-10-01', 'C', 100000, 'COMPLETED', '2026-10-01T03:00:00Z', {}, [['SKU-A', 2, 50000]]],      // C: pembelian pertama 1 Oktober
    ['O2', '2026-10-01', 'E', 50000, 'COMPLETED', '2026-10-01T04:00:00Z', {}, [['SKU-B', 1, 50000]]],
    ['Q1', '2026-10-19', 'H', 10000, 'COMPLETED', '2026-10-19T04:00:00Z', {}, [['SKU-B', 1, 10000]]],
    ['P1', '2026-10-20', 'A', 60000, 'COMPLETED', '2026-10-20T01:00:00Z', {}, [['SKU-A', 2, 30000]]],      // pembeli lama (A)
    ['P2', '2026-10-20', 'B', 40000, 'IN_TRANSIT', '2026-10-20T01:30:00Z', { cod: 1 }, [['SKU-B', 1, 40000]]],
    ['P3', '2026-10-20', 'C', 70000, 'COMPLETED', '2026-10-20T13:00:00Z', { kreator: kr }, [['SKU-A', 1, 70000]]],   // C: lama bila dilihat per hari, baru bila dilihat per bulan
    ['P4', '2026-10-20', 'D', 30000, 'AWAITING_SHIPMENT', '2026-10-20T13:10:00Z', {}, [['SKU-B', 1, 30000]]],
    ['P5', '2026-10-20', 'D', 20000, 'AWAITING_SHIPMENT', '2026-10-20T13:20:00Z', {}, [['SKU-B', 1, 20000]]],
    ['P6', '2026-10-20', null, 10000, 'COMPLETED', '2026-10-20T05:00:00Z', {}, [['SKU-B', 1, 10000]]],            // tanpa data pembeli
    ['P7', '2026-10-20', 'B', 99000, 'CANCELLED', '2026-10-20T02:00:00Z', { batal: 'Salah alamat', oleh: 'BUYER' }, []],
    ['P8', '2026-10-20', 'F', 5000, 'COMPLETED', '2026-10-20T02:10:00Z', { sampel: 1 }, []],
    ['P9', '2026-10-20', 'G', 7000, 'UNPAID', '2026-10-20T02:20:00Z', {}, []],
  ];
  for (const [no, day, buyer, gross, ps, at, o, items] of ORD) {
    const id = (await q(`INSERT INTO orders(shop_id,order_no,day,status,pstatus,gross,ordered_at,buyer_hash,is_sample,is_cod,cancel_reason,cancel_by,creator_id,source)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'api') RETURNING id`, [shop, no, day, ps === 'CANCELLED' ? 'batal' : ps === 'COMPLETED' ? 'selesai' : ps === 'IN_TRANSIT' ? 'dikirim' : 'proses', ps, gross, at, buyer, o.sampel || 0, o.cod || 0, o.batal || null, o.oleh || null, o.kreator || null]))[0].id;
    for (const [sku, qty, price] of items) await q('INSERT INTO order_items(order_id,sku,name,qty,price) VALUES ($1,$2,$3,$4,$5)', [id, sku, 'Nama ' + sku, qty, price]);
  }
  await q("INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue) VALUES ($1,'2026-10-20','',25000,100000)", [shop]);

  await ok('hanya pengguna masuk yang bisa membuka laporan', async () => {
    const r = await fetch(base + '/api/laporan?type=hari&date=2026-10-20'); assert.equal(r.status, 401);
    assert.equal((await fetch(base + '/api/laporan/export?type=hari&date=2026-10-20')).status, 401);
  });

  await ok('periode HARIAN: tanggal 20 Oktober dan tanggal 1 dipilih bebas, pembanding = hari sebelumnya', async () => {
    const a = (await L('hari', '2026-10-20')).periode; assert.deepEqual([a.type, a.from, a.to, a.pFrom, a.pTo, a.hari, a.berjalan], ['hari', '2026-10-20', '2026-10-20', '2026-10-19', '2026-10-19', 1, false]); assert.equal(a.judul, 'Selasa, 20 Oktober 2026');
    const b = (await L('hari', '2026-10-01')).periode; assert.deepEqual([b.from, b.pFrom], ['2026-10-01', '2026-09-30']); assert.equal(b.judul, 'Kamis, 1 Oktober 2026');
  });
  await ok('periode MINGGUAN: Senin-Minggu yang memuat tanggal itu; pembanding = minggu sebelumnya', async () => {
    for (const d of ['2026-10-19', '2026-10-20', '2026-10-25']) { const p = (await L('minggu', d)).periode; assert.deepEqual([p.from, p.to, p.hari, p.pFrom, p.pTo], ['2026-10-19', '2026-10-25', 7, '2026-10-12', '2026-10-18'], d); }
    assert.equal((await L('minggu', '2026-10-20')).periode.judul, '19 Oktober 2026 – 25 Oktober 2026');
  });
  await ok('periode BULANAN: tanggal 1 sampai akhir bulan (termasuk Februari); pembanding = bulan sebelumnya', async () => {
    const o = (await L('bulan', '2026-10-20')).periode; assert.deepEqual([o.from, o.to, o.hari, o.pFrom, o.pTo, o.judul], ['2026-10-01', '2026-10-31', 31, '2026-09-01', '2026-09-30', 'Oktober 2026']);
    const f = (await L('bulan', '2026-02-10')).periode; assert.deepEqual([f.from, f.to, f.pFrom, f.pTo], ['2026-02-01', '2026-02-28', '2026-01-01', '2026-01-31']);
    const j = (await L('bulan', '2026-01-05')).periode; assert.deepEqual([j.pFrom, j.pTo], ['2025-12-01', '2025-12-31'], 'pembanding melewati pergantian tahun');
  });
  await ok('tanggal masa depan / tidak valid / jenis tidak dikenal dibawa ke nilai aman (hari ini, harian)', async () => {
    assert.equal((await L('hari', '2099-01-01')).periode.from, T); assert.equal((await L('hari', 'bukan-tanggal')).periode.from, T);
    const p = (await L('tahun', '2026-10-20')).periode; assert.equal(p.type, 'hari'); assert.equal(p.from, '2026-10-20');
    assert.equal((await get('/api/laporan')).j.periode.from, T, 'tanpa parameter = hari ini');
  });
  await ok('periode yang masih berjalan dibandingkan pada jumlah hari yang sama', async () => {
    const m = (await L('bulan', T)).periode, last = new Date(Date.UTC(+T.slice(0, 4), +T.slice(5, 7), 0)).getUTCDate();
    assert.equal(m.from, T.slice(0, 7) + '-01'); assert.equal(m.berjalan, +T.slice(8) < last); assert.equal(m.end, T < m.to ? T : m.to); assert.equal(m.hari, +T.slice(8));
    const w = (await L('minggu', T)).periode; assert.ok(w.from <= T && T <= w.to); assert.equal(w.hari, Math.round((new Date(w.end) - new Date(w.from)) / 86400000) + 1);
  });

  await ok('HARI 20 Oktober: angka penjualan benar (sampel, batal, belum dibayar tidak ikut)', async () => {
    const r = await L('hari', '2026-10-20'), k = r.kpi;
    assert.deepEqual([k.pesanan, k.omzet, k.aov, k.pcs, k.batal], [6, 230000, 38333, 7, 1]);
    assert.deepEqual(r.status.perStatus, { COMPLETED: 4, IN_TRANSIT: 1, AWAITING_SHIPMENT: 2, CANCELLED: 1, UNPAID: 1 });
    near(k.persenBatal, 1 / 9, 'persen batal = 1 dari 9 pesanan tercatat');
  });
  await ok('perbandingan dengan hari sebelumnya (19 Oktober) dan perubahan dalam pecahan', async () => {
    const r = await L('hari', '2026-10-20'); assert.deepEqual([r.sebelumnya.pesanan, r.sebelumnya.omzet], [1, 10000]);
    near(r.delta.omzet, 22, 'omzet 230.000 vs 10.000'); near(r.delta.pesanan, 5);
  });
  await ok('PEMBELI BARU vs LAMA (harian): persentase pesanan, omzet, dan pembeli', async () => {
    const p = (await L('hari', '2026-10-20')).pelanggan;
    assert.deepEqual(p.pesanan, { baru: 3, lama: 2, total: 5, persenBaru: 0.6, persenLama: 0.4 }, 'baru: B, D(2 pesanan); lama: A dan C');
    assert.deepEqual([p.omzet.baru, p.omzet.lama], [90000, 130000]); near(p.omzet.persenBaru, 90 / 220);
    assert.deepEqual([p.pembeli.unik, p.pembeli.baru, p.pembeli.lama, p.pembeli.persenBaru, p.pembeli.persenLama], [4, 2, 2, 0.5, 0.5]); near(p.pembeli.pesananPerPembeli, 1.25);
    assert.deepEqual(p.tanpaData, { pesanan: 1, omzet: 10000 }, 'pesanan tanpa data pembeli dilaporkan terpisah, tidak dimasukkan ke persentase');
    assert.equal(p.dataSejak, '2026-09-15'); assert.equal(p.awalData, false);
    assert.deepEqual(p.frekuensi, { satu: 1, dua: 3, tigaPlus: 0 }, 'B 1 pesanan terjual; A, C, D masing-masing 2 sepanjang riwayat');
  });
  await ok('pembeli baru vs lama bergantung pada periode: C "lama" di tanggal 20, tetapi "baru" di laporan Oktober; 1 Oktober semuanya baru', async () => {
    const b = (await L('bulan', '2026-10-20')).pelanggan; assert.deepEqual(b.pesanan, { baru: 7, lama: 1, total: 8, persenBaru: 0.875, persenLama: 0.125 }); assert.deepEqual([b.pembeli.unik, b.pembeli.baru, b.pembeli.lama], [6, 5, 1]);
    const s = (await L('hari', '2026-10-01')).pelanggan; assert.deepEqual([s.pesanan.baru, s.pesanan.lama, s.pesanan.persenBaru], [2, 0, 1]);
    const sep = (await L('hari', '2026-09-15')).pelanggan; assert.equal(sep.awalData, true, 'pada hari pertama data, semua pembeli terlihat baru: ditandai agar bisa diberi catatan di tampilan');
  });
  await ok('halaman Pesanan memakai definisi pembeli baru/lama yang SAMA dengan Laporan (angka tidak boleh berbeda antar halaman)', async () => {
    const pb = (await get('/api/pesanan?day=2026-10-20')).j.pembeli, lp = (await L('hari', '2026-10-20')).pelanggan.pesanan;
    assert.deepEqual([pb.baru, pb.repeat, pb.tidakDiketahui], [lp.baru, lp.lama, 1]); assert.equal(pb.persenBaru, lp.persenBaru); assert.equal(pb.persenRepeat, lp.persenLama);
    const d = (await get('/api/pesanan?day=2026-10-20')).j.pesanan, tipe = no => d.find(o => o.no === no).pembeli;
    assert.equal(tipe('P4').tipe, 'baru'); assert.equal(tipe('P5').tipe, 'baru', 'pesanan kedua D pada hari yang sama tetap pembeli baru'); assert.equal(tipe('P5').ke, 2); assert.equal(tipe('P3').tipe, 'repeat');
  });
  await ok('pembanding pembeli baru dari periode sebelumnya ikut dikirim', async () => {
    const p = (await L('hari', '2026-10-20')).pelanggan.sebelumnya; assert.equal(p.persenBaru, 1); assert.equal(p.persenLama, 0);
  });
  await ok('tidak ada pesanan dalam periode: persentase kosong (null), bukan 0 atau NaN', async () => {
    const r = await L('hari', '2026-08-03'); assert.equal(r.kpi.pesanan, 0); assert.equal(r.pelanggan.pesanan.persenBaru, null); assert.equal(r.pelanggan.pembeli.persenBaru, null); assert.equal(r.kpi.aov, null); assert.equal(r.delta.omzet, null);
    assert.ok(!/NaN|Infinity/.test(JSON.stringify(r)));
  });

  await ok('pembatalan: pihak dan alasan', async () => {
    const b = (await L('hari', '2026-10-20')).status.batal; assert.deepEqual(b, [{ pihak: 'Pembeli', alasan: 'Salah alamat', jumlah: 1 }]);
  });
  await ok('produk terlaris: omzet, porsi, kontribusi (omzet - modal); modal kosong ditandai, tidak dianggap nol', async () => {
    const pr = (await L('hari', '2026-10-20')).produk, a = pr.find(x => x.sku === 'SKU-A'), b = pr.find(x => x.sku === 'SKU-B');
    assert.deepEqual([a.qty, a.pesanan, a.omzet, a.kontribusi, a.modalKosong], [3, 2, 130000, 70000, false]); assert.deepEqual([b.qty, b.omzet, b.kontribusi, b.modalKosong], [4, 100000, null, true]);
    near(a.persen, 130000 / 230000); assert.equal(pr[0].sku, 'SKU-A', 'urut omzet terbesar');
  });
  await ok('asal pesanan: dari kreator vs lainnya; COD; iklan dengan ROAS', async () => {
    const r = await L('hari', '2026-10-20');
    assert.deepEqual([r.asal.kreator.n, r.asal.kreator.omzet, r.asal.lainnya.n, r.asal.lainnya.omzet], [1, 70000, 5, 160000]); near(r.asal.persenKreator, 1 / 6); assert.equal(r.asal.top[0].nama, 'Kreator Uji');
    assert.deepEqual([r.status.cod.n, r.status.cod.total], [1, 6]);
    assert.deepEqual([r.iklan.biaya, r.iklan.omzetIklan], [25000, 100000]); near(r.iklan.roas, 4);
  });
  await ok('jam sibuk: pesanan per jam WIB (UTC+7) pada laporan harian; peta panas hari x jam', async () => {
    const r = await L('hari', '2026-10-20'), per = r.jam.perJam, jam = i => per[i].pesanan;
    assert.deepEqual([jam(8), jam(12), jam(20), r.seri.sekarang.reduce((s, x) => s + x.pesanan, 0)], [2, 1, 3, 6]); assert.equal(r.seri.jenis, 'jam'); assert.equal(r.seri.sekarang.length, 24);
    assert.equal(r.jam.heat[1][8], 2, 'Selasa (indeks 1), jam 08 = 2'); assert.equal(r.jam.heat.flat().reduce((a, b) => a + b, 0), 6);
  });
  await ok('MINGGU 19-25 Oktober dan BULAN Oktober: seri per hari lengkap dengan hari kosong; jumlah cocok dengan KPI', async () => {
    const w = await L('minggu', '2026-10-22'), m = await L('bulan', '2026-10-22');
    assert.equal(w.seri.jenis, 'hari'); assert.equal(w.seri.sekarang.length, 7); assert.deepEqual([w.kpi.pesanan, w.kpi.omzet], [7, 240000]);
    assert.equal(w.seri.sekarang.find(x => x.day === '2026-10-23').pesanan, 0, 'hari tanpa pesanan tetap ada di grafik');
    assert.equal(m.seri.sekarang.length, 31); assert.equal(m.seri.sekarang.reduce((s, x) => s + x.pesanan, 0), m.kpi.pesanan); assert.equal(m.seri.sekarang.reduce((s, x) => s + x.omzet, 0), m.kpi.omzet); assert.deepEqual([m.kpi.pesanan, m.kpi.omzet], [9, 390000]);
    assert.equal(m.seri.sebelumnya.length, 30, 'September 30 hari'); assert.equal(m.seri.sebelumnya.reduce((s, x) => s + x.pesanan, 0), 1, 'O0 (15 September)');
  });
  await ok('konsisten dengan halaman lain: Pesanan, Ringkasan, dan Analisa harian untuk tanggal yang sama', async () => {
    const d = '2026-10-20', l = (await L('hari', d)).kpi, ps = (await get(`/api/pesanan?day=${d}`)).j.ringkas, sm = (await get(`/api/summary?from=${d}&to=${d}`)).j.totals, ah = (await get(`/api/analisa-harian?from=${d}&to=${d}`)).j.app;
    assert.deepEqual([l.pesanan, l.omzet], [ps.pesananJual, ps.omzet]); assert.deepEqual([l.pesanan, l.omzet], [sm.pesanan, sm.omzet]); assert.deepEqual([l.pesanan, l.omzet, l.untung], [ah.pesananJual, ah.omzet, ah.untung]);
  });
  await ok('filter platform: pesanan toko lain (Shopee) hanya masuk laporan "semua" dan filternya sendiri', async () => {
    const sp = (await q("INSERT INTO shops(platform,name,external_id,demo) VALUES ('shopee','Toko Shopee','X2',0) RETURNING id"))[0].id;
    await q("INSERT INTO orders(shop_id,order_no,day,status,gross,buyer_hash,source) VALUES ($1,'SP1','2026-10-20','selesai',15000,'Z','file')", [sp]);
    const all = await L('hari', '2026-10-20'), tt = await L('hari', '2026-10-20', '&platform=tiktok'), shp = await L('hari', '2026-10-20', '&platform=shopee');
    assert.deepEqual([all.kpi.pesanan, all.kpi.omzet, tt.kpi.pesanan, shp.kpi.pesanan, shp.kpi.omzet], [7, 245000, 6, 1, 15000]);
    assert.deepEqual(all.toko.map(x => [x.platform, x.pesanan, x.omzet]), [['tiktok', 6, 230000], ['shopee', 1, 15000]], 'rincian per toko, terbesar dulu'); assert.equal(tt.toko.length, 1);
    assert.deepEqual([shp.pelanggan.pesanan.baru, shp.pelanggan.pesanan.lama], [1, 0]); const one = await L('hari', '2026-10-20', `&shop=${shop}`); assert.equal(one.kpi.pesanan, 6);
  });
  await ok('bulan berjalan: proyeksi akhir bulan + target omzet dengan kemajuan; bulan lampau tanpa proyeksi', async () => {
    const lalu = await L('bulan', '2026-10-20'); assert.equal(lalu.proyeksi, null); assert.deepEqual(lalu.target, { omzet: 0 }, 'belum ada target');
    const bad = await get('/api/target', { method: 'POST', body: J({ omzet: -5 }) }); assert.equal(bad.s, 400); assert.equal((await get('/api/target', { method: 'POST', body: J({ omzet: 'abc' }) })).s, 400);
    assert.equal((await get('/api/target', { method: 'POST', body: J({ omzet: 780000 }) })).j.omzet, 780000);
    const t = (await L('bulan', '2026-10-20')).target; assert.deepEqual([t.omzet, t.tercapai], [780000, 405000], '390.000 TikTok + 15.000 Shopee'); near(t.persen, 405000 / 780000); assert.equal(t.sisaHari, 0, 'bulan sudah lewat');
    // bulan ini: beri 4 hari berturut-turut penjualan agar proyeksi bisa dihitung
    const days = [0, 1, 2, 3].map(i => new Date(Date.parse(T + 'T00:00:00Z') - i * 86400e3).toISOString().slice(0, 10)).filter(d => d.slice(0, 7) === T.slice(0, 7));
    if (days.length >= 3) {
      for (const [i, d] of days.entries()) await q("INSERT INTO orders(shop_id,order_no,day,status,pstatus,gross,ordered_at,buyer_hash,source) VALUES ($1,$2,$3,'selesai','COMPLETED',100000,$4,$5,'api')", [shop, 'M' + i, d, d + 'T03:00:00Z', 'M' + i]);
      const r = await L('bulan', T), hariBulan = r.periode.hari + Math.round((Date.parse(r.periode.to) - Date.parse(r.periode.end)) / 86400e3);
      if (r.periode.berjalan) { assert.ok(r.proyeksi, 'ada proyeksi'); assert.equal(r.proyeksi.hariBulan, hariBulan); assert.equal(r.proyeksi.omzet, Math.round(r.kpi.omzet / r.periode.hari * hariBulan)); assert.ok(r.target.perluPerHari >= 0 && r.target.sisaHari === hariBulan - r.periode.hari); }
    }
    await get('/api/target', { method: 'POST', body: J({ omzet: 0 }) }); assert.deepEqual((await L('bulan', '2026-10-20')).target, { omzet: 0 }, 'target bisa dihapus');
  });
  await ok('operasi: umur pesanan yang belum dikirim dan perkiraan stok habis (berdasarkan laju jual 14 hari)', async () => {
    const jam = h => new Date(Date.now() - h * 3600e3).toISOString(), hari = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    for (const [no, h] of [['W1', 3], ['W2', 30], ['W3', 60]]) await q("INSERT INTO orders(shop_id,order_no,day,status,pstatus,gross,ordered_at,source) VALUES ($1,$2,$3,'proses','AWAITING_SHIPMENT',10000,$4,'api')", [shop, no, hari, jam(h)]);
    // SKU-A: stok 50, terjual 14 pcs dalam 14 hari terakhir -> 1 pcs/hari -> habis 50 hari (tidak ditampilkan); buat stok kecil
    await q("UPDATE products SET stock=6 WHERE sku='SKU-A'"); const oid = (await q("SELECT id FROM orders WHERE order_no='W1'"))[0].id; await q("INSERT INTO order_items(order_id,sku,name,qty,price) VALUES ($1,'SKU-A','A',14,1000)", [oid]);
    const r = (await get('/api/operasi')).j, a = r.stok.find(x => x.sku === 'SKU-A');
    assert.ok(r.kirim.total >= 3 && r.kirim.kurang12 >= 1 && r.kirim.jam24_48 >= 1 && r.kirim.lebih48 >= 1 && r.kirim.tertuaJam >= 59, JSON.stringify(r.kirim));
    assert.ok(a, 'SKU-A harus muncul'); assert.equal(a.stok, 6); assert.ok(a.perHari >= 1 && a.hariHabis != null && a.hariHabis <= 6.1, JSON.stringify(a)); assert.ok(!r.stok.some(x => x.sku === 'SKU-B' && x.hariHabis > 14));
    assert.equal((await fetch(base + '/api/operasi')).status, 401);
  });
  await ok('ekspor CSV: titik koma + BOM, nama berkas dari periode; jenis tidak dikenal jatuh ke seri waktu', async () => {
    const r = await get('/api/laporan/export?type=bulan&date=2026-10-20&jenis=produk'); assert.equal(r.s, 200); assert.match(r.h.get('content-type'), /text\/csv/); assert.match(r.h.get('content-disposition'), /laporan-bulan-2026-10-01-produk\.csv/);
    const raw = Buffer.from(await (await fetch(base + '/api/laporan/export?type=bulan&date=2026-10-20&jenis=produk', { headers: { cookie } })).arrayBuffer()); assert.deepEqual([...raw.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'BOM UTF-8 supaya Excel membaca huruf dengan benar');
    assert.ok(r.t.startsWith('Produk;Pesanan;Terjual (pcs);Omzet (Rp);'), r.t.slice(0, 60)); assert.ok(r.t.includes('Nama SKU-A;') && r.t.includes('Nama SKU-B;'));
    const s = await get('/api/laporan/export?type=hari&date=2026-10-20&jenis=aneh'); assert.match(s.h.get('content-disposition'), /-seri\.csv/); assert.ok(s.t.includes('Jam (WIB)'));
    const b = await get('/api/laporan/export?type=hari&date=2026-10-20&jenis=pembeli'); assert.ok(b.t.includes('Pembeli baru') && b.t.includes('Pesanan dari pembeli lama'));
    assert.ok(!/"(A|B|C|D|E|H|F|G|Z)"/.test(b.t), 'kode pembeli tidak ikut diekspor');
  });
  await ok('izin: peran kreator (tanpa akses keuangan) ditolak; pembaca keuangan boleh melihat', async () => {
    const mk = async (role, username) => { const pw = 'SementaraKuat99'; assert.equal((await get('/api/users', { method: 'POST', body: J({ name: username, username, role, password: pw }) })).s, 200); const r = await get('/api/login', { method: 'POST', body: J({ username, password: pw }) }), c0 = r.h.get('set-cookie').split(';')[0], np = pw + 'Baru1'; const r2 = await fetch(base + '/api/account/password', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c0 }, body: J({ old: pw, new: np, new2: np }) }); return (r2.headers.get('set-cookie') || c0).split(';')[0]; };
    const as = async (ck, p) => (await fetch(base + p, { headers: { cookie: ck } })).status;
    const baca = await mk('pembaca', 'baca'); assert.equal(await as(baca, '/api/laporan?type=hari&date=2026-10-20'), 200);
    const kre = await mk('staf_kreator', 'timkreator'); assert.equal(await as(kre, '/api/laporan?type=hari&date=2026-10-20'), 403); assert.equal(await as(kre, '/api/laporan/export?type=hari&date=2026-10-20'), 403);
  });
  await ok('kode pembeli tidak pernah muncul di respons laporan', async () => {
    const t = (await get('/api/laporan?type=bulan&date=2026-10-20')).t; assert.ok(!/buyer_hash|"A"|"B"|"C"|"D"|"Z"/.test(t), 'kode pembeli tidak boleh ada');
  });
} catch (e) { console.log('GAGAL', e); n++; }
finally { await srv.stop(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
