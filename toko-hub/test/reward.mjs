// Menguji reward bulanan v2: level aturan per kreator, dasar hitung (bukan-batal / hanya selesai), progres ke tingkat berikutnya, penyesuaian manual,
// rekap harus dibayar, tandai lunas semua (hanya bulan selesai), dan ekspor CSV. Data FIKTIF; bulan yang dipakai selalu bulan lalu atau lebih lama (angkanya final).
import assert from 'node:assert/strict';
import { createTestDb, startServer, secret } from './helpers.mjs';

const J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.stack?.split('\n').slice(0, 3).join('\n    ')); n++; });
const wib = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10), add = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const T = wib(), MP = add(T, -62).slice(0, 7), DAY = MP + '-10';   // bulan selesai
const tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123' });
const base = srv.base; let cookie = '';
const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* bukan JSON */ } return { s: r.status, j, t, h: r.headers }; };
const get = (p, o) => as(cookie, p, o);
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const rep = async (mo = MP) => (await get('/api/reward?month=' + mo)).j;
const row = (r, id) => r.rows.find(x => x.creator_id === id);
let S1, C1, C2, C3;
console.log('Reward bulanan v2');
try {
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  S1 = (await q("INSERT INTO shops(platform,name,external_id,demo,last_sync) VALUES ('tiktok','Toko Satu','X1',0,now()::text) RETURNING id"))[0].id;
  C1 = (await q("INSERT INTO creators(name,handle,status,contact) VALUES ('Kak Satu','@satu','aktif','081234567890') RETURNING id"))[0].id;
  C2 = (await q("INSERT INTO creators(name,handle,status) VALUES ('Kak Dua','@dua','aktif') RETURNING id"))[0].id;
  C3 = (await q("INSERT INTO creators(name,handle,status) VALUES ('=HYPERLINK(\"x\")','@tiga','aktif') RETURNING id"))[0].id;   // nama berawalan "=" (injeksi rumus CSV)
  let i = 0;
  const order = (cid, gross, ps, st, content) => q(`INSERT INTO orders(shop_id,order_no,day,status,pstatus,gross,ordered_at,source,creator_id,commission,content_id) VALUES ($1,$2,$3,$4,$5,$6,$7,'api',$8,0,$9)`, [S1, 'R' + ++i, DAY, st, ps, gross, DAY + 'T05:00:00Z', cid, content]);
  for (let k = 0; k < 3; k++) await order(C1, 100000, 'COMPLETED', 'selesai', 'V1' + k);      // C1: 3 selesai x 100.000
  await order(C1, 250000, 'AWAITING_SHIPMENT', 'proses', 'V19');                              // + 1 belum dikirim 250.000 (ikut bila dasar = bukan-batal)
  await order(C1, 999000, 'CANCELLED', 'batal', 'V18');                                       // batal: tidak pernah ikut
  for (let k = 0; k < 5; k++) await order(C2, 200000, 'COMPLETED', 'selesai', 'V2' + k);      // C2: 5 selesai x 200.000 = 1.000.000
  await order(C3, 60000, 'COMPLETED', 'selesai', 'V30');                                      // C3: 60.000 (di bawah semua tingkat)

  const RULE = { tiers: [{ min: 200000, bonus: 10000 }, { min: 500000, bonus: 20000, persen: 1 }], bonusPerVideo: 0, minVideo: 0, maks: 0, dasar: 'bukan-batal',
    levels: [{ name: 'Emas', tiers: [{ min: 500000, bonus: 50000 }, { min: 2000000, bonus: 150000 }], bonusPerVideo: 0, minVideo: 0, maks: 0 }] };
  await ok('aturan: level tersimpan; nama "Standar", nama ganda, dan persen > 100 ditolak', async () => {
    assert.equal((await get('/api/reward/aturan', { method: 'PUT', body: J(RULE) })).s, 200);
    const r = (await get('/api/reward/aturan')).j; assert.equal(r.dasar, 'bukan-batal'); assert.deepEqual(r.levels.map(l => l.name), ['Emas']); assert.equal(r.levels[0].tiers.length, 2);
    for (const bad of [{ levels: [{ name: 'standar', tiers: [{ min: 1, bonus: 1 }] }] }, { levels: [{ name: 'A', tiers: [] }, { name: 'a', tiers: [] }] }, { levels: [{ name: 'A', tiers: [{ min: 1, persen: 150 }] }] }])
      assert.equal((await get('/api/reward/aturan', { method: 'PUT', body: J(bad) })).s, 400);
    assert.equal((await get('/api/reward/aturan')).j.levels.length, 1, 'aturan lama tidak rusak oleh masukan yang ditolak');
  });
  await ok('kreator tanpa level memakai aturan Standar; progres ke tingkat berikutnya dihitung', async () => {
    const r = await rep(), a = row(r, C1);
    assert.equal(a.level, 'Standar'); assert.equal(a.omzet, 550000); assert.equal(a.pesanan, 4, 'pesanan batal tidak ikut'); assert.equal(a.bonus, 20000 + 5500); assert.equal(a.tier, 500000);
    assert.equal(a.targetBerikut, null, 'tingkat tertinggi sudah tercapai');
    const c = row(r, C3); assert.equal(c.bonus, 0); assert.deepEqual(c.targetBerikut, { min: 200000, kurang: 140000, bonus: 10000 });
  });
  await ok('level per kreator: dipakai aturan level itu; level yang belum ada ditolak; kosong = kembali ke Standar', async () => {
    assert.equal((await get('/api/reward/level', { method: 'PUT', body: J({ creator_id: C2, level: 'Perak' }) })).s, 400);
    assert.equal((await get('/api/reward/level', { method: 'PUT', body: J({ creator_id: 99999, level: 'Emas' }) })).s, 400);
    assert.equal((await get('/api/reward/level', { method: 'PUT', body: J({ creator_id: C2, level: 'Emas' }) })).s, 200);
    let b = row(await rep(), C2); assert.equal(b.level, 'Emas'); assert.equal(b.omzet, 1000000); assert.equal(b.bonus, 50000); assert.deepEqual(b.targetBerikut, { min: 2000000, kurang: 1000000, bonus: 150000 });
    assert.equal((await get('/api/reward/level', { method: 'PUT', body: J({ creator_id: C2, level: '' }) })).s, 200);
    b = row(await rep(), C2); assert.equal(b.level, 'Standar'); assert.equal(b.bonus, 20000 + 10000, 'aturan Standar: tingkat 500.000 = 20.000 + 1% x 1.000.000');
    await get('/api/reward/level', { method: 'PUT', body: J({ creator_id: C2, level: 'Emas' }) });
  });
  await ok('dasar "selesai": pesanan yang belum sampai tidak ikut dihitung, dan hal itu diberi tahu', async () => {
    await get('/api/reward/aturan', { method: 'PUT', body: J({ ...RULE, dasar: 'selesai' }) });
    const r = await rep(), a = row(r, C1);
    assert.equal(a.omzet, 300000); assert.equal(a.pesanan, 3); assert.equal(a.bonus, 10000); assert.deepEqual(a.targetBerikut, { min: 500000, kurang: 200000, bonus: 25000 });
    assert.match(r.catatan.join(' '), /1 pesanan lain \(belum sampai\)/); assert.equal(row(r, C2).omzet, 1000000, 'kreator yang semua pesanannya selesai tidak berubah');
    await get('/api/reward/aturan', { method: 'PUT', body: J(RULE) });
  });
  await ok('penyesuaian manual: mengubah harus dibayar; pencatatan berikutnya tanpa penyesuaian tidak menghapusnya', async () => {
    assert.equal((await get('/api/reward/bayar', { method: 'PUT', body: J({ creator_id: C1, month: MP, amount: 0, status: 'belum', adjust: -2000, adjust_note: 'potong retur' }) })).s, 200);
    let a = row(await rep(), C1); assert.deepEqual([a.bonus, a.penyesuaian, a.harusDibayar, a.catatanPenyesuaian, a.sisa], [25500, -2000, 23500, 'potong retur', 23500]);
    await get('/api/reward/bayar', { method: 'PUT', body: J({ creator_id: C1, month: MP, amount: 20000, status: 'dibayar' }) });
    a = row(await rep(), C1); assert.deepEqual([a.penyesuaian, a.catatanPenyesuaian, a.harusDibayar, a.sisa, a.selisih], [-2000, 'potong retur', 23500, 3500, -3500], 'dibayar kurang 3.500 dari yang seharusnya');
    await get('/api/reward/bayar', { method: 'PUT', body: J({ creator_id: C1, month: MP, amount: 0, status: 'belum', adjust: 9e15 }) });
    assert.equal(row(await rep(), C1).penyesuaian, 1e10, 'penyesuaian dibatasi nilai wajar');
    await get('/api/reward/bayar', { method: 'PUT', body: J({ creator_id: C1, month: MP, amount: 0, status: 'belum', adjust: -2000, adjust_note: 'potong retur' }) });
  });
  await ok('rekap total: harus dibayar, sudah dibayar, sisa, dan jumlah kreator yang perlu dibayar', async () => {
    const r = await rep(), t = r.total;
    assert.equal(t.bonus, 25500 + 50000 + 0); assert.equal(t.penyesuaian, -2000); assert.equal(t.harusDibayar, 23500 + 50000); assert.equal(t.dibayar, 0); assert.equal(t.sisaBayar, 73500); assert.equal(t.perluDibayar, 2);
  });
  await ok('tandai lunas semua: hanya bulan yang sudah selesai; jumlah = harus dibayar; bulan ini ditolak', async () => {
    assert.equal((await get('/api/reward/bayar-semua', { method: 'POST', body: J({ month: T.slice(0, 7) }) })).s, 400, 'bulan berjalan belum final');
    const r = await get('/api/reward/bayar-semua', { method: 'POST', body: J({ month: MP }) }); assert.equal(r.s, 200, r.t); assert.deepEqual([r.j.kreator, r.j.jumlah], [2, 73500]);
    const after = await rep(); assert.equal(after.total.sisaBayar, 0); assert.equal(after.total.perluDibayar, 0);
    for (const id of [C1, C2]) { const x = row(after, id); assert.equal(x.tercatat.status, 'dibayar'); assert.equal(x.tercatat.amount, x.harusDibayar); assert.equal(x.tercatat.paid_day, T); }
    assert.equal(row(after, C1).catatanPenyesuaian, 'potong retur', 'penyesuaian tetap tersimpan');
    assert.equal(row(after, C3).tercatat, null, 'kreator tanpa bonus tidak dicatat');
    const again = await get('/api/reward/bayar-semua', { method: 'POST', body: J({ month: MP }) }); assert.deepEqual([again.j.kreator, again.j.jumlah], [0, 0], 'tidak dibayar dua kali');
  });
  await ok('ekspor CSV: kolom lengkap, hanya yang punya tagihan, BOM, rumus berbahaya dinetralkan', async () => {
    const r = await get('/api/reward/ekspor?month=' + MP); assert.equal(r.s, 200); assert.match(r.h.get('content-type'), /text\/csv/); assert.match(r.h.get('content-disposition'), new RegExp(`reward-${MP}\\.csv`));
    const raw = Buffer.from(await (await fetch(base + '/api/reward/ekspor?month=' + MP, { headers: { cookie } })).arrayBuffer()); assert.deepEqual([...raw.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'BOM agar Excel membaca UTF-8'); const lines = r.t.trim().split('\r\n');
    assert.match(lines[0], /Kreator;Akun;Kontak \/ WhatsApp;Level;Omzet \(Rp\)/); assert.match(lines[0], /Harus dibayar \(Rp\);Status;Sudah dibayar \(Rp\);Sisa \(Rp\)/);
    assert.equal(lines.length, 3, 'header + 2 kreator (C3 tanpa bonus tidak ikut)'); assert.match(r.t, /Kak Satu;'@satu;081234567890;Standar;550000;4/, 'akun berawalan @ diberi tanda kutip (pengaman rumus, sama dengan ekspor lain)'); assert.match(r.t, /Kak Dua;'@dua;;Emas;1000000;5/);
    assert.match(r.t, /;23500;Sudah dibayar;23500;0;/);
    const all = await get('/api/reward/ekspor?month=' + MP + '&semua=1'); assert.ok(all.t.includes("'=HYPERLINK"), 'nilai berawalan "=" diberi tanda kutip'); assert.ok(!/(^|;)=HYPERLINK/m.test(all.t));
    assert.equal(all.t.trim().split('\r\n').length, 4);
  });
  await ok('izin: peran baca saja tidak boleh mengubah level, mencatat pembayaran, atau tandai lunas; boleh mengunduh rekap', async () => {
    const pw = 'SementaraKuat99', np = pw + 'Baru1';
    assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'Tes pembaca', username: 'pembaca', role: 'pembaca', password: pw }) })).s, 200);
    const lg = await as('', '/api/login', { method: 'POST', body: J({ username: 'pembaca', password: pw }) }), ck0 = lg.h.get('set-cookie').split(';')[0];
    const ck = (await as(ck0, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) })).h.get('set-cookie').split(';')[0];
    assert.equal((await as(ck, '/api/reward/level', { method: 'PUT', body: J({ creator_id: C2, level: '' }) })).s, 403);
    assert.equal((await as(ck, '/api/reward/bayar-semua', { method: 'POST', body: J({ month: MP }) })).s, 403);
    assert.equal((await as(ck, '/api/reward/bayar', { method: 'PUT', body: J({ creator_id: C2, month: MP, amount: 1 }) })).s, 403);
    assert.equal((await as(ck, '/api/reward/ekspor?month=' + MP)).s, 200);
  });
} finally { await srv.stop(); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
