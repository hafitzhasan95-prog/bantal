// Rute akun: pengaturan awal, masuk/keluar, kata sandi, verifikasi 2 langkah, manajemen tim, audit, status pengaturan.
import crypto from 'node:crypto';
import { db, tx, sessionSecret } from './db.js';
import { cfg } from './env.js';
import { ROLES, can, publicUser, hashPassword, verifyPassword, dummyVerify, passwordProblem, makeSession, sessionMaxAge,
  newTotpSecret, totpCheck, totpSecretOf, storeTotpSecret, rateLimit, audit } from './auth.js';
import { seedDemo } from './seed.js';

const cookie = u => `th_session=${makeSession(u)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionMaxAge}${cfg.onVercel || cfg.baseUrl.startsWith('https') ? '; Secure' : ''}`;
const userCount = async () => (await db.get('SELECT COUNT(*) AS c FROM users')).c;
const ownersActive = async () => (await db.get("SELECT COUNT(*) AS c FROM users WHERE role='pemilik' AND active=1")).c;
const cleanUsername = s => String(s || '').trim().toLowerCase();
const okUsername = s => /^[a-z0-9._-]{3,32}$/.test(s);
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const nowTs = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const getUser = id => db.get('SELECT * FROM users WHERE id=?', [id]);

// Rute yang boleh diakses tanpa login
export async function publicRoutes(c) {
  const { p, m, body, ip, send, res } = c;
  if (p === '/api/setup-state' && m === 'GET') return send(res, 200, { needSetup: (await userCount()) === 0 }), true;

  if (p === '/api/setup' && m === 'POST') {
    if ((await userCount()) > 0) return send(res, 409, { error: 'Pengaturan awal sudah selesai. Silakan masuk.' }), true;
    if (!c.setupCode) return send(res, 503, { error: 'APP_PASSWORD belum diisi di Environment Variables. Isi dengan kode rahasia pilihan Anda, deploy ulang, lalu coba lagi.' }), true;
    sessionSecret();   // periksa APP_SECRET SEBELUM menulis apa pun: jangan membuat akun yang cookie-nya tidak mungkin dibuat
    const rl = await rateLimit('setup:' + ip, 6); if (rl.blocked) return send(res, 429, { error: `Terlalu banyak percobaan. Coba lagi ${rl.waitMin} menit lagi.` }), true;
    if (!safeEq(body.kode || '', c.setupCode)) { await rl.fail(); await audit(null, ip, 'setup-gagal', 'kode pengaturan awal salah'); return send(res, 401, { error: 'Kode pengaturan awal salah.' }), true; }
    const username = cleanUsername(body.username), name = String(body.name || '').trim();
    if (!name) return send(res, 400, { error: 'Nama wajib diisi.' }), true;
    if (!okUsername(username)) return send(res, 400, { error: 'Nama pengguna 3-32 karakter: huruf kecil, angka, titik, strip, garis bawah.' }), true;
    const pp = passwordProblem(body.password, username); if (pp) return send(res, 400, { error: pp }), true;
    if (body.password !== body.password2) return send(res, 400, { error: 'Konfirmasi kata sandi tidak sama.' }), true;
    // Atomik: hanya berhasil jika belum ada pengguna sama sekali (dua permintaan bersamaan tidak bisa membuat dua Pemilik)
    const passHash = hashPassword(body.password);
    // Kunci penasihat transaksi membuat dua permintaan pengaturan awal yang bersamaan antre satu per satu. Tanpa kunci ini, pada isolasi bawaan Postgres
    // (READ COMMITTED) keduanya sama-sama melihat tabel kosong dan sama-sama lolos, sehingga bisa terbentuk dua akun Pemilik.
    const u = await tx(async t => {
      await t.run('SELECT pg_advisory_xact_lock(727302)');
      return (await t.run("INSERT INTO users(username,name,role,pass_hash) SELECT ?,?,'pemilik',? WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING *", [username, name, passHash])).rows[0];
    });
    if (!u) return send(res, 409, { error: 'Pengaturan awal sudah selesai. Silakan masuk.' }), true;
    await audit(u, ip, 'setup', 'akun pemilik dibuat');
    try { await seedDemo(); } catch (e) { console.error('data contoh gagal dibuat:', e.message); }   // agar aplikasi tidak kosong saat pertama dibuka (bisa dihapus dari menu Toko)
    return send(res, 200, { ok: true }, { 'set-cookie': cookie(u) }), true;
  }

  if (p === '/api/login' && m === 'POST') {
    const username = cleanUsername(body.username);
    const [ipl, ul] = await Promise.all([rateLimit('ip:' + ip, 15), rateLimit('u:' + username, 6)]);
    if (ipl.blocked || ul.blocked) return send(res, 429, { error: `Terlalu banyak percobaan masuk. Coba lagi ${Math.max(ipl.waitMin, ul.waitMin)} menit lagi.` }), true;
    const u = username ? await db.get('SELECT * FROM users WHERE lower(username)=?', [username]) : null;
    const pwOk = u ? verifyPassword(String(body.password || ''), u.pass_hash) : (dummyVerify(String(body.password || '')), false);
    const fail = async why => { await Promise.all([ipl.fail(), ul.fail()]); await audit(u || null, ip, 'masuk-gagal', `${username || '(kosong)'}: ${why}`); return send(res, 401, { error: 'Nama pengguna atau kata sandi salah.' }), true; };
    if (!u || !u.active || !pwOk) return fail(!u ? 'tidak ada' : !u.active ? 'nonaktif' : 'sandi salah');
    if (u.totp_on) {
      if (!body.code) return send(res, 401, { need2fa: true, error: 'Masukkan kode 6 angka dari aplikasi autentikator.' }), true;
      const step = totpCheck(totpSecretOf(u), body.code, Date.now(), u.totp_last);
      if (!step) return fail('kode 2 langkah salah');
      // Kode hanya sah sekali: pembaruan bersyarat mencegah dua permintaan bersamaan memakai kode yang sama
      const used = await db.run('UPDATE users SET totp_last=? WHERE id=? AND totp_last<?', [step, u.id, step]);
      if (!used.changes) return fail('kode 2 langkah sudah dipakai');
    }
    await ul.reset(); await db.run('UPDATE users SET last_login=? WHERE id=?', [nowTs(), u.id]); await audit(u, ip, 'masuk', '');
    return send(res, 200, { ok: true }, { 'set-cookie': cookie(u) }), true;
  }
  return false;
}

