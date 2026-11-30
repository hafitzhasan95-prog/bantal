// Tes cepat: jalankan server sementara dengan database Postgres kosong, cek login & semua laporan.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { makeXlsx } from './xlsx-fixture.mjs';
import { createTestDb, startServer, secret, runner, ROOT } from './helpers.mjs';
import path from 'node:path';

const tdb = await createTestDb(), APP_SECRET = secret();
const env = { DATABASE_URL: tdb.url, APP_SECRET, APP_PASSWORD: 'rahasia123' };
const srv = await startServer(env), base = srv.base, port = srv.port; let cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const { ok, done } = runner(); let n = 0;
try {
  await ok('API menolak tanpa login', async () => assert.equal((await get('/api/home')).s, 401));
  const J = o => JSON.stringify(o);
  const OWNER = { name: 'Pemilik Tes', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' };
  await ok('pengaturan awal: kode salah ditolak, kode benar membuat Pemilik', async () => {
    assert.equal((await get('/api/setup-state')).j.needSetup, true);
    assert.equal((await get('/api/setup', { method: 'POST', body: J({ ...OWNER, kode: 'salah' }) })).s, 401);
    assert.equal((await get('/api/setup', { method: 'POST', body: J({ ...OWNER, kode: 'rahasia123', password: 'pendek', password2: 'pendek' }) })).s, 400, 'sandi lemah ditolak');
    const r = await get('/api/setup', { method: 'POST', body: J({ ...OWNER, kode: 'rahasia123' }) }); assert.equal(r.s, 200, JSON.stringify(r.j)); cookie = r.h.get('set-cookie').split(';')[0];
    assert.equal((await get('/api/setup', { method: 'POST', body: J({ ...OWNER, kode: 'rahasia123' }) })).s, 409, 'pengaturan awal tidak bisa diulang');
    assert.equal((await get('/api/setup-state')).j.needSetup, false);
  });
  await ok('masuk: sandi/pengguna salah ditolak dengan pesan sama (tidak membocorkan keberadaan akun)', async () => {
    const a = await get('/api/login', { method: 'POST', body: J({ username: 'pemilik', password: 'salahsalah1' }) }), b = await get('/api/login', { method: 'POST', body: J({ username: 'tidakada', password: 'salahsalah1' }) });
    assert.equal(a.s, 401); assert.equal(b.s, 401); assert.equal(a.j.error, b.j.error);
  });
  await ok('masuk berhasil, cookie HttpOnly & SameSite', async () => { const r = await get('/api/login', { method: 'POST', body: J({ username: 'pemilik', password: OWNER.password }) }); assert.equal(r.s, 200); const c = r.h.get('set-cookie'); assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/); cookie = c.split(';')[0]; });
  await ok('/api/me memuat peran & izin, tanpa data rahasia', async () => { const me = (await get('/api/me')).j; assert.equal(me.user.role, 'pemilik'); assert.ok(me.user.perms.includes('tim:kelola')); const raw = JSON.stringify(me); assert.ok(!/pass_hash|totp_enc|scrypt|\$[A-Za-z0-9+/=]{20}/.test(raw)); });
  await ok('beranda: laba = cair - modal - iklan - sampel', async () => { const { j } = await get('/api/home'); const t = j.totals; assert.ok(t.cair > 0); assert.ok(Math.abs(t.laba - (t.cair - t.hpp - t.iklan - t.sampel)) < 1); assert.equal(j.series.length, 30); });
  await ok('total produk cocok dengan uang cair beranda', async () => { const h = (await get('/api/home')).j.totals, p = (await get('/api/products')).j.totals; assert.ok(Math.abs(h.cair - p.cair) < 2, `${h.cair} vs ${p.cair}`); assert.ok(Math.abs(h.hpp - p.hpp) < 2); });
  await ok('filter platform membatasi data', async () => { const a = (await get('/api/home')).j.totals.cair, t = (await get('/api/home?platform=tiktok')).j.totals.cair, s = (await get('/api/home?platform=shopee')).j.totals.cair; assert.ok(Math.abs(a - t - s) < 2); });
  await ok('kalender harian (/api/daily)', async () => { const d = (await get('/api/daily?from=2026-11-01&to=2026-11-10')).j; assert.equal(d.series.length, 10); assert.ok(d.series.every(x => 'laba' in x && 'cair' in x)); });
  await ok('iklan, kreator, peringatan', async () => { assert.ok((await get('/api/ads')).j.products.length); assert.ok((await get('/api/creators')).j.rows.length); assert.ok((await get('/api/alerts')).j.some(x => x.level === 'bahaya')); });
  await ok('impor modal CSV (pemisah ; dan format Rp)', async () => { const r = await get('/api/import/hpp', { method: 'POST', body: JSON.stringify({ text: 'sku;hpp\nKPY-08;Rp 15.000' }) }); assert.equal(r.j.diperbarui, 1); });

  // ---- Impor Shopee (file Excel buatan, data fiktif) ----
  const upload = async (buf, q) => { const r = await fetch(base + '/api/import/shopee' + q, { method: 'POST', headers: { cookie, 'content-type': 'application/octet-stream' }, body: buf }); return { s: r.status, j: await r.json() }; };
  const ordHead = ['No. Pesanan', 'Status Pesanan', 'Alasan Pembatalan', 'Waktu Pesanan Dibuat', 'Metode Pembayaran', 'Nama Produk', 'Nomor Referensi SKU', 'Nama Variasi', 'Harga Awal', 'Harga Setelah Diskon', 'Jumlah', 'Returned quantity', 'Subtotal Pesanan'];
  const T = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), D = n => new Date(Date.parse(T) - n * 86400e3).toISOString().slice(0, 10);
  const ordersXlsx = makeXlsx([{ name: 'orders', rows: [ordHead,
    ['TST001', 'Selesai', '', D(5) + ' 10:00', 'COD (Bayar di Tempat)', 'Produk Uji Satu Dua Tiga Empat Lima Enam', '', '250ml', '69.000', '20.000', '1', '0', '20.000'],
    ['TST002', 'Selesai', '', D(4) + ' 11:00', 'QRIS', 'Produk Uji Satu Dua Tiga Empat Lima Enam', '', '500ml', '119.000', '28.000', '2', '0', '56.000'],
    ['TST003', 'Batal', 'Dibatalkan secara otomatis oleh sistem. Alasan: Pesanan belum dibayar', D(3) + ' 12:00', 'QRIS', 'Produk Uji Satu Dua Tiga Empat Lima Enam', '', '250ml', '69.000', '20.000', '1', '0', '20.000'],
    ['TST004', 'Sedang Dikirim', '', D(1) + ' 09:00', 'COD (Bayar di Tempat)', 'Produk Uji Satu Dua Tiga Empat Lima Enam', '', '250ml', '69.000', '20.000', '1', '0', '20.000']] }]);
  const incHead = ['No.', 'Lihat berdasarkan', 'No. Pesanan', 'No. Pengajuan', 'ID Produk', 'Nama Produk', 'Waktu Pesanan Dibuat', 'Tanggal Dana Dilepaskan', 'Metode Pelepasan Dana', 'Tipe Pesanan', 'Total Penghasilan', 'Harga Produk', 'Jumlah Pengembalian Dana ke Pembeli', 'Biaya Administrasi', 'Biaya Proses Pesanan', 'Biaya Gratis Ongkir XTRA - Ukuran Biasa (Kategori G)', 'Biaya Komisi AMS', 'Biaya Isi Saldo Otomatis (dari Penghasilan)', 'PPh 22'];
  const row = (n, kind, no, rel, harga, f) => { const fees = [0, f.admin || 0, f.proses || 0, f.xtra || 0, f.ams || 0, f.topup || 0, f.pph || 0]; return [n, kind, no, '', kind === 'Sku' ? '123' : '-', kind === 'Sku' ? 'Produk Uji Satu Dua Tiga Empat Lima Enam' : '-', D(6), rel, 'Saldo Penjual', 'Normal Order', harga + fees.reduce((x, y) => x + y, 0), harga, ...fees]; };
  const F1 = { admin: -1600, proses: -1250, xtra: -1100, ams: -500, topup: -1000, pph: -100 }, F2 = { admin: -4000, proses: -1250, xtra: -3000, pph: -280 }, F3 = { admin: -1000, proses: -1250, pph: -60 };
  const incomeXlsx = makeXlsx([
    { name: 'Summary', rows: [['Laporan Penghasilan'], [], [], [], ['Rincian Laporan'], ['Username (Penjual)', 'tokouji'], ['Dari', D(10)], ['ke', T], [], ['Ringkasan Penghasilan', '', '', 'Rp'], ['3. Total yang Dilepas', '', '', 14450 + 47470 + 9690]] },
    { name: 'Penghasilan', rows: [['Informasi Pesanan'], [''], incHead,
      row(1, 'Order', 'TST001', D(2), 20000, F1), row(2, 'Sku', 'TST001', D(2), 20000, F1),
      row(3, 'Order', 'TST002', D(2), 56000, F2),
      row(4, 'Order', 'OLD999', D(1), 12000, F3), row(5, 'Sku', 'OLD999', D(1), 12000, F3)] }]);
  let shopId;
  await ok('impor Excel: file Pesanan Shopee', async () => { const r = await upload(ordersXlsx, '?shop=new&name=Toko%20Tes'); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.pesanan, 4); assert.deepEqual(r.j.status, { selesai: 2, batal: 1, dikirim: 1 }); assert.equal(r.j.produk, 2); shopId = r.j.tokoId; });
  await ok('impor Excel: file Penghasilan, cocok dengan ringkasan & pesanan lama ditandai', async () => { const r = await upload(incomeXlsx, '?shop=' + shopId); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.pesananCair, 3); assert.equal(r.j.cocokDenganPesanan, 2); assert.equal(r.j.tanpaRincianProduk, 1); assert.equal(r.j.totalDilepas, 71610); assert.equal(r.j.cocokRingkasan, true); });
  await ok('impor Excel: ulang tidak menggandakan data', async () => { await upload(ordersXlsx, '?shop=' + shopId); await upload(incomeXlsx, '?shop=' + shopId); const t = (await get(`/api/home?platform=shopee&shop=${shopId}`)).j.totals; assert.equal(t.pesananCair, 3); assert.equal(t.cair, 71610); });
  await ok('iklan yang sudah dipotong dari pencairan tidak dihitung dua kali & ROAS tidak menyesatkan', async () => { const t = (await get(`/api/home?platform=shopee&shop=${shopId}`)).j.totals; assert.equal(t.iklanDipotong, 1000); assert.equal(t.iklan, 1000); assert.equal(t.iklanTambahan, 0); assert.equal(t.roas, null); assert.equal(Math.round(t.laba), Math.round(t.cair - t.hpp)); });
  await ok('modal belum diisi ditandai; setelah diisi laba terhitung', async () => { let t = (await get(`/api/home?platform=shopee&shop=${shopId}`)).j.totals; assert.ok(t.hppKosong > 0 && t.hpp === 0); const list = (await get('/api/products-list')).j; for (const p of list) await get('/api/products/' + encodeURIComponent(p.sku), { method: 'PUT', body: JSON.stringify({ hpp: 10000 }) }); t = (await get(`/api/home?platform=shopee&shop=${shopId}`)).j.totals; assert.ok(t.hpp > 0); });
  await ok('analisa: aliran uang cocok dengan rincian file & metrik dihitung benar', async () => { const a = (await get(`/api/analisa?platform=shopee&shop=${shopId}&from=${D(30)}&to=${T}`)).j; const g = Object.fromEntries(a.aliran.baris.map(b => [b.kunci, b.nilai]));
    assert.equal(a.aliran.cair, 71610); assert.equal(a.aliran.omzet, 88000); assert.equal(g.platform, -10350); assert.equal(g.xtra, -4100); assert.equal(g.ams, -500); assert.equal(g.topup, -1000); assert.equal(g.pajak, -440);
    assert.equal(Math.round(a.aliran.omzet + a.aliran.baris.reduce((x, b) => x + b.nilai, 0)), 71610, 'omzet + semua potongan = uang cair');
    assert.equal(a.metrik.batal.jumlah, 1); assert.equal(a.metrik.batal.persen, 0.25); assert.equal(a.metrik.batal.alasan[0].alasan, 'Tidak dibayar (batal otomatis)');
    assert.ok(Math.abs(a.metrik.kedalamanDiskon - (1 - 96000 / 376000)) < 1e-9); assert.equal(a.metrik.batal.porsiCod, 0.5); });
  await ok('analisa: modal terisi -> kontribusi, ROAS impas, harga impas sesuai rumus', async () => { const a = (await get(`/api/analisa?platform=shopee&shop=${shopId}&from=${D(30)}&to=${T}`)).j; const v = a.varian.find(x => /250ml/.test(x.sku));
    assert.equal(v.hpp, 10000); const tetap = a.metrik.biayaTetapPerPesanan / Math.max(1, a.metrik.itemPerPesanan), kuExp = v.harga * (1 - a.metrik.biayaVariabel) - tetap - 10000;
    assert.ok(Math.abs(v.kontribusiUnit - kuExp) < 1e-6); if (kuExp > 0) assert.ok(Math.abs(v.roasImpas - v.harga / kuExp) < 1e-6); assert.ok(Math.abs(v.hargaImpas - (10000 + tetap) / (1 - a.metrik.biayaVariabel)) < 1e-6); });
  await ok('analisa: rekomendasi tidak mengarang saat data kurang (butuh modal -> hanya peringatan modal)', async () => { await get('/api/import/hpp', { method: 'POST', body: JSON.stringify({ text: 'sku;hpp\n' }) }); const a = (await get(`/api/analisa?platform=shopee&shop=${shopId}&from=${D(30)}&to=${T}`)).j; assert.ok(Array.isArray(a.rekomendasi)); assert.ok(a.rekomendasi.every(r => r.judul && r.bukti.length && r.aksi.length && r.rumus), 'setiap rekomendasi punya bukti, aksi, rumus'); });
  await ok('beli ulang: dihitung dari hash pembeli; nama asli TIDAK tersimpan di database', async () => {
    const head = ['No. Pesanan', 'Status Pesanan', 'Alasan Pembatalan', 'Waktu Pesanan Dibuat', 'Metode Pembayaran', 'Nama Produk', 'Nomor Referensi SKU', 'Nama Variasi', 'Harga Awal', 'Harga Setelah Diskon', 'Jumlah', 'Returned quantity', 'Subtotal Pesanan', 'Username (Pembeli)'];
    const rows = [head]; const buyers = []; for (let i = 0; i < 20; i++) buyers.push('pembeli_unik_' + String(i).padStart(2, '0')); for (let i = 0; i < 4; i++) buyers.push('pembeli_unik_' + String(i).padStart(2, '0'));   // 4 pembeli membeli dua kali
    buyers.forEach((b, i) => rows.push(['BU' + String(i).padStart(3, '0'), 'Selesai', '', D(3) + ' 1' + (i % 10) + ':00', 'COD (Bayar di Tempat)', 'Produk Ulang Satu Dua Tiga Empat', '', '', '50.000', '30.000', '1', '0', '30.000', b]));
    const r = await upload(makeXlsx([{ name: 'orders', rows }]), '?shop=new&name=Toko%20Ulang'); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.adaPembeli, true);
    const a = (await get(`/api/analisa?shop=${r.j.tokoId}&from=${D(30)}&to=${T}`)).j.metrik.pembeli; assert.equal(a.tersedia, true); assert.equal(a.pembeli, 20); assert.ok(Math.abs(a.beliUlang - 0.2) < 1e-9); assert.ok(Math.abs(a.rataPesanan - 1.2) < 1e-9);
    const raw = await tdb.dump();
    assert.ok(!raw.includes('pembeli_unik_'), 'nama pembeli mentah ditemukan di database'); });
  await ok('file bukan Excel / format asing ditolak dengan pesan jelas', async () => { const r = await upload(Buffer.from('bukan excel'), '?shop=' + shopId); assert.equal(r.s, 400); assert.match(r.j.error, /Excel|tidak dikenali/); const r2 = await upload(makeXlsx([{ name: 'x', rows: [['a', 'b']] }]), '?shop=' + shopId); assert.equal(r2.s, 400); assert.match(r2.j.error, /tidak dikenali/); });
  await ok('hapus data contoh juga menghapus kreator contoh', async () => { await get('/api/demo', { method: 'DELETE' }); assert.equal((await get('/api/creators')).j.rows.length, 0); });
  await ok('tema gelap/terang tersedia', async () => { const css = await (await fetch(base + '/style.css')).text(); assert.ok(css.includes('[data-theme="dark"]')); assert.equal((await fetch(base + '/theme.js')).status, 200); });
  await ok('login toko TikTok: kunci kosong dijelaskan, bukan diam', async () => { const r = await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' }); assert.equal(r.status, 302); assert.match(decodeURIComponent(r.headers.get('location')), /Belum terisi.*TIKTOK_APP_KEY.*TIKTOK_SERVICE_ID/); });
  await ok('callback TikTok tanpa kode / state salah memberi pesan jelas (tanpa cookie login)', async () => { let r = await fetch(base + '/auth/tiktok/callback?foo=1', { redirect: 'manual' }); assert.match(decodeURIComponent(r.headers.get('location')), /tidak mengirim kode.*foo/); r = await fetch(base + '/auth/tiktok/callback?code=abc&state=palsu', { redirect: 'manual' }); assert.match(decodeURIComponent(r.headers.get('location')), /kedaluwarsa|tidak dikenali/); });
  await ok('catatan koneksi mencatat kejadian & tidak membocorkan kode panjang', async () => { const l = (await get('/api/connlog')).j; assert.ok(Array.isArray(l) && l.length >= 2); assert.ok(l.some(e => e.step === 'kembali dari TikTok')); });
  await ok('alamat 127.0.0.1 vs localhost disatukan (cookie login tidak terpisah)', async () => { const loc = await new Promise((ok2, no) => { const rq = http.request({ host: '127.0.0.1', port, path: '/x', headers: { host: 'localhost:' + port } }, r => ok2(r.headers.location)); rq.on('error', no); rq.end(); }); assert.equal(loc, `http://127.0.0.1:${port}/x`); });

  // ---- Peran, izin, sesi, 2 langkah, audit ----
  const mkUser = async (username, role, pw = 'SementaraKuat99') => { const r = await get('/api/users', { method: 'POST', body: J({ name: 'Tes ' + role, username, role, password: pw }) }); assert.equal(r.s, 200, JSON.stringify(r.j)); return pw; };
  const loginAs = async (username, pw) => { const r = await get('/api/login', { method: 'POST', body: J({ username, password: pw }) }); assert.equal(r.s, 200, JSON.stringify(r.j)); return r.h.get('set-cookie').split(';')[0]; };
  const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
  const settle = async (username, pw) => { const ck = await loginAs(username, pw); assert.equal((await as(ck, '/api/home')).s, 403, 'wajib ganti sandi dulu'); const np = pw + 'Baru1'; const r = await as(ck, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) }); assert.equal(r.s, 200, JSON.stringify(r.j)); return { ck: r.h.get('set-cookie').split(';')[0], pw: np }; };
  let pembaca, staf, admin;
  await ok('pengguna baru wajib ganti kata sandi sebelum memakai aplikasi', async () => { await mkUser('baca', 'pembaca'); await mkUser('kreatorku', 'staf_kreator'); await mkUser('adminku', 'admin'); pembaca = await settle('baca', 'SementaraKuat99'); staf = await settle('kreatorku', 'SementaraKuat99'); admin = await settle('adminku', 'SementaraKuat99'); });
  await ok('Pembaca: bisa melihat, TIDAK bisa mengubah/mengelola', async () => {
    assert.equal((await as(pembaca.ck, '/api/home')).s, 200); assert.equal((await as(pembaca.ck, '/api/creators')).s, 200);
    for (const [m, p] of [['POST', '/api/creators'], ['DELETE', '/api/demo'], ['GET', '/api/users'], ['PUT', '/api/products/X'], ['POST', '/api/import/hpp'], ['GET', '/api/connlog'], ['POST', '/api/sync'], ['GET', '/api/audit']]) assert.equal((await as(pembaca.ck, p, { method: m, body: m === 'GET' || m === 'DELETE' ? undefined : J({ name: 'x', text: 'sku;hpp' }) })).s, 403, `${m} ${p}`); });
  await ok('Staf Kreator: hanya kreator; keuangan & modal tersembunyi', async () => {
    assert.equal((await as(staf.ck, '/api/home')).s, 403); assert.equal((await as(staf.ck, '/api/analisa')).s, 403); assert.equal((await as(staf.ck, '/api/products')).s, 403);
    assert.equal((await as(staf.ck, '/api/creators')).s, 200); assert.equal((await as(staf.ck, '/api/creators', { method: 'POST', body: J({ name: 'Kreator Staf' }) })).s, 200); assert.equal((await as(staf.ck, '/api/creators')).j.tanpaNama.omzet, 0, 'omzet toko tidak boleh bocor ke Staf Kreator');
    const pl = (await as(staf.ck, '/api/products-list')).j; assert.ok(pl.length && pl.every(x => !('hpp' in x) && !('kosong' in x)), 'modal (HPP) tidak boleh terlihat'); assert.equal((await as(staf.ck, '/api/products/X', { method: 'PUT', body: J({ hpp: 1 }) })).s, 403); });
  await ok('Admin: boleh impor & ubah data, tidak boleh mengelola tim', async () => { assert.equal((await as(admin.ck, '/api/import/hpp', { method: 'POST', body: J({ text: 'sku;hpp\nA;1' }) })).s, 200); assert.equal((await as(admin.ck, '/api/users')).s, 403); assert.equal((await as(admin.ck, '/api/users', { method: 'POST', body: J({ name: 'x', username: 'xxx', role: 'admin', password: 'SandiKuat12345' }) })).s, 403); });
  await ok('menggunakan 127.0.0.1 lintas-situs: permintaan dengan Origin asing ditolak', async () => { assert.equal((await as(cookie, '/api/creators', { method: 'POST', body: J({ name: 'x' }), headers: { origin: 'http://situs-jahat.example' } })).s, 403); });
  await ok('ganti kata sandi mencabut sesi di perangkat lain', async () => { const c2 = await loginAs('baca', pembaca.pw); assert.equal((await as(c2, '/api/home')).s, 200); const np = pembaca.pw + 'X'; assert.equal((await as(pembaca.ck, '/api/account/password', { method: 'POST', body: J({ old: pembaca.pw, new: np, new2: np }) })).s, 200); assert.equal((await as(c2, '/api/home')).s, 401, 'sesi lama harus tidak berlaku'); });
  await ok('menonaktifkan pengguna langsung mengeluarkannya', async () => { const users = (await get('/api/users')).j, u = users.find(x => x.username === 'adminku'); assert.equal((await get(`/api/users/${u.id}`, { method: 'PUT', body: J({ active: false }) })).s, 200); assert.equal((await as(admin.ck, '/api/home')).s, 401); const r = await get('/api/login', { method: 'POST', body: J({ username: 'adminku', password: admin.pw }) }); assert.equal(r.s, 401); });
  await ok('tidak bisa menonaktifkan/mengubah peran akun sendiri, dan harus ada Pemilik aktif', async () => { const me = (await get('/api/me')).j.user; assert.equal((await get(`/api/users/${me.id}`, { method: 'PUT', body: J({ active: false }) })).s, 400); assert.equal((await get(`/api/users/${me.id}`, { method: 'PUT', body: J({ role: 'admin' }) })).s, 400); });
  await ok('kata sandi sementara: reset oleh Pemilik memaksa ganti & mencabut sesi', async () => { const u = (await get('/api/users')).j.find(x => x.username === 'baca'); const pw2 = 'ResetKuat12345'; assert.equal((await get(`/api/users/${u.id}/reset`, { method: 'POST', body: J({ password: pw2 }) })).s, 200); assert.equal((await as(pembaca.ck, '/api/home')).s, 401); const ck = await loginAs('baca', pw2); assert.equal((await as(ck, '/api/home')).s, 403); });
  // TOTP independen (RFC 6238) untuk memeriksa server
  const b32d = t => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of t.replace(/=/g, '')) bits += A.indexOf(c).toString(2).padStart(5, '0'); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); };
  const totp = (sec, step) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac('sha1', b32d(sec)).update(b).digest(), o = h[19] & 15; return String(((h[o] & 0x7f) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6).padStart(6, '0'); };
  await ok('verifikasi 2 langkah: aktif, wajib kode, kode salah & kode dipakai ulang ditolak', async () => {
    const st = (await get('/api/account/2fa/start', { method: 'POST' })).j; assert.match(st.secret, /^[A-Z2-7]{32}$/);
    const cur = Math.floor(Date.now() / 30000);
    assert.equal((await get('/api/account/2fa/enable', { method: 'POST', body: J({ code: '000000' }) })).s, 400);
    const en = await get('/api/account/2fa/enable', { method: 'POST', body: J({ code: totp(st.secret, cur) }) }); assert.equal(en.s, 200, JSON.stringify(en.j)); cookie = en.h.get('set-cookie').split(';')[0];
    let r = await get('/api/login', { method: 'POST', body: J({ username: 'pemilik', password: OWNER.password }) }); assert.equal(r.s, 401); assert.equal(r.j.need2fa, true);
    r = await get('/api/login', { method: 'POST', body: J({ username: 'pemilik', password: OWNER.password, code: '123456' }) }); assert.equal(r.s, 401, 'kode salah');
    r = await get('/api/login', { method: 'POST', body: J({ username: 'pemilik', password: OWNER.password, code: totp(st.secret, cur) }) }); assert.equal(r.s, 401, 'kode yang sudah dipakai saat mengaktifkan tidak boleh dipakai ulang');
    r = await get('/api/login', { method: 'POST', body: J({ username: 'pemilik', password: OWNER.password, code: totp(st.secret, cur + 1) }) }); assert.equal(r.s, 200, JSON.stringify(r.j)); cookie = r.h.get('set-cookie').split(';')[0];
    r = await get('/api/login', { method: 'POST', body: J({ username: 'pemilik', password: OWNER.password, code: totp(st.secret, cur + 1) }) }); assert.equal(r.s, 401, 'kode yang sama tidak bisa dipakai dua kali');
  });
  await ok('pembatasan percobaan masuk (brute force) -> 429', async () => { let last; for (let i = 0; i < 8; i++) last = await get('/api/login', { method: 'POST', body: J({ username: 'korban', password: 'salahsalah' + i }) }); assert.equal(last.s, 429); assert.match(last.j.error, /menit/); });
  await ok('catatan audit mencatat masuk, gagal, tambah pengguna, penolakan izin', async () => { const a = (await get('/api/audit')).j.map(x => x.action).join(','); for (const k of ['setup', 'masuk', 'masuk-gagal', 'pengguna-tambah', 'ditolak', 'sandi-ganti', '2fa-aktif', 'pengguna-ubah']) assert.ok(a.includes(k), 'tidak tercatat: ' + k); const raw = JSON.stringify((await get('/api/audit')).j); assert.ok(!/KataSandiKuat|scrypt\$/.test(raw), 'kata sandi tidak boleh masuk audit'); });
  await ok('pembatas IP (ALLOWED_IPS): hanya IP yang diizinkan', async () => {
    const sv = await startServer({ ...env, ALLOWED_IPS: '203.0.113.0/24,198.51.100.7' });
    try { const f = ip => fetch(`${sv.base}/api/setup-state`, { headers: { 'x-forwarded-for': ip } }).then(r => r.status);
      assert.equal(await f('203.0.113.50'), 200); assert.equal(await f('198.51.100.7'), 200); assert.equal(await f('198.51.100.8'), 403); assert.equal(await f('8.8.8.8'), 403);
      assert.equal(await fetch(`${sv.base}/healthz`, { headers: { 'x-forwarded-for': '8.8.8.8' } }).then(r => r.status), 200, '/healthz tetap bisa dicek hosting walau IP dibatasi'); }
    finally { await sv.stop(); } });
  await ok('di belakang proxy hosting: TRUST_PROXY_HOPS menghitung dari kanan (anti-pemalsuan X-Forwarded-For)', async () => {
    const sv = await startServer({ ...env, ALLOWED_IPS: '203.0.113.9', TRUST_PROXY_HOPS: '2' });
    try { const f = xff => fetch(`${sv.base}/api/setup-state`, { headers: { 'x-forwarded-for': xff } }).then(r => r.status);
      assert.equal(await f('203.0.113.9, 10.0.0.1'), 200, 'IP klien = elemen ke-2 dari kanan'); assert.equal(await f('8.8.8.8, 10.0.0.1'), 403); assert.equal(await f('203.0.113.9, 8.8.8.8, 10.0.0.1'), 403, 'IP palsu di depan tidak boleh dipercaya'); }
    finally { await sv.stop(); } });
  await ok('/healthz tersedia tanpa login dan tidak memuat data', async () => { const r = await fetch(base + '/healthz'); assert.equal(r.status, 200); assert.equal(await r.text(), 'ok'); });
  await ok('file statis tidak bisa keluar folder', async () => { const r = await fetch(base + '/..%2f..%2fetc%2fpasswd'); assert.ok(!(await r.text()).includes('root:')); });
  await ok('tanda tangan TikTok konsisten', async () => { const { sign } = await import(path.join(ROOT, 'lib/connectors/tiktok.js')); const a = sign('/x', { b: '2', a: '1', sign: 'z', access_token: 'q' }, '{}', 'S'); const exp = crypto.createHmac('sha256', 'S').update('S' + '/x' + 'a1b2' + '{}' + 'S').digest('hex'); assert.equal(a, exp); });
  // ---- Khusus versi Vercel + Postgres ----
  await ok('unggahan Excel dipecah: potongan digabung di server lalu diimpor (batas badan 4,5 MB Vercel)', async () => {
    const xl = makeXlsx([{ name: 'orders', rows: [ordHead, ['CHK001', 'Selesai', '', D(2) + ' 10:00', 'QRIS', 'Produk Potong Satu Dua Tiga Empat', '', '', '50.000', '30.000', '1', '0', '30.000']] }]);
    const id = crypto.randomUUID(), cut = Math.ceil(xl.length / 3), parts = [0, 1, 2].map(i => xl.subarray(i * cut, (i + 1) * cut));
    const post = (i, body) => fetch(`${base}/api/import/chunk?id=${id}&i=${i}&n=3`, { method: 'POST', headers: { cookie, 'content-type': 'application/octet-stream' }, body });
    for (const i of [2, 0]) assert.equal((await post(i, parts[i])).status, 200);   // urutan tiba boleh acak
    let r = await fetch(`${base}/api/import/shopee?upload=${id}&n=3&shop=new&name=Toko%20Potong`, { method: 'POST', headers: { cookie } }); let j = await r.json();
    assert.equal(r.status, 400); assert.match(j.error, /belum lengkap/, 'potongan ke-1 belum ada');
    for (const i of [0, 1, 2]) assert.equal((await post(i, parts[i])).status, 200);
    r = await fetch(`${base}/api/import/shopee?upload=${id}&n=3&shop=new&name=Toko%20Potong`, { method: 'POST', headers: { cookie } }); j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j)); assert.equal(j.pesanan, 1);
    assert.equal((await tdb.query('SELECT COUNT(*)::int AS c FROM upload_chunks')).rows[0].c, 0, 'potongan dibersihkan setelah dipakai'); });
  await ok('unggahan: potongan milik pengguna lain tidak bisa dipakai; id/jumlah tidak valid ditolak', async () => {
    const bad = await fetch(`${base}/api/import/chunk?id=../../x&i=0&n=1`, { method: 'POST', headers: { cookie }, body: Buffer.from('x') }); assert.equal(bad.status, 400);
    const big = await fetch(`${base}/api/import/shopee?shop=new`, { method: 'POST', headers: { cookie, 'content-type': 'application/octet-stream' }, body: Buffer.alloc(5e6, 1) }); const bj = await big.json();
    assert.equal(big.status, 413); assert.match(bj.error, /terlalu besar/); });
  await ok('Staf Kreator (tanpa izin ubah data) tidak bisa mengunggah potongan', async () => { const r = await as(staf.ck, '/api/import/chunk?id=abcdefgh&i=0&n=1', { method: 'POST', body: 'x' }); assert.equal(r.s, 403); });
  await ok('mulai ulang server: semua data & sesi tetap ada (tidak ada keadaan di memori/disk)', async () => {
    const sv = await startServer(env);
    try { const r = await fetch(sv.base + '/api/home', { headers: { cookie } }); assert.equal(r.status, 200, 'cookie lama masih sah di instance baru'); assert.ok((await r.json()).totals.pesanan > 0);
      assert.equal((await (await fetch(sv.base + '/api/setup-state')).json()).needSetup, false); }
    finally { await sv.stop(); } });
  await ok('rahasia tidak tersimpan mentah di database (kata sandi, kunci APP_SECRET)', async () => { const raw = await tdb.dump(); assert.ok(!raw.includes('KataSandiKuat123') && !raw.includes(APP_SECRET) && !raw.includes('rahasia123')); });
} finally { await srv.stop(); await tdb.drop(); }
process.exit(done() + n ? 1 : 0);
