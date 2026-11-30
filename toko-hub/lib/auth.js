// Akun tim, peran, sesi, verifikasi 2 langkah (TOTP), dan catatan audit.
import crypto from 'node:crypto';
import { db, sessionSecret, encrypt, decrypt } from './db.js';

// ---------- Peran & izin (hak akses sekecil mungkin) ----------
export const ROLES = {
  pemilik: { label: 'Pemilik', desc: 'Semua hak, termasuk mengelola tim.', perms: ['keuangan:lihat', 'kreator:lihat', 'kreator:ubah', 'data:ubah', 'toko:kelola', 'tim:kelola'] },
  admin: { label: 'Admin', desc: 'Mengelola toko, impor data, modal, kreator. Tidak bisa mengelola tim.', perms: ['keuangan:lihat', 'kreator:lihat', 'kreator:ubah', 'data:ubah', 'toko:kelola'] },
  pembaca: { label: 'Pembaca', desc: 'Hanya melihat laporan dan kreator. Tidak bisa mengubah apa pun.', perms: ['keuangan:lihat', 'kreator:lihat'] },
  staf_kreator: { label: 'Staf Kreator', desc: 'Hanya mengelola kreator dan sampel. Tidak melihat keuangan toko.', perms: ['kreator:lihat', 'kreator:ubah'] },
};
export const permsOf = u => (u && ROLES[u.role]?.perms) || [];
export const can = (u, p) => permsOf(u).includes(p);

// ---------- Kata sandi (scrypt) ----------
const SC = { N: 16384, r: 8, p: 1 };
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return ['scrypt', SC.N, SC.r, SC.p, salt.toString('base64'), crypto.scryptSync(pw, salt, 64, SC).toString('base64')].join('$');
}
export function verifyPassword(pw, stored) {
  try {
    const [, N, r, p, salt, hash] = String(stored).split('$');
    const got = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), 64, { N: +N, r: +r, p: +p }), want = Buffer.from(hash, 'base64');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch { return false; }
}
let DUMMY;   // dibuat saat pertama dipakai (bukan saat fungsi menyala) supaya cold start tidak lebih lambat
export const dummyVerify = pw => verifyPassword(pw, DUMMY ||= hashPassword('tidak-dipakai-hanya-agar-waktu-sama'));
export function passwordProblem(pw, username = '') {
  pw = String(pw || '');
  if (pw.length < 10) return 'Kata sandi minimal 10 karakter.';
  if (/^\d+$/.test(pw)) return 'Kata sandi tidak boleh hanya angka.';
  if (new Set(pw).size < 5) return 'Kata sandi terlalu mudah ditebak.';
  if (username && pw.toLowerCase().includes(String(username).toLowerCase())) return 'Kata sandi tidak boleh memuat nama pengguna.';
  return null;
}

// ---------- Sesi (cookie bertanda tangan; dicek ke database tiap permintaan) ----------
const SESSION_DAYS = 7;
const sign = s => crypto.createHmac('sha256', sessionSecret()).update(s).digest('base64url');
export function makeSession(u) {
  const body = Buffer.from(JSON.stringify({ u: u.id, sv: u.sv, exp: Date.now() + SESSION_DAYS * 86400e3 })).toString('base64url');
  return body + '.' + sign(body);
}
export const sessionMaxAge = SESSION_DAYS * 86400;
export async function userFromRequest(req) {
  const c = (req.headers.cookie || '').split(/;\s*/).find(x => x.startsWith('th_session='));
  if (!c) return null;
  const [body, sig] = c.slice(11).split('.');
  if (!body || !sig) return null;
  const good = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  let d; try { d = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!d.exp || d.exp < Date.now()) return null;
  const u = await db.get('SELECT * FROM users WHERE id=?', [d.u]);
  return u && u.active && u.sv === d.sv ? u : null;
}
export const publicUser = u => u && ({ id: u.id, username: u.username, name: u.name, role: u.role, roleLabel: ROLES[u.role]?.label, perms: permsOf(u), totp: !!u.totp_on, mustChange: !!u.must_change, lastLogin: u.last_login });

// ---------- TOTP (RFC 6238, SHA-1, 6 digit, 30 detik) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const b32encode = buf => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
export const b32decode = s => { let bits = ''; for (const c of s.replace(/[=\s]/g, '').toUpperCase()) { const v = B32.indexOf(c); if (v < 0) throw new Error('kunci tidak valid'); bits += v.toString(2).padStart(5, '0'); } const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
export function totpAt(secretB32, step, digits = 6) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32decode(secretB32)).update(buf).digest(), o = h[h.length - 1] & 15;
  return String(((h[o] & 0x7f) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 10 ** digits).padStart(digits, '0');
}
export const newTotpSecret = () => b32encode(crypto.randomBytes(20));
// Mengembalikan langkah waktu yang cocok (untuk mencegah pemakaian ulang) atau 0
export function totpCheck(secretB32, code, now = Date.now(), lastUsed = 0) {
  code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return 0;
  const cur = Math.floor(now / 30000);
  for (const d of [0, -1, 1]) { const st = cur + d; if (st > lastUsed && crypto.timingSafeEqual(Buffer.from(totpAt(secretB32, st)), Buffer.from(code))) return st; }
  return 0;
}
export const totpSecretOf = u => (u.totp_enc ? decrypt(u.totp_enc).s : null);
export const storeTotpSecret = s => encrypt({ s });

// ---------- Pembatas percobaan masuk (disimpan di database: berlaku untuk semua instance) ----------
export async function rateLimit(key, max, windowMs = 10 * 60e3) {
  const now = Date.now(), r = await db.get('SELECT n, t FROM rate_limits WHERE k=?', [key]);
  const cur = r && now - r.t <= windowMs ? r : null, n = cur ? cur.n : 0, t = cur ? cur.t : now;
  return {
    blocked: n >= max,
    waitMin: Math.max(1, Math.ceil((t + windowMs - now) / 60000)),
    fail: () => db.run(`INSERT INTO rate_limits(k,n,t) VALUES(?,1,?)
      ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ? - rate_limits.t > ? THEN 1 ELSE rate_limits.n + 1 END,
                                   t = CASE WHEN ? - rate_limits.t > ? THEN ? ELSE rate_limits.t END`, [key, now, now, windowMs, now, windowMs, now]),
    reset: () => db.run('DELETE FROM rate_limits WHERE k=?', [key]),
  };
}

// ---------- Catatan audit ----------
export const audit = (user, ip, action, detail = '') =>
  db.run('INSERT INTO audit(user_id,username,ip,action,detail) VALUES(?,?,?,?,?)', [user?.id ?? null, user?.username ?? null, ip || null, action, String(detail).slice(0, 400)])
    .catch(e => console.error('audit:', e.message));

// ---------- Pembatas IP (opsional: ALLOWED_IPS="1.2.3.4,10.0.0.0/24") ----------
const ip4 = s => { const m = String(s).match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/); return m ? ((+m[1] << 24) >>> 0) + (+m[2] << 16) + (+m[3] << 8) + +m[4] : null; };
export function ipAllowed(ip, list) {
  if (!list.length) return true;
  const a = String(ip).replace(/^::ffff:/, '');
  return list.some(x => { x = x.trim(); if (!x.includes('/')) return x === a; const [net, bits] = x.split('/'), n = ip4(net), v = ip4(a), b = +bits; return n != null && v != null && b >= 0 && b <= 32 && (b === 0 || ((v ^ n) >>> (32 - b)) === 0); });
}
