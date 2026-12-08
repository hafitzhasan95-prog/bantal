// Menguji penghubung Kreator × Iklan: akun pada file iklan per video dicocokkan dengan database kreator (handle, huruf besar/kecil dan "@" diabaikan),
// penilaian per akun (layak ditambah / rugi / boros / data sedikit), komisi dan omzet afiliasi pada periode file, kejujuran soal periode yang tidak lengkap, dan izin.
// Data FIKTIF dan bulat: margin 0,4 (titik impas ROAS 2,5).
import assert from 'node:assert/strict';
import { createTestDb, startServer, secret } from './helpers.mjs';
import { makeXlsx } from './xlsx-fixture.mjs';

const J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.stack?.split('\n').slice(0, 3).join('\n    ')); n++; });
const wib = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10), add = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const T = wib(), compact = d => d.replace(/-/g, '');
const fileName = (from, to) => `Creatives_video_data_${compact(from)}_-_${compact(to)}.xlsx`;

const VIDEO = ['ID video', 'ID produk', 'Judul video', 'Nama pengguna', 'Nama produk', 'Jenis otorisasi', 'Status otorisasi', 'Penghasilan bruto', 'Waktu posting', 'Pesanan SKU', 'Biaya', 'Biaya per pesanan', 'ROI',
  'Impresi iklan produk', 'Jumlah klik iklan produk', 'Rasio klik iklan produk', 'Tingkat konversi iklan', 'Rasio tayang video iklan 2 detik', 'Rasio tayang video iklan 6 detik', 'Sumber video', 'Mata uang'];
const vid = (id, pid, akun, produk, jenis, rev, pes, biaya, imp, klik) => [id, pid, 'Judul ' + id.slice(-1), akun, produk, jenis, 'Diotorisasi', rev, '2026-11-17', pes, biaya, pes ? Math.round(biaya / pes) : 0, biaya ? (rev / biaya).toFixed(2) : '0', imp, klik, imp ? klik / imp : 0, klik ? pes / klik : 0, 0.5, 0.3, '-', 'IDR'];
const AFF = 'Otorisasi massal afiliasi', OFF = 'Akun resmi TikTok Shop', PA = '1700000000000000001', PB = '1700000000000000002';
const videoRows = [VIDEO,
  vid('7700000000000000001', PA, 'kreator_a', 'Produk A', AFF, 500000, 10, 100000, 10000, 300),
  vid('7700000000000000004', PB, 'kreator_a', 'Produk B', AFF, 200000, 4, 20000, 3000, 60),
  vid('7700000000000000002', PA, 'Kreator_B', 'Produk A', AFF, 100000, 10, 100000, 9000, 200),
  vid('7700000000000000003', PA, 'toko_resmi', 'Produk A', OFF, 0, 0, 50000, 8000, 100),
  vid('7700000000000000005', PB, 'kreator_c', 'Produk B', AFF, 10000, 1, 5000, 500, 10),
];
const xl = rows => makeXlsx([{ name: 'Sheet1', rows }]).toString('base64');

const tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123' });
const base = srv.base; let cookie = '';
const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* bukan JSON */ } return { s: r.status, j, t, h: r.headers }; };
const get = (p, o) => as(cookie, p, o);
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
let S1, CA, CB;
const W = '?from=' + add(T, -60) + '&to=' + T;
console.log('Kreator × Iklan');
try {
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  S1 = (await q("INSERT INTO shops(platform,name,external_id,demo,last_sync) VALUES ('tiktok','Toko Satu','X1',0,now()::text) RETURNING id"))[0].id;
  await q("INSERT INTO products(shop_id,sku,name,hpp,stock) VALUES ($1,'SKU-A','Produk A',20000,20)", [S1]);
  CA = (await q("INSERT INTO creators(name,handle,status,kind) VALUES ('Kak Alya','@Kreator_A','aktif','afiliasi') RETURNING id"))[0].id;   // handle berbeda huruf besar dan memakai "@"
  CB = (await q("INSERT INTO creators(name,handle,status) VALUES ('Kak Bima','kreator_b','aktif') RETURNING id"))[0].id;
  const order = async (i, day, creator, st = 'selesai', ps = 'COMPLETED') => {
    const id = (await q(`INSERT INTO orders(shop_id,order_no,day,status,pstatus,gross,ordered_at,buyer_hash,source,fee_total,fee_json,settled,creator_id,commission) VALUES ($1,$2,$3,$4,$5,100000,$6,$7,'api',20000,$8,80000,$9,$10) RETURNING id`,
      [S1, 'N' + i, day, st, ps, day + 'T05:00:00Z', 'B' + i, J({ komisi_platform: 20000 }), creator, creator ? 5000 : 0]))[0].id;
    await q("INSERT INTO order_items(order_id,sku,name,qty,price) VALUES ($1,'SKU-A','Produk A',1,100000)", [id]);
  };
  for (let i = 0; i < 36; i++) await order(i, add(T, -(i % 19) - 1), null);             // margin: uang cair 80.000 - modal 20.000 = 60.000 dari omzet 100.000 = 0,6 (titik impas ROAS sekitar 1,7)
  for (let i = 0; i < 3; i++) await order(100 + i, add(T, -1 - i), CA);                   // 3 pesanan afiliasi untuk Kak Alya
  await order(200, add(T, -2), CA, 'batal', 'CANCELLED');                                // dibatalkan: tidak boleh terhitung
  const imp = (from, to, ck) => as(ck || cookie, '/api/import/iklan', { method: 'POST', body: J({ shop_id: S1, file_b64: xl(videoRows), filename: fileName(from, to) }) });

  await ok('belum ada data video: laporan menjawab "belum ada", bukan galat', async () => {
    const r = await get('/api/kreator/iklan' + W); assert.equal(r.s, 200); assert.equal(r.j.ada, false);
  });
  const margin = (await get('/api/ads' + W)).j;   // dipakai untuk menurunkan titik impas yang sebenarnya dari data, bukan angka tebakan
  assert.ok(await imp(add(T, -60), T).then(r => r.s === 200), 'impor file video');
  await ok('akun pada file dicocokkan dengan kreator terdaftar (huruf besar/kecil dan "@" diabaikan); akun lain ditandai belum terdaftar', async () => {
    const r = (await get('/api/kreator/iklan' + W)).j; assert.equal(r.ada, true); assert.equal(r.akun.length, 4);
    assert.ok(r.batas && r.batas.pesananVonis > 0 && r.batas.biaya > 0 && r.batas.klik > 0, 'ambang penilaian ikut dikirim (dipakai UI untuk keterangan)');
    const by = Object.fromEntries(r.akun.map(x => [x.akun.toLowerCase(), x]));
    assert.equal(by.kreator_a.creator_id, CA); assert.equal(by.kreator_a.kreator, 'Kak Alya'); assert.equal(by.kreator_b.creator_id, CB);
    assert.equal(by.toko_resmi.creator_id, null); assert.equal(by.kreator_c.creator_id, null);
    assert.deepEqual([r.ringkas.akun, r.ringkas.terdaftar, r.ringkas.belumTerdaftar], [4, 2, 2]);
  });
  await ok('angka per akun = jumlah video-videonya (biaya, omzet, pesanan, ROAS)', async () => {
    const by = Object.fromEntries((await get('/api/kreator/iklan' + W)).j.akun.map(x => [x.akun.toLowerCase(), x]));
    assert.deepEqual([by.kreator_a.video, by.kreator_a.biaya, by.kreator_a.omzet, by.kreator_a.pesanan], [2, 120000, 700000, 14]); assert.ok(Math.abs(by.kreator_a.roas - 700000 / 120000) < 1e-9);
    assert.deepEqual([by.kreator_b.biaya, by.kreator_b.omzet, by.kreator_b.pesanan], [100000, 100000, 10]); assert.equal(by.toko_resmi.pesanan, 0);
  });
  await ok('penilaian akun mengikuti titik impas yang dihitung dari data toko; akun berbiaya kecil tidak dinilai', async () => {
    const r = (await get('/api/kreator/iklan' + W)).j, by = Object.fromEntries(r.akun.map(x => [x.akun.toLowerCase(), x]));
    const impas = margin.margin.roasImpas; assert.ok(impas > 0, 'titik impas harus terhitung dari pesanan nyata'); assert.ok(by.kreator_a.impas > 0);
    assert.equal(by.kreator_b.label, 'rugi', `ROAS 1,0 di bawah impas ${impas}`); assert.equal(by.toko_resmi.label, 'boros', 'biaya Rp50.000 tanpa pesanan'); assert.equal(by.kreator_c.label, 'data-sedikit');
    assert.equal(by.kreator_a.label, 'boost', by.kreator_a.alasan);
    assert.deepEqual(r.daftar.boost.map(x => x.akun), ['kreator_a']); assert.deepEqual(r.daftar.tinjau.map(x => x.akun.toLowerCase()).sort(), ['kreator_b', 'toko_resmi']);
    assert.deepEqual([r.ringkas.boost, r.ringkas.tinjau], [1, 2]);
  });
  await ok('komisi dan omzet afiliasi hanya untuk akun terdaftar, pada periode file; pesanan batal tidak ikut; omzet iklan dan omzet afiliasi tidak dijumlahkan', async () => {
    const by = Object.fromEntries((await get('/api/kreator/iklan' + W)).j.akun.map(x => [x.akun.toLowerCase(), x]));
    assert.deepEqual([by.kreator_a.pesananAfiliasi, by.kreator_a.omzetAfiliasi, by.kreator_a.komisi], [3, 300000, 15000]); assert.equal(by.kreator_a.biayaKreator, 15000 + 120000);
    assert.deepEqual([by.kreator_b.pesananAfiliasi, by.kreator_b.komisi], [0, 0]);
    assert.equal(by.toko_resmi.komisi, null); assert.equal(by.toko_resmi.omzetAfiliasi, null); assert.equal(by.toko_resmi.biayaKreator, null);
    const r = (await get('/api/kreator/iklan' + W)).j; assert.ok(r.catatan.some(c => /jangan dijumlahkan/.test(c)));
  });
  await ok('periode file lebih panjang daripada riwayat pesanan: ditandai tidak lengkap dan dijelaskan; periode di dalam riwayat: lengkap', async () => {
    let r = (await get('/api/kreator/iklan' + W)).j; assert.equal(r.afiliasiLengkap, false); assert.ok(r.catatan.some(c => /baru tersimpan sejak/.test(c)));
    assert.ok((await imp(add(T, -5), T)).s === 200);
    r = (await get('/api/kreator/iklan' + W)).j; assert.equal(r.afiliasiLengkap, true); assert.ok(!r.catatan.some(c => /baru tersimpan sejak/.test(c)));
  });
  await ok('nama file tanpa tanggal: periode tidak diketahui, komisi/omzet afiliasi tidak ditampilkan (bukan ditebak)', async () => {
    assert.ok((await as(cookie, '/api/import/iklan', { method: 'POST', body: J({ shop_id: S1, file_b64: xl(videoRows), filename: 'iklan.xlsx' }) })).s === 200);
    const r = (await get('/api/kreator/iklan' + W)).j; assert.equal(r.periode, null); assert.ok(r.akun.every(x => x.komisi === null && x.omzetAfiliasi === null)); assert.ok(r.catatan.some(c => /tidak diketahui/.test(c)));
    assert.ok((await imp(add(T, -5), T)).s === 200);
  });
  await ok('mendaftarkan akun yang belum terdaftar lewat database kreator membuatnya cocok pada laporan berikutnya', async () => {
    assert.equal((await get('/api/creators', { method: 'POST', body: J({ name: 'toko_resmi', handle: '@toko_resmi', status: 'sudah_posting' }) })).s, 200);
    const r = (await get('/api/kreator/iklan' + W)).j, x = r.akun.find(a => a.akun === 'toko_resmi'); assert.ok(x.creator_id); assert.equal(x.komisi, 0); assert.equal(r.ringkas.terdaftar, 3);
  });
  await ok('izin: staf kreator (tanpa izin keuangan) ditolak; pembaca boleh melihat; tanpa login ditolak', async () => {
    const mk = async (username, role) => { const pw = 'SementaraKuat99', np = pw + 'Baru1'; assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'Tes ' + role, username, role, password: pw }) })).s, 200);
      const lg = await get('/api/login', { method: 'POST', body: J({ username, password: pw }) }); let ck = lg.h.get('set-cookie').split(';')[0];
      const ch = await as(ck, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) }); if (ch.h.get('set-cookie')) ck = ch.h.get('set-cookie').split(';')[0]; return ck; };
    const staf = await mk('staf1', 'staf_kreator'), baca = await mk('baca1', 'pembaca');
    const a = await as(staf, '/api/kreator/iklan' + W); assert.equal(a.s, 403); assert.ok(!a.t.includes('kreator_a'), 'tidak membocorkan data');
    assert.equal((await as(baca, '/api/kreator/iklan' + W)).s, 200); assert.equal((await fetch(base + '/api/kreator/iklan')).status, 401);
  });
} catch (e) { console.log('GAGAL tak terduga:', e.stack); n++; }
finally { await srv.stop(); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
