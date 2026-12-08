// Menguji tugas harian kreator: siapa yang perlu dihubungi (calon, sudah dihubungi, sampel belum posting, jadwal follow-up), draf pesan WhatsApp,
// "sudah dihubungi" (status, tanggal, jadwal berikutnya, riwayat), jadwal manual, jeda ulang, dan izin. Data FIKTIF.
import assert from 'node:assert/strict';
import { createTestDb, startServer, secret } from './helpers.mjs';

const J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.stack?.split('\n').slice(0, 3).join('\n    ')); n++; });
const wib = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10), add = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const T = wib();
const tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123' });
const base = srv.base; let cookie = '';
const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* bukan JSON */ } return { s: r.status, j, t, h: r.headers }; };
const get = (p, o) => as(cookie, p, o);
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const mk = async (name, status, extra = {}) => (await q('INSERT INTO creators(name,handle,status,contact,created_at,last_contact,next_follow,follow_note,commission_pct) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
  [name, '@' + name.toLowerCase().replace(/\W+/g, ''), status, extra.contact ?? null, extra.created ?? add(T, -30), extra.last ?? null, extra.next ?? null, extra.note ?? null, extra.kom ?? null]))[0].id;
const sample = (cid, dayAgo, product, status = 'dikirim') => q('INSERT INTO samples(creator_id, product_name, sent_day, status) VALUES ($1,$2,$3,$4)', [cid, product, add(T, -dayAgo), status]);
const list = async () => (await get('/api/kreator/tugas')).j;
const by = (r, id) => r.tugas.find(x => x.creator_id === id);
let A, B, C, D, E, F, G, H, I2, K;
console.log('Tugas harian kreator');
try {
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  await q("INSERT INTO shops(platform,name,external_id,demo,last_sync) VALUES ('tiktok','Toko Fiktif','X1',0,now()::text)");
  A = await mk('Calon Lama', 'prospek', { contact: '0812-3456-7890', created: add(T, -10), kom: 10 });   // belum pernah dihubungi, 10 hari
  B = await mk('Calon Muda', 'prospek', { created: T });                                                  // baru dicatat hari ini: belum perlu
  C = await mk('Sudah Disapa', 'dihubungi', { last: add(T, -8), contact: '+62 811 222 333' });            // 8 hari tanpa kontak
  D = await mk('Sampel Lama', 'sampel_dikirim', { contact: '08999000111' });                              // sampel 9 hari belum posting
  await sample(D, 9, 'Spakbod Traga');
  E = await mk('Sampel Baru', 'sampel_dikirim'); await sample(E, 3, 'Produk Baru');                      // sampel 3 hari: belum perlu
  F = await mk('Jadwal Lewat', 'aktif', { next: add(T, -1), note: 'bahas konten bulan depan' });          // jadwal kemarin
  G = await mk('Jadwal Nanti', 'prospek', { created: add(T, -20), next: add(T, 5) });                      // ditunda sampai 5 hari lagi
  H = await mk('Sudah Berhenti', 'berhenti', { created: add(T, -40) });                                    // tidak pernah masuk
  I2 = await mk('Aktif Biasa', 'aktif');                                                                  // tidak ada alasan
  K = await mk('Sampel Disapa', 'sampel_dikirim', { last: add(T, -1) }); await sample(K, 9, 'Produk K');  // sampel lama tapi baru disapa kemarin: jeda ulang

  await ok('daftar tugas: hanya yang memenuhi aturan, urut sampel > follow > dihubungi > calon', async () => {
    const r = await list(); assert.equal(r.hariIni, T);
    assert.deepEqual(r.tugas.map(x => x.creator_id), [D, F, C, A], 'urutan jenis');
    assert.deepEqual(r.tugas.map(x => x.jenis), ['sampel', 'follow', 'dihubungi', 'calon']);
    for (const id of [B, E, G, H, I2, K]) assert.equal(by(r, id), undefined, 'tidak boleh ada: ' + id);
    assert.deepEqual(r.ringkas, { total: 4, sampel: 1, follow: 1, dihubungi: 1, calon: 1, terjadwal: 1 });
    assert.ok(r.catatan.length >= 2 && r.aturan.sampelMinHari === 7);
  });
  await ok('alasan menyebut angka sebenarnya (hari) dan sumbernya', async () => {
    const r = await list();
    assert.match(by(r, D).alasan.join(' '), /1 sampel belum diposting \(paling lama 9 hari\)/);
    assert.match(by(r, F).alasan.join(' '), /terlewat 1 hari/);
    assert.match(by(r, C).alasan.join(' '), /8 hari sejak terakhir dihubungi/);
    assert.match(by(r, A).alasan.join(' '), /10 hari sejak dicatat, belum pernah dihubungi/);
    assert.equal(by(r, D).sampel[0].produk, 'Spakbod Traga');
  });
  await ok('tautan WhatsApp: nomor Indonesia dinormalkan; tanpa nomor = tanpa tautan', async () => {
    const r = await list();
    assert.equal(by(r, A).wa, 'https://wa.me/6281234567890'); assert.equal(by(r, A).nomorOk, true);
    assert.equal(by(r, C).wa, 'https://wa.me/62811222333');
    assert.equal(by(r, D).wa, 'https://wa.me/628999000111');
    assert.equal(by(r, F).wa, null); assert.equal(by(r, F).nomorOk, false);
  });
  await ok('draf pesan: memakai nama, produk, hari, komisi, dan catatan; tidak ada kurung kurawal tersisa', async () => {
    const r = await list();
    assert.match(by(r, D).pesan, /Halo kak Sampel Lama/); assert.match(by(r, D).pesan, /Spakbod Traga/); assert.match(by(r, D).pesan, /9 hari lalu/); assert.match(by(r, D).pesan, /Toko Fiktif/);
    assert.match(by(r, A).pesan, /komisi 10%/); assert.match(by(r, A).pesan, /kirim sampel/);
    assert.match(by(r, C).pesan, /tawaran kerja sama/);
    assert.match(by(r, F).pesan, /bahas konten bulan depan/);
    for (const x of r.tugas) { assert.ok(!/[{}]/.test(x.pesan), 'sisa variabel di ' + x.name); assert.ok(!/undefined|null|NaN/.test(x.pesan), 'nilai kosong di ' + x.name); }
  });
  await ok('sudah dihubungi: status calon -> dihubungi, tanggal kontak, jadwal berikutnya, riwayat; tugas hilang', async () => {
    const r = await get('/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: A, tunda: 3, jenis: 'calon', note: 'dikirim pesan pembuka' }) });
    assert.equal(r.s, 200); assert.equal(r.j.nextFollow, add(T, 3));
    const c = (await q('SELECT status, last_contact, next_follow FROM creators WHERE id=$1', [A]))[0]; assert.equal(c.status, 'dihubungi'); assert.equal(c.last_contact, T); assert.equal(c.next_follow, add(T, 3));
    const log = await q('SELECT day, jenis, note FROM creator_contacts WHERE creator_id=$1', [A]); assert.equal(log.length, 1); assert.equal(log[0].jenis, 'calon'); assert.equal(log[0].note, 'dikirim pesan pembuka');
    const l = await list(); assert.equal(by(l, A), undefined); assert.equal(l.ringkas.terjadwal, 2);
  });
  await ok('jadwal yang sudah lewat muncul lagi pada tanggalnya, dengan riwayat kontak terakhir', async () => {
    await q('UPDATE creators SET next_follow=$1 WHERE id=$2', [T, A]);
    const l = await list(), x = by(l, A); assert.ok(x); assert.equal(x.jenis, 'follow'); assert.match(x.alasan.join(' '), /follow-up hari ini/);
    assert.equal(x.riwayat.length, 1); assert.equal(x.riwayat[0].note, 'dikirim pesan pembuka');
  });
  await ok('sampel: setelah dihubungi tanpa jadwal, pengingat tertahan 3 hari (jeda ulang)', async () => {
    assert.equal((await get('/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: D, jenis: 'sampel' }) })).s, 200);
    assert.equal(by(await list(), D), undefined, 'D harus tertahan');
    await q('UPDATE creators SET last_contact=$1 WHERE id=$2', [add(T, -3), D]);   // 3 hari berlalu
    assert.equal(by(await list(), D)?.jenis, 'sampel', 'D muncul lagi setelah 3 hari');
    await q('UPDATE creators SET last_contact=$1 WHERE id=$2', [add(T, -3), K]);
    assert.equal(by(await list(), K)?.jenis, 'sampel', 'K muncul setelah jeda');
  });
  await ok('sudah dihubungi tanpa jadwal menghapus jadwal lama dan catatannya; tunda dibatasi 180 hari', async () => {
    assert.equal((await get('/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: F }) })).s, 200);
    let c = (await q('SELECT next_follow, follow_note, last_contact FROM creators WHERE id=$1', [F]))[0]; assert.equal(c.next_follow, null); assert.equal(c.follow_note, null); assert.equal(c.last_contact, T);
    assert.equal(by(await list(), F), undefined);
    assert.equal((await get('/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: F, tunda: 9999 }) })).j.nextFollow, add(T, 180));
    assert.equal((await q('SELECT jenis FROM creator_contacts WHERE creator_id=$1', [F]))[0].jenis, 'kontak', 'jenis tak dikenal = kontak');
  });
  await ok('jadwal manual: atur, validasi tanggal, hapus; catatan ikut terhapus', async () => {
    assert.equal((await get('/api/kreator/tugas/jadwal', { method: 'PUT', body: J({ creator_id: I2, next_follow: add(T, -2), follow_note: 'tanya stok' }) })).s, 200);
    const x = by(await list(), I2); assert.equal(x.jenis, 'follow'); assert.match(x.pesan, /tanya stok/);
    assert.equal((await get('/api/kreator/tugas/jadwal', { method: 'PUT', body: J({ creator_id: I2, next_follow: '31/12/2026' }) })).s, 400);
    assert.equal((await get('/api/kreator/tugas/jadwal', { method: 'PUT', body: J({ creator_id: I2, next_follow: '', follow_note: 'abaikan' }) })).s, 200);
    const c = (await q('SELECT next_follow, follow_note FROM creators WHERE id=$1', [I2]))[0]; assert.equal(c.next_follow, null); assert.equal(c.follow_note, null);
    assert.equal(by(await list(), I2), undefined);
  });
  await ok('kreator tidak ada / id tidak valid ditolak (400), tidak membuat catatan', async () => {
    const before = (await q('SELECT COUNT(*)::int AS n FROM creator_contacts'))[0].n;
    assert.equal((await get('/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: 999999 }) })).s, 400);
    assert.equal((await get('/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: 'abc' }) })).s, 400);
    assert.equal((await get('/api/kreator/tugas/jadwal', { method: 'PUT', body: J({ creator_id: 999999, next_follow: T }) })).s, 400);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM creator_contacts'))[0].n, before);
  });
  await ok('kreator berhenti tidak pernah muncul, walau punya jadwal lewat', async () => {
    await q('UPDATE creators SET next_follow=$1 WHERE id=$2', [add(T, -5), H]); assert.equal(by(await list(), H), undefined);
  });
  await ok('izin: pembaca boleh melihat tugas tetapi tidak mengubah; staf kreator boleh mengubah', async () => {
    const mkUser = async (role, username) => {
      const pw = 'SementaraKuat99', np = pw + 'Baru1';
      assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'Tes ' + role, username, role, password: pw }) })).s, 200);
      const lg = await as('', '/api/login', { method: 'POST', body: J({ username, password: pw }) }), ck0 = lg.h.get('set-cookie').split(';')[0];
      return (await as(ck0, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) })).h.get('set-cookie').split(';')[0];
    };
    const ckP = await mkUser('pembaca', 'pembaca'), ckS = await mkUser('staf_kreator', 'stafk');
    assert.equal((await as(ckP, '/api/kreator/tugas')).s, 200);
    assert.equal((await as(ckP, '/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: C, tunda: 2 }) })).s, 403);
    assert.equal((await as(ckP, '/api/kreator/tugas/jadwal', { method: 'PUT', body: J({ creator_id: C, next_follow: T }) })).s, 403);
    assert.equal((await as(ckS, '/api/kreator/tugas')).s, 200);
    assert.equal((await as(ckS, '/api/kreator/tugas/selesai', { method: 'POST', body: J({ creator_id: C, tunda: 2 }) })).s, 200);
    assert.equal((await as('', '/api/kreator/tugas')).s, 401);
  });
} finally { await srv.stop(); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