// Rute yang butuh login (izin sudah dicek di app.js)
export async function privateRoutes(c) {
  const { p, m, body, user, ip, send, res } = c;
  if (p === '/api/logout') { await audit(user, ip, 'keluar', ''); return send(res, 200, { ok: true }, { 'set-cookie': 'th_session=; HttpOnly; Path=/; Max-Age=0' }), true; }

  if (p === '/api/account/password' && m === 'POST') {
    if (!verifyPassword(String(body.old || ''), user.pass_hash)) { await audit(user, ip, 'sandi-ganti-gagal', 'sandi lama salah'); return send(res, 400, { error: 'Kata sandi lama salah.' }), true; }
    const pp = passwordProblem(body.new, user.username); if (pp) return send(res, 400, { error: pp }), true;
    if (body.new !== body.new2) return send(res, 400, { error: 'Konfirmasi kata sandi tidak sama.' }), true;
    if (verifyPassword(body.new, user.pass_hash)) return send(res, 400, { error: 'Kata sandi baru harus berbeda dari yang lama.' }), true;
    const u = (await db.run('UPDATE users SET pass_hash=?, must_change=0, sv=sv+1 WHERE id=? RETURNING *', [hashPassword(body.new), user.id])).rows[0];   // sesi lain otomatis keluar
    await audit(u, ip, 'sandi-ganti', '');
    return send(res, 200, { ok: true }, { 'set-cookie': cookie(u) }), true;
  }
  if (p === '/api/account/2fa/start' && m === 'POST') {
    if (user.totp_on) return send(res, 400, { error: 'Verifikasi 2 langkah sudah aktif.' }), true;
    const s = newTotpSecret(); await db.run('UPDATE users SET totp_enc=? WHERE id=?', [storeTotpSecret(s), user.id]);
    return send(res, 200, { ok: true, secret: s, uri: `otpauth://totp/Toko%20Hub:${encodeURIComponent(user.username)}?secret=${s}&issuer=Toko%20Hub&period=30&digits=6` }), true;
  }
  if (p === '/api/account/2fa/enable' && m === 'POST') {
    if (!user.totp_enc || user.totp_on) return send(res, 400, { error: 'Mulai dari awal: tekan "Aktifkan".' }), true;
    const step = totpCheck(totpSecretOf(user), body.code, Date.now(), 0); if (!step) return send(res, 400, { error: 'Kode salah. Pastikan jam HP Anda akurat lalu coba lagi.' }), true;
    const u = (await db.run('UPDATE users SET totp_on=1, totp_last=?, sv=sv+1 WHERE id=? RETURNING *', [step, user.id])).rows[0];
    await audit(u, ip, '2fa-aktif', '');
    return send(res, 200, { ok: true }, { 'set-cookie': cookie(u) }), true;
  }
  if (p === '/api/account/2fa/disable' && m === 'POST') {
    if (!verifyPassword(String(body.password || ''), user.pass_hash)) return send(res, 400, { error: 'Kata sandi salah.' }), true;
    const u = (await db.run('UPDATE users SET totp_on=0, totp_enc=NULL, totp_last=0, sv=sv+1 WHERE id=? RETURNING *', [user.id])).rows[0];
    await audit(u, ip, '2fa-mati', '');
    return send(res, 200, { ok: true }, { 'set-cookie': cookie(u) }), true;
  }

  // ----- Manajemen tim (izin tim:kelola) -----
  if (p === '/api/users' && m === 'GET') return send(res, 200, await db.all('SELECT id,username,name,role,active,totp_on,must_change,created_at,last_login FROM users ORDER BY id')), true;
  if (p === '/api/users' && m === 'POST') {
    const username = cleanUsername(body.username), name = String(body.name || '').trim();
    if (!name) return send(res, 400, { error: 'Nama wajib diisi.' }), true;
    if (!okUsername(username)) return send(res, 400, { error: 'Nama pengguna 3-32 karakter: huruf kecil, angka, titik, strip, garis bawah.' }), true;
    if (!ROLES[body.role]) return send(res, 400, { error: 'Peran tidak dikenal.' }), true;
    const pp = passwordProblem(body.password, username); if (pp) return send(res, 400, { error: pp }), true;
    // keunikan dijaga indeks unik lower(username): tahan terhadap dua permintaan bersamaan
    const r = await db.run('INSERT INTO users(username,name,role,pass_hash,must_change) VALUES(?,?,?,?,1) ON CONFLICT DO NOTHING RETURNING id', [username, name, body.role, hashPassword(body.password)]);
    if (!r.rows.length) return send(res, 409, { error: 'Nama pengguna sudah dipakai.' }), true;
    await audit(user, ip, 'pengguna-tambah', `${username} (${body.role})`); return send(res, 200, { ok: true, id: r.rows[0].id }), true;
  }
  let mm;
  if ((mm = p.match(/^\/api\/users\/(\d+)$/)) && m === 'PUT') {
    const t = await getUser(mm[1]); if (!t) return send(res, 404, { error: 'Pengguna tidak ditemukan.' }), true;
    const role = body.role !== undefined ? body.role : t.role, active = body.active !== undefined ? (body.active ? 1 : 0) : t.active, name = body.name !== undefined ? String(body.name).trim() || t.name : t.name;
    if (!ROLES[role]) return send(res, 400, { error: 'Peran tidak dikenal.' }), true;
    if (t.id === user.id && (!active || role !== t.role)) return send(res, 400, { error: 'Anda tidak bisa menonaktifkan atau mengubah peran akun Anda sendiri.' }), true;
    if (t.role === 'pemilik' && t.active && (!active || role !== 'pemilik') && (await ownersActive()) <= 1) return send(res, 400, { error: 'Harus selalu ada minimal satu Pemilik aktif.' }), true;
    await db.run('UPDATE users SET name=?, role=?, active=?, sv=CASE WHEN role!=? OR active!=? THEN sv+1 ELSE sv END WHERE id=?', [name, role, active, role, active, t.id]);
    await audit(user, ip, 'pengguna-ubah', `${t.username}: peran ${t.role}→${role}, ${t.active ? 'aktif' : 'nonaktif'}→${active ? 'aktif' : 'nonaktif'}`); return send(res, 200, { ok: true }), true;
  }
  if ((mm = p.match(/^\/api\/users\/(\d+)\/reset$/)) && m === 'POST') {
    const t = await getUser(mm[1]); if (!t) return send(res, 404, { error: 'Pengguna tidak ditemukan.' }), true;
    const pp = passwordProblem(body.password, t.username); if (pp) return send(res, 400, { error: pp }), true;
    await db.run('UPDATE users SET pass_hash=?, must_change=1, sv=sv+1 WHERE id=?', [hashPassword(body.password), t.id]);
    await audit(user, ip, 'sandi-reset', t.username); return send(res, 200, { ok: true }), true;
  }
  if ((mm = p.match(/^\/api\/users\/(\d+)\/reset2fa$/)) && m === 'POST') {
    const t = await getUser(mm[1]); if (!t) return send(res, 404, { error: 'Pengguna tidak ditemukan.' }), true;
    await db.run('UPDATE users SET totp_on=0, totp_enc=NULL, totp_last=0, sv=sv+1 WHERE id=?', [t.id]); await audit(user, ip, '2fa-reset', t.username); return send(res, 200, { ok: true }), true;
  }
  if (p === '/api/audit' && m === 'GET') return send(res, 200, await db.all('SELECT at,username,ip,action,detail FROM audit ORDER BY id DESC LIMIT 200')), true;

  // ----- Status pengaturan (panduan mulai) -----
  if (p === '/api/setup-status' && m === 'GET') {
    const [real, demo, hpp, ads, ded, creators, team, owner2fa] = await Promise.all([
      db.get('SELECT COUNT(*) AS c FROM shops WHERE demo=0'),
      db.get('SELECT COUNT(*) AS c FROM shops WHERE demo=1'),
      db.get("SELECT COALESCE(SUM(i.qty),0) AS q, COALESCE(SUM(CASE WHEN p.hpp IS NULL THEN i.qty ELSE 0 END),0) AS m FROM order_items i JOIN orders o ON o.id=i.order_id JOIN shops s ON s.id=o.shop_id LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku WHERE s.demo=0"),
      db.get("SELECT COUNT(*) AS c FROM ad_spend a JOIN shops s ON s.id=a.shop_id WHERE s.demo=0 AND a.sku='' AND a.spend>0"),
      db.get('SELECT COALESCE(SUM(ad_deduct),0) AS d FROM orders o JOIN shops s ON s.id=o.shop_id WHERE s.demo=0'),
      db.get('SELECT COUNT(*) AS c FROM creators WHERE demo=0'),
      db.get('SELECT COUNT(*) AS c FROM users WHERE active=1'),
      db.get("SELECT COUNT(*) AS c FROM users WHERE role='pemilik' AND totp_on=1"),
    ]);
    const steps = [
      { key: 'toko', label: 'Hubungkan toko atau impor data pesanan', done: real.c > 0, link: '#/toko', perm: 'toko:kelola' },
      { key: 'modal', label: 'Isi modal (HPP) semua produk', done: real.c > 0 && hpp.q > 0 && hpp.m / hpp.q < 0.02, link: '#/toko', perm: 'data:ubah', hint: hpp.q ? `${Math.round((1 - hpp.m / hpp.q) * 100)}% terisi` : '' },
      { key: 'iklan', label: 'Masukkan data biaya iklan', done: ads.c > 0, link: '#/iklan', perm: 'data:ubah', hint: ded.d > 0 && !ads.c ? 'baru terbaca sebagian' : '' },
      { key: 'kreator', label: 'Catat kreator dan sampel', done: creators.c > 0, link: '#/kreator', perm: 'kreator:ubah' },
      { key: 'demo', label: 'Hapus data contoh', done: demo.c === 0, link: '#/toko', perm: 'toko:kelola' },
      { key: 'tim', label: 'Undang admin lain dan aktifkan verifikasi 2 langkah', done: team.c >= 2 && owner2fa.c >= 1, link: '#/tim', perm: 'tim:kelola' },
    ].filter(s => can(user, s.perm));
    return send(res, 200, { steps: steps.map(({ perm, ...s }) => s) }), true;
  }
  return false;
}
